import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { RotateCcw, ArrowRight, BookmarkPlus } from 'lucide-react';
import { INDICATOR_META } from '../engine/calculations';
import {
  ConfidenceResult,
  IndicatorKey,
  ModuleId,
  RoadSegment,
  ScreeningConfig,
  ScreeningResult,
  ScreeningSnapshot,
} from '../types/roadshield';

interface RiskScreenerViewProps {
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  screeningHistory: ScreeningSnapshot[];
  config: ScreeningConfig;
  selectedSegmentId: string;
  onSelectSegment: (id: string) => void;
  onUpdateConfig: (next: ScreeningConfig, log?: string) => void;
  onSaveSnapshot: (reason: string) => void;
  onResetConfig: () => void;
  onNavigate: (module: ModuleId, segmentId?: string) => void;
}

const INDICATOR_KEYS: IndicatorKey[] = [
  'sharpCurve',
  'junctionDensity',
  'alignmentChange',
  'activityProximity',
];

const SERIES_COLORS: Record<IndicatorKey, string> = {
  sharpCurve: '#F5D500',
  junctionDensity: '#D9B900',
  alignmentChange: '#E6A23C',
  activityProximity: '#7B848C',
};

export const RiskScreenerView: React.FC<RiskScreenerViewProps> = ({
  segments,
  screenings,
  confidences,
  screeningHistory,
  config,
  selectedSegmentId,
  onSelectSegment,
  onUpdateConfig,
  onSaveSnapshot,
  onResetConfig,
  onNavigate,
}) => {
  const [sortBy, setSortBy] = useState<'id' | 'score_desc' | 'score_asc'>('score_desc');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'High' | 'Medium' | 'Low'>('all');

  const weightSum = INDICATOR_KEYS.reduce((s, k) => s + config.weights[k], 0);
  const activeSegment = segments.find((s) => s.id === selectedSegmentId) ?? segments[0];
  const activeResult = screenings[activeSegment.id];
  const activeConf = confidences[activeSegment.id];

  const handleWeightChange = (key: IndicatorKey, raw: number) => {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(raw) ? raw : 0));
    onUpdateConfig({
      ...config,
      weights: { ...config.weights, [key]: clamped },
    });
  };

  const handleThresholdChange = (field: 'highThreshold' | 'mediumThreshold', value: number) => {
    const v = Math.max(0, Math.min(100, value));
    const next = { ...config, [field]: v };
    if (next.mediumThreshold >= next.highThreshold) {
      if (field === 'mediumThreshold') next.highThreshold = Math.min(100, v + 5);
      else next.mediumThreshold = Math.max(0, v - 5);
    }
    onUpdateConfig(next);
  };

  const stackedData = useMemo(
    () =>
      segments.map((s) => {
        const sc = screenings[s.id];
        const map: Record<string, string | number> = { id: s.id };
        sc.breakdown.forEach((b) => {
          map[b.key] = b.contribution;
        });
        return map;
      }),
    [segments, screenings],
  );

  const historyChartData = useMemo(
    () =>
      screeningHistory.map((h, i) => ({
        label: h.timestamp.slice(5, 16) || `S${i + 1}`,
        avgScreening: h.avgScreening,
        avgConfidence: h.avgConfidence,
        reason: h.reason,
      })),
    [screeningHistory],
  );

  const tableSegments = useMemo(() => {
    const list = segments.filter(
      (s) => categoryFilter === 'all' || screenings[s.id].category === categoryFilter,
    );
    return [...list].sort((a, b) => {
      if (sortBy === 'score_desc')
        return screenings[b.id].screeningIndex - screenings[a.id].screeningIndex;
      if (sortBy === 'score_asc')
        return screenings[a.id].screeningIndex - screenings[b.id].screeningIndex;
      return a.id.localeCompare(b.id);
    });
  }, [segments, screenings, sortBy, categoryFilter]);

  return (
    <div className="space-y-5">
      {/* Editable Weight Formula Control Panel */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#313438] pb-4">
          <div className="max-w-3xl">
            <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
              Configurable Screening Index Formula (0–100 Scale)
            </h2>
            <p className="text-xs text-[#969B9A] mt-1 leading-relaxed">
              Transparent <strong className="text-[#F4F4F0]">relative screening index</strong> — <strong className="text-[#F4F4F0]">not</strong> an accident probability or crash-frequency prediction. Formula:{' '}
              <span className="font-mono text-[#F5D500]">
                Screening Index = Σ (Normalized Indicator<sub>i</sub> × Effective Weight<sub>i</sub>)
              </span>
              . Weights are normalised automatically if their sum differs from 100.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSaveSnapshot(`Weights ${config.weights.sharpCurve}/${config.weights.junctionDensity}/${config.weights.alignmentChange}/${config.weights.activityProximity}`)}
              className="inline-flex items-center gap-1.5 h-8.5 px-3 text-xs font-medium text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>Save Snapshot</span>
            </button>
            <button
              type="button"
              onClick={onResetConfig}
              className="inline-flex items-center gap-1.5 h-8.5 px-3 text-xs font-medium text-[#F4F4F0] bg-[#1B1D1F] border border-[#383C40] rounded-md hover:border-[#F5D500]/50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 pt-4">
          {INDICATOR_KEYS.map((key) => {
            const raw = config.weights[key];
            const pct = weightSum > 0 ? (raw / weightSum) * 100 : 0;
            return (
              <div key={key} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label htmlFor={`w-${key}`} className="font-medium text-[#F4F4F0]">
                    {INDICATOR_META[key].shortLabel}
                  </label>
                  <span className="font-mono text-[#F5D500] font-semibold tabular">
                    {pct.toFixed(1)}%
                  </span>
                </div>
                <input
                  id={`w-${key}`}
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={raw}
                  onChange={(e) => handleWeightChange(key, Number(e.target.value))}
                  className="w-full accent-[#F5D500]"
                />
                <div className="flex items-center justify-between text-[11px] text-[#969B9A]">
                  <span>Raw weight: {raw}</span>
                  <span>max norm: {INDICATOR_META[key].maxRawForNorm}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 pt-4 border-t border-[#313438] flex flex-wrap items-center gap-6 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor="thresh-high" className="text-[#969B9A] font-medium">High Threshold ≥</label>
            <input
              id="thresh-high"
              type="number"
              min={10}
              max={95}
              value={config.highThreshold}
              onChange={(e) => handleThresholdChange('highThreshold', Number(e.target.value))}
              className="w-16 h-8 px-2 font-mono tabular border border-[#34383C] rounded-md bg-[#101112] text-[#F4F4F0]"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="thresh-med" className="text-[#969B9A] font-medium">Medium Threshold ≥</label>
            <input
              id="thresh-med"
              type="number"
              min={5}
              max={85}
              value={config.mediumThreshold}
              onChange={(e) => handleThresholdChange('mediumThreshold', Number(e.target.value))}
              className="w-16 h-8 px-2 font-mono tabular border border-[#34383C] rounded-md bg-[#101112] text-[#F4F4F0]"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="missing-policy" className="text-[#969B9A] font-medium">Missing Indicator Rule</label>
            <select
              id="missing-policy"
              value={config.missingPolicy}
              onChange={(e) =>
                onUpdateConfig(
                  { ...config, missingPolicy: e.target.value as 'renormalize' | 'conservative_zero' },
                  `Switched missing-data policy to ${e.target.value === 'renormalize' ? 'Renormalise available weights' : 'Zero contribution (conservative)'}.`,
                )
              }
              className="h-8 px-2.5 text-xs border border-[#34383C] rounded-md bg-[#101112] text-[#F4F4F0]"
            >
              <option value="renormalize">Renormalise available weights</option>
              <option value="conservative_zero">Assign zero (show coverage gap)</option>
            </select>
          </div>
          <div className="text-[#969B9A] ml-auto tabular font-mono">
            Weight sum: <strong className="text-[#F5D500]">{weightSum}</strong>
          </div>
        </div>
      </section>

      {/* Active Segment Detailed Indicator Breakdown */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
        <div className="px-5 py-4 bg-[#1B1D1F] border-b border-[#313438] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[#969B9A]">
              Selected Segment Breakdown · <span className="font-mono text-[#F5D500]">{activeSegment.id}</span> · {activeSegment.chainage}
            </div>
            <h2 className="font-display text-base font-semibold text-[#F4F4F0] mt-0.5">
              {activeSegment.label}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-5 tabular">
            <div>
              <div className="text-[11px] text-[#969B9A]">Screening Index</div>
              <div className="font-display text-xl font-bold text-[#F4F4F0]">
                {activeResult.screeningIndex.toFixed(1)}{' '}
                <span
                  className={`text-xs font-sans font-semibold ${
                    activeResult.category === 'High'
                      ? 'text-[#E05252]'
                      : activeResult.category === 'Medium'
                      ? 'text-[#E6A23C]'
                      : 'text-[#40B37E]'
                  }`}
                >
                  {activeResult.category}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#969B9A]">Weight Coverage</div>
              <div className="font-mono text-base font-semibold text-[#F4F4F0]">
                {activeResult.availableWeightPct.toFixed(0)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#969B9A]">Evidence Confidence</div>
              <button
                type="button"
                onClick={() => onNavigate('confidence', activeSegment.id)}
                className="font-mono text-base font-semibold text-[#F5D500] hover:underline"
              >
                {activeConf.confidenceScore.toFixed(1)} / 100
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#16181A] border-b border-[#313438] text-[#969B9A]">
                <th className="py-2.5 px-4 font-medium">Indicator</th>
                <th className="py-2.5 px-4 font-medium">Observed Value</th>
                <th className="py-2.5 px-4 font-medium">Data Source</th>
                <th className="py-2.5 px-4 font-medium text-right">Norm. (0–100)</th>
                <th className="py-2.5 px-4 font-medium text-right">Weight (Eff.)</th>
                <th className="py-2.5 px-4 font-medium text-right">Contribution</th>
                <th className="py-2.5 px-4 font-medium">Missing Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E3135]">
              {activeResult.breakdown.map((b) => (
                <tr key={b.key} className="hover:bg-[#2A2D31]/50">
                  <td className="py-3 px-4">
                    <div className="font-medium text-[#F4F4F0]">{b.label}</div>
                    <div className="text-[11px] text-[#969B9A] max-w-xs">{b.description}</div>
                  </td>
                  <td className="py-3 px-4 text-[#F4F4F0]">
                    <div>{b.observedText}</div>
                    {!b.isMissing && (
                      <div className="font-mono text-[11px] text-[#969B9A] tabular">
                        Raw: {b.value} ({b.unit})
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-[#969B9A] max-w-[220px]">{b.source}</td>
                  <td className="py-3 px-4 text-right font-mono tabular text-[#F4F4F0]">
                    {b.isMissing ? '—' : b.normalizedValue?.toFixed(1)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular text-[#D4D6D4]">
                    {b.configuredWeight.toFixed(1)}%
                    {b.configuredWeight !== b.effectiveWeight && (
                      <span className="block text-[10px] text-[#F5D500]">
                        eff. {b.effectiveWeight.toFixed(1)}%
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular text-[#F4F4F0]">
                    {b.isMissing ? '—' : b.contribution.toFixed(1)}
                  </td>
                  <td className="py-3 px-4">
                    {b.isMissing ? (
                      <span className="font-medium text-[#E05252]">Missing / Unknown</span>
                    ) : b.origin === 'field_verified' ? (
                      <span className="font-medium text-[#40B37E]">Present · Verified</span>
                    ) : (
                      <span className="text-[#969B9A]">Present · Simulated</span>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#F5D500]/10 font-semibold">
                <td className="py-2.5 px-4 text-[#F4F4F0]" colSpan={5}>
                  Total Weighted Screening Index (Relative Screening Score, NOT Accident Probability)
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular text-[#F5D500]">
                  {activeResult.screeningIndex.toFixed(1)}
                </td>
                <td className="py-2.5 px-4 text-[#D4D6D4]">
                  {activeResult.missingCount > 0 ? `${activeResult.missingCount} missing` : 'All 4 present'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Stacked Contribution Chart + Screening History Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className="xl:col-span-7 bg-[#222426] border border-[#313438] rounded-lg p-5">
          <h2 className="font-display text-sm font-semibold text-[#F4F4F0]">
            Indicator Contributions Across All 15 Segments
          </h2>
          <p className="text-[11px] text-[#969B9A] mt-0.5 mb-3">
            Shows how each weighted indicator constructs the Screening Index.
          </p>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stackedData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E3135" vertical={false} />
                <XAxis dataKey="id" tick={{ fontSize: 10.5, fill: '#969B9A' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10.5, fill: '#969B9A' }} />
                <Tooltip contentStyle={{ background: '#1B1D1F', borderColor: '#3A3E43', fontSize: 12, color: '#F4F4F0' }} />
                <Legend wrapperStyle={{ fontSize: 11, color: '#969B9A' }} />
                {INDICATOR_KEYS.map((key) => (
                  <Bar
                    key={key}
                    dataKey={key}
                    name={INDICATOR_META[key].shortLabel}
                    stackId="a"
                    fill={SERIES_COLORS[key]}
                    maxBarSize={32}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="xl:col-span-5 bg-[#222426] border border-[#313438] rounded-lg p-5">
          <h2 className="font-display text-sm font-semibold text-[#F4F4F0]">
            Screening History ({screeningHistory.length} snapshots)
          </h2>
          <p className="text-[11px] text-[#969B9A] mt-0.5 mb-3">
            Tracks mean Screening Index and Evidence Confidence over recorded sessions.
          </p>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={historyChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E3135" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#969B9A' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10.5, fill: '#969B9A' }} />
                <Tooltip contentStyle={{ background: '#1B1D1F', borderColor: '#3A3E43', fontSize: 11, color: '#F4F4F0' }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="avgScreening" name="Avg Screening" stroke="#F5D500" strokeWidth={2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="avgConfidence" name="Avg Confidence" stroke="#40B37E" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Full 15-Segment Table */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 bg-[#1B1D1F] border-b border-[#313438] flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-[#F4F4F0]">
            All 15 Pilot Segments
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 p-0.5 bg-[#101112] border border-[#313438] rounded-md">
              {(['all', 'High', 'Medium', 'Low'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded ${
                    categoryFilter === cat ? 'bg-[#2A2D31] text-[#F5D500]' : 'text-[#969B9A]'
                  }`}
                >
                  {cat === 'all' ? 'All' : cat}
                </button>
              ))}
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'id' | 'score_desc' | 'score_asc')}
              className="h-8 px-2 text-xs border border-[#34383C] rounded-md bg-[#101112] text-[#F4F4F0]"
              aria-label="Sort segments"
            >
              <option value="score_desc">Sort: Highest Index</option>
              <option value="score_asc">Sort: Lowest Index</option>
              <option value="id">Sort: Segment ID</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#16181A] border-b border-[#313438] text-[#969B9A]">
                <th className="py-2.5 px-4 font-medium">Segment</th>
                <th className="py-2.5 px-4 font-medium text-right">Curve</th>
                <th className="py-2.5 px-4 font-medium text-right">Junctions</th>
                <th className="py-2.5 px-4 font-medium text-right">Alignment</th>
                <th className="py-2.5 px-4 font-medium text-right">Activity</th>
                <th className="py-2.5 px-4 font-medium text-right">Screening Index</th>
                <th className="py-2.5 px-4 font-medium">Tier</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E3135]">
              {tableSegments.map((seg) => {
                const sc = screenings[seg.id];
                const isActive = seg.id === selectedSegmentId;
                return (
                  <tr
                    key={seg.id}
                    onClick={() => onSelectSegment(seg.id)}
                    className={`cursor-pointer transition-colors ${
                      isActive ? 'bg-[#F5D500]/10' : 'hover:bg-[#2A2D31]/50'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <span className="font-mono font-semibold text-[#F5D500]">{seg.id}</span>
                      <span className="ml-2 text-[#D4D6D4]">{seg.label}</span>
                    </td>
                    {sc.breakdown.map((b) => (
                      <td key={b.key} className="py-2.5 px-4 text-right font-mono tabular text-[#969B9A]">
                        {b.isMissing ? <span className="text-[#E05252]">N/A</span> : b.contribution.toFixed(1)}
                      </td>
                    ))}
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular text-[#F4F4F0]">
                      {sc.screeningIndex.toFixed(1)}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-medium ${
                        sc.category === 'High'
                          ? 'text-[#E05252]'
                          : sc.category === 'Medium'
                          ? 'text-[#E6A23C]'
                          : 'text-[#40B37E]'
                      }`}
                    >
                      {sc.category}
                      {sc.missingCount > 0 ? ` · ${sc.missingCount} missing` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigate('recommendations', seg.id);
                        }}
                        className="inline-flex items-center gap-1 text-[#F5D500] font-medium hover:underline whitespace-nowrap"
                      >
                        <span>Review</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
