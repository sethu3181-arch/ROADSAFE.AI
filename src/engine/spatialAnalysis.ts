import {
  ConfidenceResult,
  RoadSegment,
  ScreeningResult,
} from '../types/roadshield';

export interface SpatialEvidenceItem {
  label: string;
  value: string;
  source: string;
  confidence: 'Verified' | 'Simulated Desk' | 'Derived Geometry' | 'Unknown';
}

export interface NeighbourComparison {
  segmentId: string;
  chainage: string;
  label: string;
  offsetKm: number;
  relation: 'Upstream' | 'Downstream';
  screeningIndex: number;
  screeningDelta: number;
  screeningCategory: string;
  confidenceScore: number;
  requiresVerification: boolean;
  distanceFromSelectedKm: number;
}

export interface SegmentSpatialReport {
  segmentId: string;
  chainage: string;
  label: string;
  isDemonstrationGeometry: boolean;
  polylineLengthKm: number;
  bearingChangeDeg: number;
  bearingStartDeg: number;
  bearingEndDeg: number;
  screeningIndex: number;
  corridorMeanScreening: number;
  deltaFromCorridorMean: number;
  confidenceScore: number;
  requiresVerification: boolean;
  insufficientSpatialEvidence: boolean;
  insufficientReason: string | null;
  neighbours: NeighbourComparison[];
  missingSpatialFields: string[];
  hasVerifiedActivityLocation: boolean;
  activityContextNote: string;
  junctionSummary: string;
  evidenceItems: SpatialEvidenceItem[];
  clusterAlert: string | null;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function haversineKm(a: [number, number], b: [number, number]): number {
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function bearingDeg(a: [number, number], b: [number, number]): number {
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLon = toRad(b[1] - a[1]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function angularDeltaDeg(b1: number, b2: number): number {
  let diff = Math.abs(b2 - b1) % 360;
  if (diff > 180) diff = 360 - diff;
  return diff;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Computes strictly deterministic spatial metrics for a selected segment
 * relative to neighbouring corridor segments and available evidence provenance.
 * Does NOT invent real-world coordinates, crash records, or verified facilities.
 */
export function computeSegmentSpatialReport(
  targetId: string,
  segments: RoadSegment[],
  screenings: Record<string, ScreeningResult>,
  confidences: Record<string, ConfidenceResult>,
): SegmentSpatialReport {
  const idx = Math.max(0, segments.findIndex((s) => s.id === targetId));
  const target = segments[idx];
  const targetScreen = screenings[target.id];
  const targetConf = confidences[target.id];

  // Geometric length & heading change along synthetic polyline vertices
  let lengthKm = 0;
  for (let i = 0; i < target.coords.length - 1; i++) {
    lengthKm += haversineKm(target.coords[i], target.coords[i + 1]);
  }
  const bStart =
    target.coords.length >= 2
      ? bearingDeg(target.coords[0], target.coords[1])
      : 0;
  const bEnd =
    target.coords.length >= 2
      ? bearingDeg(
          target.coords[target.coords.length - 2],
          target.coords[target.coords.length - 1],
        )
      : 0;
  const headingDeflection = angularDeltaDeg(bStart, bEnd);

  const corridorMean =
    segments.reduce((s, seg) => s + screenings[seg.id].screeningIndex, 0) /
    segments.length;

  // Immediate neighbour window (±2 segments along corridor)
  const neighbours: NeighbourComparison[] = [];
  for (let offset = -2; offset <= 2; offset++) {
    if (offset === 0) continue;
    const nIdx = idx + offset;
    if (nIdx < 0 || nIdx >= segments.length) continue;
    const nSeg = segments[nIdx];
    const nScreen = screenings[nSeg.id];
    const nConf = confidences[nSeg.id];
    neighbours.push({
      segmentId: nSeg.id,
      chainage: nSeg.chainage,
      label: nSeg.label,
      offsetKm: offset,
      relation: offset < 0 ? 'Upstream' : 'Downstream',
      screeningIndex: nScreen.screeningIndex,
      screeningDelta: round1(nScreen.screeningIndex - targetScreen.screeningIndex),
      screeningCategory: nScreen.category,
      confidenceScore: nConf.confidenceScore,
      requiresVerification: nConf.requiresVerification,
      distanceFromSelectedKm: round2(haversineKm(target.midpoint, nSeg.midpoint)),
    });
  }

  // Missing spatial / geometry fields audit
  const missingSpatialFields: string[] = [];
  if (target.indicators.sharpCurve.value === null) {
    missingSpatialFields.push('Horizontal Curvature Index');
  }
  if (target.indicators.junctionDensity.value === null) {
    missingSpatialFields.push('Junction Density Count');
  }
  if (target.indicators.alignmentChange.value === null) {
    missingSpatialFields.push('Alignment Deflection Proxy');
  }
  if (target.evidence.roadWidth.status === 'unknown') {
    missingSpatialFields.push('Measured Carriageway Width');
  }
  if (target.evidence.sightDistance.status === 'unknown') {
    missingSpatialFields.push('Field Sight Distance');
  }
  if (target.evidence.signCondition.status === 'unknown') {
    missingSpatialFields.push('Signage Inventory & Visibility');
  }
  if (target.evidence.trafficVolume.status === 'unknown') {
    missingSpatialFields.push('Classified Traffic Volume');
  }

  // Strict honesty gate for vulnerable-road-user / school proximity
  const activityField = target.evidence.activityProximity;
  const hasVerifiedActivityLocation = activityField.status === 'verified';
  const activityContextNote = hasVerifiedActivityLocation
    ? `Activity proximity recorded during demonstration verification: ${activityField.valueLabel}. Confirm exact school/crossing coordinates via surveyed GPS before civil design.`
    : 'No field-verified school or vulnerable-road-user GPS coordinates are connected. Desk-simulated proximity is shown for demonstration screening only.';

  const insufficientSpatialEvidence =
    targetConf.confidenceScore < 50 || missingSpatialFields.length >= 4;
  const insufficientReason = insufficientSpatialEvidence
    ? `Only ${targetConf.verifiedCount}/8 evidence fields are verified (${missingSpatialFields.length} missing/unknown). Geometry is synthetic demonstration data.`
    : null;

  const junctionVal = target.indicators.junctionDensity.value;
  const junctionSummary =
    junctionVal === null
      ? 'Unknown — junction count unavailable.'
      : `${junctionVal} mapped minor access/junction point(s) per km (${target.indicators.junctionDensity.origin === 'field_verified' ? 'checked in demo inspection' : 'simulated desk layer'}).`;

  const adjHigh = neighbours.filter(
    (n) => Math.abs(n.offsetKm) === 1 && n.screeningCategory === 'High',
  );
  const clusterAlert =
    targetScreen.category === 'High' && adjHigh.length > 0
      ? `Adjacent high-screening corridor cluster detected with ${adjHigh.map((n) => n.segmentId).join(', ')}. Consider corridor-level audit.`
      : targetScreen.category === 'High' &&
        neighbours.some((n) => n.screeningIndex >= 50 && Math.abs(n.offsetKm) === 1)
      ? `Elevated screening transitions into neighbouring segment(s) — verify approach sightlines across chainage boundaries.`
      : null;

  const mapConf = (st: 'verified' | 'simulated' | 'unknown'): SpatialEvidenceItem['confidence'] =>
    st === 'verified' ? 'Verified' : st === 'simulated' ? 'Simulated Desk' : 'Unknown';

  const evidenceItems: SpatialEvidenceItem[] = [
    {
      label: 'Corridor Alignment Geometry',
      value: `${round2(lengthKm)} km polyline · ${round1(headingDeflection)}° synthetic heading shift`,
      source: 'Synthetic pilot geometry (NOT surveyed)',
      confidence: 'Derived Geometry',
    },
    {
      label: 'Sharp Curve Indicator',
      value: target.indicators.sharpCurve.observedText,
      source: target.indicators.sharpCurve.source,
      confidence: mapConf(target.evidence.sharpCurve.status),
    },
    {
      label: 'Junction Density',
      value: target.indicators.junctionDensity.observedText,
      source: target.indicators.junctionDensity.source,
      confidence: mapConf(target.evidence.junctionDensity.status),
    },
    {
      label: 'Alignment Change Proxy',
      value: target.indicators.alignmentChange.observedText,
      source: target.indicators.alignmentChange.source,
      confidence: mapConf(target.evidence.alignmentChange.status),
    },
    {
      label: 'School / Activity Proximity',
      value: target.indicators.activityProximity.observedText,
      source: target.indicators.activityProximity.source,
      confidence: mapConf(target.evidence.activityProximity.status),
    },
    {
      label: 'Measured Road Width',
      value: target.evidence.roadWidth.valueLabel,
      source: target.evidence.roadWidth.source,
      confidence: mapConf(target.evidence.roadWidth.status),
    },
    {
      label: 'Sight Distance',
      value: target.evidence.sightDistance.valueLabel,
      source: target.evidence.sightDistance.source,
      confidence: mapConf(target.evidence.sightDistance.status),
    },
    {
      label: 'Traffic Volume',
      value: target.evidence.trafficVolume.valueLabel,
      source: target.evidence.trafficVolume.source,
      confidence: mapConf(target.evidence.trafficVolume.status),
    },
  ];

  return {
    segmentId: target.id,
    chainage: target.chainage,
    label: target.label,
    isDemonstrationGeometry: target.isDemonstrationGeometry,
    polylineLengthKm: round2(lengthKm),
    bearingChangeDeg: round1(headingDeflection),
    bearingStartDeg: round1(bStart),
    bearingEndDeg: round1(bEnd),
    screeningIndex: targetScreen.screeningIndex,
    corridorMeanScreening: round1(corridorMean),
    deltaFromCorridorMean: round1(targetScreen.screeningIndex - corridorMean),
    confidenceScore: targetConf.confidenceScore,
    requiresVerification: targetConf.requiresVerification,
    insufficientSpatialEvidence,
    insufficientReason,
    neighbours,
    missingSpatialFields,
    hasVerifiedActivityLocation,
    activityContextNote,
    junctionSummary,
    evidenceItems,
    clusterAlert,
  };
}
