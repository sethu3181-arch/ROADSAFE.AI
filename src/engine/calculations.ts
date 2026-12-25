import { INTERVENTION_CATALOGUE } from '../data/pilotCorridor';
import {
  BoqItemOverride,
  BudgetPackage,
  ConfidenceBand,
  ConfidenceResult,
  DraftBoqLine,
  EvidenceFieldBreakdown,
  EvidenceFieldKey,
  IndicatorKey,
  IndicatorScoreBreakdown,
  InspectionRecord,
  PrioritisationMode,
  RecommendationOverride,
  RoadSegment,
  ScreeningCategory,
  ScreeningConfig,
  ScreeningResult,
  SegmentRecommendation,
} from '../types/roadshield';

export const INDICATOR_META: Record<
  IndicatorKey,
  { label: string; shortLabel: string; description: string; maxRawForNorm: number }
> = {
  sharpCurve: {
    label: 'Sharp Curve Indicator',
    shortLabel: 'Sharp Curve',
    description: 'Proxy index for horizontal curvature sharpness along the 1 km alignment (0–100 scale).',
    maxRawForNorm: 100,
  },
  junctionDensity: {
    label: 'Mapped Junction Density',
    shortLabel: 'Junctions',
    description: 'Count of mapped side-road or farm-track junctions per km (scaled linearly, 6+/km = 100).',
    maxRawForNorm: 6,
  },
  alignmentChange: {
    label: 'Abrupt Mapped Alignment Change',
    shortLabel: 'Alignment Shift',
    description: 'Cumulative heading change / narrowing proxy per km (scaled linearly, 100 deg/km = 100).',
    maxRawForNorm: 100,
  },
  activityProximity: {
    label: 'School / Village Activity Proximity',
    shortLabel: 'Activity Zone',
    description: 'Proximity index to mapped schools, bus stops, markets, or village clusters (0–100 scale).',
    maxRawForNorm: 100,
  },
};

export const EVIDENCE_FIELD_META: Record<
  EvidenceFieldKey,
  { label: string; shortLabel: string; weight: number; critical: boolean }
> = {
  sharpCurve: { label: 'Sharp Curve Geometry', shortLabel: 'Curve', weight: 14, critical: false },
  junctionDensity: { label: 'Junction Count', shortLabel: 'Junctions', weight: 12, critical: false },
  alignmentChange: { label: 'Alignment Change', shortLabel: 'Alignment', weight: 12, critical: false },
  activityProximity: { label: 'Activity Area Proximity', shortLabel: 'Activity', weight: 10, critical: false },
  roadWidth: { label: 'Road Width', shortLabel: 'Width', weight: 15, critical: true },
  sightDistance: { label: 'Sight Distance', shortLabel: 'Sight Dist.', weight: 15, critical: true },
  signCondition: { label: 'Sign Condition', shortLabel: 'Signs', weight: 12, critical: true },
  trafficVolume: { label: 'Traffic Volume', shortLabel: 'Traffic', weight: 10, critical: true },
};

const INDICATOR_KEYS: IndicatorKey[] = [
  'sharpCurve',
  'junctionDensity',
  'alignmentChange',
  'activityProximity',
];

const EVIDENCE_KEYS: EvidenceFieldKey[] = [
  'sharpCurve',
  'junctionDensity',
  'alignmentChange',
  'activityProximity',
  'roadWidth',
  'sightDistance',
  'signCondition',
  'trafficVolume',
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Merges latest user-submitted / demo inspection observations directly onto the
 * base pilot segment evidence so all modules stay deterministically in sync.
 */
export function applyInspectionsToSegment(
  baseSegment: RoadSegment,
  inspections: InspectionRecord[],
): RoadSegment {
  const segInspections = inspections
    .filter((i) => i.segmentId === baseSegment.id)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  if (segInspections.length === 0) return baseSegment;

  const latest = segInspections[0];
  const refNow = new Date('2026-12-25').getTime();
  const inspTime = new Date(latest.date).getTime();
  const isCurrent = !Number.isNaN(inspTime) && (refNow - inspTime) / (1000 * 60 * 60 * 24) <= 365;
  const sourceLabel = latest.isDemoRecord
    ? `Demo Inspection (${latest.date})`
    : `Field Inspection (${latest.date})`;

  const evidence = { ...baseSegment.evidence };

  if (latest.roadWidthM !== null && latest.roadWidthM > 0) {
    evidence.roadWidth = {
      status: 'verified',
      valueLabel: `${latest.roadWidthM.toFixed(1)} m (Verified)`,
      numericValue: latest.roadWidthM,
      unit: 'm',
      source: sourceLabel,
      lastUpdated: latest.date,
      isCurrent,
    };
  }

  if (latest.sightDistanceM !== null && latest.sightDistanceM > 0) {
    evidence.sightDistance = {
      status: 'verified',
      valueLabel: `${Math.round(latest.sightDistanceM)} m (${latest.sightObstruction === 'None' ? 'Clear' : latest.sightObstruction})`,
      numericValue: latest.sightDistanceM,
      unit: 'm',
      source: sourceLabel,
      lastUpdated: latest.date,
      isCurrent,
    };
  }

  if (latest.signVisibility) {
    evidence.signCondition = {
      status: 'verified',
      valueLabel: `${latest.signVisibility}`,
      source: sourceLabel,
      lastUpdated: latest.date,
      isCurrent,
    };
  }

  if (latest.trafficVolumePcu !== null && latest.trafficVolumePcu > 0) {
    evidence.trafficVolume = {
      status: 'verified',
      valueLabel: `${Math.round(latest.trafficVolumePcu)} PCU/day (Verified)`,
      numericValue: latest.trafficVolumePcu,
      unit: 'PCU/day',
      source: sourceLabel,
      lastUpdated: latest.date,
      isCurrent,
    };
  }

  // Submitting a field inspection also verifies desk screening context observations
  const indicators = { ...baseSegment.indicators };
  INDICATOR_KEYS.forEach((k) => {
    if (indicators[k].value !== null && indicators[k].origin === 'simulated_desk') {
      evidence[k] = {
        ...evidence[k],
        status: 'verified',
        source: `${sourceLabel} · Desk input checked`,
        lastUpdated: latest.date,
        isCurrent,
      };
    }
  });

  return {
    ...baseSegment,
    indicators,
    evidence,
  };
}

/**
 * Deterministic weighted Screening Index (0–100).
 * Explicitly NOT an accident probability or crash prediction.
 */
export function computeScreeningScore(
  segment: RoadSegment,
  config: ScreeningConfig,
): ScreeningResult {
  const totalConfiguredWeight = INDICATOR_KEYS.reduce(
    (sum, k) => sum + Math.max(0, config.weights[k]),
    0,
  );
  const safeTotal = totalConfiguredWeight > 0 ? totalConfiguredWeight : 1;

  const availableConfiguredWeight = INDICATOR_KEYS.reduce((sum, k) => {
    const val = segment.indicators[k].value;
    return val === null ? sum : sum + Math.max(0, config.weights[k]);
  }, 0);

  const missingCount = INDICATOR_KEYS.filter((k) => segment.indicators[k].value === null).length;
  const availableWeightPct = round1((availableConfiguredWeight / safeTotal) * 100);

  const breakdown: IndicatorScoreBreakdown[] = INDICATOR_KEYS.map((key) => {
    const meta = INDICATOR_META[key];
    const measurement = segment.indicators[key];
    const rawWeight = Math.max(0, config.weights[key]);
    const configuredWeightPct = (rawWeight / safeTotal) * 100;
    const isMissing = measurement.value === null;

    const val = measurement.value;
    if (val === null) {
      return {
        key,
        label: meta.label,
        description: meta.description,
        value: null,
        unit: measurement.unit,
        observedText: measurement.observedText,
        source: measurement.source,
        origin: measurement.origin,
        isMissing: true,
        configuredWeight: round1(configuredWeightPct),
        effectiveWeight: 0,
        normalizedValue: null,
        contribution: 0,
      };
    }

    const normalized = clamp((val / meta.maxRawForNorm) * 100, 0, 100);
    const effectiveWeightPct =
      config.missingPolicy === 'renormalize' && availableConfiguredWeight > 0
        ? (rawWeight / availableConfiguredWeight) * 100
        : configuredWeightPct;

    const contribution = (normalized * effectiveWeightPct) / 100;

    return {
      key,
      label: meta.label,
      description: meta.description,
      value: measurement.value,
      unit: measurement.unit,
      observedText: measurement.observedText,
      source: measurement.source,
      origin: measurement.origin,
      isMissing: false,
      configuredWeight: round1(configuredWeightPct),
      effectiveWeight: round1(effectiveWeightPct),
      normalizedValue: round1(normalized),
      contribution: round1(contribution),
    };
  });

  const screeningIndex = round1(
    clamp(breakdown.reduce((sum, b) => sum + b.contribution, 0), 0, 100),
  );

  let category: ScreeningCategory = 'Low';
  if (screeningIndex >= config.highThreshold) category = 'High';
  else if (screeningIndex >= config.mediumThreshold) category = 'Medium';

  return {
    segmentId: segment.id,
    screeningIndex,
    category,
    breakdown,
    missingCount,
    availableWeightPct,
  };
}

/**
 * Separate 0–100 Evidence Confidence / Completeness calculation.
 * Evaluates availability, recency (<=365 days), and verification status.
 * Low confidence explicitly triggers field verification instead of automatic intervention.
 */
export function computeEvidenceConfidence(
  segment: RoadSegment,
  confidenceThreshold: number,
): ConfidenceResult {
  let verifiedCount = 0;
  let simulatedCount = 0;
  let unknownCount = 0;
  const missingCriticalFields: string[] = [];

  const breakdown: EvidenceFieldBreakdown[] = EVIDENCE_KEYS.map((key) => {
    const meta = EVIDENCE_FIELD_META[key];
    const field = segment.evidence[key];

    let multiplier = 0;
    if (field.status === 'verified') {
      multiplier = field.isCurrent ? 1.0 : 0.75;
      verifiedCount += 1;
    } else if (field.status === 'simulated') {
      multiplier = field.isCurrent ? 0.45 : 0.3;
      simulatedCount += 1;
    } else {
      multiplier = 0;
      unknownCount += 1;
      if (meta.critical) {
        missingCriticalFields.push(meta.label);
      }
    }

    const earnedPoints = round1(meta.weight * multiplier);

    return {
      key,
      label: meta.label,
      maxPoints: meta.weight,
      earnedPoints,
      status: field.status,
      valueLabel: field.valueLabel,
      source: field.source,
      lastUpdated: field.lastUpdated,
      isCurrent: field.isCurrent,
      multiplier,
    };
  });

  const confidenceScore = round1(
    clamp(breakdown.reduce((sum, b) => sum + b.earnedPoints, 0), 0, 100),
  );

  let band: ConfidenceBand = 'Low';
  if (confidenceScore >= 75) band = 'High';
  else if (confidenceScore >= confidenceThreshold) band = 'Moderate';

  const requiresVerification = confidenceScore < confidenceThreshold || missingCriticalFields.length >= 2;

  let rationale = '';
  if (requiresVerification) {
    if (missingCriticalFields.length > 0) {
      rationale = `Missing ${missingCriticalFields.join(', ')}. Field verification is required before physical intervention approval.`;
    } else {
      rationale = `Confidence score (${confidenceScore}/100) is below the ${confidenceThreshold} threshold due to desk-simulated or outdated inputs.`;
    }
  } else {
    rationale = `Sufficient current field-verified inputs (${verifiedCount}/8 verified) to support preliminary engineering review.`;
  }

  return {
    segmentId: segment.id,
    confidenceScore,
    band,
    requiresVerification,
    missingCriticalFields,
    unknownCount,
    verifiedCount,
    simulatedCount,
    breakdown,
    rationale,
  };
}

/**
 * Generates candidate engineering recommendations for a segment from the curated
 * IRC-verified catalogue based on active indicator thresholds.
 */
export function buildSegmentRecommendations(
  segment: RoadSegment,
  screening: ScreeningResult,
  confidence: ConfidenceResult,
  overrides: Record<string, RecommendationOverride>,
): SegmentRecommendation[] {
  const scoreMap = Object.fromEntries(
    screening.breakdown.map((b) => [b.key, b.normalizedValue ?? 0]),
  ) as Record<IndicatorKey, number>;

  const recs: SegmentRecommendation[] = [];

  for (const item of INTERVENTION_CATALOGUE) {
    let triggeredBy: IndicatorKey[] = [];

    if (item.id === 'INT-AUDIT') {
      if (screening.screeningIndex >= item.minIndicatorScore || (screening.screeningIndex >= 50 && confidence.requiresVerification)) {
        triggeredBy = screening.breakdown
          .filter((b) => !b.isMissing && (b.normalizedValue ?? 0) >= 55)
          .map((b) => b.key);
      }
    } else {
      triggeredBy = item.triggers.filter((k) => scoreMap[k] >= item.minIndicatorScore);
    }

    if (triggeredBy.length === 0) continue;

    const recId = `${segment.id}::${item.id}`;
    const override = overrides[recId];

    // If evidence confidence is low, default status flags verification hold (never auto-approve physical work)
    const defaultStatus =
      confidence.requiresVerification && item.id !== 'INT-AUDIT'
        ? 'Hold — Verify First'
        : 'Proposed';

    recs.push({
      recId,
      segmentId: segment.id,
      catalogId: item.id,
      title: item.title,
      category: item.category,
      observedProblem: `${item.observedProblemTemplate} (Triggered by: ${triggeredBy
        .map((k) => `${INDICATOR_META[k].shortLabel} ${Math.round(scoreMap[k])}/100`)
        .join(', ')})`,
      candidateIntervention: item.title,
      reason: item.reasonTemplate,
      triggeredBy,
      ircRef: item.ircRef,
      ircTitle: item.ircTitle,
      ircEdition: item.ircEdition,
      ircVerificationNote: item.ircVerificationNote,
      assumptions: item.assumptions,
      approvalStatus: override?.status ?? defaultStatus,
      reviewerNote: override?.reviewerNote ?? '',
      evidenceGateWarning: confidence.requiresVerification && item.id !== 'INT-AUDIT',
      boqDescription: item.boqDescription,
      unit: item.unit,
      defaultQty: item.defaultQty,
      defaultQtyBasis: item.defaultQtyBasis,
      illustrativeRateInr: item.illustrativeRateInr,
      rateSource: item.rateSource,
    });
  }

  return recs;
}

/**
 * Generates preliminary Draft BOQ lines from active recommendations.
 * Explicitly illustrative and NOT tender-ready.
 */
export function buildDraftBoq(
  segments: RoadSegment[],
  recommendations: SegmentRecommendation[],
  overrides: Record<string, BoqItemOverride>,
): DraftBoqLine[] {
  const segMap = new Map(segments.map((s) => [s.id, s]));

  return recommendations
    .filter((rec) => rec.approvalStatus !== 'Deferred')
    .map((rec) => {
      const ov = overrides[rec.recId];
      const quantity = ov?.quantity !== undefined && ov.quantity >= 0 ? ov.quantity : rec.defaultQty;
      const rateInr =
        ov?.unitRateInr !== undefined && ov.unitRateInr >= 0 ? ov.unitRateInr : rec.illustrativeRateInr;
      const quantityBasis = ov?.quantityBasis ?? rec.defaultQtyBasis;
      const seg = segMap.get(rec.segmentId);

      return {
        lineId: `BOQ-${rec.segmentId}-${rec.catalogId.replace('INT-', '')}`,
        recId: rec.recId,
        segmentId: rec.segmentId,
        segmentLabel: seg ? `${seg.chainage} · ${seg.label}` : rec.segmentId,
        itemDescription: rec.boqDescription,
        quantity,
        quantityBasis,
        unit: rec.unit,
        rateInr,
        amountInr: Math.round(quantity * rateInr),
        rateSource: rec.rateSource,
        approvalStatus: rec.approvalStatus,
        isIllustrative: true,
        isUserEdited: ov !== undefined,
      };
    });
}

/**
 * Transparent greedy baseline budget prioritisation using an explicitly
 * documented heuristic Priority Index (NOT a proven safety benefit).
 *
 * Priority Index formula:
 *   Evidence Factor E = 0.50 + 0.50 * (ConfidenceScore / 100)
 *   Coverage Bonus  B = 1 + 0.15 * Math.max(0, UniqueIndicatorsAddressed - 1)
 *   Need Score      N = ScreeningIndex * E * B
 *   Priority Index    = N / Math.max(PackageCostInLakhs, 0.5)
 */
export function prioritiseBudget(
  segments: RoadSegment[],
  screenings: Record<string, ScreeningResult>,
  confidences: Record<string, ConfidenceResult>,
  recommendations: SegmentRecommendation[],
  boqLines: DraftBoqLine[],
  budgetInr: number,
  mode: PrioritisationMode,
  deferLowConfidence: boolean,
): BudgetPackage[] {
  const packages: BudgetPackage[] = [];

  for (const seg of segments) {
    const segRecs = recommendations.filter(
      (r) => r.segmentId === seg.id && r.approvalStatus !== 'Deferred',
    );
    const segBoq = boqLines.filter((b) => b.segmentId === seg.id);

    if (segRecs.length === 0 || segBoq.length === 0) continue;

    const packageCostInr = segBoq.reduce((sum, l) => sum + l.amountInr, 0);
    const packageCostLakhs = packageCostInr / 100000;
    const screening = screenings[seg.id];
    const confidence = confidences[seg.id];

    const uniqueIndicators = Array.from(
      new Set(segRecs.flatMap((r) => r.triggeredBy.map((k) => INDICATOR_META[k].shortLabel))),
    );

    const evidenceFactor = 0.5 + 0.5 * (confidence.confidenceScore / 100);
    const coverageBonus = 1 + 0.15 * Math.max(0, uniqueIndicators.length - 1);
    const rawNeedScore = round1(screening.screeningIndex * evidenceFactor * coverageBonus);
    const priorityIndex = round1(rawNeedScore / Math.max(packageCostLakhs, 0.5));

    packages.push({
      segmentId: seg.id,
      segmentLabel: seg.label,
      chainage: seg.chainage,
      screeningIndex: screening.screeningIndex,
      screeningCategory: screening.category,
      confidenceScore: confidence.confidenceScore,
      confidenceBand: confidence.band,
      requiresVerification: confidence.requiresVerification,
      packageCostInr,
      packageCostLakhs: Math.round(packageCostLakhs * 100) / 100,
      interventionCount: segRecs.length,
      interventionTitles: segRecs.map((r) => r.title),
      indicatorsAddressed: uniqueIndicators,
      priorityIndex,
      rawNeedScore,
      rank: 0,
      selected: false,
      status: 'Exceeds Budget',
      cumulativeCostInr: 0,
      selectionReason: '',
    });
  }

  // Sort deterministically based on chosen greedy ranking mode
  packages.sort((a, b) => {
    const primaryA = mode === 'cost_effective' ? a.priorityIndex : a.rawNeedScore;
    const primaryB = mode === 'cost_effective' ? b.priorityIndex : b.rawNeedScore;
    if (primaryB !== primaryA) return primaryB - primaryA;
    if (b.screeningIndex !== a.screeningIndex) return b.screeningIndex - a.screeningIndex;
    return a.segmentId.localeCompare(b.segmentId);
  });

  let remaining = Math.max(0, budgetInr);
  let cumulative = 0;

  return packages.map((pkg, idx) => {
    const rank = idx + 1;
    if (deferLowConfidence && pkg.requiresVerification) {
      return {
        ...pkg,
        rank,
        selected: false,
        status: 'Deferred — Verify First',
        cumulativeCostInr: cumulative,
        selectionReason: `Evidence confidence ${pkg.confidenceScore}/100 is below threshold — held for field verification before budget allocation.`,
      };
    }

    if (pkg.packageCostInr <= remaining) {
      remaining -= pkg.packageCostInr;
      cumulative += pkg.packageCostInr;
      const metricText =
        mode === 'cost_effective'
          ? `Priority Index ${pkg.priorityIndex.toFixed(1)}/₹L`
          : `Need Score ${pkg.rawNeedScore.toFixed(1)}`;
      return {
        ...pkg,
        rank,
        selected: true,
        status: 'Selected',
        cumulativeCostInr: cumulative,
        selectionReason: `Fits remaining budget (${metricText}; ${pkg.indicatorsAddressed.length} indicator(s); ${pkg.confidenceBand.toLowerCase()} evidence).`,
      };
    }

    return {
      ...pkg,
      rank,
      selected: false,
      status: 'Exceeds Budget',
      cumulativeCostInr: cumulative,
      selectionReason: `Package cost ₹${pkg.packageCostLakhs.toFixed(2)}L exceeds remaining balance ₹${(remaining / 100000).toFixed(2)}L.`,
    };
  });
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatLakhs(amountInr: number): string {
  return `₹${(amountInr / 100000).toFixed(2)} L`;
}
