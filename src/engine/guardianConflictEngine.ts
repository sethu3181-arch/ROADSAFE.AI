import {
  ConflictType,
  GuardianAlertLevel,
  GuardianAlertPacket,
  GuardianDetectionMode,
  GuardianEngineConfig,
  GuardianScenarioPreset,
  GuardianTelemetryPacket,
  PlannedManoeuvre,
  RoadRiskSeparationContext,
} from '../types/guardian';
import { RoadSegment, ScreeningResult, ConfidenceResult } from '../types/roadshield';

export const DEFAULT_GUARDIAN_CONFIG: GuardianEngineConfig = {
  intersectionRadiusM: 42,
  conflictHorizonSec: 22,
  minMovingSpeedMps: 1.4, // ~5 km/h — prevents route-only alerts for parked/stopped vehicles
  maxReliableAccuracyM: 45,
  staleAfterMs: 10000,
  purgeAfterMs: 15000,
  urgentEtaSec: 4.5,
  conflictEtaSec: 12.0,
};

const ALERT_RANK: Record<GuardianAlertLevel, number> = {
  INFORMATION: 1,
  CAUTION: 2,
  'CONFLICT ALERT': 3,
  'URGENT CONFLICT ALERT': 4,
};

export function compareAlertLevel(a: GuardianAlertLevel, b: GuardianAlertLevel): number {
  return ALERT_RANK[a] - ALERT_RANK[b];
}

export function distanceMetres(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

export function bearingDegrees(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLng = toRad(b[1] - a[1]);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function angularDiffDeg(a: number, b: number): number {
  const raw = Math.abs(((a - b + 540) % 360) - 180);
  return raw;
}

export function bucketDistanceM(distM: number): string {
  if (distM < 30) return '< 30 m';
  if (distM < 75) return '30–75 m';
  if (distM < 150) return '75–150 m';
  if (distM < 300) return '150–300 m';
  return '300–500 m';
}

export function computeRelativeDirection(
  egoPos: [number, number],
  egoHeadingDeg: number,
  peerPos: [number, number],
): string {
  const absBearing = bearingDegrees(egoPos, peerPos);
  const rel = ((absBearing - egoHeadingDeg) + 360) % 360;
  if (rel <= 25 || rel >= 335) return 'Ahead';
  if (rel > 25 && rel <= 75) return 'Ahead-Right';
  if (rel > 75 && rel <= 125) return 'Right Side Approach';
  if (rel > 125 && rel < 235) return 'Behind';
  if (rel >= 235 && rel < 285) return 'Left Side Approach';
  return 'Ahead-Left';
}

function projectPointToSegmentMetres(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): { distM: number; closest: [number, number]; t: number } {
  const cosLat = Math.cos(((a[0] + b[0]) * 0.5 * Math.PI) / 180);
  const mPerDegLat = 111132;
  const mPerDegLng = 111320 * cosLat;
  const ax = 0;
  const ay = 0;
  const bx = (b[1] - a[1]) * mPerDegLng;
  const by = (b[0] - a[0]) * mPerDegLat;
  const px = (p[1] - a[1]) * mPerDegLng;
  const py = (p[0] - a[0]) * mPerDegLat;
  const lenSq = bx * bx + by * by;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const cx = ax + t * bx;
  const cy = ay + t * by;
  const distM = Math.hypot(px - cx, py - cy);
  const closest: [number, number] = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { distM, closest, t };
}

function findNearestOnPolyline(
  point: [number, number],
  poly: [number, number][],
): { distM: number; segIndex: number; closest: [number, number]; distAlongM: number } {
  let bestDist = Infinity;
  let bestSeg = 0;
  let bestClosest: [number, number] = poly[0];
  let bestAlong = 0;
  let cumulative = 0;

  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const segLen = distanceMetres(a, b);
    const proj = projectPointToSegmentMetres(point, a, b);
    if (proj.distM < bestDist) {
      bestDist = proj.distM;
      bestSeg = i;
      bestClosest = proj.closest;
      bestAlong = cumulative + proj.t * segLen;
    }
    cumulative += segLen;
  }

  return { distM: bestDist, segIndex: bestSeg, closest: bestClosest, distAlongM: bestAlong };
}

function segmentsIntersect(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number],
): [number, number] | null {
  const x1 = a1[1], y1 = a1[0];
  const x2 = a2[1], y2 = a2[0];
  const x3 = b1[1], y3 = b1[0];
  const x4 = b2[1], y4 = b2[0];
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return [y1 + t * (y2 - y1), x1 + t * (x2 - x1)];
  }
  return null;
}

/**
 * Find a shared intersection / conflict point between two planned route polylines,
 * checking both true segment crossings and close convergence nodes ahead of the vehicles.
 */
function findSharedRouteConflictPoint(
  egoPoly: [number, number][],
  peerPoly: [number, number][],
  radiusM: number,
): { coord: [number, number]; egoAlongM: number; peerAlongM: number; kind: 'crossing' | 'merge' } | null {
  let egoAccum = 0;
  for (let i = 0; i < egoPoly.length - 1; i++) {
    const a1 = egoPoly[i];
    const a2 = egoPoly[i + 1];
    const aLen = distanceMetres(a1, a2);
    let peerAccum = 0;
    for (let j = 0; j < peerPoly.length - 1; j++) {
      const b1 = peerPoly[j];
      const b2 = peerPoly[j + 1];
      const bLen = distanceMetres(b1, b2);
      const hit = segmentsIntersect(a1, a2, b1, b2);
      if (hit) {
        return {
          coord: hit,
          egoAlongM: egoAccum + distanceMetres(a1, hit),
          peerAlongM: peerAccum + distanceMetres(b1, hit),
          kind: 'crossing',
        };
      }
      peerAccum += bLen;
    }
    egoAccum += aLen;
  }

  // Fallback: check close convergence nodes (e.g. side-road merge or shared junction node)
  let best: { coord: [number, number]; egoAlongM: number; peerAlongM: number; distM: number } | null = null;
  egoAccum = 0;
  for (let i = 0; i < egoPoly.length; i++) {
    if (i > 0) egoAccum += distanceMetres(egoPoly[i - 1], egoPoly[i]);
    const peerNearest = findNearestOnPolyline(egoPoly[i], peerPoly);
    if (peerNearest.distM <= radiusM) {
      if (!best || peerNearest.distM < best.distM) {
        best = {
          coord: egoPoly[i],
          egoAlongM: egoAccum,
          peerAlongM: peerNearest.distAlongM,
          distM: peerNearest.distM,
        };
      }
    }
  }
  if (best) {
    return {
      coord: best.coord,
      egoAlongM: best.egoAlongM,
      peerAlongM: best.peerAlongM,
      kind: 'merge',
    };
  }
  return null;
}

/**
 * Predict an approximate intersection point of two straight rays ahead of ego & peer
 * (used strictly in Mode B to detect approaching a shared junction — NEVER to guess a turn!).
 */
function findRayConvergencePoint(
  egoPos: [number, number],
  egoHeadingDeg: number,
  peerPos: [number, number],
  peerHeadingDeg: number,
  maxDistM = 280,
): { coord: [number, number]; egoDistM: number; peerDistM: number } | null {
  const cosLat = Math.cos(((egoPos[0] + peerPos[0]) * 0.5 * Math.PI) / 180);
  const mLat = 111132;
  const mLng = 111320 * cosLat;

  const px = (peerPos[1] - egoPos[1]) * mLng;
  const py = (peerPos[0] - egoPos[0]) * mLat;

  const eRad = (egoHeadingDeg * Math.PI) / 180;
  const pRad = (peerHeadingDeg * Math.PI) / 180;
  const d1x = Math.sin(eRad);
  const d1y = Math.cos(eRad);
  const d2x = Math.sin(pRad);
  const d2y = Math.cos(pRad);

  const det = d1x * -d2y + d1y * d2x;
  if (Math.abs(det) < 0.22) return null; // Nearly parallel / oncoming without convergence point

  const t1 = (px * -d2y + py * d2x) / det;
  const t2 = (d1x * py - d1y * px) / det;

  if (t1 > 3 && t1 <= maxDistM && t2 > 3 && t2 <= maxDistM) {
    const coord: [number, number] = [
      egoPos[0] + (t1 * d1y) / mLat,
      egoPos[1] + (t1 * d1x) / mLng,
    ];
    return { coord, egoDistM: t1, peerDistM: t2 };
  }
  return null;
}

function classifyConflictCopy(
  peerManoeuvre: PlannedManoeuvre,
  approachAngleDiffDeg: number,
  kind: 'crossing' | 'merge',
): { conflictType: ConflictType; headline: string; explanation: string; action: string } {
  const isOpposite = approachAngleDiffDeg >= 135;

  if (peerManoeuvre === 'right_turn' && (isOpposite || kind === 'crossing')) {
    return {
      conflictType: 'oncoming_right_turn_across',
      headline: 'Oncoming Right-Turn Conflict',
      explanation: 'An oncoming vehicle is planning a right turn across your route.',
      action: 'Ease off speed, cover the brake, and verify the turning vehicle yields before entering.',
    };
  }
  if (peerManoeuvre === 'left_turn' && kind === 'crossing') {
    return {
      conflictType: 'oncoming_left_turn_across',
      headline: 'Left-Turn Crossing Conflict',
      explanation: 'A participating vehicle is planning a left turn across your approach path.',
      action: 'Reduce speed on approach and be prepared to yield or stop safely.',
    };
  }
  if (peerManoeuvre === 'side_road_entry' || (kind === 'merge' && approachAngleDiffDeg >= 45 && approachAngleDiffDeg <= 135)) {
    return {
      conflictType: 'side_road_entry',
      headline: 'Side-Road Entry Conflict',
      explanation: 'A vehicle is entering the main road from a side road.',
      action: 'Slow down near the junction opening and monitor the side-road approach.',
    };
  }
  return {
    conflictType: 'shared_junction_crossing',
    headline: 'Shared Junction Crossing Conflict',
    explanation: 'A vehicle is approaching the same junction from another direction.',
    action: 'Approach at a controlled speed and confirm right-of-way before crossing.',
  };
}

/**
 * Evaluate conflict status between an ego participating vehicle and a single peer.
 * Always runs Mode A (route-aware) BEFORE Mode B (unknown-intent caution), and
 * refuses to issue a turning alert purely from route selection without verifying
 * current movement, heading alignment, and ETA window overlap.
 */
export function evaluatePairConflict(
  ego: GuardianTelemetryPacket,
  peer: GuardianTelemetryPacket,
  options?: {
    nowMs?: number;
    latencyMs?: number;
    config?: Partial<GuardianEngineConfig>;
    intersectionLabel?: string;
    knownIntersectionCoord?: [number, number];
  },
): GuardianAlertPacket | null {
  if (ego.ephemeralId === peer.ephemeralId) return null;

  const cfg: GuardianEngineConfig = { ...DEFAULT_GUARDIAN_CONFIG, ...(options?.config ?? {}) };
  const nowMs = options?.nowMs ?? Date.now();
  const baseLatencyMs = Math.max(0, options?.latencyMs ?? 0);
  const peerAgeMs = Math.max(0, nowMs - peer.clientTimestampMs);
  const egoAgeMs = Math.max(0, nowMs - ego.clientTimestampMs);
  const effectiveLatencyMs = Math.round(Math.max(peerAgeMs, egoAgeMs) + baseLatencyMs);

  const egoPos: [number, number] = [ego.lat, ego.lng];
  const peerPos: [number, number] = [peer.lat, peer.lng];
  const distM = distanceMetres(egoPos, peerPos);

  // Ignore far-away vehicles (> 500 m) to prevent alert fatigue and keep scope minimal
  if (distM > 500) return null;

  const integrityFlags: string[] = [];
  if (peerAgeMs > cfg.staleAfterMs || egoAgeMs > cfg.staleAfterMs) {
    integrityFlags.push('STALE_POSITION');
  }
  if (peer.accuracyM > cfg.maxReliableAccuracyM || ego.accuracyM > cfg.maxReliableAccuracyM) {
    integrityFlags.push('HIGH_GPS_UNCERTAINTY');
  }
  if (effectiveLatencyMs > 2500) {
    integrityFlags.push('HIGH_LINK_LATENCY');
  }
  const dataDegraded = integrityFlags.length > 0;

  // Uncertainty margin grows with GPS accuracy radius and communication latency
  const combinedAccuracyM = Math.max(0, ego.accuracyM) + Math.max(0, peer.accuracyM);
  const uncertaintyMarginSec = Math.round(
    (effectiveLatencyMs / 1000 + combinedAccuracyM / Math.max(4, (ego.speedMps + peer.speedMps) * 0.5)) * 10,
  ) / 10;

  const relDir = computeRelativeDirection(egoPos, ego.headingDeg, peerPos);
  const distBucket = bucketDistanceM(distM);
  const zoneLabel = options?.intersectionLabel || 'Approaching shared junction';

  // Fallback caution when position/accuracy is severely degraded — NEVER treat as clear road
  if (dataDegraded && distM <= 260) {
    const reasons: string[] = [];
    if (integrityFlags.includes('STALE_POSITION')) reasons.push('stale position data');
    if (integrityFlags.includes('HIGH_GPS_UNCERTAINTY')) reasons.push('low GPS accuracy');
    if (integrityFlags.includes('HIGH_LINK_LATENCY')) reasons.push('elevated communication delay');

    return {
      alertId: `GN-${ego.ephemeralId}-${peer.ephemeralId}-deg`,
      peerEphemeralId: peer.ephemeralId,
      level: 'CAUTION',
      mode: 'FALLBACK_UNCERTAIN',
      conflictType: 'degraded_data_caution',
      headline: 'Uncertain Vehicle Tracking — Fallback Caution',
      explanation: `A participating vehicle is within ${distBucket}, but the engine cannot reliably assess its conflict status due to ${reasons.join(', ')}. Absent or degraded data does not confirm the road is clear.`,
      recommendedAction: 'Reduce speed slightly and rely on direct visual observation and road signage.',
      distanceBucketM: distBucket,
      relativeDirection: relDir,
      conflictZoneLabel: zoneLabel,
      egoEtaSec: null,
      peerEtaSec: null,
      etaGapSec: null,
      uncertaintyMarginSec,
      effectiveLatencyMs,
      dataDegraded: true,
      suppressedRouteOnly: false,
      isSimulated: ego.isSimulated || peer.isSimulated,
      generatedAtMs: nowMs,
      integrityFlags,
    };
  }

  // ---- MODE A: ROUTE-AWARE CONFLICT DETECTION ----
  const bothHaveRoutes =
    ego.hasActiveRoute &&
    peer.hasActiveRoute &&
    Array.isArray(ego.routePolyline) &&
    ego.routePolyline.length >= 2 &&
    Array.isArray(peer.routePolyline) &&
    peer.routePolyline.length >= 2;

  if (bothHaveRoutes) {
    const egoPoly = ego.routePolyline!;
    const peerPoly = peer.routePolyline!;
    const shared = findSharedRouteConflictPoint(egoPoly, peerPoly, cfg.intersectionRadiusM);

    if (shared) {
      const egoSnap = findNearestOnPolyline(egoPos, egoPoly);
      const peerSnap = findNearestOnPolyline(peerPos, peerPoly);

      const egoRemainM = shared.egoAlongM - egoSnap.distAlongM;
      const peerRemainM = shared.peerAlongM - peerSnap.distAlongM;

      // Check current movement & direction toward conflict point (Rule 8!)
      const egoHeadingToConflict = bearingDegrees(egoPos, shared.coord);
      const peerHeadingToConflict = bearingDegrees(peerPos, shared.coord);
      const egoAligned = angularDiffDeg(ego.headingDeg, egoHeadingToConflict) <= 75;
      const peerAligned = angularDiffDeg(peer.headingDeg, peerHeadingToConflict) <= 75;
      const egoMoving = ego.speedMps >= cfg.minMovingSpeedMps;
      const peerMoving = peer.speedMps >= cfg.minMovingSpeedMps;
      const bothAhead = egoRemainM > -5 && peerRemainM > -5;

      // Only issue specific turning/crossing warning when route + movement + timing align
      if (!bothAhead || !egoMoving || !peerMoving || !egoAligned || !peerAligned) {
        return {
          alertId: `GN-${ego.ephemeralId}-${peer.ephemeralId}-sup`,
          peerEphemeralId: peer.ephemeralId,
          level: 'INFORMATION',
          mode: 'MODE_A_ROUTE_AWARE',
          conflictType: 'nearby_vehicle',
          headline: 'Nearby Participating Vehicle (No Active Timing Conflict)',
          explanation: !peerMoving || !egoMoving
            ? 'A vehicle with an intersecting planned route is nearby, but movement speed is below threshold — no turning alert issued from route selection alone.'
            : !bothAhead
            ? 'One vehicle has already passed or cleared the shared intersection along its planned route.'
            : 'Vehicle heading does not currently point toward the shared conflict zone.',
          recommendedAction: 'Remain aware of nearby traffic. Alerts escalate automatically if movement and arrival timing converge.',
          distanceBucketM: distBucket,
          relativeDirection: relDir,
          conflictZoneLabel: zoneLabel,
          egoEtaSec: egoMoving && egoRemainM > 0 ? Math.round((egoRemainM / ego.speedMps) * 10) / 10 : null,
          peerEtaSec: peerMoving && peerRemainM > 0 ? Math.round((peerRemainM / peer.speedMps) * 10) / 10 : null,
          etaGapSec: null,
          uncertaintyMarginSec,
          effectiveLatencyMs,
          dataDegraded: false,
          suppressedRouteOnly: true,
          isSimulated: ego.isSimulated || peer.isSimulated,
          generatedAtMs: nowMs,
          integrityFlags,
        };
      }

      const egoEtaSec = Math.max(0, egoRemainM) / ego.speedMps;
      const peerEtaSec = Math.max(0, peerRemainM) / peer.speedMps;
      const etaGapSec = Math.abs(egoEtaSec - peerEtaSec);
      const maxEta = Math.max(egoEtaSec, peerEtaSec);
      const minEta = Math.min(egoEtaSec, peerEtaSec);

      // Account for GPS error & communication latency inside the overlap window
      const overlapThresholdSec = 4.2 + Math.min(4.5, uncertaintyMarginSec);

      if (maxEta <= cfg.conflictHorizonSec && etaGapSec <= overlapThresholdSec) {
        // Determine upcoming manoeuvre near the conflict point from peer's planned route
        let peerManoeuvre: PlannedManoeuvre = 'junction_crossing';
        if (peer.upcomingManoeuvres && peer.upcomingManoeuvres.length > 0) {
          const nearestStep = [...peer.upcomingManoeuvres].sort(
            (s1, s2) =>
              distanceMetres([s1.lat, s1.lng], shared.coord) -
              distanceMetres([s2.lat, s2.lng], shared.coord),
          )[0];
          if (nearestStep && distanceMetres([nearestStep.lat, nearestStep.lng], shared.coord) <= 80) {
            peerManoeuvre = nearestStep.manoeuvre;
          }
        }

        const approachAngle = angularDiffDeg(ego.headingDeg, peer.headingDeg);
        const copy = classifyConflictCopy(peerManoeuvre, approachAngle, shared.kind);

        const isUrgent = minEta <= cfg.urgentEtaSec && etaGapSec <= 3.2 + Math.min(2.0, uncertaintyMarginSec * 0.5);
        const level: GuardianAlertLevel = isUrgent ? 'URGENT CONFLICT ALERT' : 'CONFLICT ALERT';

        return {
          alertId: `GN-${ego.ephemeralId}-${peer.ephemeralId}-ma`,
          peerEphemeralId: peer.ephemeralId,
          level,
          mode: 'MODE_A_ROUTE_AWARE',
          conflictType: copy.conflictType,
          headline: copy.headline,
          explanation: copy.explanation,
          recommendedAction: copy.action,
          distanceBucketM: distBucket,
          relativeDirection: relDir,
          conflictZoneLabel: zoneLabel,
          egoEtaSec: Math.round(egoEtaSec * 10) / 10,
          peerEtaSec: Math.round(peerEtaSec * 10) / 10,
          etaGapSec: Math.round(etaGapSec * 10) / 10,
          uncertaintyMarginSec,
          effectiveLatencyMs,
          dataDegraded: false,
          suppressedRouteOnly: false,
          isSimulated: ego.isSimulated || peer.isSimulated,
          generatedAtMs: nowMs,
          integrityFlags,
        };
      }
    }
  }

  // ---- MODE B: UNKNOWN-INTENT CAUTION ----
  // Applies whenever a vehicle has NO selected destination/route or its intent is unknown.
  // Never guesses turning direction or asserts crossing without evidence.
  const egoMoving = ego.speedMps >= cfg.minMovingSpeedMps;
  const peerMoving = peer.speedMps >= cfg.minMovingSpeedMps;

  let approachPoint: { coord: [number, number]; egoDistM: number; peerDistM: number } | null = null;
  if (options?.knownIntersectionCoord) {
    const eDist = distanceMetres(egoPos, options.knownIntersectionCoord);
    const pDist = distanceMetres(peerPos, options.knownIntersectionCoord);
    const eAligned = angularDiffDeg(ego.headingDeg, bearingDegrees(egoPos, options.knownIntersectionCoord)) <= 65;
    const pAligned = angularDiffDeg(peer.headingDeg, bearingDegrees(peerPos, options.knownIntersectionCoord)) <= 65;
    if (eDist <= 280 && pDist <= 280 && eAligned && pAligned) {
      approachPoint = { coord: options.knownIntersectionCoord, egoDistM: eDist, peerDistM: pDist };
    }
  } else {
    approachPoint = findRayConvergencePoint(egoPos, ego.headingDeg, peerPos, peer.headingDeg, 260);
  }

  if (approachPoint && (egoMoving || peerMoving) && !peer.hasActiveRoute) {
    const egoEta = egoMoving ? Math.round((approachPoint.egoDistM / ego.speedMps) * 10) / 10 : null;
    const peerEta = peerMoving ? Math.round((approachPoint.peerDistM / peer.speedMps) * 10) / 10 : null;

    return {
      alertId: `GN-${ego.ephemeralId}-${peer.ephemeralId}-mb`,
      peerEphemeralId: peer.ephemeralId,
      level: 'CAUTION',
      mode: 'MODE_B_UNKNOWN_INTENT',
      conflictType: 'unknown_intent_approach',
      headline: 'Approaching Intersection — Intent Unknown',
      explanation:
        'Another participating vehicle is approaching this intersection. Its intended direction is unknown. Reduce speed and observe traffic.',
      recommendedAction:
        'Do not assume the other vehicle will go straight or yield. Observe directly until its manoeuvre is clear.',
      distanceBucketM: distBucket,
      relativeDirection: relDir,
      conflictZoneLabel: zoneLabel,
      egoEtaSec: egoEta,
      peerEtaSec: peerEta,
      etaGapSec: egoEta !== null && peerEta !== null ? Math.round(Math.abs(egoEta - peerEta) * 10) / 10 : null,
      uncertaintyMarginSec,
      effectiveLatencyMs,
      dataDegraded: false,
      suppressedRouteOnly: false,
      isSimulated: ego.isSimulated || peer.isSimulated,
      generatedAtMs: nowMs,
      integrityFlags,
    };
  }

  // Fallback INFORMATION level for nearby participating vehicle without crossing timing/intent conflict
  return {
    alertId: `GN-${ego.ephemeralId}-${peer.ephemeralId}-info`,
    peerEphemeralId: peer.ephemeralId,
    level: 'INFORMATION',
    mode: peer.hasActiveRoute && ego.hasActiveRoute ? 'MODE_A_ROUTE_AWARE' : 'MODE_B_UNKNOWN_INTENT',
    conflictType: 'nearby_vehicle',
    headline: 'Participating Vehicle Nearby',
    explanation: 'A participating vehicle is operating nearby with no active crossing conflict detected.',
    recommendedAction: 'Maintain standard awareness. Absence of alerts never guarantees the road ahead is clear.',
    distanceBucketM: distBucket,
    relativeDirection: relDir,
    conflictZoneLabel: zoneLabel,
    egoEtaSec: null,
    peerEtaSec: null,
    etaGapSec: null,
    uncertaintyMarginSec,
    effectiveLatencyMs,
    dataDegraded: false,
    suppressedRouteOnly: false,
    isSimulated: ego.isSimulated || peer.isSimulated,
    generatedAtMs: nowMs,
    integrityFlags,
  };
}

export function evaluateAllConflictsForEgo(
  ego: GuardianTelemetryPacket,
  peers: GuardianTelemetryPacket[],
  options?: {
    nowMs?: number;
    latencyMs?: number;
    config?: Partial<GuardianEngineConfig>;
    intersectionLabel?: string;
    knownIntersectionCoord?: [number, number];
  },
): GuardianAlertPacket[] {
  const alerts: GuardianAlertPacket[] = [];
  for (const peer of peers) {
    const res = evaluatePairConflict(ego, peer, options);
    if (res) alerts.push(res);
  }
  return alerts.sort((a, b) => compareAlertLevel(b.level, a.level));
}

/**
 * Security & Integrity validator shared by server WebSocket relay and the Scenario Security Harness.
 * Detects replay attacks (duplicate nonce / non-monotonic sequence), timestamp skew,
 * impossible speed jumps, and teleportation spoofing.
 */
export interface SessionIntegrityState {
  lastSeq: number;
  lastLat: number | null;
  lastLng: number | null;
  lastTimestampMs: number | null;
  seenNonces: Map<string, number>;
  recentMessageTimes: number[];
}

export function createSessionIntegrityState(): SessionIntegrityState {
  return {
    lastSeq: 0,
    lastLat: null,
    lastLng: null,
    lastTimestampMs: null,
    seenNonces: new Map(),
    recentMessageTimes: [],
  };
}

export interface IntegrityCheckResult {
  ok: boolean;
  code?: 'INVALID_PAYLOAD' | 'REPLAY_DETECTED' | 'TIMESTAMP_SKEW' | 'SPEED_ANOMALY' | 'SPOOF_TELEPORT' | 'RATE_LIMITED';
  reason?: string;
}

export function validateTelemetryIntegrity(
  packet: GuardianTelemetryPacket,
  state: SessionIntegrityState,
  nowMs = Date.now(),
  options?: { maxRatePerSec?: number; maxSkewMs?: number; maxSpeedMps?: number },
): IntegrityCheckResult {
  const maxRate = options?.maxRatePerSec ?? 6;
  const maxSkewMs = options?.maxSkewMs ?? 15000;
  const maxSpeedMps = options?.maxSpeedMps ?? 50; // 180 km/h hard cap for rural road validation

  // Prune old nonces (> 120s) and rate timestamps (> 1s)
  for (const [n, ts] of state.seenNonces.entries()) {
    if (nowMs - ts > 120000) state.seenNonces.delete(n);
  }
  state.recentMessageTimes = state.recentMessageTimes.filter((ts) => nowMs - ts <= 1000);
  if (state.recentMessageTimes.length >= maxRate) {
    return {
      ok: false,
      code: 'RATE_LIMITED',
      reason: `Message rate exceeded ${maxRate} updates/sec limit (possible alert flood).`,
    };
  }

  // Basic numeric & bounds validation
  if (
    !packet ||
    typeof packet.ephemeralId !== 'string' ||
    packet.ephemeralId.length < 4 ||
    typeof packet.nonce !== 'string' ||
    packet.nonce.length < 6 ||
    !Number.isFinite(packet.lat) ||
    packet.lat < -90 ||
    packet.lat > 90 ||
    !Number.isFinite(packet.lng) ||
    packet.lng < -180 ||
    packet.lng > 180 ||
    !Number.isFinite(packet.speedMps) ||
    packet.speedMps < 0 ||
    !Number.isFinite(packet.headingDeg) ||
    packet.headingDeg < 0 ||
    packet.headingDeg > 360 ||
    !Number.isFinite(packet.accuracyM) ||
    packet.accuracyM < 0 ||
    packet.accuracyM > 5000 ||
    !Number.isInteger(packet.seq) ||
    packet.seq <= 0 ||
    !Number.isFinite(packet.clientTimestampMs)
  ) {
    return {
      ok: false,
      code: 'INVALID_PAYLOAD',
      reason: 'Telemetry packet failed schema or coordinate bounds validation.',
    };
  }

  if (Math.abs(nowMs - packet.clientTimestampMs) > maxSkewMs) {
    return {
      ok: false,
      code: 'TIMESTAMP_SKEW',
      reason: `Timestamp skew exceeded ±${Math.round(maxSkewMs / 1000)}s replay window.`,
    };
  }

  if (state.seenNonces.has(packet.nonce)) {
    return {
      ok: false,
      code: 'REPLAY_DETECTED',
      reason: 'Duplicate message nonce detected (replayed telemetry packet rejected).',
    };
  }

  if (packet.seq <= state.lastSeq) {
    return {
      ok: false,
      code: 'REPLAY_DETECTED',
      reason: `Non-monotonic sequence #${packet.seq} (last accepted #${state.lastSeq}).`,
    };
  }

  if (packet.speedMps > maxSpeedMps) {
    return {
      ok: false,
      code: 'SPEED_ANOMALY',
      reason: `Reported speed ${(packet.speedMps * 3.6).toFixed(0)} km/h exceeds rural validation bound.`,
    };
  }

  if (
    state.lastLat !== null &&
    state.lastLng !== null &&
    state.lastTimestampMs !== null
  ) {
    const dtSec = Math.max(0.1, (packet.clientTimestampMs - state.lastTimestampMs) / 1000);
    const jumpM = distanceMetres([state.lastLat, state.lastLng], [packet.lat, packet.lng]);
    const impliedSpeedMps = jumpM / dtSec;
    if (jumpM > 80 && impliedSpeedMps > maxSpeedMps) {
      return {
        ok: false,
        code: 'SPOOF_TELEPORT',
        reason: `Location jumped ${jumpM.toFixed(0)} m in ${dtSec.toFixed(1)} s (implied ${(impliedSpeedMps * 3.6).toFixed(0)} km/h — possible GPS spoof).`,
      };
    }
  }

  state.seenNonces.set(packet.nonce, nowMs);
  state.lastSeq = packet.seq;
  state.lastLat = packet.lat;
  state.lastLng = packet.lng;
  state.lastTimestampMs = packet.clientTimestampMs;
  state.recentMessageTimes.push(nowMs);
  return { ok: true };
}

/**
 * Lookup nearest saved RoadShield road-risk segment purely as a SEPARATE read-only context card.
 * Never mixes static infrastructure screening scores with dynamic vehicle conflicts.
 */
export function findSeparateRoadRiskContext(
  position: [number, number] | null,
  segments: RoadSegment[],
  screenings: Record<string, ScreeningResult>,
  confidences: Record<string, ConfidenceResult>,
): RoadRiskSeparationContext {
  if (!position) {
    return {
      nearbySegmentId: null,
      screeningCategory: null,
      screeningIndex: null,
      requiresVerification: false,
      distanceM: null,
    };
  }
  let bestSeg: RoadSegment | null = null;
  let bestDist = Infinity;
  for (const s of segments) {
    const d = distanceMetres(position, s.midpoint);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = s;
    }
  }
  if (!bestSeg || bestDist > 1200) {
    return {
      nearbySegmentId: null,
      screeningCategory: null,
      screeningIndex: null,
      requiresVerification: false,
      distanceM: null,
    };
  }
  const sc = screenings[bestSeg.id];
  const cf = confidences[bestSeg.id];
  return {
    nearbySegmentId: bestSeg.id,
    screeningCategory: sc?.category ?? null,
    screeningIndex: sc?.screeningIndex ?? null,
    requiresVerification: cf?.requiresVerification ?? false,
    distanceM: Math.round(bestDist),
  };
}

/**
 * Deterministic SIMULATED demonstration scenarios for validating Mode A, Mode B,
 * Rule 8 (no route-only turning alert), and degraded-data fallback behaviour.
 */
export function buildGuardianScenarioPresets(nowMs = Date.now()): GuardianScenarioPreset[] {
  // Synthetic junction coordinates near the pilot corridor demonstration grid
  const jLat = 10.0950;
  const jLng = 78.0820;
  const mLat = 111132;
  const mLng = 111320 * Math.cos((jLat * Math.PI) / 180);
  const pt = (eastM: number, northM: number): [number, number] => [
    jLat + northM / mLat,
    jLng + eastM / mLng,
  ];

  return [
    {
      id: 'mode-a-oncoming-right',
      title: 'Mode A — Oncoming Right Turn',
      subtitle: 'Route-aware urgent crossing conflict',
      expectedMode: 'MODE_A_ROUTE_AWARE',
      expectedLevel: 'URGENT CONFLICT ALERT',
      demonstratesRule:
        'Both vehicles share planned routes and active movement pointing toward the same junction inside a 4.5s ETA overlap.',
      center: pt(0, 0),
      intersectionLabel: 'Pilot Junction A (Simulated)',
      intersectionCoord: pt(0, 0),
      ego: {
        label: 'Your Vehicle (Northbound)',
        ephemeralId: 'GN-EGO1',
        role: 'ego',
        packet: {
          ephemeralId: 'GN-EGO1',
          seq: 1,
          nonce: 'sim-e1-001',
          clientTimestampMs: nowMs,
          lat: pt(0, -48)[0],
          lng: pt(0, -48)[1],
          accuracyM: 6,
          speedMps: 12.0, // ~43 km/h -> ETA 4.0s
          headingDeg: 0,
          hasActiveRoute: true,
          routePolyline: [pt(0, -90), pt(0, 0), pt(0, 90)],
          upcomingManoeuvres: [
            { lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'straight', instruction: 'Continue straight through junction' },
          ],
          isSimulated: true,
        },
      },
      peers: [
        {
          label: 'Oncoming Vehicle (Planning Right Turn)',
          ephemeralId: 'GN-4F8A',
          role: 'peer',
          packet: {
            ephemeralId: 'GN-4F8A',
            seq: 1,
            nonce: 'sim-p1-001',
            clientTimestampMs: nowMs,
            lat: pt(0, 44)[0],
            lng: pt(0, 44)[1],
            accuracyM: 7,
            speedMps: 10.5, // ~38 km/h -> ETA 4.2s
            headingDeg: 180,
            hasActiveRoute: true,
            routePolyline: [pt(0, 90), pt(0, 0), pt(-85, 0)],
            upcomingManoeuvres: [
              { lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'right_turn', instruction: 'Turn right across oncoming lane' },
            ],
            isSimulated: true,
          },
        },
      ],
    },
    {
      id: 'mode-a-side-road',
      title: 'Mode A — Side-Road Entry',
      subtitle: 'Main-road merge conflict alert',
      expectedMode: 'MODE_A_ROUTE_AWARE',
      expectedLevel: 'CONFLICT ALERT',
      demonstratesRule:
        'Uses the side-road vehicle’s known merge route and arrival timing (~7.5s window) to warn both approaching drivers.',
      center: pt(0, 0),
      intersectionLabel: 'Pilot Side-Road Junction B (Simulated)',
      intersectionCoord: pt(0, 0),
      ego: {
        label: 'Your Vehicle (Eastbound Main Road)',
        ephemeralId: 'GN-EGO2',
        role: 'ego',
        packet: {
          ephemeralId: 'GN-EGO2',
          seq: 1,
          nonce: 'sim-e2-001',
          clientTimestampMs: nowMs,
          lat: pt(-95, 0)[0],
          lng: pt(-95, 0)[1],
          accuracyM: 6,
          speedMps: 12.5, // ~45 km/h -> ETA 7.6s
          headingDeg: 90,
          hasActiveRoute: true,
          routePolyline: [pt(-140, 0), pt(0, 0), pt(130, 0)],
          upcomingManoeuvres: [
            { lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'straight' },
          ],
          isSimulated: true,
        },
      },
      peers: [
        {
          label: 'Side-Road Vehicle (Entering Main Road)',
          ephemeralId: 'GN-92C3',
          role: 'peer',
          packet: {
            ephemeralId: 'GN-92C3',
            seq: 1,
            nonce: 'sim-p2-001',
            clientTimestampMs: nowMs,
            lat: pt(0, -56)[0],
            lng: pt(0, -56)[1],
            accuracyM: 8,
            speedMps: 7.0, // ~25 km/h -> ETA 8.0s
            headingDeg: 0,
            hasActiveRoute: true,
            routePolyline: [pt(0, -90), pt(0, 0), pt(110, 0)],
            upcomingManoeuvres: [
              { lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'side_road_entry', instruction: 'Enter main road eastbound' },
            ],
            isSimulated: true,
          },
        },
      ],
    },
    {
      id: 'mode-a-route-only-suppressed',
      title: 'Rule 8 — Stationary With Route',
      subtitle: 'No false turning alert issued',
      expectedMode: 'MODE_A_ROUTE_AWARE',
      expectedLevel: 'INFORMATION',
      demonstratesRule:
        'Even though the oncoming vehicle selected a right-turn route crossing yours, it is stationary — so the engine withholds a turning alert.',
      center: pt(0, 0),
      intersectionLabel: 'Pilot Junction A (Simulated)',
      intersectionCoord: pt(0, 0),
      ego: {
        label: 'Your Vehicle (Northbound)',
        ephemeralId: 'GN-EGO3',
        role: 'ego',
        packet: {
          ephemeralId: 'GN-EGO3',
          seq: 1,
          nonce: 'sim-e3-001',
          clientTimestampMs: nowMs,
          lat: pt(0, -85)[0],
          lng: pt(0, -85)[1],
          accuracyM: 5,
          speedMps: 10.0,
          headingDeg: 0,
          hasActiveRoute: true,
          routePolyline: [pt(0, -120), pt(0, 0), pt(0, 100)],
          upcomingManoeuvres: [{ lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'straight' }],
          isSimulated: true,
        },
      },
      peers: [
        {
          label: 'Parked / Stopped Vehicle (Turn Route Selected)',
          ephemeralId: 'GN-7B1D',
          role: 'peer',
          packet: {
            ephemeralId: 'GN-7B1D',
            seq: 1,
            nonce: 'sim-p3-001',
            clientTimestampMs: nowMs,
            lat: pt(0, 52)[0],
            lng: pt(0, 52)[1],
            accuracyM: 5,
            speedMps: 0.2, // Stationary
            headingDeg: 180,
            hasActiveRoute: true,
            routePolyline: [pt(0, 90), pt(0, 0), pt(-85, 0)],
            upcomingManoeuvres: [{ lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'right_turn' }],
            isSimulated: true,
          },
        },
      ],
    },
    {
      id: 'mode-b-unknown-intent',
      title: 'Mode B — Unknown Intent',
      subtitle: 'No destination selected; upgradeable to Mode A',
      expectedMode: 'MODE_B_UNKNOWN_INTENT',
      expectedLevel: 'CAUTION',
      demonstratesRule:
        'Never guesses a turning direction. Displays the cautious Mode B warning, and upgrades automatically if a route becomes available.',
      center: pt(0, 0),
      intersectionLabel: 'Pilot Cross-Junction C (Simulated)',
      intersectionCoord: pt(0, 0),
      ego: {
        label: 'Your Vehicle (Northbound)',
        ephemeralId: 'GN-EGO4',
        role: 'ego',
        packet: {
          ephemeralId: 'GN-EGO4',
          seq: 1,
          nonce: 'sim-e4-001',
          clientTimestampMs: nowMs,
          lat: pt(0, -64)[0],
          lng: pt(0, -64)[1],
          accuracyM: 7,
          speedMps: 10.5,
          headingDeg: 0,
          hasActiveRoute: true,
          routePolyline: [pt(0, -110), pt(0, 0), pt(0, 100)],
          upcomingManoeuvres: [{ lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'straight' }],
          isSimulated: true,
        },
      },
      peers: [
        {
          label: 'Approaching Vehicle (No Destination Shared)',
          ephemeralId: 'GN-3E9F',
          role: 'peer',
          packet: {
            ephemeralId: 'GN-3E9F',
            seq: 1,
            nonce: 'sim-p4-001',
            clientTimestampMs: nowMs,
            lat: pt(-54, 0)[0],
            lng: pt(-54, 0)[1],
            accuracyM: 9,
            speedMps: 9.0,
            headingDeg: 90,
            hasActiveRoute: false,
            isSimulated: true,
          },
        },
      ],
      upgradePeerRoute: {
        peerEphemeralId: 'GN-3E9F',
        routePolyline: [pt(-110, 0), pt(0, 0), pt(100, 0)],
        upcomingManoeuvres: [
          { lat: pt(0, 0)[0], lng: pt(0, 0)[1], manoeuvre: 'junction_crossing', instruction: 'Cross north-south corridor eastbound' },
        ],
        label: 'Attach eastbound crossing route to GN-3E9F',
      },
    },
    {
      id: 'fallback-degraded-gps',
      title: 'Fallback — Stale & Poor GPS',
      subtitle: 'Uncertainty & latency caution',
      expectedMode: 'FALLBACK_UNCERTAIN',
      expectedLevel: 'CAUTION',
      demonstratesRule:
        'When GPS accuracy is poor or updates arrive late, the engine refuses to declare the road clear and issues a fallback caution.',
      center: pt(0, 0),
      intersectionLabel: 'Pilot Junction D (Simulated)',
      intersectionCoord: pt(0, 0),
      simulatedLatencyMs: 3100,
      simulatedAgeMs: 12500,
      ego: {
        label: 'Your Vehicle (Eastbound)',
        ephemeralId: 'GN-EGO5',
        role: 'ego',
        packet: {
          ephemeralId: 'GN-EGO5',
          seq: 1,
          nonce: 'sim-e5-001',
          clientTimestampMs: nowMs,
          lat: pt(-75, 0)[0],
          lng: pt(-75, 0)[1],
          accuracyM: 12,
          speedMps: 11.0,
          headingDeg: 90,
          hasActiveRoute: true,
          routePolyline: [pt(-120, 0), pt(0, 0), pt(120, 0)],
          isSimulated: true,
        },
      },
      peers: [
        {
          label: 'Peer Vehicle (Degraded Link & GPS)',
          ephemeralId: 'GN-8A02',
          role: 'peer',
          packet: {
            ephemeralId: 'GN-8A02',
            seq: 1,
            nonce: 'sim-p5-001',
            clientTimestampMs: nowMs - 12500,
            lat: pt(48, 22)[0],
            lng: pt(48, 22)[1],
            accuracyM: 68, // Low GPS precision
            speedMps: 9.0,
            headingDeg: 245,
            hasActiveRoute: false,
            isSimulated: true,
          },
        },
      ],
    },
  ];
}
