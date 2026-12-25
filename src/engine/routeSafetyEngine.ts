import { haversineKm } from './spatialAnalysis';
import {
  ConfidenceResult,
  InspectionRecord,
  RoadSegment,
  ScreeningResult,
  SegmentRecommendation,
} from '../types/roadshield';

export type RouteRiskCategory = 'HIGH RISK' | 'MEDIUM RISK' | 'LOW SCREENING RISK' | 'UNASSESSED';

export interface RouteOption {
  id: string;
  name: string;
  provider: string;
  isLiveProvider: boolean;
  distanceKm: number;
  durationMin: number | null;
  /** [lat, lng] polyline vertices */
  coordinates: [number, number][];
}

export interface RouteSafetyProtocolCard {
  id: string;
  type: 'segment' | 'unassessed_gap';
  segmentId: string | null;
  title: string;
  coordinates: [number, number] | null;
  distanceFromOriginKm: number;
  spanLengthKm: number;
  routeMatchOffsetM: number | null;
  riskCategory: RouteRiskCategory;
  riskScore: number | null;
  evidenceConfidence: number | null;
  confidenceBand: string | null;
  verificationStatus: 'Field-Verified' | 'Simulated Desk' | 'Pending Verification' | 'Unassessed';
  isSimulatedData: boolean;
  riskIndicators: string[];
  recordedObservations: string[];
  hazardExplanation: string;
  precautions: string[];
  evidenceSources: string[];
  lastVerificationDate: string | null;
  interventionCount: number;
  approvedInterventionCount: number;
}

export interface RouteSafetySummary {
  routeId: string;
  routeName: string;
  provider: string;
  isLiveProvider: boolean;
  totalDistanceKm: number;
  durationMin: number | null;
  matchBufferM: number;
  assessedCoverageKm: number;
  assessedCoveragePct: number;
  unassessedKm: number;
  highRiskCount: number;
  mediumRiskCount: number;
  lowRiskCount: number;
  unassessedCount: number;
  fieldVerifiedCount: number;
  pendingVerificationCount: number;
  avgMatchedConfidence: number | null;
  mainConcerns: string[];
  suggestedPrecautions: string[];
  limitations: string[];
}

export interface RouteSafetyAssessment {
  route: RouteOption;
  cards: RouteSafetyProtocolCard[];
  summary: RouteSafetySummary;
  cumulativeDistancesKm: number[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Shortest distance in metres from a point P [lat, lng] to segment AB [lat, lng]
 * using local equirectangular projection (accurate for rural corridor matching <= 20 km).
 */
function pointToSegmentDistM(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): number {
  const cosLat = Math.cos(((a[0] + b[0]) * Math.PI) / 360);
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * cosLat;

  const px = p[1] * mPerDegLng;
  const py = p[0] * mPerDegLat;
  const ax = a[1] * mPerDegLng;
  const ay = a[0] * mPerDegLat;
  const bx = b[1] * mPerDegLng;
  const by = b[0] * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function minDistToPolylineM(pt: [number, number], line: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const d = pointToSegmentDistM(pt, line[i], line[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

function buildPrecautionsForSegment(
  seg: RoadSegment,
  screening: ScreeningResult,
  inspections: InspectionRecord[],
): string[] {
  const list: string[] = [];
  const curveVal = seg.indicators.sharpCurve.value ?? 0;
  const alignVal = seg.indicators.alignmentChange.value ?? 0;
  const juncVal = seg.indicators.junctionDensity.value ?? 0;
  const actVal = seg.indicators.activityProximity.value ?? 0;
  const segInsp = inspections.filter((i) => i.segmentId === seg.id);
  const latest = segInsp.sort((a, b) => (a.date < b.date ? 1 : -1))[0];

  if (curveVal >= 55 || alignVal >= 60) {
    list.push('Reduce speed appropriately ahead of curved or changing alignment and remain within your lane.');
  }
  if (juncVal >= 4) {
    list.push('Expect turning or merging rural vehicles from side approaches; scan ahead carefully.');
  }
  if (actVal >= 55) {
    list.push('Exercise heightened caution for pedestrians, cyclists, or school/village activity near the carriageway.');
  }
  if (latest) {
    if (latest.sightDistanceM !== null && latest.sightDistanceM < 65) {
      list.push('Limited recorded sight distance — approach carefully, watch warning signs, and avoid overtaking.');
    }
    if (latest.signVisibility === 'Missing' || latest.signVisibility === 'Poor / Faded' || latest.signVisibility === 'Partially Obscured') {
      list.push('Warning signage was recorded as degraded or obscured — pay close attention to road alignment.');
    }
    if (latest.sightObstruction !== 'None') {
      list.push(`Recorded roadside obstruction (${latest.sightObstruction}) — allow extra reaction margin.`);
    }
    if (latest.nightVisibility === 'Poor — No Delineators') {
      list.push('Poor recorded night visibility / lacking delineators — use appropriate headlamps and reduce night speed.');
    }
  } else {
    if (seg.evidence.signCondition.valueLabel.toLowerCase().includes('missing') || seg.evidence.signCondition.valueLabel.toLowerCase().includes('faded')) {
      list.push('Desk/baseline record indicates possible missing or faded signage — watch road alignment carefully.');
    }
    if (seg.evidence.sightDistance.numericValue !== undefined && seg.evidence.sightDistance.numericValue !== null && seg.evidence.sightDistance.numericValue < 65) {
      list.push('Recorded sight distance estimate is restricted — avoid overtaking and reduce speed on approach.');
    }
  }

  if (list.length === 0) {
    list.push(
      screening.category === 'Low'
        ? 'Low screening indicators do not guarantee safety — follow official traffic signs, speed limits, and local conditions.'
        : 'Follow official traffic signs and adjust speed to prevailing rural road and visibility conditions.',
    );
  }
  return Array.from(new Set(list));
}

function computeCumulativeDistances(coords: [number, number][]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + haversineKm(coords[i - 1], coords[i]));
  }
  return cum;
}

/**
 * Evaluates an actual or preset route polyline against saved RoadShield segments
 * using a documented proximity buffer (default 250 m).
 *
 * CRITICAL RULES:
 * - Unmatched stretches are explicitly classified as UNASSESSED (never Low Risk).
 * - Segments with insufficient screening data or < 45 evidence confidence may also
 *   display UNASSESSED / verification warnings rather than safe assumptions.
 * - Never creates a single misleading "safety score".
 */
export function assessRouteSafety(
  route: RouteOption,
  segments: RoadSegment[],
  screenings: Record<string, ScreeningResult>,
  confidences: Record<string, ConfidenceResult>,
  inspections: InspectionRecord[],
  recommendations: SegmentRecommendation[],
  matchBufferM = 250,
): RouteSafetyAssessment {
  const coords = route.coordinates;
  const cumDist = computeCumulativeDistances(coords);
  const totalDistKm =
    cumDist.length > 0 ? round2(cumDist[cumDist.length - 1]) : route.distanceKm;

  // Map each route sample vertex to its closest RoadShield segment (if <= buffer)
  interface MatchHit {
    vertexIdx: number;
    distKm: number;
    segmentId: string;
    offsetM: number;
  }

  const hitsBySeg = new Map<string, MatchHit[]>();
  const matchedVertices = new Array<boolean>(coords.length).fill(false);

  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    let bestSeg: RoadSegment | null = null;
    let bestDistM = Infinity;

    for (const seg of segments) {
      const d = minDistToPolylineM(pt, seg.coords);
      if (d <= matchBufferM && d < bestDistM) {
        bestDistM = d;
        bestSeg = seg;
      }
    }

    if (bestSeg) {
      matchedVertices[i] = true;
      const list = hitsBySeg.get(bestSeg.id) ?? [];
      list.push({
        vertexIdx: i,
        distKm: cumDist[i],
        segmentId: bestSeg.id,
        offsetM: Math.round(bestDistM),
      });
      hitsBySeg.set(bestSeg.id, list);
    }
  }

  const cards: RouteSafetyProtocolCard[] = [];

  // Build cards for matched RoadShield segments
  hitsBySeg.forEach((hits, segId) => {
    const seg = segments.find((s) => s.id === segId);
    if (!seg) return;
    const sc = screenings[segId];
    const cf = confidences[segId];
    const segInsp = inspections
      .filter((i) => i.segmentId === segId)
      .sort((a, b) => (a.date < b.date ? 1 : -1));
    const latestInsp = segInsp[0];
    const segRecs = recommendations.filter((r) => r.segmentId === segId);

    const firstHit = hits[0];
    const lastHit = hits[hits.length - 1];
    const spanKm = Math.max(0.2, round2(lastHit.distKm - firstHit.distKm));
    const minOffsetM = Math.min(...hits.map((h) => h.offsetM));

    // Determine exact 4-category classification
    let riskCategory: RouteRiskCategory = 'UNASSESSED';
    if (sc.availableWeightPct < 50) {
      riskCategory = 'UNASSESSED';
    } else if (sc.category === 'High') {
      riskCategory = 'HIGH RISK';
    } else if (sc.category === 'Medium') {
      riskCategory = 'MEDIUM RISK';
    } else {
      riskCategory = 'LOW SCREENING RISK';
    }

    const activeIndicators = sc.breakdown
      .filter((b) => !b.isMissing && (b.normalizedValue ?? 0) >= 45)
      .map((b) => `${b.label} (${b.normalizedValue?.toFixed(0)}/100, contrib. +${b.contribution.toFixed(1)})`);

    const missingIndicators = sc.breakdown
      .filter((b) => b.isMissing)
      .map((b) => b.label);

    const observations: string[] = [];
    if (latestInsp) {
      observations.push(
        `Inspection (${latestInsp.date}): width ${latestInsp.roadWidthM !== null ? `${latestInsp.roadWidthM.toFixed(1)} m` : 'unknown'}, sight ${latestInsp.sightDistanceM !== null ? `${Math.round(latestInsp.sightDistanceM)} m` : 'unknown'}, signs ${latestInsp.signVisibility}, obstruction: ${latestInsp.sightObstruction}, night: ${latestInsp.nightVisibility}.`,
      );
      if (latestInsp.notes) observations.push(latestInsp.notes);
    } else {
      observations.push(`Road width: ${seg.evidence.roadWidth.valueLabel}`);
      observations.push(`Sight distance: ${seg.evidence.sightDistance.valueLabel}`);
      observations.push(`Sign condition: ${seg.evidence.signCondition.valueLabel}`);
    }

    const verificationStatus: RouteSafetyProtocolCard['verificationStatus'] = latestInsp
      ? latestInsp.isDemoRecord
        ? 'Simulated Desk'
        : 'Field-Verified'
      : cf.requiresVerification
      ? 'Pending Verification'
      : 'Simulated Desk';

    const hazardExplanation =
      riskCategory === 'UNASSESSED'
        ? `Insufficient screening information (${missingIndicators.join(', ') || 'low weight coverage'}). Do not assume this segment is safe.`
        : riskCategory === 'HIGH RISK'
        ? `Elevated composite screening index (${sc.screeningIndex.toFixed(1)}/100) driven by recorded geometry/context indicators. ${cf.requiresVerification ? 'Evidence confidence is low — field verification is still pending.' : 'Field-reviewed demo evidence available.'}`
        : riskCategory === 'MEDIUM RISK'
        ? `Moderate screening indicators (${sc.screeningIndex.toFixed(1)}/100) along this section warrant careful speed and awareness.`
        : `Low screening index (${sc.screeningIndex.toFixed(1)}/100) based on currently available data. This does NOT guarantee road safety.`;

    const sources = Array.from(
      new Set([
        ...sc.breakdown.map((b) => b.source),
        ...(latestInsp
          ? [latestInsp.isDemoRecord ? `Demo Inspection (${latestInsp.date})` : `Field Inspection (${latestInsp.date})`]
          : []),
      ]),
    );

    cards.push({
      id: `match-${seg.id}`,
      type: 'segment',
      segmentId: seg.id,
      title: `${seg.id} · ${seg.label}`,
      coordinates: seg.midpoint,
      distanceFromOriginKm: round2(firstHit.distKm),
      spanLengthKm: spanKm,
      routeMatchOffsetM: minOffsetM,
      riskCategory,
      riskScore: sc.screeningIndex,
      evidenceConfidence: cf.confidenceScore,
      confidenceBand: cf.band,
      verificationStatus,
      isSimulatedData: !latestInsp || latestInsp.isDemoRecord,
      riskIndicators:
        activeIndicators.length > 0
          ? activeIndicators
          : missingIndicators.length > 0
          ? [`Missing: ${missingIndicators.join(', ')}`]
          : ['No elevated indicators above 45/100'],
      recordedObservations: observations,
      hazardExplanation,
      precautions: buildPrecautionsForSegment(seg, sc, inspections),
      evidenceSources: sources,
      lastVerificationDate: latestInsp?.date ?? null,
      interventionCount: segRecs.length,
      approvedInterventionCount: segRecs.filter((r) => r.approvalStatus === 'Approved for Study').length,
    });
  });

  // Identify contiguous UNASSESSED stretches along the route (>= 0.25 km)
  let gapStartIdx: number | null = null;
  let gapIndex = 1;
  let unassessedKmRaw = 0;

  const flushGap = (endIdx: number) => {
    if (gapStartIdx === null) return;
    const dStart = cumDist[gapStartIdx];
    const dEnd = cumDist[endIdx];
    const gapLen = dEnd - dStart;
    unassessedKmRaw += Math.max(0, gapLen);
    if (gapLen >= 0.25) {
      const midIdx = Math.floor((gapStartIdx + endIdx) / 2);
      cards.push({
        id: `gap-${gapIndex}`,
        type: 'unassessed_gap',
        segmentId: null,
        title: `Unassessed Route Section ${gapIndex}`,
        coordinates: coords[midIdx] ?? null,
        distanceFromOriginKm: round2(dStart),
        spanLengthKm: round2(gapLen),
        routeMatchOffsetM: null,
        riskCategory: 'UNASSESSED',
        riskScore: null,
        evidenceConfidence: null,
        confidenceBand: null,
        verificationStatus: 'Unassessed',
        isSimulatedData: false,
        riskIndicators: ['Outside saved RoadShield segment coverage'],
        recordedObservations: [
          `No saved RoadShield segment within ${matchBufferM} m buffer across ${round2(gapLen)} km.`,
        ],
        hazardExplanation:
          'Insufficient screening information is available for this stretch. Missing coverage is never treated as evidence of safety.',
        precautions: [
          'Follow all posted official traffic signs, speed limits, and local road conditions.',
          'Consider conducting a corridor screening audit before relying on this route segment.',
        ],
        evidenceSources: ['No RoadShield coverage data available'],
        lastVerificationDate: null,
        interventionCount: 0,
        approvedInterventionCount: 0,
      });
      gapIndex += 1;
    }
    gapStartIdx = null;
  };

  for (let i = 0; i < coords.length; i++) {
    if (!matchedVertices[i]) {
      if (gapStartIdx === null) gapStartIdx = i;
    } else if (gapStartIdx !== null) {
      flushGap(i);
    }
  }
  if (gapStartIdx !== null && coords.length > 0) {
    flushGap(coords.length - 1);
  }

  // Sort cards chronologically along route distance from origin
  cards.sort((a, b) => a.distanceFromOriginKm - b.distanceFromOriginKm);

  const segCards = cards.filter((c) => c.type === 'segment');
  const unassessedCards = cards.filter((c) => c.riskCategory === 'UNASSESSED');
  const assessedCoverageKm = round2(Math.max(0, totalDistKm - unassessedKmRaw));
  const assessedCoveragePct =
    totalDistKm > 0 ? round1(Math.min(100, (assessedCoverageKm / totalDistKm) * 100)) : 0;

  const avgMatchedConfidence =
    segCards.length > 0
      ? round1(
          segCards.reduce((s, c) => s + (c.evidenceConfidence ?? 0), 0) / segCards.length,
        )
      : null;

  const highCount = segCards.filter((c) => c.riskCategory === 'HIGH RISK').length;
  const medCount = segCards.filter((c) => c.riskCategory === 'MEDIUM RISK').length;
  const lowCount = segCards.filter((c) => c.riskCategory === 'LOW SCREENING RISK').length;
  const verifiedCount = segCards.filter((c) => c.verificationStatus === 'Field-Verified').length;
  const pendingVerCount = segCards.filter((c) => c.verificationStatus === 'Pending Verification').length;

  const mainConcerns = segCards
    .filter((c) => c.riskCategory === 'HIGH RISK' || c.riskCategory === 'MEDIUM RISK')
    .slice(0, 4)
    .map((c) => `${c.segmentId} (${c.distanceFromOriginKm.toFixed(1)} km): ${c.riskCategory} — ${c.riskIndicators[0] ?? 'Elevated indicator'}`);

  const suggestedPrecautions = Array.from(
    new Set(cards.flatMap((c) => c.precautions)),
  ).slice(0, 5);

  const limitations: string[] = [
    `Spatial matching uses a documented ${matchBufferM} m buffer around synthetic pilot segments.`,
    'RoadShield does not predict accidents, monitor live traffic, or provide real-time road closure data.',
    'Advisory only — never replaces official road signs, pavement markings, or traffic regulations.',
  ];
  if (unassessedCards.length > 0) {
    limitations.unshift(
      `${round2(unassessedKmRaw)} km of this route lies outside assessed RoadShield coverage and is classified UNASSESSED.`,
    );
  }
  if (pendingVerCount > 0) {
    limitations.push(
      `${pendingVerCount} matched segment(s) have pending field verification and rely on desk-simulated inputs.`,
    );
  }

  return {
    route,
    cards,
    cumulativeDistancesKm: cumDist,
    summary: {
      routeId: route.id,
      routeName: route.name,
      provider: route.provider,
      isLiveProvider: route.isLiveProvider,
      totalDistanceKm: totalDistKm,
      durationMin: route.durationMin,
      matchBufferM,
      assessedCoverageKm,
      assessedCoveragePct,
      unassessedKm: round2(unassessedKmRaw),
      highRiskCount: highCount,
      mediumRiskCount: medCount,
      lowRiskCount: lowCount,
      unassessedCount: unassessedCards.length,
      fieldVerifiedCount: verifiedCount,
      pendingVerificationCount: pendingVerCount,
      avgMatchedConfidence,
      mainConcerns,
      suggestedPrecautions,
      limitations,
    },
  };
}

/**
 * Generates explicit pilot corridor route presets directly from saved synthetic
 * segments so engineers can immediately inspect the Safety Protocol Engine even
 * when offline or outside rural corridor coverage.
 */
export function buildPilotRoutePresets(segments: RoadSegment[]): RouteOption[] {
  const fullCoords: [number, number][] = [];
  segments.forEach((seg, idx) => {
    seg.coords.forEach((c, cIdx) => {
      if (idx > 0 && cIdx === 0) return;
      fullCoords.push(c);
    });
  });

  // Alternative bypass route intentionally deviating away from RS-04..RS-09 to create genuine UNASSESSED comparison!
  const bypassCoords: [number, number][] = [
    ...segments[0].coords,
    ...segments[1].coords.slice(1),
    [10.056, 78.055],
    [10.068, 78.078],
    [10.082, 78.099],
    ...segments[11].coords.slice(1),
    ...segments[12].coords.slice(1),
    ...segments[13].coords.slice(1),
    ...segments[14].coords.slice(1),
  ];

  const computeKm = (pts: [number, number][]) => {
    const cum = computeCumulativeDistances(pts);
    return cum.length ? round2(cum[cum.length - 1]) : 0;
  };

  const fullDist = computeKm(fullCoords);
  const bypassDist = computeKm(bypassCoords);

  return [
    {
      id: 'pilot-full',
      name: 'Pilot Corridor: RS-01 → RS-15 (Demo)',
      provider: 'Synthetic Pilot Geometry (Demo — Not Live Routing)',
      isLiveProvider: false,
      distanceKm: fullDist,
      durationMin: Math.round((fullDist / 40) * 60),
      coordinates: fullCoords,
    },
    {
      id: 'pilot-bypass',
      name: 'Illustrative Bypass Alternative (Partial Coverage)',
      provider: 'Synthetic Bypass Demo (Demonstrates Unassessed Gap)',
      isLiveProvider: false,
      distanceKm: bypassDist,
      durationMin: Math.round((bypassDist / 42) * 60),
      coordinates: bypassCoords,
    },
  ];
}
