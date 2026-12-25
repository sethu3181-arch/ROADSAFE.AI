import React, { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { EVIDENCE_FIELD_META } from '../engine/calculations';
import {
  ConfidenceResult,
  EvidenceFieldKey,
  ModuleId,
  RoadSegment,
  ScreeningConfig,
  ScreeningResult,
} from '../types/roadshield';

interface EvidenceConfidenceViewProps {
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  config: ScreeningConfig;
  selectedSegmentId: string;
  onSelectSegment: (id: string) => void;
  onUpdateConfig: (next: ScreeningConfig, log?: string) => void;
  onNavigate: (module: ModuleId, segmentId?: string) => void;
}

const ALL_FIELDS: EvidenceFieldKey[] = [
  'roadWidth',
  'sightDistance',
  'signCondition',
  'trafficVolume',
  'sharpCurve',
  'junctionDensity',
  'alignmentChange',
  'activityProximity',
];

export const EvidenceConfidenceView: React.FC<EvidenceConfidenceViewProps> = ({
  segments,
  screenings,
  confidences,
  config,
  selectedSegmentId,
  onSelectSegment,
  onUpdateConfig,
  onNavigate,
}) => {
  const activeSegment = segments.find((s) => s.id === selectedSegmentId) ?? segments[0];
  const activeConf = confidences[activeSegment.id];
  const activeScreen = screenings[activeSegment.id];

  const stats = useMemo(() => {
    const reqVer = segments.filter((s) => confidences[s.id].requiresVerification);
    return {
      reqVer,
      missingWidth: segments.filter((s) => s.evidence.roadWidth.status === 'unknown').length,
      missingSight: segments.filter((s) => s.evidence.sightDistance.status === 'unknown').length,
      missingSigns: segments.filter((s) => s.evidence.signCondition.status === 'unknown').length,
      missingTraffic: segments.filter((s) => s.evidence.trafficVolume.status === 'unknown').length,
    };
  }, [segments, confidences]);

  return (
    <div className="space-y-5">
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
              Evidence Confidence &amp; Completeness (0–100 Scale)
            </h2>
            <p className="text-xs text-[#969B9A] mt-1 leading-relaxed">
              Measured <strong className="text-[#F4F4F0]">independently</strong> of the Screening Index. Multipliers: Verified &amp; current = <strong className="text-[#40B37E]">1.0×</strong> · Verified &amp; older = <strong className="text-[#F4F4F0]">0.75×</strong> · Simulated desk = <strong className="text-[#F5D500]">0.45×</strong> · Unknown = <strong className="text-[#E05252]">0×</strong>. Segments below the gate or missing ≥2 critical fields trigger <strong className="text-[#EB8242]">field verification</strong> rather than automatic intervention.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 bg-[#1B1D1F] border border-[#313438] rounded-md px-3 py-2">
            <label htmlFor="conf-gate-slider" className="text-xs font-medium text-[#D4D6D4] whitespace-nowrap">
              Verification Gate: <span className="font-mono text-[#F5D500]">{config.confidenceThreshold}</span>
            </label>
            <input
              id="conf-gate-slider"
              type="range"
              min={40}
              max={85}
              step={5}
              value={config.confidenceThreshold}
              onChange={(e) => onUpdateConfig({ ...config, confidenceThreshold: Number(e.target.value) })}
              className="w-28 accent-[#F5D500]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-4 pt-4 border-t border-[#313438] text-xs">
          {[
            { label: 'Unknown Road Width', count: stats.missingWidth },
            { label: 'Unknown Sight Distance', count: stats.missingSight },
            { label: 'Unknown Sign Condition', count: stats.missingSigns },
            { label: 'Unknown Traffic Volume', count: stats.missingTraffic },
          ].map((item) => (
            <div key={item.label}>
              <div className="text-[#969B9A]">{item.label}</div>
              <div className="font-display text-2xl font-bold text-[#F4F4F0] tabular mt-0.5">
                {item.count} <span className="text-xs font-sans font-normal text-[#969B9A]">/ 15</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
          <div className="px-5 py-4 bg-[#1B1D1F] border-b border-[#313438] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-[#969B9A]">
                Segment Evidence Audit · <span className="font-mono text-[#F5D500]">{activeSegment.id}</span> · {activeSegment.chainage}
              </div>
              <h3 className="font-display text-base font-semibold text-[#F4F4F0] mt-0.5">
                {activeSegment.label}
              </h3>
            </div>
            <div className="flex items-center gap-4 tabular">
              <div className="text-right">
                <div className="text-[11px] text-[#969B9A]">Confidence Score</div>
                <div className={`font-display text-2xl font-bold ${activeConf.requiresVerification ? 'text-[#EB8242]' : 'text-[#40B37E]'}`}>
                  {activeConf.confidenceScore.toFixed(1)}
                  <span className="text-xs font-sans text-[#969B9A]"> / 100</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('verification', activeSegment.id)}
                className="h-9 px-3.5 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md whitespace-nowrap"
              >
                Inspect Segment
              </button>
            </div>
          </div>

          <div className="px-5 py-3 bg-[#16181A] border-b border-[#2E3135] text-xs text-[#D4D6D4]">
            <strong>Gate Decision:</strong>{' '}
            {activeConf.requiresVerification ? (
              <span className="text-[#EB8242] font-medium">
                Field Verification Required — {activeConf.rationale}
              </span>
            ) : (
              <span className="text-[#40B37E] font-medium">
                Adequate Evidence — {activeConf.rationale}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-[#1B1D1F] border-b border-[#313438] text-[#969B9A]">
                  <th className="py-2.5 px-4 font-medium">Evidence Field</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Recorded Value</th>
                  <th className="py-2.5 px-4 font-medium">Source &amp; Date</th>
                  <th className="py-2.5 px-4 font-medium text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E3135]">
                {activeConf.breakdown.map((f) => (
                  <tr key={f.key} className="hover:bg-[#2A2D31]/50">
                    <td className="py-2.5 px-4 font-medium text-[#F4F4F0]">
                      {f.label}
                      {EVIDENCE_FIELD_META[f.key].critical && (
                        <span className="ml-1.5 text-[10px] text-[#969B9A]">(Critical)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-medium">
                      {f.status === 'verified' ? (
                        <span className="text-[#40B37E]">Verified</span>
                      ) : f.status === 'simulated' ? (
                        <span className="text-[#F5D500]">Simulated</span>
                      ) : (
                        <span className="text-[#E05252]">Unknown</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-[#F4F4F0]">{f.valueLabel}</td>
                    <td className="py-2.5 px-4 text-[#969B9A]">
                      {f.source}
                      {f.lastUpdated ? ` · ${f.lastUpdated}` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular text-[#F4F4F0]">
                      {f.earnedPoints.toFixed(1)} / {f.maxPoints}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-[#222426] border border-[#313438] rounded-lg p-5 flex flex-col">
          <h3 className="font-display text-base font-semibold text-[#F4F4F0]">
            Verification Required Queue ({stats.reqVer.length})
          </h3>
          <p className="text-xs text-[#969B9A] mt-1">
            High-screening segments with low evidence (e.g. RS-09) must be field-verified before approving civil works.
          </p>
          <div className="mt-4 divide-y divide-[#2E3135] flex-1 overflow-y-auto max-h-[380px]">
            {stats.reqVer
              .sort((a, b) => screenings[b.id].screeningIndex - screenings[a.id].screeningIndex)
              .map((seg) => {
                const sc = screenings[seg.id];
                const cf = confidences[seg.id];
                return (
                  <div key={seg.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 text-xs">
                      <div className="font-semibold text-[#F4F4F0]">
                        <span className="font-mono text-[#F5D500]">{seg.id}</span> · {seg.label}
                      </div>
                      <div className="text-[#969B9A] mt-0.5 tabular">
                        Screening <strong className={sc.category === 'High' ? 'text-[#E05252]' : 'text-[#F4F4F0]'}>{sc.screeningIndex.toFixed(1)}</strong> ({sc.category}) · Conf <strong className="text-[#EB8242]">{cf.confidenceScore.toFixed(1)}</strong>
                      </div>
                      <div className="text-[11px] text-[#969B9A] mt-0.5">
                        Missing: {cf.missingCriticalFields.length > 0 ? cf.missingCriticalFields.join(', ') : 'Desk-only inputs'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('verification', seg.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#F5D500] hover:underline shrink-0"
                    >
                      <span>Verify</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
          </div>
          <div className="mt-3 pt-3 border-t border-[#313438] text-[11px] text-[#969B9A] tabular">
            Active segment Risk Index: <span className="font-mono text-[#F4F4F0]">{activeSegment.id} = {activeScreen.screeningIndex.toFixed(1)} ({activeScreen.category})</span>
          </div>
        </div>
      </section>

      <section className="bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
        <div className="px-5 py-4 bg-[#1B1D1F] border-b border-[#313438] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
            Corridor Evidence Completeness Matrix (15 Segments × 8 Inputs)
          </h3>
          <div className="flex items-center gap-4 text-xs">
            <span className="text-[#40B37E] font-medium">V = Verified</span>
            <span className="text-[#F5D500]">S = Simulated</span>
            <span className="text-[#E05252] font-medium">? = Unknown</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#16181A] border-b border-[#313438] text-[#969B9A]">
                <th className="py-2.5 px-3 font-medium">Segment</th>
                {ALL_FIELDS.map((k) => (
                  <th key={k} className="py-2.5 px-2 font-medium text-center whitespace-nowrap">
                    {EVIDENCE_FIELD_META[k].shortLabel}
                  </th>
                ))}
                <th className="py-2.5 px-3 font-medium text-right">Score</th>
                <th className="py-2.5 px-3 font-medium">Gate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E3135]">
              {segments.map((seg) => {
                const cf = confidences[seg.id];
                const isSel = seg.id === selectedSegmentId;
                return (
                  <tr
                    key={seg.id}
                    onClick={() => onSelectSegment(seg.id)}
                    className={`cursor-pointer ${isSel ? 'bg-[#F5D500]/10' : 'hover:bg-[#2A2D31]/50'}`}
                  >
                    <td className="py-2 px-3 font-mono font-semibold text-[#F5D500] whitespace-nowrap">
                      {seg.id}
                    </td>
                    {ALL_FIELDS.map((k) => {
                      const st = seg.evidence[k].status;
                      return (
                        <td
                          key={k}
                          className={`py-2 px-2 text-center font-mono text-[11px] font-medium ${
                            st === 'verified'
                              ? 'bg-[#40B37E]/15 text-[#40B37E]'
                              : st === 'unknown'
                              ? 'bg-[#E05252]/18 text-[#E05252]'
                              : 'text-[#D9B900]'
                          }`}
                          title={`${EVIDENCE_FIELD_META[k].label}: ${seg.evidence[k].valueLabel}`}
                        >
                          {st === 'verified' ? 'V' : st === 'unknown' ? '?' : 'S'}
                        </td>
                      );
                    })}
                    <td className="py-2 px-3 text-right font-mono font-semibold tabular text-[#F4F4F0]">
                      {cf.confidenceScore.toFixed(0)}
                    </td>
                    <td
                      className={`py-2 px-3 text-[11px] font-medium whitespace-nowrap ${
                        cf.requiresVerification ? 'text-[#EB8242]' : 'text-[#40B37E]'
                      }`}
                    >
                      {cf.requiresVerification ? 'Verify First' : 'Adequate'}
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
