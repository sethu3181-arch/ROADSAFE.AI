import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import { Sparkles, ArrowRight } from 'lucide-react';
import { computeSegmentSpatialReport } from '../engine/spatialAnalysis';
import { INDICATOR_META } from '../engine/calculations';
import {
  ConfidenceResult,
  IndicatorKey,
  ModuleId,
  RoadSegment,
  ScreeningResult,
} from '../types/roadshield';

interface SpatialIntelligenceViewProps {
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  selectedSegmentId: string;
  onSelectSegment: (id: string) => void;
  onNavigate: (module: ModuleId, segmentId?: string) => void;
}

const IND_KEYS: IndicatorKey[] = [
  'sharpCurve',
  'junctionDensity',
  'alignmentChange',
  'activityProximity',
];

export const SpatialIntelligenceView: React.FC<SpatialIntelligenceViewProps> = ({
  segments,
  screenings,
  confidences,
  selectedSegmentId,
  onSelectSegment,
  onNavigate,
}) => {
  const [compareId, setCompareId] = useState<string>(
    selectedSegmentId === 'RS-14' ? 'RS-04' : 'RS-14',
  );
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const report = useMemo(
    () => computeSegmentSpatialReport(selectedSegmentId, segments, screenings, confidences),
    [selectedSegmentId, segments, screenings, confidences],
  );

  const compareSeg = segments.find((s) => s.id === compareId) ?? segments[0];
  const primarySeg = segments.find((s) => s.id === selectedSegmentId) ?? segments[0];

  const neighbourChartData = useMemo(() => {
    const windowRows = [
      ...report.neighbours.filter((n) => n.offsetKm < 0),
      {
        segmentId: report.segmentId,
        screeningIndex: report.screeningIndex,
        confidenceScore: report.confidenceScore,
        isCurrent: true,
      },
      ...report.neighbours.filter((n) => n.offsetKm > 0),
    ];
    return windowRows.map((r) => ({
      id: r.segmentId,
      screening: r.screeningIndex,
      confidence: r.confidenceScore,
      isCurrent: 'isCurrent' in r,
    }));
  }, [report]);

  const compareChartData = useMemo(() => {
    const pSc = screenings[primarySeg.id];
    const cSc = screenings[compareSeg.id];
    return IND_KEYS.map((k) => ({
      indicator: INDICATOR_META[k].shortLabel,
      [primarySeg.id]: pSc.breakdown.find((b) => b.key === k)?.normalizedValue ?? 0,
      [compareSeg.id]: cSc.breakdown.find((b) => b.key === k)?.normalizedValue ?? 0,
    }));
  }, [primarySeg, compareSeg, screenings]);

  const generateAiInterpretation = async () => {
    setAiBusy(true);
    setAiError(null);
    setAiSummary(null);
    try {
      const resp = await fetch('/api/ai/spatial-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spatialContext: report }),
      });
      const data = (await resp.json()) as { summary?: string; message?: string };
      if (!resp.ok || !data.summary) {
        setAiError(data.message || 'AI interpretation unavailable. Deterministic spatial metrics remain active.');
        return;
      }
      setAiSummary(data.summary);
    } catch {
      setAiError('Could not connect to AI spatial analysis service.');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Deterministic Spatial Summary */}
      <section className="bg-[#1B1D1F] border border-[#2E3135] rounded-lg p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <div className="font-mono text-[11px] font-semibold text-[#F5D500]">
            {report.segmentId} · {report.chainage} · Synthetic Pilot Geometry
          </div>
          <h2 className="font-display text-lg font-semibold text-[#F4F4F0] mt-1">
            AI-Assisted Spatial Intelligence — {report.label}
          </h2>
          <p className="text-xs text-[#969B9A] mt-1 leading-relaxed">
            Measurable distances, bearing shifts, and neighbour deltas are computed deterministically from saved coordinates. The AI model is used solely to explain those results — it never invents GPS points, crash records, or unverified school locations.
          </p>
        </div>

        <button
          type="button"
          onClick={generateAiInterpretation}
          disabled={aiBusy}
          className="h-9 px-4 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{aiBusy ? 'Analysing...' : 'Generate AI Interpretation'}</span>
        </button>
      </section>

      {/* Explicit Insufficient Spatial Evidence Alert */}
      {report.insufficientSpatialEvidence && (
        <div className="bg-[#E05252]/10 border border-[#E05252]/40 rounded-lg px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong className="text-[#E05252]">Insufficient spatial evidence</strong>
            <span className="text-[#F4F4F0] ml-2">{report.insufficientReason}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('verification', report.segmentId)}
            className="text-[#F5D500] font-medium hover:underline inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Open Field Verification</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* AI Interpretation Panel */}
      {(aiError || aiSummary) && (
        <section className="bg-[#222426] border border-[#F5D500]/30 rounded-lg p-5 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold text-[#F5D500]">
              Advisory AI Spatial Interpretation (grounded in deterministic metrics)
            </span>
          </div>
          {aiError ? (
            <p className="text-[#E6A23C]">{aiError}</p>
          ) : (
            <div className="text-[#F4F4F0] whitespace-pre-line leading-relaxed">{aiSummary}</div>
          )}
        </section>
      )}

      {/* Deterministic KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular">
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Polyline Length (Haversine)</div>
          <div className="font-display text-2xl font-bold text-[#F4F4F0] mt-1">
            {report.polylineLengthKm.toFixed(2)} <span className="text-xs text-[#969B9A]">km</span>
          </div>
          <div className="text-[11px] text-[#969B9A] mt-0.5">Synthetic geometry</div>
        </div>
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Heading Deflection</div>
          <div className="font-display text-2xl font-bold text-[#F5D500] mt-1">
            {report.bearingChangeDeg.toFixed(1)}°
          </div>
          <div className="text-[11px] text-[#969B9A] mt-0.5 font-mono">
            {report.bearingStartDeg.toFixed(0)}° → {report.bearingEndDeg.toFixed(0)}°
          </div>
        </div>
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Delta vs Corridor Mean</div>
          <div
            className={`font-display text-2xl font-bold mt-1 ${
              report.deltaFromCorridorMean > 10 ? 'text-[#E05252]' : 'text-[#40B37E]'
            }`}
          >
            {report.deltaFromCorridorMean >= 0 ? '+' : ''}
            {report.deltaFromCorridorMean.toFixed(1)}
          </div>
          <div className="text-[11px] text-[#969B9A] mt-0.5">
            Mean: {report.corridorMeanScreening.toFixed(1)} / 100
          </div>
        </div>
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Missing Spatial Fields</div>
          <div className="font-display text-2xl font-bold text-[#EB8242] mt-1">
            {report.missingSpatialFields.length}
          </div>
          <div className="text-[11px] text-[#969B9A] mt-0.5">
            {report.requiresVerification ? 'Verification required' : 'Adequate baseline'}
          </div>
        </div>
      </section>

      {/* Neighbour Window + Pairwise Indicator Comparison */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
              Neighbouring Corridor Risk Profile
            </h3>
            <p className="text-[11px] text-[#969B9A]">
              Selected segment highlighted in electric yellow against ±2 km corridor neighbours. Click any bar to switch segment.
            </p>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={neighbourChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E3135" vertical={false} />
                <XAxis dataKey="id" tick={{ fontSize: 11, fill: '#969B9A' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#969B9A' }} />
                <Tooltip
                  contentStyle={{ background: '#1B1D1F', borderColor: '#3A3E43', fontSize: 12, color: '#F4F4F0' }}
                />
                <Bar
                  dataKey="screening"
                  name="Screening Index"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={44}
                  onClick={(entry) => {
                    const id = (entry as { id?: string })?.id;
                    if (id) onSelectSegment(id);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {neighbourChartData.map((entry) => (
                    <Cell
                      key={entry.id}
                      fill={entry.isCurrent ? '#F5D500' : entry.screening >= 65 ? '#E05252' : entry.screening >= 40 ? '#E6A23C' : '#40B37E'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {report.clusterAlert && (
            <div className="text-xs text-[#E6A23C] bg-[#E6A23C]/10 border border-[#E6A23C]/30 rounded px-3 py-2">
              {report.clusterAlert}
            </div>
          )}
        </section>

        <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
                Segment-to-Segment Indicator Comparison
              </h3>
              <p className="text-[11px] text-[#969B9A]">
                Compare normalized indicators side by side.
              </p>
            </div>
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
              className="h-8 px-2 text-xs font-mono bg-[#101112] border border-[#34383C] rounded text-[#F4F4F0]"
              aria-label="Compare against segment"
            >
              {segments.map((s) => (
                <option key={s.id} value={s.id}>
                  vs {s.id}
                </option>
              ))}
            </select>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={compareChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2E3135" vertical={false} />
                <XAxis dataKey="indicator" tick={{ fontSize: 11, fill: '#969B9A' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#969B9A' }} />
                <Tooltip
                  contentStyle={{ background: '#1B1D1F', borderColor: '#3A3E43', fontSize: 12, color: '#F4F4F0' }}
                />
                <Bar dataKey={primarySeg.id} fill="#F5D500" radius={[3, 3, 0, 0]} maxBarSize={28} />
                <Bar dataKey={compareSeg.id} fill="#6B7280" radius={[3, 3, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="text-[11px] text-[#969B9A] flex justify-between">
            <span><strong className="text-[#F5D500]">{primarySeg.id}</strong>: Risk {screenings[primarySeg.id].screeningIndex.toFixed(1)} · Conf {confidences[primarySeg.id].confidenceScore.toFixed(0)}</span>
            <span><strong className="text-[#F4F4F0]">{compareSeg.id}</strong>: Risk {screenings[compareSeg.id].screeningIndex.toFixed(1)} · Conf {confidences[compareSeg.id].confidenceScore.toFixed(0)}</span>
          </div>
        </section>
      </div>

      {/* Intersection & School Proximity Honesty Cards + Provenance Table */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className="xl:col-span-5 bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-4 text-xs">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0] mb-1">
              Nearby Intersections (Available Data)
            </h3>
            <p className="text-[#D4D6D4] leading-relaxed">{report.junctionSummary}</p>
          </div>
          <div className="border-t border-[#313438] pt-3">
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0] mb-1">
              School &amp; Vulnerable Road User Proximity
            </h3>
            <p className={`leading-relaxed ${report.hasVerifiedActivityLocation ? 'text-[#40B37E]' : 'text-[#E6A23C]'}`}>
              {report.activityContextNote}
            </p>
          </div>
          <div className="border-t border-[#313438] pt-3">
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0] mb-2">
              Missing Spatial Information ({report.missingSpatialFields.length})
            </h3>
            {report.missingSpatialFields.length === 0 ? (
              <p className="text-[#40B37E]">All baseline spatial inputs recorded (still synthetic demo geometry).</p>
            ) : (
              <ul className="list-disc pl-4 space-y-1 text-[#EB8242]">
                {report.missingSpatialFields.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="xl:col-span-7 bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#313438] bg-[#1B1D1F]">
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
              Spatial Input Source &amp; Confidence Audit
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-[#16181A] border-b border-[#313438] text-[#969B9A]">
                  <th className="py-2.5 px-4 font-medium">Spatial Input</th>
                  <th className="py-2.5 px-4 font-medium">Recorded Value</th>
                  <th className="py-2.5 px-4 font-medium">Source</th>
                  <th className="py-2.5 px-4 font-medium">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E3135]">
                {report.evidenceItems.map((item) => (
                  <tr key={item.label} className="hover:bg-[#2A2D31]/50">
                    <td className="py-2.5 px-4 font-medium text-[#F4F4F0]">{item.label}</td>
                    <td className="py-2.5 px-4 text-[#D4D6D4]">{item.value}</td>
                    <td className="py-2.5 px-4 text-[#969B9A]">{item.source}</td>
                    <td
                      className={`py-2.5 px-4 font-mono text-[11px] font-medium whitespace-nowrap ${
                        item.confidence === 'Verified'
                          ? 'text-[#40B37E]'
                          : item.confidence === 'Unknown'
                          ? 'text-[#E05252]'
                          : 'text-[#F5D500]'
                      }`}
                    >
                      {item.confidence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
