import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { CorridorMapView } from './CorridorMapView';
import { SpatialIntelligenceView } from './SpatialIntelligenceView';
import { RiskScreenerView } from './RiskScreenerView';
import { EvidenceConfidenceView } from './EvidenceConfidenceView';
import { FieldVerificationView } from './FieldVerificationView';
import { RecommendationsView } from './RecommendationsView';
import { DraftBoqView } from './DraftBoqView';
import { BudgetPrioritisationView } from './BudgetPrioritisationView';
import { ReportView } from './ReportView';
import {
  DEFAULT_GUARDIAN_CONFIG,
  buildGuardianScenarioPresets,
  createSessionIntegrityState,
  evaluateAllConflictsForEgo,
  validateTelemetryIntegrity,
} from '../engine/guardianConflictEngine';
import type { GuardianSecurityEvent, GuardianTelemetryPacket } from '../types/guardian';
import {
  BudgetPackage,
  ConfidenceResult,
  DraftBoqLine,
  InspectionRecord,
  MapPreferences,
  ModuleId,
  PrioritisationMode,
  RoadSegment,
  ScreeningConfig,
  ScreeningResult,
  ScreeningSnapshot,
  SegmentRecommendation,
} from '../types/roadshield';

interface ApiServiceItem {
  id: string;
  name: string;
  provider: string;
  purpose: string;
  configured: boolean;
  status: string;
  requiresKey: boolean;
  envVars: string[];
  setupUrl: string;
  instructions: string;
  restrictions: string;
  lastSuccessAtMs: number | null;
}

interface ProbeResult {
  serviceId: string;
  ok: boolean;
  latencyMs: number;
  checkedAtMs: number;
  message: string;
  error: string | null;
}

interface DiagnosticsData {
  uptimeSec: number;
  serverTimeMs: number;
  guardian: {
    activeConnectedCount: number;
    activeWithRouteCount: number;
    totalRejectedPackets: number;
    ttlSeconds: number;
    rotationSeconds: number;
  };
  aiConfigured: boolean;
  riskApiConfigured: boolean;
}

type AdminTab =
  | 'services'
  | 'diagnostics'
  | 'simulator'
  | 'eng_map'
  | 'eng_spatial'
  | 'eng_screener'
  | 'eng_confidence'
  | 'eng_verification'
  | 'eng_recommendations'
  | 'eng_boq'
  | 'eng_budget'
  | 'eng_report'
  | 'eng_data';

interface AdminConsoleViewProps {
  onExitAdmin: () => void;
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  inspections: InspectionRecord[];
  recommendations: SegmentRecommendation[];
  boqLines: DraftBoqLine[];
  budgetPackages: BudgetPackage[];
  screeningHistory: ScreeningSnapshot[];
  config: ScreeningConfig;
  budgetInr: number;
  prioritisationMode: PrioritisationMode;
  deferLowConfidence: boolean;
  selectedSegmentId: string;
  mapPreferences: MapPreferences;
  onSelectSegment: (id: string) => void;
  onUpdateConfig: (next: ScreeningConfig, log?: string) => void;
  onSaveSnapshot: (reason: string) => void;
  onResetConfig: () => void;
  onUpdateMapPreferences: (patch: Partial<MapPreferences>) => void;
  onAddInspection: (rec: Omit<InspectionRecord, 'id' | 'isDemoRecord'>) => string;
  onDeleteInspection: (id: string) => void;
  onUpdateApproval: (recId: string, status: SegmentRecommendation['approvalStatus'], note: string) => void;
  onUpdateBoq: (lineId: string, patch: { quantity?: number; unitRateInr?: number; quantityBasis?: 'Assumed' | 'Measured' }) => void;
  onResetBoq: () => void;
  onChangeBudgetSettings: (budgetInr: number, mode?: PrioritisationMode, deferLow?: boolean) => void;
  onLogBudgetSnapshot: () => void;
  onExportJson: () => void;
  onImportJson: (raw: string) => { ok: boolean; message: string };
  onResetAll: () => void;
}

function makeNonce(prefix = 'adm'): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
}

export const AdminConsoleView: React.FC<AdminConsoleViewProps> = ({
  onExitAdmin,
  adminToken,
  onSetAdminToken,
  segments,
  screenings,
  confidences,
  inspections,
  recommendations,
  boqLines,
  budgetPackages,
  screeningHistory,
  config,
  budgetInr,
  prioritisationMode,
  deferLowConfidence,
  selectedSegmentId,
  mapPreferences,
  onSelectSegment,
  onUpdateConfig,
  onSaveSnapshot,
  onResetConfig,
  onUpdateMapPreferences,
  onAddInspection,
  onDeleteInspection,
  onUpdateApproval,
  onUpdateBoq,
  onResetBoq,
  onChangeBudgetSettings,
  onLogBudgetSnapshot,
  onExportJson,
  onImportJson,
  onResetAll,
}) => {
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    needsSetup: boolean;
    source: string;
  }>({ loaded: false, needsSetup: false, source: 'unconfigured' });
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('services');
  const [services, setServices] = useState<ApiServiceItem[]>([]);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsData | null>(null);
  const [probeResults, setProbeResults] = useState<Record<string, ProbeResult>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Simulator & Security Attack Harness state (isolated strictly inside Admin Console)
  const scenarioPresets = useMemo(() => buildGuardianScenarioPresets(Date.now()), []);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(scenarioPresets[0].id);
  const [peerRouteUpgraded, setPeerRouteUpgraded] = useState(false);
  const [simIntegrityState] = useState(() => createSessionIntegrityState());
  const [simSecurityLog, setSimSecurityLog] = useState<GuardianSecurityEvent[]>([]);

  const checkAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/admin/auth/status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      });
      if (!resp.ok) throw new Error('status failed');
      const d = (await resp.json()) as {
        needsSetup?: boolean;
        source?: string;
        authenticated?: boolean;
      };
      setAuthStatus({
        loaded: true,
        needsSetup: Boolean(d.needsSetup),
        source: d.source || 'unconfigured',
      });
      if (adminToken && !d.authenticated) onSetAdminToken(null);
    } catch {
      setAuthStatus({ loaded: true, needsSetup: false, source: 'unconfigured' });
    }
  }, [adminToken, onSetAdminToken]);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  const loadProtectedData = useCallback(async () => {
    if (!adminToken) return;
    setAdminError(null);
    try {
      const [sRes, dRes] = await Promise.all([
        fetch('/api/services/status', { headers: { Authorization: `Bearer ${adminToken}` } }),
        fetch('/api/admin/diagnostics', { headers: { Authorization: `Bearer ${adminToken}` } }),
      ]);
      if (sRes.status === 401 || dRes.status === 401) {
        onSetAdminToken(null);
        setAuthError('Your administrator session expired. Please sign in again.');
        return;
      }
      if (sRes.ok) {
        const sData = (await sRes.json()) as { services?: ApiServiceItem[] };
        setServices(sData.services ?? []);
      }
      if (dRes.ok) {
        setDiagnostics((await dRes.json()) as DiagnosticsData);
      }
    } catch {
      setAdminError('Could not load protected diagnostics.');
    }
  }, [adminToken, onSetAdminToken]);

  useEffect(() => {
    if (adminToken) void loadProtectedData();
  }, [adminToken, loadProtectedData]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    setAuthBusy(true);
    setAuthError(null);
    const endpoint = authStatus.needsSetup ? '/api/admin/auth/bootstrap' : '/api/admin/auth/login';
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await resp.json()) as { token?: string; message?: string };
      if (!resp.ok || !data.token) {
        setAuthError(data.message || 'Authentication failed.');
        return;
      }
      setPassword('');
      onSetAdminToken(data.token);
    } catch {
      setAuthError('Could not reach authentication endpoint.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (adminToken) {
      await fetch('/api/admin/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    onSetAdminToken(null);
    setServices([]);
    setDiagnostics(null);
  };

  const testService = async (serviceId: string) => {
    if (!adminToken) return;
    setTestingId(serviceId);
    try {
      const resp = await fetch('/api/services/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ serviceId }),
      });
      if (resp.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const result = (await resp.json()) as ProbeResult;
      setProbeResults((prev) => ({ ...prev, [serviceId]: result }));
      void loadProtectedData();
    } catch {
      setProbeResults((prev) => ({
        ...prev,
        [serviceId]: {
          serviceId,
          ok: false,
          latencyMs: 0,
          checkedAtMs: Date.now(),
          message: 'Network error testing service.',
          error: 'NETWORK_ERROR',
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const runSecurityAttackTest = (kind: 'replay' | 'teleport' | 'speed_spoof') => {
    const now = Date.now();
    if (simIntegrityState.lastSeq === 0) {
      validateTelemetryIntegrity(
        {
          ephemeralId: 'GN-TEST',
          seq: 1,
          nonce: 'seed-nonce-01',
          clientTimestampMs: now - 1000,
          lat: 0,
          lng: 0,
          accuracyM: 6,
          speedMps: 10,
          headingDeg: 0,
          hasActiveRoute: false,
          isSimulated: true,
        },
        simIntegrityState,
        now,
      );
    }
    const packet: GuardianTelemetryPacket =
      kind === 'replay'
        ? {
            ephemeralId: 'GN-TEST',
            seq: 2,
            nonce: 'seed-nonce-01',
            clientTimestampMs: now,
            lat: 0.0001,
            lng: 0,
            accuracyM: 6,
            speedMps: 10,
            headingDeg: 0,
            hasActiveRoute: false,
            isSimulated: true,
          }
        : kind === 'teleport'
        ? {
            ephemeralId: 'GN-TEST',
            seq: simIntegrityState.lastSeq + 1,
            nonce: makeNonce('tp'),
            clientTimestampMs: now,
            lat: 0.03,
            lng: 0.01,
            accuracyM: 6,
            speedMps: 12,
            headingDeg: 0,
            hasActiveRoute: false,
            isSimulated: true,
          }
        : {
            ephemeralId: 'GN-TEST',
            seq: simIntegrityState.lastSeq + 1,
            nonce: makeNonce('sp'),
            clientTimestampMs: now,
            lat: 0.0001,
            lng: 0,
            accuracyM: 6,
            speedMps: 78,
            headingDeg: 0,
            hasActiveRoute: false,
            isSimulated: true,
          };
    const res = validateTelemetryIntegrity(packet, simIntegrityState, now);
    setSimSecurityLog((prev) =>
      [
        {
          id: `adm-sec-${now}-${Math.random()}`,
          timestampMs: now,
          code: (res.code ?? 'INVALID_PAYLOAD') as GuardianSecurityEvent['code'],
          severity: (res.ok ? 'warn' : 'blocked') as GuardianSecurityEvent['severity'],
          message: res.ok ? 'Packet accepted.' : `[BLOCKED] ${res.reason}`,
        },
        ...prev,
      ].slice(0, 8),
    );
  };

  const handleEngNavigate = (mod: ModuleId, segId?: string) => {
    if (segId) onSelectSegment(segId);
    const map: Partial<Record<ModuleId, AdminTab>> = {
      map: 'eng_map',
      spatial: 'eng_spatial',
      screener: 'eng_screener',
      confidence: 'eng_confidence',
      verification: 'eng_verification',
      recommendations: 'eng_recommendations',
      boq: 'eng_boq',
      budget: 'eng_budget',
      report: 'eng_report',
    };
    const target = map[mod];
    if (target) setActiveTab(target);
  };

  // ---- Unauthenticated Gate ----
  if (!adminToken) {
    return (
      <div className="max-w-md mx-auto py-10 space-y-5">
        <div className="bg-[#1B1D1F] border border-[#313438] rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-md bg-[#F5D500]/15 border border-[#F5D500]/35 text-[#F5D500]">
              <Lock className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
                Developer &amp; Engineering Console
              </h2>
              <p className="text-xs text-[#969B9A]">
                Protected environment · Backend authentication required
              </p>
            </div>
          </div>

          <p className="text-xs text-[#969B9A] leading-relaxed">
            {authStatus.needsSetup
              ? 'First-time setup: create an administrator passcode (minimum 8 characters) to lock this console. Passcodes are hashed server-side with scrypt. Setting ADMIN_PASSCODE in server environment secrets always overrides local setup.'
              : 'Enter the authorised administrator passcode to access API configuration, diagnostics, simulated test benches, and the TN Pilot engineering evaluation suite.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={authStatus.needsSetup ? 'Create admin passcode (min 8 chars)' : 'Enter admin passcode'}
              className="w-full h-10 px-3 bg-[#101112] border border-[#34383C] rounded-md text-[#F4F4F0]"
              autoComplete={authStatus.needsSetup ? 'new-password' : 'current-password'}
            />
            {authError && <div className="text-[#E05252]">{authError}</div>}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={authBusy || !authStatus.loaded}
                className="flex-1 h-10 rounded-md bg-[#F5D500] hover:bg-[#D9B900] text-[#101112] font-semibold disabled:opacity-50"
              >
                {authBusy
                  ? 'Verifying…'
                  : authStatus.needsSetup
                  ? 'Create Admin Passcode'
                  : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={onExitAdmin}
                className="h-10 px-4 rounded-md bg-[#222426] border border-[#383C40] text-[#F4F4F0]"
              >
                Back to App
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const activeScenario = scenarioPresets.find((s) => s.id === selectedScenarioId) ?? scenarioPresets[0];
  const scenarioPeers = activeScenario.peers.map((p) => {
    if (
      peerRouteUpgraded &&
      activeScenario.upgradePeerRoute &&
      p.ephemeralId === activeScenario.upgradePeerRoute.peerEphemeralId
    ) {
      return {
        ...p.packet,
        hasActiveRoute: true,
        routePolyline: activeScenario.upgradePeerRoute.routePolyline,
        upcomingManoeuvres: activeScenario.upgradePeerRoute.upcomingManoeuvres,
      };
    }
    return p.packet;
  });
  const scenarioAlerts = evaluateAllConflictsForEgo(activeScenario.ego.packet, scenarioPeers, {
    nowMs: activeScenario.ego.packet.clientTimestampMs,
    latencyMs: activeScenario.simulatedLatencyMs ?? 120,
    config: DEFAULT_GUARDIAN_CONFIG,
    intersectionLabel: activeScenario.intersectionLabel,
    knownIntersectionCoord: activeScenario.intersectionCoord,
  });

  const tabs: Array<{ id: AdminTab; label: string; group: string }> = [
    { id: 'services', label: 'API Configuration', group: 'Admin' },
    { id: 'diagnostics', label: 'Diagnostics', group: 'Admin' },
    { id: 'simulator', label: 'Test Bench (Sim)', group: 'Admin' },
    { id: 'eng_map', label: '3D Corridor', group: 'Engineering Demo' },
    { id: 'eng_spatial', label: 'Spatial', group: 'Engineering Demo' },
    { id: 'eng_screener', label: 'Risk Screener', group: 'Engineering Demo' },
    { id: 'eng_confidence', label: 'Confidence', group: 'Engineering Demo' },
    { id: 'eng_verification', label: 'Verification', group: 'Engineering Demo' },
    { id: 'eng_recommendations', label: 'Interventions', group: 'Engineering Demo' },
    { id: 'eng_boq', label: 'Draft BOQ', group: 'Engineering Demo' },
    { id: 'eng_budget', label: 'Budget', group: 'Engineering Demo' },
    { id: 'eng_report', label: 'Reports', group: 'Engineering Demo' },
    { id: 'eng_data', label: 'Data & Config', group: 'Engineering Demo' },
  ];

  return (
    <div className="space-y-5">
      <section className="bg-[#1B1D1F] border border-[#F5D500]/35 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[#F5D500]" />
          <div>
            <div className="font-display text-sm font-semibold text-[#F4F4F0]">
              Developer / Admin &amp; Engineering Evaluation Console
            </div>
            <div className="text-[11px] text-[#969B9A]">
              Authenticated session (token held in memory only). Isolated from the consumer driver app.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onExitAdmin}
            className="h-8 px-3 rounded bg-[#222426] border border-[#383C40] text-[#F4F4F0]"
          >
            Return to Driver App
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="h-8 px-3 rounded bg-[#E05252]/15 border border-[#E05252]/45 text-[#E05252] inline-flex items-center gap-1.5"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </section>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`h-8 px-3 rounded-md border font-medium whitespace-nowrap ${
              activeTab === t.id
                ? 'bg-[#F5D500] text-[#101112] border-[#F5D500]'
                : 'bg-[#222426] border-[#313438] text-[#969B9A] hover:text-[#F4F4F0]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {adminError && <div className="text-xs text-[#E05252]">{adminError}</div>}

      {activeTab === 'services' && (
        <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-[#F4F4F0]">
              API Configuration Centre (Server-Side Env Only)
            </h3>
            <button
              type="button"
              onClick={() => void loadProtectedData()}
              className="h-8 px-3 rounded bg-[#1B1D1F] border border-[#383C40] text-[#F4F4F0] inline-flex items-center gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          </div>
          <div className="space-y-3">
            {services.map((svc) => {
              const probe = probeResults[svc.id];
              return (
                <div key={svc.id} className="bg-[#1B1D1F] border border-[#313438] rounded p-4 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-[#F4F4F0]">{svc.name}</strong>
                        <span className="font-mono text-[10px] text-[#F5D500]">{svc.status.toUpperCase()}</span>
                      </div>
                      <div className="text-[11px] text-[#969B9A]">{svc.provider} — {svc.purpose}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void testService(svc.id)}
                      disabled={testingId === svc.id}
                      className="h-8 px-3 rounded bg-[#222426] border border-[#F5D500]/40 text-[#F5D500] inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${testingId === svc.id ? 'animate-spin' : ''}`} />
                      <span>Test Connection</span>
                    </button>
                  </div>
                  <div className="text-[11px] text-[#969B9A] flex flex-wrap gap-x-4 gap-y-1">
                    <span>Env: <code className="text-[#D4D6D4]">{svc.envVars.length ? svc.envVars.join(', ') : 'None'}</code></span>
                    <a href={svc.setupUrl} target="_blank" rel="noreferrer" className="text-[#F5D500] hover:underline inline-flex items-center gap-1">
                      Docs <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  {probe && (
                    <div className={`flex items-center gap-2 rounded px-3 py-1.5 text-[11px] border ${probe.ok ? 'bg-[#40B37E]/10 border-[#40B37E]/40 text-[#40B37E]' : 'bg-[#E05252]/10 border-[#E05252]/40 text-[#E05252]'}`}>
                      {probe.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                      <span>{probe.message} ({probe.latencyMs} ms)</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeTab === 'diagnostics' && (
        <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-4 text-xs">
          <h3 className="font-display text-base font-semibold text-[#F4F4F0]">Backend Diagnostics</h3>
          {diagnostics ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono">
              <div className="bg-[#1B1D1F] border border-[#313438] rounded p-3">
                <div className="text-[#969B9A]">Server Uptime</div>
                <div className="text-lg text-[#F4F4F0]">{diagnostics.uptimeSec}s</div>
              </div>
              <div className="bg-[#1B1D1F] border border-[#313438] rounded p-3">
                <div className="text-[#969B9A]">Guardian Connected</div>
                <div className="text-lg text-[#F5D500]">{diagnostics.guardian.activeConnectedCount}</div>
              </div>
              <div className="bg-[#1B1D1F] border border-[#313438] rounded p-3">
                <div className="text-[#969B9A]">Rejected Packets</div>
                <div className="text-lg text-[#E05252]">{diagnostics.guardian.totalRejectedPackets}</div>
              </div>
              <div className="bg-[#1B1D1F] border border-[#313438] rounded p-3">
                <div className="text-[#969B9A]">Risk API / AI</div>
                <div className="text-sm text-[#F4F4F0] mt-1">
                  {diagnostics.riskApiConfigured ? 'Risk ON' : 'Risk OFF'} · {diagnostics.aiConfigured ? 'AI ON' : 'AI OFF'}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-[#969B9A]">Loading diagnostics…</div>
          )}
        </section>
      )}

      {activeTab === 'simulator' && (
        <div className="space-y-4 text-xs">
          <div className="bg-[#E6A23C]/10 border border-[#E6A23C]/40 rounded p-3 text-[#E6A23C]">
            <strong>SIMULATED TEST BENCH (ADMIN ONLY):</strong> Deterministic test fixtures never exposed to ordinary drivers.
          </div>
          <div className="flex flex-wrap gap-2">
            {scenarioPresets.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => {
                  setSelectedScenarioId(sc.id);
                  setPeerRouteUpgraded(false);
                }}
                className={`px-3 py-2 rounded border ${selectedScenarioId === sc.id ? 'bg-[#F5D500] text-[#101112] border-[#F5D500] font-semibold' : 'bg-[#222426] border-[#313438] text-[#D4D6D4]'}`}
              >
                {sc.title}
              </button>
            ))}
          </div>
          {activeScenario.upgradePeerRoute && (
            <button
              type="button"
              onClick={() => setPeerRouteUpgraded((v) => !v)}
              className="h-8 px-3 rounded bg-[#F5D500] text-[#101112] font-semibold"
            >
              {peerRouteUpgraded ? 'Detach Route (Revert to Mode B)' : activeScenario.upgradePeerRoute.label}
            </button>
          )}
          <div className="space-y-2">
            {scenarioAlerts.map((al) => (
              <div key={al.alertId} className="bg-[#222426] border border-[#313438] rounded p-3 space-y-1">
                <div className="font-mono text-[#F5D500]">{al.level} · {al.mode} · {al.peerEphemeralId}</div>
                <div className="font-semibold text-[#F4F4F0]">{al.headline}</div>
                <div className="text-[#969B9A]">{al.explanation}</div>
              </div>
            ))}
          </div>
          <div className="bg-[#222426] border border-[#313438] rounded p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-[#F4F4F0]">
              <ShieldAlert className="h-4 w-4 text-[#F5D500]" />
              <span>Anti-Spoof &amp; Replay Test Harness</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => runSecurityAttackTest('replay')} className="h-8 px-3 rounded bg-[#1B1D1F] border border-[#383C40] text-[#F4F4F0]">Test Replay</button>
              <button type="button" onClick={() => runSecurityAttackTest('teleport')} className="h-8 px-3 rounded bg-[#1B1D1F] border border-[#383C40] text-[#F4F4F0]">Test Teleport</button>
              <button type="button" onClick={() => runSecurityAttackTest('speed_spoof')} className="h-8 px-3 rounded bg-[#1B1D1F] border border-[#383C40] text-[#F4F4F0]">Test Speed Spoof</button>
            </div>
            {simSecurityLog.length > 0 && (
              <div className="font-mono text-[10px] space-y-1 text-[#E05252] bg-[#16181A] p-2.5 rounded">
                {simSecurityLog.map((e) => <div key={e.id}>{e.code}: {e.message}</div>)}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'eng_map' && (
        <CorridorMapView
          appMode="demo"
          onChangeAppMode={() => {}}
          segments={segments}
          screenings={screenings}
          confidences={confidences}
          inspections={inspections}
          recommendations={recommendations}
          selectedSegmentId={selectedSegmentId}
          mapPreferences={mapPreferences}
          onUpdateMapPreferences={onUpdateMapPreferences}
          onSelectSegment={onSelectSegment}
          onNavigate={handleEngNavigate}
        />
      )}
      {activeTab === 'eng_spatial' && (
        <SpatialIntelligenceView
          segments={segments}
          screenings={screenings}
          confidences={confidences}
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={onSelectSegment}
          onNavigate={handleEngNavigate}
        />
      )}
      {activeTab === 'eng_screener' && (
        <RiskScreenerView
          segments={segments}
          screenings={screenings}
          confidences={confidences}
          screeningHistory={screeningHistory}
          config={config}
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={onSelectSegment}
          onUpdateConfig={onUpdateConfig}
          onSaveSnapshot={onSaveSnapshot}
          onResetConfig={onResetConfig}
          onNavigate={handleEngNavigate}
        />
      )}
      {activeTab === 'eng_confidence' && (
        <EvidenceConfidenceView
          segments={segments}
          screenings={screenings}
          confidences={confidences}
          config={config}
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={onSelectSegment}
          onUpdateConfig={onUpdateConfig}
          onNavigate={handleEngNavigate}
        />
      )}
      {activeTab === 'eng_verification' && (
        <FieldVerificationView
          segments={segments}
          confidences={confidences}
          inspections={inspections}
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={onSelectSegment}
          onAddInspection={onAddInspection}
          onDeleteInspection={onDeleteInspection}
        />
      )}
      {activeTab === 'eng_recommendations' && (
        <RecommendationsView
          segments={segments}
          confidences={confidences}
          recommendations={recommendations}
          selectedSegmentId={selectedSegmentId}
          onSelectSegment={onSelectSegment}
          onUpdateApproval={onUpdateApproval}
          onNavigate={handleEngNavigate}
        />
      )}
      {activeTab === 'eng_boq' && (
        <DraftBoqView
          segments={segments}
          boqLines={boqLines}
          selectedSegmentId={selectedSegmentId}
          onUpdateBoq={onUpdateBoq}
          onResetBoq={onResetBoq}
        />
      )}
      {activeTab === 'eng_budget' && (
        <BudgetPrioritisationView
          budgetInr={budgetInr}
          mode={prioritisationMode}
          deferLowConfidence={deferLowConfidence}
          packages={budgetPackages}
          onChangeBudgetSettings={onChangeBudgetSettings}
          onLogSnapshot={onLogBudgetSnapshot}
          onNavigate={handleEngNavigate}
        />
      )}
      {activeTab === 'eng_report' && (
        <ReportView
          segments={segments}
          screenings={screenings}
          confidences={confidences}
          inspections={inspections}
          recommendations={recommendations}
          boqLines={boqLines}
          budgetPackages={budgetPackages}
          config={config}
          budgetInr={budgetInr}
          selectedSegmentId={selectedSegmentId}
        />
      )}
      {activeTab === 'eng_data' && (
        <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-4 text-xs">
          <h3 className="font-display text-base font-semibold text-[#F4F4F0]">
            Engineering Dataset Backup &amp; Reset (Admin Only)
          </h3>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={onExportJson} className="h-9 px-4 rounded bg-[#F5D500] text-[#101112] font-semibold inline-flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5" /> Export JSON Backup
            </button>
            <label className="h-9 px-4 rounded bg-[#1B1D1F] border border-[#383C40] text-[#F4F4F0] inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="h-3.5 w-3.5" /> Import JSON Backup
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const r = new FileReader();
                  r.onload = () => {
                    const res = onImportJson(String(r.result || ''));
                    setImportMsg({ ok: res.ok, text: res.message });
                  };
                  r.readAsText(file);
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Reset the TN Pilot evaluation dataset to defaults?')) onResetAll();
              }}
              className="h-9 px-4 rounded bg-[#1B1D1F] border border-[#E05252]/40 text-[#E05252] inline-flex items-center gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Evaluation Dataset
            </button>
          </div>
          {importMsg && <div className={importMsg.ok ? 'text-[#40B37E]' : 'text-[#E05252]'}>{importMsg.text}</div>}
        </section>
      )}
    </div>
  );
};
