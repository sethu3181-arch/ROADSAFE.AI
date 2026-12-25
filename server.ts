import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import {
  DEFAULT_GUARDIAN_CONFIG,
  createSessionIntegrityState,
  evaluateAllConflictsForEgo,
  validateTelemetryIntegrity,
} from './src/engine/guardianConflictEngine.ts';
import type { SessionIntegrityState } from './src/engine/guardianConflictEngine.ts';
import type {
  GuardianTelemetryPacket,
  PlannedManoeuvre,
  RouteManoeuvreStep,
} from './src/types/guardian.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-helium';

const app = express();
app.use(express.json({ limit: '1mb' }));

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// ---- DEVELOPER / ADMIN AUTHENTICATION (BACKEND ENFORCED) ----
const ADMIN_SESSION_SECRET =
  (process.env.ADMIN_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const ADMIN_DATA_DIR = path.resolve(__dirname, 'data');
const ADMIN_AUTH_FILE = path.resolve(ADMIN_DATA_DIR, '.admin-auth.json');
const ADMIN_TOKEN_TTL_MS = 4 * 60 * 60 * 1000;
const REVOKED_ADMIN_TOKENS = new Set<string>();
const ADMIN_LOGIN_ATTEMPTS = new Map<string, { count: number; resetAtMs: number }>();

interface StoredAdminCredential {
  saltHex: string;
  hashHex: string;
  createdAtMs: number;
}

function getEnvAdminPasscode(): string | null {
  const val = (process.env.ADMIN_PASSCODE || '').trim();
  return val.length >= 4 ? val : null;
}

function readStoredAdminCredential(): StoredAdminCredential | null {
  try {
    if (!ADMIN_AUTH_FILE.startsWith(ADMIN_DATA_DIR + path.sep)) return null;
    if (!fs.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(ADMIN_AUTH_FILE, 'utf8')) as Partial<StoredAdminCredential>;
    if (typeof raw.saltHex === 'string' && typeof raw.hashHex === 'string' && raw.saltHex.length >= 16 && raw.hashHex.length >= 64) {
      return { saltHex: raw.saltHex, hashHex: raw.hashHex, createdAtMs: Number(raw.createdAtMs || 0) };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredAdminCredential(password: string): boolean {
  try {
    if (!ADMIN_AUTH_FILE.startsWith(ADMIN_DATA_DIR + path.sep)) return false;
    fs.mkdirSync(ADMIN_DATA_DIR, { recursive: true });
    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync(password, salt, 64);
    const payload: StoredAdminCredential = {
      saltHex: salt.toString('hex'),
      hashHex: derived.toString('hex'),
      createdAtMs: Date.now(),
    };
    fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

function verifyAdminPassword(candidate: string): boolean {
  if (typeof candidate !== 'string' || !candidate) return false;
  const envPass = getEnvAdminPasscode();
  if (envPass) {
    // Compare fixed-length SHA-256 digests so length never leaks
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const stored = readStoredAdminCredential();
  if (!stored) return false;
  try {
    const salt = Buffer.from(stored.saltHex, 'hex');
    const expected = Buffer.from(stored.hashHex, 'hex');
    const actual = crypto.scryptSync(candidate, salt, 64);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function issueAdminToken(): { token: string; expiresAtMs: number } {
  const expiresAtMs = Date.now() + ADMIN_TOKEN_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const body = `admin.${expiresAtMs}.${nonce}`;
  const sig = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(body).digest('hex');
  return { token: `${body}.${sig}`, expiresAtMs };
}

function verifyAdminToken(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || REVOKED_ADMIN_TOKENS.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [role, expStr, nonce, sigHex] = parts;
  if (role !== 'admin') return null;
  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || Date.now() > expMs) return null;
  const expectedSig = crypto
    .createHmac('sha256', ADMIN_SESSION_SECRET)
    .update(`${role}.${expStr}.${nonce}`)
    .digest('hex');
  try {
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? token : null;
  } catch {
    return null;
  }
}

function checkLoginRateLimit(ipKey: string): boolean {
  const now = Date.now();
  const entry = ADMIN_LOGIN_ATTEMPTS.get(ipKey);
  if (!entry || now > entry.resetAtMs) {
    ADMIN_LOGIN_ATTEMPTS.set(ipKey, { count: 1, resetAtMs: now + 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= 10;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = verifyAdminToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      error: 'ADMIN_AUTH_REQUIRED',
      message: 'Authorised administrator sign-in is required.',
    });
    return;
  }
  next();
}

app.get('/api/admin/auth/status', (req: Request, res: Response) => {
  const envConfigured = Boolean(getEnvAdminPasscode());
  const storedConfigured = Boolean(readStoredAdminCredential());
  const authenticated = Boolean(verifyAdminToken(req.headers.authorization));
  res.json({
    configured: envConfigured || storedConfigured,
    needsSetup: !envConfigured && !storedConfigured,
    source: envConfigured ? 'env' : storedConfigured ? 'local_setup' : 'unconfigured',
    authenticated,
  });
});

app.post('/api/admin/auth/bootstrap', (req: Request, res: Response) => {
  if (getEnvAdminPasscode() || readStoredAdminCredential()) {
    res.status(409).json({
      error: 'ALREADY_CONFIGURED',
      message: 'Administrator access is already configured.',
    });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({
      error: 'WEAK_PASSWORD',
      message: 'Choose a password between 8 and 128 characters.',
    });
    return;
  }
  if (!writeStoredAdminCredential(password)) {
    res.status(500).json({
      error: 'SETUP_FAILED',
      message: 'Could not save administrator credential.',
    });
    return;
  }
  const issued = issueAdminToken();
  res.json({ ok: true, token: issued.token, expiresAtMs: issued.expiresAtMs });
});

app.post('/api/admin/auth/login', (req: Request, res: Response) => {
  const ipKey = req.ip || 'local';
  if (!checkLoginRateLimit(ipKey)) {
    res.status(429).json({
      error: 'TOO_MANY_ATTEMPTS',
      message: 'Too many sign-in attempts. Please wait a minute and try again.',
    });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!getEnvAdminPasscode() && !readStoredAdminCredential()) {
    res.status(409).json({
      error: 'SETUP_REQUIRED',
      message: 'Create an administrator password first.',
    });
    return;
  }
  if (!verifyAdminPassword(password)) {
    res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'Incorrect passcode. Please try again.',
    });
    return;
  }
  const issued = issueAdminToken();
  res.json({ ok: true, token: issued.token, expiresAtMs: issued.expiresAtMs });
});

app.post('/api/admin/auth/logout', (req: Request, res: Response) => {
  const token = verifyAdminToken(req.headers.authorization);
  if (token) REVOKED_ADMIN_TOKENS.add(token);
  res.json({ ok: true });
});

const DRIVER_SYSTEM_BASE = `You are RoadShield AI, a helpful, calm, plain-language driving safety and navigation assistant for ordinary drivers.

RULES:
1. Base every claim strictly on the JSON context provided with the driver's question (current road, route, upcoming junctions, road hazard availability, and active vehicle conflict warnings).
2. NEVER invent road names, traffic conditions, distances, ETAs, accident statistics, or hazard alerts that are not in the context.
3. If road risk data is unavailable or a location is unassessed, say so plainly and remind the driver to stay alert and follow posted road signs. Never claim a route is guaranteed safe.
4. NEVER mention API keys, environment variables, backend endpoints, system logs, internal database IDs, or developer settings.
5. Keep answers short, practical, easy to glance at safely while parked, and focused on driver precautions.`;

const SYSTEM_BASE = `You are RoadShield AI, an advisory road safety engineering assistant.

STRICT ENGINEERING & GROUNDING RULES:
1. Base EVERY numerical claim, segment ID, risk score, confidence score, observation, BOQ cost, and budget result strictly on the JSON context provided with the request.
2. NEVER invent GPS coordinates, road names, place names, accident records, fatality counts, traffic volumes, road widths, or sight distances that are not explicitly present in the context.
3. Clearly distinguish simulated Demo Mode data from real GPS readings and field-verified inspection records. Never treat unassessed roads as safe.
4. Keep Risk Screening Index (0-100) strictly separate from Evidence Confidence (0-100). Never state or imply that the screening index predicts accidents or guarantees crash reduction.
5. Only reference engineering standards (such as IRC editions) when they are explicitly present in the provided context, and remind engineers to confirm exact clauses against the printed standard.
6. Draft BOQ quantities and rates, when present in Demo Mode, are illustrative placeholders — NOT official Schedules of Rates and NOT tender-ready.
7. If evidence is missing or confidence is low, explicitly recommend field verification before approving physical intervention.
8. Never approve engineering interventions or alter BOQ values automatically — state clearly that qualified engineer confirmation is required.
9. Keep answers crisp, structured, practical, and easy to scan.`;

function formatUpstreamError(err: unknown): { status: number; code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('401')) {
    return {
      status: 503,
      code: 'AI_UNAVAILABLE',
      message: 'The driving assistant is temporarily unavailable. Navigation and safety alerts continue working normally.',
    };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'AI_BUSY',
      message: 'The driving assistant is busy right now. Please wait a moment and try again.',
    };
  }
  return {
    status: 502,
    code: 'AI_UNAVAILABLE',
    message: 'Unable to reach the assistant right now. Please try again shortly.',
  };
}

function sanitizeJsonContext(input: unknown): string {
  try {
    const serialized = JSON.stringify(input ?? {});
    return serialized.length > 48000 ? serialized.slice(0, 48000) + '...(truncated)' : serialized;
  } catch {
    return '{}';
  }
}

// Consumer-safe status: returns boolean only (no model name, no key/setup info)
app.get('/api/ai/status', (_req: Request, res: Response) => {
  res.json({ configured: Boolean(getGeminiClient()) });
});

app.post('/api/ai/assistant', async (req: Request, res: Response) => {
  const client = getGeminiClient();
  if (!client) {
    res.status(503).json({
      error: 'AI_UNAVAILABLE',
      message: 'The RoadShield assistant is currently unavailable. Navigation, live alerts, and safety precautions continue working normally.',
    });
    return;
  }

  const body = req.body as {
    question?: unknown;
    history?: unknown;
    context?: unknown;
  };

  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > 2000) {
    res.status(400).json({
      error: 'INVALID_QUESTION',
      message: 'Please provide a question between 1 and 2000 characters.',
    });
    return;
  }

  const safeHistory = Array.isArray(body?.history)
    ? body.history
        .slice(-6)
        .filter(
          (item): item is { role: string; text: string } =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as { role?: unknown }).role === 'string' &&
            typeof (item as { text?: unknown }).text === 'string',
        )
        .map((item) => `${item.role === 'user' ? 'Engineer' : 'RoadShield AI'}: ${item.text.slice(0, 800)}`)
        .join('\n')
    : '';

  const isAdminRequest = Boolean(verifyAdminToken(req.headers.authorization)) && (body as { audience?: string })?.audience === 'admin';
  const contextJson = sanitizeJsonContext(body?.context);

  const prompt = isAdminRequest
    ? [
        'ENGINEERING CONTEXT (RoadShield Admin/Engineering Workspace):',
        contextJson,
        safeHistory ? `\nRECENT CONVERSATION:\n${safeHistory}` : '',
        `\nENGINEER QUESTION:\n${question}`,
        '\nProvide a concise, evidence-grounded advisory engineering response. Explicitly cite segment IDs and exact values from the JSON context, mention unknown/missing fields where relevant, and end with a one-line reminder if engineer verification or approval is required.',
      ]
        .filter(Boolean)
        .join('\n')
    : [
        'CURRENT DRIVING CONTEXT:',
        contextJson,
        safeHistory ? `\nRECENT CONVERSATION:\n${safeHistory}` : '',
        `\nDRIVER QUESTION:\n${question}`,
        '\nGive a short, helpful, plain-language response grounded strictly in the provided driving context. If information is missing or unassessed, say so clearly and remind the driver to follow posted road signs.',
      ]
        .filter(Boolean)
        .join('\n');

  try {
    const interaction = await client.interactions.create({
      model: MODEL_NAME,
      system_instruction: isAdminRequest ? SYSTEM_BASE : DRIVER_SYSTEM_BASE,
      input: prompt,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      res.status(502).json({
        error: 'EMPTY_AI_RESPONSE',
        message: 'No response was returned. Please try rephrasing your question.',
      });
      return;
    }

    res.json({
      answer: text,
      advisory: true,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const mapped = formatUpstreamError(err);
    res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/spatial-summary', requireAdmin, async (req: Request, res: Response) => {
  const client = getGeminiClient();
  if (!client) {
    res.status(503).json({
      error: 'AI_NOT_CONFIGURED',
      message: 'AI spatial interpretation requires a server-configured API key (GEMINI_API_KEY in Settings > Secrets). Deterministic spatial metrics remain available below.',
    });
    return;
  }

  const body = req.body as { spatialContext?: unknown };
  const contextJson = sanitizeJsonContext(body?.spatialContext);

  const prompt = `Explain the following DETERMINISTIC spatial analysis results computed by RoadShield AI for a rural road corridor segment and its neighbours.

DETERMINISTIC SPATIAL DATA:
${contextJson}

Write a clear engineering spatial summary in 4 short sections:
1. Spatial Context & Corridor Position (reference segment & neighbouring risk deltas)
2. Geometric & Proximity Evidence (mention only verified/explicitly simulated inputs)
3. Missing Spatial Evidence & Confidence Gaps (if insufficient, state "Insufficient spatial evidence")
4. Recommended Verification Focus (advisory only — no automatic approval)

Do not invent real-world coordinates, crash counts, or unverified features.`;

  try {
    const interaction = await client.interactions.create({
      model: MODEL_NAME,
      system_instruction: SYSTEM_BASE,
      input: prompt,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      res.status(502).json({ error: 'EMPTY_AI_RESPONSE', message: 'Empty response from AI service.' });
      return;
    }

    res.json({
      summary: text,
      model: MODEL_NAME,
      advisory: true,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const mapped = formatUpstreamError(err);
    res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/corridor-summary', requireAdmin, async (req: Request, res: Response) => {
  const client = getGeminiClient();
  if (!client) {
    res.status(503).json({
      error: 'AI_NOT_CONFIGURED',
      message: 'AI corridor briefing requires a server-configured API key (GEMINI_API_KEY in Settings > Secrets). All live corridor KPIs and charts remain active.',
    });
    return;
  }

  const body = req.body as { corridorContext?: unknown };
  const contextJson = sanitizeJsonContext(body?.corridorContext);

  const prompt = `Write a crisp executive engineering briefing (max 150 words, 3-4 short bullet points or tight paragraphs) summarising this road safety evaluation dataset strictly from the provided JSON data:

${contextJson}

Highlight: (a) screening tier distribution, (b) verification backlog & missing critical data, (c) illustrative BOQ vs. active budget allocation, and (d) the single most useful next engineering step. Keep Risk Screening separate from Evidence Confidence.`;

  try {
    const interaction = await client.interactions.create({
      model: MODEL_NAME,
      system_instruction: SYSTEM_BASE,
      input: prompt,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      res.status(502).json({ error: 'EMPTY_AI_RESPONSE', message: 'Empty response from AI service.' });
      return;
    }

    res.json({
      summary: text,
      model: MODEL_NAME,
      advisory: true,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const mapped = formatUpstreamError(err);
    res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
  }
});

app.get('/api/route/geocode', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q || q.length < 2 || q.length > 160) {
    res.status(400).json({ error: 'INVALID_QUERY', message: 'Enter a location query between 2 and 160 characters.' });
    return;
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', q);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '5');
    // Global geocoding — never restrict to a single country or region

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'RoadShieldAI-Prototype/1.0 (engineering decision-support demo)',
        Accept: 'application/json',
      },
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      res.status(502).json({ error: 'GEOCODE_FAILED', message: 'Geocoding service temporarily unavailable.' });
      return;
    }

    const raw = (await response.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
      type?: string;
    }>;

    const results = raw
      .filter((r) => r.lat && r.lon && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon)))
      .map((r) => ({
        label: String(r.display_name || ''),
        lat: Number(r.lat),
        lng: Number(r.lon),
        type: String(r.type || 'place'),
      }));

    res.json({ results, provider: 'OpenStreetMap Nominatim' });
  } catch {
    res.status(502).json({
      error: 'GEOCODE_UNAVAILABLE',
      message: 'Location search is temporarily unavailable. Please try again shortly.',
    });
  }
});

app.post('/api/route/calculate', async (req: Request, res: Response) => {
  const body = req.body as {
    origin?: { lat?: unknown; lng?: unknown; label?: unknown };
    destination?: { lat?: unknown; lng?: unknown; label?: unknown };
    includeSteps?: unknown;
  };

  const oLat = Number(body?.origin?.lat);
  const oLng = Number(body?.origin?.lng);
  const dLat = Number(body?.destination?.lat);
  const dLng = Number(body?.destination?.lng);
  const includeSteps = Boolean(body?.includeSteps);

  const validLat = (v: number) => Number.isFinite(v) && v >= -90 && v <= 90;
  const validLng = (v: number) => Number.isFinite(v) && v >= -180 && v <= 180;

  if (!validLat(oLat) || !validLng(oLng) || !validLat(dLat) || !validLng(dLng)) {
    res.status(400).json({
      error: 'INVALID_COORDS',
      message: 'Provide valid origin and destination coordinates (latitude -90..90, longitude -180..180).',
    });
    return;
  }

  const mapOsrmModifier = (type?: string, modifier?: string): PlannedManoeuvre => {
    const t = (type || '').toLowerCase();
    const m = (modifier || '').toLowerCase();
    if (m.includes('uturn')) return 'u_turn';
    if (t === 'merge' || t === 'on ramp') return 'side_road_entry';
    if (m.includes('right')) return 'right_turn';
    if (m.includes('left')) return 'left_turn';
    if (t === 'roundabout' || t === 'rotary' || t === 'fork') return 'junction_crossing';
    return 'straight';
  };

  try {
    // Allowlisted public OSRM driving router returning actual GeoJSON geometry + optional steps
    const coordStr = `${oLng.toFixed(6)},${oLat.toFixed(6)};${dLng.toFixed(6)},${dLat.toFixed(6)}`;
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson&alternatives=true&steps=${includeSteps ? 'true' : 'false'}`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'RoadShieldAI-Prototype/1.0' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      res.status(502).json({
        error: 'ROUTING_FAILED',
        message: 'Route calculation is temporarily unavailable. Please try again shortly.',
      });
      return;
    }

    const data = (await response.json()) as {
      code?: string;
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { type?: string; coordinates?: [number, number][] };
        legs?: Array<{
          steps?: Array<{
            name?: string;
            maneuver?: {
              type?: string;
              modifier?: string;
              location?: [number, number];
            };
          }>;
        }>;
      }>;
    };

    if (data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
      res.status(404).json({
        error: 'NO_ROUTE_FOUND',
        message: 'No drivable route was found between the selected points.',
      });
      return;
    }

    const routes = data.routes.slice(0, 3).map((r, idx) => {
      const steps: RouteManoeuvreStep[] = includeSteps
        ? (r.legs ?? []).flatMap((leg) =>
            (leg.steps ?? [])
              .filter((st) => Array.isArray(st.maneuver?.location) && st.maneuver!.location!.length === 2)
              .map((st) => {
                const [lng, lat] = st.maneuver!.location!;
                const manoeuvre = mapOsrmModifier(st.maneuver?.type, st.maneuver?.modifier);
                return {
                  lat,
                  lng,
                  manoeuvre,
                  roadName: st.name || undefined,
                  instruction: `${st.maneuver?.type || 'continue'}${st.maneuver?.modifier ? ` ${st.maneuver.modifier}` : ''}${st.name ? ` onto ${st.name}` : ''}`,
                };
              }),
          )
        : [];

      return {
        id: `osrm-${idx + 1}`,
        name: idx === 0 ? 'Primary Route' : `Alternative Route ${idx}`,
        provider: 'OSRM (OpenStreetMap)',
        isLiveProvider: true,
        distanceKm: Math.round(((r.distance ?? 0) / 1000) * 100) / 100,
        durationMin: r.duration ? Math.round(r.duration / 60) : null,
        // Convert GeoJSON [lng, lat] to [lat, lng]
        coordinates: (r.geometry?.coordinates ?? []).map(([lng, lat]) => [lat, lng] as [number, number]),
        ...(includeSteps ? { manoeuvres: steps.slice(0, 60) } : {}),
      };
    });

    res.json({ routes, provider: 'OSRM (OpenStreetMap)' });
  } catch {
    res.status(502).json({
      error: 'ROUTING_UNAVAILABLE',
      message: 'Could not reach the OSRM routing provider. Check network access or retry shortly.',
    });
  }
});

// ---- REVERSE GEOCODING & AUTOMATIC ROAD-AHEAD ANALYSIS (REAL OSM PROVIDERS) ----
function safeHttpsBase(envValue: string | undefined, fallback: string, allowedHosts: string[]): string {
  const candidate = (envValue || '').trim() || fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return fallback;
    if (!allowedHosts.some((h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`))) {
      return fallback;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return fallback;
  }
}

const NOMINATIM_BASE = safeHttpsBase(
  process.env.NOMINATIM_BASE_URL,
  'https://nominatim.openstreetmap.org',
  ['openstreetmap.org'],
);
const OSRM_BASE = safeHttpsBase(
  process.env.OSRM_BASE_URL,
  'https://router.project-osrm.org',
  ['project-osrm.org', 'openstreetmap.org'],
);
const OVERPASS_BASE = safeHttpsBase(
  process.env.OVERPASS_BASE_URL,
  'https://overpass-api.de/api/interpreter',
  ['overpass-api.de', 'openstreetmap.fr', 'kumi.systems'],
);

app.get('/api/route/reverse-geocode', async (req: Request, res: Response) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    res.status(400).json({ error: 'INVALID_COORDS', message: 'Provide valid latitude and longitude.' });
    return;
  }

  try {
    const url = new URL('/reverse', NOMINATIM_BASE);
    url.searchParams.set('lat', lat.toFixed(6));
    url.searchParams.set('lon', lng.toFixed(6));
    url.searchParams.set('format', 'json');
    url.searchParams.set('zoom', '17');
    url.searchParams.set('addressdetails', '1');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'RoadShieldAI-Prototype/1.0 (engineering decision-support demo)',
        Accept: 'application/json',
      },
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      res.status(502).json({
        error: 'REVERSE_GEOCODE_FAILED',
        message: 'Reverse geocoding service returned an error.',
      });
      return;
    }

    const data = (await response.json()) as {
      display_name?: string;
      address?: {
        road?: string;
        suburb?: string;
        village?: string;
        town?: string;
        city?: string;
        county?: string;
        state_district?: string;
        state?: string;
      };
    };

    res.json({
      provider: 'OpenStreetMap Nominatim',
      displayName: data.display_name || null,
      road: data.address?.road || null,
      locality:
        data.address?.village ||
        data.address?.town ||
        data.address?.suburb ||
        data.address?.city ||
        null,
      district: data.address?.state_district || data.address?.county || null,
      state: data.address?.state || null,
    });
  } catch {
    res.status(502).json({
      error: 'REVERSE_GEOCODE_UNAVAILABLE',
      message: 'Could not reach OpenStreetMap Nominatim reverse geocoding.',
    });
  }
});

app.post('/api/road/ahead', async (req: Request, res: Response) => {
  const body = req.body as {
    lat?: unknown;
    lng?: unknown;
    radiusM?: unknown;
  };
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);
  const radiusM = Math.max(150, Math.min(1000, Number(body?.radiusM) || 500));

  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    res.status(400).json({ error: 'INVALID_COORDS', message: 'Provide valid GPS coordinates.' });
    return;
  }

  try {
    // Query real OpenStreetMap roads & intersections within radiusM around live GPS point
    const overpassQuery = `[out:json][timeout:6];
(
  way["highway"](around:${Math.round(radiusM)},${lat.toFixed(6)},${lng.toFixed(6)});
);
out geom tags 60;`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const response = await fetch(OVERPASS_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': 'RoadShieldAI-Prototype/1.0',
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      res.status(502).json({
        error: 'OVERPASS_FAILED',
        message: 'OpenStreetMap Overpass road-network query returned an error or rate-limited.',
      });
      return;
    }

    const raw = (await response.json()) as {
      elements?: Array<{
        type?: string;
        id?: number;
        tags?: Record<string, string>;
        nodes?: number[];
        geometry?: Array<{ lat: number; lon: number }>;
      }>;
    };

    const ways = (raw.elements ?? []).filter(
      (e) => e.type === 'way' && Array.isArray(e.nodes) && Array.isArray(e.geometry),
    );

    // Count how many distinct road ways share each OSM node ID -> >=2 means a real mapped junction!
    const nodeWays = new Map<number, { lat: number; lng: number; roads: Set<string>; highwayTypes: Set<string> }>();
    const roadNames = new Set<string>();

    for (const way of ways) {
      const roadLabel = way.tags?.name || way.tags?.ref || `${way.tags?.highway || 'unclassified'} road`;
      if (way.tags?.name || way.tags?.ref) roadNames.add(roadLabel);
      const nodes = way.nodes!;
      const geom = way.geometry!;
      for (let i = 0; i < Math.min(nodes.length, geom.length); i++) {
        const nid = nodes[i];
        const pt = geom[i];
        if (!Number.isFinite(pt?.lat) || !Number.isFinite(pt?.lon)) continue;
        let entry = nodeWays.get(nid);
        if (!entry) {
          entry = { lat: pt.lat, lng: pt.lon, roads: new Set(), highwayTypes: new Set() };
          nodeWays.set(nid, entry);
        }
        entry.roads.add(roadLabel);
        if (way.tags?.highway) entry.highwayTypes.add(way.tags.highway);
      }
    }

    const junctions = [...nodeWays.entries()]
      .filter(([, info]) => info.roads.size >= 2)
      .map(([nodeId, info]) => ({
        id: `osm-node-${nodeId}`,
        lat: info.lat,
        lng: info.lng,
        roads: [...info.roads].slice(0, 4),
        highwayTypes: [...info.highwayTypes].slice(0, 4),
      }))
      .slice(0, 30);

    res.json({
      provider: 'OpenStreetMap Overpass API',
      queriedRadiusM: Math.round(radiusM),
      nearbyRoadCount: ways.length,
      nearbyRoadNames: [...roadNames].slice(0, 12),
      junctions,
      retrievedAtMs: Date.now(),
    });
  } catch {
    res.status(502).json({
      error: 'OVERPASS_UNAVAILABLE',
      message: 'Could not reach OpenStreetMap Overpass API. Road-ahead junction details are temporarily unavailable.',
    });
  }
});

// ---- SEPARATE ROAD RISK EVALUATION SERVICE (LIVE MODE — NEVER RETURNS DEMO RS-01..RS-15) ----
app.post('/api/risk/evaluate', (req: Request, res: Response) => {
  const hasLat = req.body?.lat !== undefined && req.body?.lat !== null;
  const hasLng = req.body?.lng !== undefined && req.body?.lng !== null;
  if (hasLat || hasLng) {
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'INVALID_COORDS', message: 'Provide valid latitude and longitude.' });
      return;
    }
  }

  const externalRiskUrl = (process.env.ROAD_RISK_API_URL || '').trim();
  if (!externalRiskUrl) {
    res.json({
      available: false,
      status: 'unassessed',
      label: 'Road risk data unavailable',
      message:
        'Not assessed — no live road hazard evaluation service is connected for this area. Always follow posted road signs and drive cautiously.',
      records: [],
      source: 'Unavailable',
      checkedAtMs: Date.now(),
    });
    return;
  }

  res.status(503).json({
    available: false,
    status: 'unassessed',
    label: 'Road risk data unavailable',
    message:
      'Live road hazard evaluation is temporarily unavailable for this location. Always drive cautiously.',
    records: [],
    checkedAtMs: Date.now(),
  });
});

// ---- DEVELOPER / ADMIN ONLY: DIAGNOSTICS & API CONFIGURATION CENTRE ----
const SERVICE_LAST_OK = new Map<string, number>();

app.get('/api/admin/diagnostics', requireAdmin, (_req: Request, res: Response) => {
  const nowMs = Date.now();
  const active = [...guardianSessions.values()].filter(
    (s) => s.consentAccepted && s.ws.readyState === WebSocket.OPEN,
  );
  const totalRejected = [...guardianSessions.values()].reduce((acc, s) => acc + s.rejectedCount, 0);
  res.json({
    uptimeSec: Math.round(process.uptime()),
    serverTimeMs: nowMs,
    guardian: {
      activeConnectedCount: active.length,
      activeWithRouteCount: active.filter((s) => s.latestPacket?.hasActiveRoute).length,
      totalRejectedPackets: totalRejected,
      ttlSeconds: Math.round(GUARDIAN_TTL_MS / 1000),
      rotationSeconds: Math.round(GUARDIAN_ROTATION_MS / 1000),
    },
    aiConfigured: Boolean(getGeminiClient()),
    riskApiConfigured: Boolean((process.env.ROAD_RISK_API_URL || '').trim()),
  });
});

app.get('/api/services/status', requireAdmin, (_req: Request, res: Response) => {
  const aiConfigured = Boolean(getGeminiClient());
  const nowMs = Date.now();
  const activeGuardian = [...guardianSessions.values()].filter(
    (s) => s.consentAccepted && s.ws.readyState === WebSocket.OPEN,
  ).length;

  res.json({
    checkedAtMs: nowMs,
    services: [
      {
        id: 'gps',
        name: 'Live GPS Tracking',
        provider: 'Browser / Device Geolocation API',
        purpose: 'Real foreground latitude, longitude, accuracy, heading, and speed readings with explicit permission.',
        configured: true,
        status: 'browser_managed',
        requiresKey: false,
        envVars: [],
        setupUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API',
        instructions: 'Requires HTTPS (or localhost) and explicit user permission in the browser prompt.',
        restrictions: 'Foreground consent only. Device location permission is separate from Guardian Network sharing.',
        lastSuccessAtMs: null,
      },
      {
        id: 'risk_api',
        name: 'Road Risk Evaluation Service',
        provider: 'External / Separate Evaluation API',
        purpose: 'Supplies verified road-risk scores for real GPS locations and routes in Live Mode (strictly separate from Demo Mode).',
        configured: Boolean((process.env.ROAD_RISK_API_URL || '').trim()),
        status: (process.env.ROAD_RISK_API_URL || '').trim() ? 'configured' : 'not_configured',
        requiresKey: true,
        envVars: ['ROAD_RISK_API_URL (optional)'],
        setupUrl: 'https://www.openstreetmap.org/copyright',
        instructions: 'Leave unset for honest "Not assessed / Road risk data unavailable" status in Live Mode. Simulated Demo Mode datasets never leak into Live Mode.',
        restrictions: 'Never fabricate risk values when no evaluation record exists.',
        lastSuccessAtMs: null,
      },
      {
        id: 'maps',
        name: 'Road & Street Map Display',
        provider: 'CARTO Dark Matter / OpenStreetMap',
        purpose: 'Interactive vector/raster basemap tiles for MapLibre GL JS 3D & Leaflet 2D fallback.',
        configured: true,
        status: 'available_public',
        requiresKey: false,
        envVars: [],
        setupUrl: 'https://www.openstreetmap.org/copyright',
        instructions: 'Works out of the box with attribution. Falls back to an offline schematic grid if tile servers are unreachable.',
        restrictions: 'Standard fair-use tile policies apply. Use a commercial tile key for high-volume production traffic.',
        lastSuccessAtMs: SERVICE_LAST_OK.get('maps') ?? null,
      },
      {
        id: 'satellite',
        name: 'Satellite Imagery',
        provider: 'Esri World Imagery (ArcGIS)',
        purpose: 'Optional satellite context layer with automatic non-satellite fallback.',
        configured: true,
        status: 'available_public',
        requiresKey: false,
        envVars: [],
        setupUrl: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9',
        instructions: 'Toggle between Dark Street, Satellite, and Schematic Grid in the Corridor Map module.',
        restrictions: 'Public reference basemap subject to Esri fair-use limits and attribution.',
        lastSuccessAtMs: SERVICE_LAST_OK.get('satellite') ?? null,
      },
      {
        id: 'overpass',
        name: 'Road-Network & Junctions',
        provider: 'OpenStreetMap Overpass API',
        purpose: 'Real mapped roads and multi-way intersections ahead of live GPS coordinates.',
        configured: true,
        status: 'available_public',
        requiresKey: false,
        envVars: ['OVERPASS_BASE_URL (optional)'],
        setupUrl: 'https://wiki.openstreetmap.org/wiki/Overpass_API',
        instructions: 'Proxied safely through /api/road/ahead. Override OVERPASS_BASE_URL for dedicated/self-hosted instances.',
        restrictions: 'Public Overpass instances enforce strict request quotas; avoid tight polling loops.',
        lastSuccessAtMs: SERVICE_LAST_OK.get('overpass') ?? null,
      },
      {
        id: 'geocoding',
        name: 'Geocoding & Reverse Geocoding',
        provider: 'OpenStreetMap Nominatim',
        purpose: 'Location search in Route Navigator and live road-name lookup from GPS coordinates.',
        configured: true,
        status: 'available_public',
        requiresKey: false,
        envVars: ['NOMINATIM_BASE_URL (optional)'],
        setupUrl: 'https://operations.osmfoundation.org/policies/nominatim/',
        instructions: 'Proxied through /api/route/geocode and /api/route/reverse-geocode with a valid User-Agent header.',
        restrictions: 'Maximum 1 request/sec on public Nominatim; consider a hosted provider for production.',
        lastSuccessAtMs: SERVICE_LAST_OK.get('geocoding') ?? null,
      },
      {
        id: 'routing',
        name: 'Route Calculation & Navigation',
        provider: 'OSRM (OpenStreetMap Routing Machine)',
        purpose: 'Real driving route geometry, alternatives, and turn-by-turn manoeuvres for Route Navigator & Mode A Guardian.',
        configured: true,
        status: 'available_public',
        requiresKey: false,
        envVars: ['OSRM_BASE_URL (optional)'],
        setupUrl: 'https://project-osrm.org/',
        instructions: 'Proxied through /api/route/calculate with optional includeSteps=true for upcoming manoeuvres.',
        restrictions: 'Public demo OSRM server is best-effort only; deploy your own OSRM container for production SLA.',
        lastSuccessAtMs: SERVICE_LAST_OK.get('routing') ?? null,
      },
      {
        id: 'guardian',
        name: 'Guardian Network Relay',
        provider: 'RoadShield Ephemeral WebSocket Server (/ws/guardian)',
        purpose: 'Real consent-based temporary conflict exchange between participating devices with zero persistent tracking.',
        configured: true,
        status: activeGuardian >= 2 ? 'connected_peers' : 'relay_ready',
        requiresKey: false,
        envVars: ['GUARDIAN_TOKEN_SECRET (optional)'],
        setupUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API',
        instructions: `Active WebSocket relay running on same origin (/ws/guardian). Connected opted-in devices right now: ${activeGuardian}.`,
        restrictions: 'Short-lived rotating IDs (120s), 15s hard RAM TTL, HMAC token checks, replay/spoof validation, rate limiting.',
        lastSuccessAtMs: SERVICE_LAST_OK.get('guardian') ?? nowMs,
      },
      {
        id: 'ai',
        name: 'AI Engineering Assistant & Summaries',
        provider: 'Google Gemini Interactions API (server-side)',
        purpose: 'Evidence-grounded explanations for corridor screening, spatial analysis, and route safety protocols.',
        configured: aiConfigured,
        status: aiConfigured ? 'configured' : 'missing_key',
        requiresKey: true,
        envVars: ['GEMINI_API_KEY'],
        setupUrl: 'https://ai.google.dev/gemini-api/docs/api-key',
        instructions: 'Set GEMINI_API_KEY in AI Studio Settings > Secrets. Never paste keys into frontend code or browser forms.',
        restrictions: 'Apply server-side secret storage and quota limits. All deterministic RoadShield tools work without AI.',
        lastSuccessAtMs: SERVICE_LAST_OK.get('ai') ?? null,
      },
    ],
  });
});

app.post('/api/services/test', requireAdmin, async (req: Request, res: Response) => {
  const serviceId = typeof req.body?.serviceId === 'string' ? req.body.serviceId : '';
  const started = Date.now();
  const checkedAtMs = started;

  const done = (ok: boolean, message: string, error?: string) => {
    if (ok) SERVICE_LAST_OK.set(serviceId, Date.now());
    res.json({
      serviceId,
      ok,
      latencyMs: Date.now() - started,
      checkedAtMs,
      message,
      error: error ?? null,
    });
  };

  try {
    if (serviceId === 'guardian') {
      const count = [...guardianSessions.values()].filter(
        (s) => s.consentAccepted && s.ws.readyState === WebSocket.OPEN,
      ).length;
      return done(
        true,
        `Guardian WebSocket relay is active on /ws/guardian (${count} connected opted-in device${count === 1 ? '' : 's'}).`,
      );
    }

    if (serviceId === 'ai') {
      const client = getGeminiClient();
      if (!client) {
        return done(false, 'GEMINI_API_KEY is missing or still set to a placeholder.', 'AI_NOT_CONFIGURED');
      }
      const interaction = await client.interactions.create({
        model: MODEL_NAME,
        input: 'Respond with the single word: OK',
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const txt = interaction.output_text?.trim() || '';
      if (!txt) {
        return done(false, 'Connected to AI service but received an empty response.', 'EMPTY_AI_RESPONSE');
      }
      return done(true, `Verified Gemini server-side connection (${MODEL_NAME}).`);
    }

    if (serviceId === 'maps') {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const resp = await fetch('https://a.basemaps.cartocdn.com/dark_all/6/45/30.png', {
        method: 'HEAD',
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!resp.ok) return done(false, `Map tile server responded HTTP ${resp.status}.`, 'TILE_HTTP_ERROR');
      return done(true, `CARTO Dark Matter tile endpoint reachable (HTTP ${resp.status}).`);
    }

    if (serviceId === 'satellite') {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const resp = await fetch(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/6/30/45',
        { method: 'HEAD', signal: ctrl.signal },
      );
      clearTimeout(t);
      if (!resp.ok) return done(false, `Satellite tile server responded HTTP ${resp.status}.`, 'SAT_HTTP_ERROR');
      return done(true, `Esri World Imagery tile endpoint reachable (HTTP ${resp.status}).`);
    }

    if (serviceId === 'risk_api') {
      const configuredUrl = (process.env.ROAD_RISK_API_URL || '').trim();
      if (!configuredUrl) {
        return done(
          false,
          'Road Risk Evaluation API is not configured. Live Mode reports "Road risk data unavailable / Not assessed" rather than simulated data.',
          'RISK_API_NOT_CONFIGURED',
        );
      }
      return done(
        false,
        'ROAD_RISK_API_URL is set, but no active adapter is enabled in this build. Live Mode treats risk as Not assessed.',
        'RISK_API_ADAPTER_MISSING',
      );
    }

    if (serviceId === 'geocoding') {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7000);
      const resp = await fetch(`${NOMINATIM_BASE}/reverse?lat=51.5074&lon=-0.1278&format=json`, {
        headers: { 'User-Agent': 'RoadShieldAI-Prototype/1.0', Accept: 'application/json' },
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!resp.ok) return done(false, `Nominatim responded HTTP ${resp.status}.`, 'GEOCODE_HTTP_ERROR');
      return done(true, 'OpenStreetMap Nominatim reverse geocoding verified.');
    }

    if (serviceId === 'routing') {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      const resp = await fetch(
        `${OSRM_BASE}/route/v1/driving/-0.1278,51.5074;-0.1180,51.5098?overview=false&steps=false`,
        { headers: { 'User-Agent': 'RoadShieldAI-Prototype/1.0' }, signal: ctrl.signal },
      );
      clearTimeout(t);
      if (!resp.ok) return done(false, `OSRM responded HTTP ${resp.status}.`, 'OSRM_HTTP_ERROR');
      const data = (await resp.json()) as { code?: string };
      if (data.code !== 'Ok') return done(false, `OSRM returned code: ${data.code || 'unknown'}`, 'OSRM_CODE_ERROR');
      return done(true, 'OSRM public routing engine verified (route calculation OK).');
    }

    if (serviceId === 'overpass') {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7000);
      const resp = await fetch(OVERPASS_BASE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'RoadShieldAI-Prototype/1.0',
        },
        body: `data=${encodeURIComponent('[out:json][timeout:4];node(1);out ids;')}`,
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!resp.ok) return done(false, `Overpass responded HTTP ${resp.status}.`, 'OVERPASS_HTTP_ERROR');
      return done(true, 'OpenStreetMap Overpass API reachable for road-network & junction lookup.');
    }

    if (serviceId === 'gps') {
      return done(true, 'Geolocation is checked locally inside your browser — use Enable Live Location in the top bar or Settings.');
    }

    res.status(400).json({ error: 'UNKNOWN_SERVICE', message: 'Unrecognized service identifier.' });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const mapped = serviceId === 'ai' ? formatUpstreamError(err).message : `Connection probe failed: ${raw.slice(0, 140)}`;
    done(false, mapped, 'PROBE_FAILED');
  }
});

// ---- GUARDIAN NETWORK EPHEMERAL PRIVACY-FIRST RELAY ----
// Zero database storage. Positions live strictly in volatile RAM and are purged after 15s or on opt-out.
// No public vehicle map endpoint is exposed; peers never receive raw coordinates or PII.
const GUARDIAN_SIGNING_SECRET =
  (process.env.GUARDIAN_TOKEN_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const GUARDIAN_ROTATION_MS = 120_000; // Short-lived anonymous ID rotation every 2 minutes
const GUARDIAN_TTL_MS = DEFAULT_GUARDIAN_CONFIG.purgeAfterMs; // 15s hard deletion TTL

interface EphemeralSession {
  internalKey: string;
  ephemeralId: string;
  idRotatedAtMs: number;
  sessionToken: string;
  consentAccepted: boolean;
  ws: WebSocket;
  latestPacket: GuardianTelemetryPacket | null;
  lastReceivedMs: number;
  integrity: SessionIntegrityState;
  rejectedCount: number;
}

const guardianSessions = new Map<string, EphemeralSession>();

function generateEphemeralId(): string {
  return `GN-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function signSessionToken(internalKey: string, ephemeralId: string): string {
  const payload = `${internalKey}.${ephemeralId}.${Date.now()}`;
  const sig = crypto
    .createHmac('sha256', GUARDIAN_SIGNING_SECRET)
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string, expectedKey: string): boolean {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [key, ephId, ts, sigHex] = parts;
  if (key !== expectedKey) return false;
  const expectedSig = crypto
    .createHmac('sha256', GUARDIAN_SIGNING_SECRET)
    .update(`${key}.${ephId}.${ts}`)
    .digest('hex');
  try {
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastGuardianConflicts(): void {
  const nowMs = Date.now();
  const active = [...guardianSessions.values()].filter(
    (s) => s.consentAccepted && s.ws.readyState === WebSocket.OPEN,
  );

  const activePackets = active
    .filter((s) => s.latestPacket && nowMs - s.lastReceivedMs <= GUARDIAN_TTL_MS)
    .map((s) => s.latestPacket!);

  for (const session of active) {
    const alerts = session.latestPacket && nowMs - session.lastReceivedMs <= GUARDIAN_TTL_MS
      ? evaluateAllConflictsForEgo(session.latestPacket, activePackets, {
          nowMs,
          config: DEFAULT_GUARDIAN_CONFIG,
        })
      : [];

    sendJson(session.ws, {
      type: 'guardian:alerts',
      serverTimeMs: nowMs,
      ephemeralId: session.ephemeralId,
      connectedParticipants: active.length,
      otherActiveDevices: Math.max(0, active.length - 1),
      alerts, // Strictly privacy-sanitized: zero peer lat/lng or PII
    });
  }
}

// Consumer-safe aggregate availability only (NO technical internals, NO coordinates, NO IDs)
app.get('/api/guardian/status', (_req: Request, res: Response) => {
  const active = [...guardianSessions.values()].filter(
    (s) => s.consentAccepted && s.ws.readyState === WebSocket.OPEN,
  );
  res.json({
    available: true,
    activeConnectedCount: active.length,
  });
});

// Prompt ephemeral TTL cleanup & automatic short-lived ID rotation
setInterval(() => {
  const nowMs = Date.now();
  let changed = false;

  for (const session of guardianSessions.values()) {
    if (session.latestPacket && nowMs - session.lastReceivedMs > GUARDIAN_TTL_MS) {
      session.latestPacket = null;
      changed = true;
    }
    if (nowMs - session.idRotatedAtMs >= GUARDIAN_ROTATION_MS) {
      const nextId = generateEphemeralId();
      session.ephemeralId = nextId;
      session.idRotatedAtMs = nowMs;
      session.sessionToken = signSessionToken(session.internalKey, nextId);
      if (session.latestPacket) {
        session.latestPacket = { ...session.latestPacket, ephemeralId: nextId };
      }
      sendJson(session.ws, {
        type: 'guardian:id_rotated',
        ephemeralId: nextId,
        sessionToken: session.sessionToken,
        nextRotationInSec: Math.round(GUARDIAN_ROTATION_MS / 1000),
      });
      changed = true;
    }
  }

  if (changed) broadcastGuardianConflicts();
}, 3000);

function attachGuardianWebSocket(server: http.Server): void {
  const wss = new WebSocketServer({ server, path: '/ws/guardian', maxPayload: 32 * 1024 });

  wss.on('connection', (ws: WebSocket) => {
    const internalKey = crypto.randomBytes(12).toString('hex');
    let session: EphemeralSession | null = null;

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        sendJson(ws, {
          type: 'guardian:security_event',
          code: 'INVALID_PAYLOAD',
          severity: 'blocked',
          message: 'Malformed JSON payload rejected.',
        });
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'guardian:join') {
        if (msg.consentAccepted !== true) {
          sendJson(ws, {
            type: 'guardian:security_event',
            code: 'CONSENT_REQUIRED',
            severity: 'blocked',
            message: 'Explicit participation and temporary location-sharing consent is required.',
          });
          return;
        }
        const ephId = generateEphemeralId();
        const token = signSessionToken(internalKey, ephId);
        session = {
          internalKey,
          ephemeralId: ephId,
          idRotatedAtMs: Date.now(),
          sessionToken: token,
          consentAccepted: true,
          ws,
          latestPacket: null,
          lastReceivedMs: Date.now(),
          integrity: createSessionIntegrityState(),
          rejectedCount: 0,
        };
        guardianSessions.set(internalKey, session);
        sendJson(ws, {
          type: 'guardian:joined',
          ephemeralId: ephId,
          sessionToken: token,
          nextRotationInSec: Math.round(GUARDIAN_ROTATION_MS / 1000),
          ttlSeconds: Math.round(GUARDIAN_TTL_MS / 1000),
          connectedParticipants: guardianSessions.size,
        });
        broadcastGuardianConflicts();
        return;
      }

      if (type === 'guardian:leave') {
        if (session) {
          guardianSessions.delete(session.internalKey);
          session.latestPacket = null;
          session = null;
        }
        sendJson(ws, {
          type: 'guardian:purged',
          message: 'Session removed and temporary movement data deleted from server memory.',
        });
        broadcastGuardianConflicts();
        return;
      }

      if (type === 'guardian:rotate_id') {
        if (!session) return;
        const nextId = generateEphemeralId();
        session.ephemeralId = nextId;
        session.idRotatedAtMs = Date.now();
        session.sessionToken = signSessionToken(session.internalKey, nextId);
        if (session.latestPacket) {
          session.latestPacket = { ...session.latestPacket, ephemeralId: nextId };
        }
        sendJson(ws, {
          type: 'guardian:id_rotated',
          ephemeralId: nextId,
          sessionToken: session.sessionToken,
          nextRotationInSec: Math.round(GUARDIAN_ROTATION_MS / 1000),
        });
        broadcastGuardianConflicts();
        return;
      }

      if (type === 'guardian:telemetry') {
        if (!session || !session.consentAccepted) {
          sendJson(ws, {
            type: 'guardian:security_event',
            code: 'CONSENT_REQUIRED',
            severity: 'blocked',
            message: 'Join with explicit consent before sending movement data.',
          });
          return;
        }

        const token = typeof msg.sessionToken === 'string' ? msg.sessionToken : '';
        if (!verifySessionToken(token, session.internalKey)) {
          session.rejectedCount += 1;
          sendJson(ws, {
            type: 'guardian:security_event',
            code: 'INVALID_PAYLOAD',
            severity: 'blocked',
            message: 'Invalid or stale session signature rejected.',
          });
          return;
        }

        const rawPacket = msg.packet as GuardianTelemetryPacket | undefined;
        if (!rawPacket || typeof rawPacket !== 'object') {
          session.rejectedCount += 1;
          sendJson(ws, {
            type: 'guardian:security_event',
            code: 'INVALID_PAYLOAD',
            severity: 'blocked',
            message: 'Missing telemetry packet.',
          });
          return;
        }

        // Enforce server-assigned short-lived rotating ID (never trust client-supplied peer ID)
        const normalizedPacket: GuardianTelemetryPacket = {
          ephemeralId: session.ephemeralId,
          seq: Number(rawPacket.seq),
          nonce: String(rawPacket.nonce || ''),
          clientTimestampMs: Number(rawPacket.clientTimestampMs),
          lat: Number(rawPacket.lat),
          lng: Number(rawPacket.lng),
          accuracyM: Number(rawPacket.accuracyM),
          speedMps: Number(rawPacket.speedMps),
          headingDeg: Number(rawPacket.headingDeg),
          hasActiveRoute: Boolean(rawPacket.hasActiveRoute),
          routePolyline: Array.isArray(rawPacket.routePolyline)
            ? rawPacket.routePolyline
                .slice(0, 180)
                .filter(
                  (pt): pt is [number, number] =>
                    Array.isArray(pt) &&
                    pt.length === 2 &&
                    Number.isFinite(Number(pt[0])) &&
                    Number.isFinite(Number(pt[1])),
                )
                .map(([lat, lng]) => [Number(lat), Number(lng)] as [number, number])
            : undefined,
          upcomingManoeuvres: Array.isArray(rawPacket.upcomingManoeuvres)
            ? rawPacket.upcomingManoeuvres.slice(0, 40)
            : undefined,
          isSimulated: false, // Server relay accepts real client telemetry packets only
        };

        const check = validateTelemetryIntegrity(normalizedPacket, session.integrity, Date.now());
        if (!check.ok) {
          session.rejectedCount += 1;
          sendJson(ws, {
            type: 'guardian:security_event',
            code: check.code || 'INVALID_PAYLOAD',
            severity: 'blocked',
            message: check.reason || 'Telemetry rejected by integrity validator.',
          });
          return;
        }

        session.latestPacket = normalizedPacket;
        session.lastReceivedMs = Date.now();
        broadcastGuardianConflicts();
      }
    });

    ws.on('close', () => {
      if (session) {
        guardianSessions.delete(session.internalKey);
        session.latestPacket = null;
        session = null;
        broadcastGuardianConflicts();
      }
    });
  });
}

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  attachGuardianWebSocket(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RoadShield AI server + Guardian relay running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RoadShield AI server:', err);
  process.exit(1);
});
