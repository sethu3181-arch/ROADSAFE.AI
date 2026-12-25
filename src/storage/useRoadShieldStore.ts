import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_BUDGET_INR,
  DEFAULT_SCREENING_CONFIG,
  INITIAL_ACTIVITY,
  INITIAL_INSPECTIONS,
  INITIAL_RECOMMENDATION_OVERRIDES,
  createInitialPilotSegments,
} from '../data/pilotCorridor';
import {
  applyInspectionsToSegment,
  buildDraftBoq,
  buildSegmentRecommendations,
  computeEvidenceConfidence,
  computeScreeningScore,
  prioritiseBudget,
} from '../engine/calculations';
import {
  ActivityEntry,
  ApprovalStatus,
  BoqItemOverride,
  ConfidenceResult,
  InspectionRecord,
  MapPreferences,
  PrioritisationMode,
  RoadShieldState,
  ScreeningConfig,
  ScreeningResult,
  ScreeningSnapshot,
} from '../types/roadshield';

const STORAGE_KEY = 'roadshield_ai_pilot_state_v1';
const STATE_VERSION = 1;

const DEFAULT_MAP_PREFS: MapPreferences = {
  defaultMode: '3d',
  defaultBasemap: 'street',
  enableTerrain: true,
  showExtrusions: true,
  showActivityProxies: true,
};

function nowTimestamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function buildSnapshot(
  reason: string,
  config: ScreeningConfig,
  inspections: InspectionRecord[],
  timestamp?: string,
): ScreeningSnapshot {
  const segs = createInitialPilotSegments().map((seg) =>
    applyInspectionsToSegment(seg, inspections),
  );
  const screenings = segs.map((s) => computeScreeningScore(s, config));
  const confidences = segs.map((s) =>
    computeEvidenceConfidence(s, config.confidenceThreshold),
  );
  const avgScreening =
    Math.round(
      (screenings.reduce((sum, r) => sum + r.screeningIndex, 0) / segs.length) * 10,
    ) / 10;
  const avgConfidence =
    Math.round(
      (confidences.reduce((sum, r) => sum + r.confidenceScore, 0) / segs.length) * 10,
    ) / 10;

  return {
    id: `SNAP-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    timestamp: timestamp ?? nowTimestamp(),
    reason,
    avgScreening,
    avgConfidence,
    highCount: screenings.filter((r) => r.category === 'High').length,
    mediumCount: screenings.filter((r) => r.category === 'Medium').length,
    lowCount: screenings.filter((r) => r.category === 'Low').length,
    verificationCount: confidences.filter((r) => r.requiresVerification).length,
  };
}

function createDefaultHistory(): ScreeningSnapshot[] {
  const baseConfig = DEFAULT_SCREENING_CONFIG;
  return [
    buildSnapshot('Initial desk screening (pre-demo inspection)', baseConfig, [], '2026-12-10 09:00'),
    buildSnapshot(
      'Demo field inspection logged on RS-04',
      baseConfig,
      INITIAL_INSPECTIONS,
      '2026-12-12 10:45',
    ),
  ];
}

function createDefaultState(): RoadShieldState {
  return {
    version: STATE_VERSION,
    config: {
      ...DEFAULT_SCREENING_CONFIG,
      weights: { ...DEFAULT_SCREENING_CONFIG.weights },
    },
    inspections: INITIAL_INSPECTIONS,
    recommendationOverrides: { ...INITIAL_RECOMMENDATION_OVERRIDES },
    boqOverrides: {},
    budgetInr: DEFAULT_BUDGET_INR,
    prioritisationMode: 'cost_effective',
    deferLowConfidenceInBudget: true,
    selectedSegmentId: 'RS-04',
    activity: INITIAL_ACTIVITY,
    screeningHistory: createDefaultHistory(),
    mapPreferences: { ...DEFAULT_MAP_PREFS },
  };
}

function loadInitialState(): RoadShieldState {
  if (typeof window === 'undefined') return createDefaultState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<RoadShieldState>;
    if (!parsed || parsed.version !== STATE_VERSION) return createDefaultState();
    const defaults = createDefaultState();
    return {
      ...defaults,
      ...parsed,
      config: {
        ...defaults.config,
        ...(parsed.config ?? {}),
        weights: {
          ...defaults.config.weights,
          ...(parsed.config?.weights ?? {}),
        },
      },
      inspections: Array.isArray(parsed.inspections) ? parsed.inspections : defaults.inspections,
      recommendationOverrides: parsed.recommendationOverrides ?? defaults.recommendationOverrides,
      boqOverrides: parsed.boqOverrides ?? defaults.boqOverrides,
      activity: Array.isArray(parsed.activity) ? parsed.activity : defaults.activity,
      screeningHistory:
        Array.isArray(parsed.screeningHistory) && parsed.screeningHistory.length > 0
          ? parsed.screeningHistory
          : defaults.screeningHistory,
      mapPreferences: {
        ...defaults.mapPreferences,
        ...(parsed.mapPreferences ?? {}),
      },
    };
  } catch {
    return createDefaultState();
  }
}

export function useRoadShieldStore() {
  const [state, setState] = useState<RoadShieldState>(loadInitialState);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setStorageWarning(null);
    } catch {
      setStorageWarning(
        'Local browser storage is full (for example, from large photos). Recent changes stay active for this session.',
      );
    }
  }, [state]);

  const appendActivity = useCallback(
    (
      prev: RoadShieldState,
      category: ActivityEntry['category'],
      summary: string,
      segmentId?: string,
    ): ActivityEntry[] => {
      const entry: ActivityEntry = {
        id: `ACT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: nowTimestamp(),
        category,
        summary,
        segmentId,
      };
      return [entry, ...prev.activity].slice(0, 50);
    },
    [],
  );

  // Derived deterministic dataset computed cleanly whenever inputs change
  const derived = useMemo(() => {
    const baseSegments = createInitialPilotSegments();
    const segments = baseSegments.map((seg) => applyInspectionsToSegment(seg, state.inspections));

    const screenings: Record<string, ScreeningResult> = {};
    const confidences: Record<string, ConfidenceResult> = {};

    for (const seg of segments) {
      screenings[seg.id] = computeScreeningScore(seg, state.config);
      confidences[seg.id] = computeEvidenceConfidence(seg, state.config.confidenceThreshold);
    }

    const recommendations = segments.flatMap((seg) =>
      buildSegmentRecommendations(
        seg,
        screenings[seg.id],
        confidences[seg.id],
        state.recommendationOverrides,
      ),
    );

    const boqLines = buildDraftBoq(segments, recommendations, state.boqOverrides);

    const budgetPackages = prioritiseBudget(
      segments,
      screenings,
      confidences,
      recommendations,
      boqLines,
      state.budgetInr,
      state.prioritisationMode,
      state.deferLowConfidenceInBudget,
    );

    const highCount = segments.filter((s) => screenings[s.id].category === 'High').length;
    const mediumCount = segments.filter((s) => screenings[s.id].category === 'Medium').length;
    const lowCount = segments.filter((s) => screenings[s.id].category === 'Low').length;
    const verificationRequiredCount = segments.filter(
      (s) => confidences[s.id].requiresVerification,
    ).length;
    const approvedInterventionCount = recommendations.filter(
      (r) => r.approvalStatus === 'Approved for Study',
    ).length;
    const holdInterventionCount = recommendations.filter(
      (r) => r.approvalStatus === 'Hold — Verify First',
    ).length;
    const avgConfidence =
      Math.round(
        (segments.reduce((sum, s) => sum + confidences[s.id].confidenceScore, 0) / segments.length) *
          10,
      ) / 10;
    const avgScreening =
      Math.round(
        (segments.reduce((sum, s) => sum + screenings[s.id].screeningIndex, 0) / segments.length) *
          10,
      ) / 10;
    const totalBoqInr = boqLines.reduce((sum, l) => sum + l.amountInr, 0);
    const allocatedInr = budgetPackages
      .filter((p) => p.selected)
      .reduce((sum, p) => sum + p.packageCostInr, 0);

    return {
      segments,
      screenings,
      confidences,
      recommendations,
      boqLines,
      budgetPackages,
      summary: {
        totalSegments: segments.length,
        highCount,
        mediumCount,
        lowCount,
        verificationRequiredCount,
        approvedInterventionCount,
        holdInterventionCount,
        avgConfidence,
        avgScreening,
        totalBoqInr,
        allocatedInr,
        remainingBudgetInr: Math.max(0, state.budgetInr - allocatedInr),
        selectedPackageCount: budgetPackages.filter((p) => p.selected).length,
      },
    };
  }, [state]);

  const setSelectedSegmentId = useCallback((segmentId: string) => {
    setState((prev) => ({ ...prev, selectedSegmentId: segmentId }));
  }, []);

  const updateScreeningConfig = useCallback(
    (nextConfig: ScreeningConfig, logMessage?: string) => {
      setState((prev) => ({
        ...prev,
        config: nextConfig,
        activity: logMessage ? appendActivity(prev, 'Screening', logMessage) : prev.activity,
        screeningHistory: logMessage
          ? [...prev.screeningHistory, buildSnapshot(logMessage, nextConfig, prev.inspections)].slice(-16)
          : prev.screeningHistory,
      }));
    },
    [appendActivity],
  );

  const recordScreeningSnapshot = useCallback(
    (reason: string) => {
      setState((prev) => ({
        ...prev,
        screeningHistory: [
          ...prev.screeningHistory,
          buildSnapshot(reason, prev.config, prev.inspections),
        ].slice(-16),
        activity: appendActivity(prev, 'Screening', `Saved screening snapshot: ${reason}`),
      }));
    },
    [appendActivity],
  );

  const resetScreeningConfig = useCallback(() => {
    setState((prev) => {
      const nextCfg = {
        ...DEFAULT_SCREENING_CONFIG,
        weights: { ...DEFAULT_SCREENING_CONFIG.weights },
      };
      return {
        ...prev,
        config: nextCfg,
        activity: appendActivity(prev, 'Screening', 'Reset screening weights and thresholds to pilot defaults.'),
        screeningHistory: [
          ...prev.screeningHistory,
          buildSnapshot('Reset screening weights to defaults', nextCfg, prev.inspections),
        ].slice(-16),
      };
    });
  }, [appendActivity]);

  const addInspection = useCallback(
    (record: Omit<InspectionRecord, 'id' | 'isDemoRecord'>) => {
      const id = `INSP-${record.segmentId}-${Date.now().toString().slice(-5)}`;
      const fullRecord: InspectionRecord = {
        ...record,
        id,
        isDemoRecord: false,
      };
      setState((prev) => {
        const nextInspections = [fullRecord, ...prev.inspections];
        return {
          ...prev,
          inspections: nextInspections,
          selectedSegmentId: record.segmentId,
          screeningHistory: [
            ...prev.screeningHistory,
            buildSnapshot(`Field inspection submitted (${record.segmentId})`, prev.config, nextInspections),
          ].slice(-16),
          activity: appendActivity(
            prev,
            'Inspection',
            `Submitted field inspection for ${record.segmentId} (${record.roadWidthM ? `${record.roadWidthM.toFixed(1)} m width` : 'width pending'}, signs: ${record.signVisibility}).`,
            record.segmentId,
          ),
        };
      });
      return id;
    },
    [appendActivity],
  );

  const deleteInspection = useCallback(
    (inspectionId: string) => {
      setState((prev) => {
        const target = prev.inspections.find((i) => i.id === inspectionId);
        const nextInspections = prev.inspections.filter((i) => i.id !== inspectionId);
        return {
          ...prev,
          inspections: nextInspections,
          screeningHistory: target
            ? [
                ...prev.screeningHistory,
                buildSnapshot(`Removed inspection ${inspectionId}`, prev.config, nextInspections),
              ].slice(-16)
            : prev.screeningHistory,
          activity: target
            ? appendActivity(
                prev,
                'Inspection',
                `Removed inspection record ${inspectionId} from ${target.segmentId}.`,
                target.segmentId,
              )
            : prev.activity,
        };
      });
    },
    [appendActivity],
  );

  const updateRecommendationApproval = useCallback(
    (recId: string, status: ApprovalStatus, reviewerNote: string) => {
      const segmentId = recId.split('::')[0];
      setState((prev) => ({
        ...prev,
        recommendationOverrides: {
          ...prev.recommendationOverrides,
          [recId]: {
            status,
            reviewerNote,
            updatedAt: nowTimestamp().slice(0, 10),
          },
        },
        activity: appendActivity(
          prev,
          'Approval',
          `Updated recommendation ${recId.replace('::', ' / ')} status to "${status}".`,
          segmentId,
        ),
      }));
    },
    [appendActivity],
  );

  const updateBoqOverride = useCallback(
    (recId: string, patch: BoqItemOverride) => {
      const segmentId = recId.split('::')[0];
      setState((prev) => {
        const existing = prev.boqOverrides[recId] ?? {};
        return {
          ...prev,
          boqOverrides: {
            ...prev.boqOverrides,
            [recId]: { ...existing, ...patch },
          },
          activity: appendActivity(
            prev,
            'BOQ',
            `Adjusted draft BOQ line for ${segmentId} (${recId.split('::')[1] ?? ''}).`,
            segmentId,
          ),
        };
      });
    },
    [appendActivity],
  );

  const resetBoqOverrides = useCallback(() => {
    setState((prev) => ({
      ...prev,
      boqOverrides: {},
      activity: appendActivity(prev, 'BOQ', 'Reset all Draft BOQ quantities and illustrative rates to defaults.'),
    }));
  }, [appendActivity]);

  const setBudgetSettings = useCallback(
    (budgetInr: number, mode?: PrioritisationMode, deferLowConfidence?: boolean) => {
      setState((prev) => ({
        ...prev,
        budgetInr: Math.max(0, budgetInr),
        prioritisationMode: mode ?? prev.prioritisationMode,
        deferLowConfidenceInBudget: deferLowConfidence ?? prev.deferLowConfidenceInBudget,
      }));
    },
    [],
  );

  const logBudgetSnapshot = useCallback(
    (budgetInr: number) => {
      setState((prev) => ({
        ...prev,
        activity: appendActivity(
          prev,
          'Budget',
          `Ran greedy prioritisation for ₹${(budgetInr / 100000).toFixed(2)} Lakhs budget.`,
        ),
      }));
    },
    [appendActivity],
  );

  const updateMapPreferences = useCallback((patch: Partial<MapPreferences>) => {
    setState((prev) => ({
      ...prev,
      mapPreferences: { ...prev.mapPreferences, ...patch },
    }));
  }, []);

  const exportBackupJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roadshield_ai_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [state]);

  const importBackupJson = useCallback(
    (rawJson: string): { ok: boolean; message: string } => {
      try {
        const parsed = JSON.parse(rawJson) as Partial<RoadShieldState>;
        if (!parsed || typeof parsed !== 'object' || parsed.version !== STATE_VERSION) {
          return { ok: false, message: 'Invalid backup file format or incompatible version.' };
        }
        const defaults = createDefaultState();
        setState({
          ...defaults,
          ...parsed,
          config: {
            ...defaults.config,
            ...(parsed.config ?? {}),
            weights: {
              ...defaults.config.weights,
              ...(parsed.config?.weights ?? {}),
            },
          },
          inspections: Array.isArray(parsed.inspections) ? parsed.inspections : defaults.inspections,
          activity: appendActivity(
            { ...defaults, ...parsed } as RoadShieldState,
            'System',
            'Imported workspace JSON backup.',
          ),
          mapPreferences: {
            ...defaults.mapPreferences,
            ...(parsed.mapPreferences ?? {}),
          },
        });
        return { ok: true, message: 'Workspace backup restored successfully.' };
      } catch {
        return { ok: false, message: 'Could not parse JSON backup file.' };
      }
    },
    [appendActivity],
  );

  const resetAllData = useCallback(() => {
    const fresh = createDefaultState();
    setState({
      ...fresh,
      activity: appendActivity(fresh, 'System', 'Restored pilot corridor dataset to initial baseline.'),
    });
  }, [appendActivity]);

  return {
    state,
    derived,
    storageWarning,
    setSelectedSegmentId,
    updateScreeningConfig,
    recordScreeningSnapshot,
    resetScreeningConfig,
    addInspection,
    deleteInspection,
    updateRecommendationApproval,
    updateBoqOverride,
    resetBoqOverrides,
    setBudgetSettings,
    logBudgetSnapshot,
    updateMapPreferences,
    exportBackupJson,
    importBackupJson,
    resetAllData,
  };
}
