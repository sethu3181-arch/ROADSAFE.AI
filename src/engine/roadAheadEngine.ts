import { bearingDegrees, distanceMetres } from './guardianConflictEngine';
import { ConfidenceResult, RoadSegment, ScreeningResult } from '../types/roadshield';

export interface OverpassJunction {
  id: string;
  lat: number;
  lng: number;
  roads: string[];
  highwayTypes: string[];
}

export interface RoadAheadJunctionWarning {
  id: string;
  distanceM: number;
  bearingDeg: number;
  roads: string[];
  alignmentStatus: 'ahead' | 'direction_uncertain';
}

export type UpcomingJunctionItem = RoadAheadJunctionWarning;

export interface RoadAheadSegmentNotice {
  segmentId: string;
  chainage: string;
  label: string;
  distanceM: number;
  screeningCategory: 'High' | 'Medium' | 'Low';
  screeningIndex: number;
  confidenceScore: number;
  requiresVerification: boolean;
  missingCriticalFields: string[];
  isDemonstrationGeometry: boolean;
}

export interface RoadAheadReport {
  hasReliableDirection: boolean;
  directionMessage: string;
  upcomingJunctions: RoadAheadJunctionWarning[];
  nearbyRoadShieldSegments: RoadAheadSegmentNotice[];
}

function angularDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/**
 * Compute road-ahead warnings WITHOUT requiring a destination.
 * Never guesses travel direction if heading is unavailable or unreliable.
 * Keeps real mapped OSM junctions strictly separate from saved RoadShield pilot risk records.
 */
export function buildRoadAheadReport(
  position: [number, number] | null,
  headingDeg: number | null,
  speedMps: number | null,
  overpassJunctions: OverpassJunction[],
  segments: RoadSegment[],
  screenings: Record<string, ScreeningResult>,
  confidences: Record<string, ConfidenceResult>,
): RoadAheadReport {
  if (!position) {
    return {
      hasReliableDirection: false,
      directionMessage: 'Live GPS fix unavailable. Enable Live Location to inspect the road ahead.',
      upcomingJunctions: [],
      nearbyRoadShieldSegments: [],
    };
  }

  const reliableDirection =
    headingDeg !== null && Number.isFinite(headingDeg) && (speedMps === null || speedMps >= 1.0);

  const directionMessage = reliableDirection
    ? `Using live heading ${Math.round(headingDeg!)}° to filter upcoming junctions ahead of you.`
    : 'Direction of travel cannot be reliably established right now (GPS heading unavailable or stationary). Showing nearby items around you with an uncertainty notice rather than guessing direction.';

  const upcomingJunctions: RoadAheadJunctionWarning[] = overpassJunctions
    .map((j) => {
      const dist = distanceMetres(position, [j.lat, j.lng]);
      const brg = bearingDegrees(position, [j.lat, j.lng]);
      const ahead = reliableDirection ? angularDiffDeg(headingDeg!, brg) <= 70 : true;
      if (!ahead || dist > 600) return null;
      return {
        id: j.id,
        distanceM: Math.round(dist),
        bearingDeg: Math.round(brg),
        roads: j.roads,
        alignmentStatus: reliableDirection ? 'ahead' : 'direction_uncertain',
      } as RoadAheadJunctionWarning;
    })
    .filter((x): x is RoadAheadJunctionWarning => Boolean(x))
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, 6);

  const nearbyRoadShieldSegments: RoadAheadSegmentNotice[] = segments
    .map((s) => {
      const dist = distanceMetres(position, s.midpoint);
      if (dist > 2000) return null;
      const brg = bearingDegrees(position, s.midpoint);
      if (reliableDirection && dist > 150 && angularDiffDeg(headingDeg!, brg) > 90) {
        return null;
      }
      const sc = screenings[s.id];
      const cf = confidences[s.id];
      return {
        segmentId: s.id,
        chainage: s.chainage,
        label: s.label,
        distanceM: Math.round(dist),
        screeningCategory: sc.category,
        screeningIndex: sc.screeningIndex,
        confidenceScore: cf.confidenceScore,
        requiresVerification: cf.requiresVerification,
        missingCriticalFields: cf.missingCriticalFields,
        isDemonstrationGeometry: s.isDemonstrationGeometry,
      } as RoadAheadSegmentNotice;
    })
    .filter((x): x is RoadAheadSegmentNotice => Boolean(x))
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, 5);

  return {
    hasReliableDirection: reliableDirection,
    directionMessage,
    upcomingJunctions,
    nearbyRoadShieldSegments,
  };
}
