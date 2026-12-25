export type ModuleId =
  | 'dashboard'
  | 'route'
  | 'guardian'
  | 'safety'
  | 'settings'
  | 'help'
  | 'admin'
  | 'map'
  | 'spatial'
  | 'screener'
  | 'confidence'
  | 'verification'
  | 'recommendations'
  | 'boq'
  | 'budget'
  | 'report';

export type ScreeningCategory = 'High' | 'Medium' | 'Low';
export type ConfidenceBand = 'High' | 'Moderate' | 'Low';

export type IndicatorKey =
  | 'sharpCurve'
  | 'junctionDensity'
  | 'alignmentChange'
  | 'activityProximity';

export type EvidenceFieldKey =
  | IndicatorKey
  | 'roadWidth'
  | 'sightDistance'
  | 'signCondition'
  | 'trafficVolume';

export type DataOrigin = 'simulated_desk' | 'field_verified' | 'unknown';

export interface IndicatorMeasurement {
  /** Normalized raw hazard input value; null means missing/unknown */
  value: number | null;
  unit: string;
  observedText: string;
  source: string;
  origin: DataOrigin;
  lastUpdated: string | null;
}

export interface EvidenceInput {
  status: 'verified' | 'simulated' | 'unknown';
  valueLabel: string;
  numericValue?: number | null;
  unit?: string;
  source: string;
  lastUpdated: string | null;
  isCurrent: boolean;
}

export interface RoadSegment {
  id: string;
  code: string;
  chainage: string;
  startKm: number;
  endKm: number;
  label: string;
  contextType: string;
  /** Synthetic demonstration coordinates [lat, lng] — NOT surveyed real-road geometry */
  coords: [number, number][];
  midpoint: [number, number];
  isDemonstrationGeometry: boolean;
  indicators: Record<IndicatorKey, IndicatorMeasurement>;
  evidence: Record<EvidenceFieldKey, EvidenceInput>;
  notes: string;
}

export interface ScreeningConfig {
  weights: Record<IndicatorKey, number>;
  highThreshold: number;
  mediumThreshold: number;
  confidenceThreshold: number;
  missingPolicy: 'renormalize' | 'conservative_zero';
}

export interface IndicatorScoreBreakdown {
  key: IndicatorKey;
  label: string;
  description: string;
  value: number | null;
  unit: string;
  observedText: string;
  source: string;
  origin: DataOrigin;
  isMissing: boolean;
  /** Raw configured weight (%) */
  configuredWeight: number;
  /** Effective weight used in scoring (%) */
  effectiveWeight: number;
  /** Normalized 0-100 indicator intensity (null if missing) */
  normalizedValue: number | null;
  /** Weighted contribution to the 0-100 Screening Index */
  contribution: number;
}

export interface ScreeningResult {
  segmentId: string;
  /** 0-100 Screening Index (NOT accident probability) */
  screeningIndex: number;
  category: ScreeningCategory;
  breakdown: IndicatorScoreBreakdown[];
  missingCount: number;
  availableWeightPct: number;
}

export interface EvidenceFieldBreakdown {
  key: EvidenceFieldKey;
  label: string;
  maxPoints: number;
  earnedPoints: number;
  status: 'verified' | 'simulated' | 'unknown';
  valueLabel: string;
  source: string;
  lastUpdated: string | null;
  isCurrent: boolean;
  multiplier: number;
}

export interface ConfidenceResult {
  segmentId: string;
  /** Separate 0-100 Evidence Confidence / Completeness Index */
  confidenceScore: number;
  band: ConfidenceBand;
  requiresVerification: boolean;
  missingCriticalFields: string[];
  unknownCount: number;
  verifiedCount: number;
  simulatedCount: number;
  breakdown: EvidenceFieldBreakdown[];
  rationale: string;
}

export type SignVisibilityOption = 'Good' | 'Partially Obscured' | 'Poor / Faded' | 'Missing';
export type SightObstructionOption =
  | 'None'
  | 'Overgrown Vegetation'
  | 'Sharp Bend / Terrain'
  | 'Built Structure / Hoarding'
  | 'Parked Vehicles / Encroachment';
export type NightVisibilityOption = 'Adequate' | 'Marginal' | 'Poor — No Delineators' | 'Unknown';

export interface InspectionRecord {
  id: string;
  segmentId: string;
  inspectorName: string;
  date: string;
  gpsLocation: string;
  isSyntheticGps: boolean;
  roadWidthM: number | null;
  sightDistanceM: number | null;
  trafficVolumePcu: number | null;
  signVisibility: SignVisibilityOption;
  sightObstruction: SightObstructionOption;
  nightVisibility: NightVisibilityOption;
  notes: string;
  photoDataUrl: string | null;
  photoCaption: string;
  isDemoRecord: boolean;
}

export type ApprovalStatus =
  | 'Proposed'
  | 'Approved for Study'
  | 'Hold — Verify First'
  | 'Deferred';

export interface InterventionCatalogItem {
  id: string;
  title: string;
  category: string;
  triggers: IndicatorKey[];
  minIndicatorScore: number;
  observedProblemTemplate: string;
  reasonTemplate: string;
  /** Verified Indian Roads Congress standard code & edition only */
  ircRef: string | null;
  ircTitle: string | null;
  ircEdition: string | null;
  ircVerificationNote: string;
  assumptions: string;
  boqDescription: string;
  unit: string;
  defaultQty: number;
  defaultQtyBasis: 'Assumed' | 'Measured';
  illustrativeRateInr: number;
  rateSource: string;
}

export interface SegmentRecommendation {
  recId: string;
  segmentId: string;
  catalogId: string;
  title: string;
  category: string;
  observedProblem: string;
  candidateIntervention: string;
  reason: string;
  triggeredBy: IndicatorKey[];
  ircRef: string | null;
  ircTitle: string | null;
  ircEdition: string | null;
  ircVerificationNote: string;
  assumptions: string;
  approvalStatus: ApprovalStatus;
  reviewerNote: string;
  evidenceGateWarning: boolean;
  boqDescription: string;
  unit: string;
  defaultQty: number;
  defaultQtyBasis: 'Assumed' | 'Measured';
  illustrativeRateInr: number;
  rateSource: string;
}

export interface RecommendationOverride {
  status: ApprovalStatus;
  reviewerNote: string;
  updatedAt: string;
}

export interface BoqItemOverride {
  quantity?: number;
  unitRateInr?: number;
  quantityBasis?: 'Assumed' | 'Measured';
}

export interface DraftBoqLine {
  lineId: string;
  recId: string;
  segmentId: string;
  segmentLabel: string;
  itemDescription: string;
  quantity: number;
  quantityBasis: 'Assumed' | 'Measured';
  unit: string;
  rateInr: number;
  amountInr: number;
  rateSource: string;
  approvalStatus: ApprovalStatus;
  isIllustrative: boolean;
  isUserEdited: boolean;
}

export type PrioritisationMode = 'cost_effective' | 'need_first';

export interface BudgetPackage {
  segmentId: string;
  segmentLabel: string;
  chainage: string;
  screeningIndex: number;
  screeningCategory: ScreeningCategory;
  confidenceScore: number;
  confidenceBand: ConfidenceBand;
  requiresVerification: boolean;
  packageCostInr: number;
  packageCostLakhs: number;
  interventionCount: number;
  interventionTitles: string[];
  indicatorsAddressed: string[];
  /** Explicit heuristic ranking index (NOT a proven safety benefit) */
  priorityIndex: number;
  rawNeedScore: number;
  rank: number;
  selected: boolean;
  status: 'Selected' | 'Exceeds Budget' | 'Deferred — Verify First';
  cumulativeCostInr: number;
  selectionReason: string;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  category: 'Inspection' | 'Screening' | 'Approval' | 'BOQ' | 'Budget' | 'System';
  summary: string;
  segmentId?: string;
}

export interface ScreeningSnapshot {
  id: string;
  timestamp: string;
  reason: string;
  avgScreening: number;
  avgConfidence: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  verificationCount: number;
}

export type MapMode = '3d' | '2d';
export type MapBasemap = 'street' | 'satellite' | 'schematic';

export interface MapPreferences {
  defaultMode: MapMode;
  defaultBasemap: MapBasemap;
  enableTerrain: boolean;
  showExtrusions: boolean;
  showActivityProxies: boolean;
}

export interface RoadShieldState {
  version: number;
  config: ScreeningConfig;
  inspections: InspectionRecord[];
  recommendationOverrides: Record<string, RecommendationOverride>;
  boqOverrides: Record<string, BoqItemOverride>;
  budgetInr: number;
  prioritisationMode: PrioritisationMode;
  deferLowConfidenceInBudget: boolean;
  selectedSegmentId: string;
  activity: ActivityEntry[];
  screeningHistory: ScreeningSnapshot[];
  mapPreferences: MapPreferences;
}
