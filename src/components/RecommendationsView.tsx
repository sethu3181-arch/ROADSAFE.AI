import React, { useMemo, useState } from 'react';
import { BookOpen, ArrowRight } from 'lucide-react';
import { INTERVENTION_CATALOGUE } from '../data/pilotCorridor';
import { formatLakhs } from '../engine/calculations';
import {
  ApprovalStatus,
  ConfidenceResult,
  ModuleId,
  RoadSegment,
  SegmentRecommendation,
} from '../types/roadshield';

interface RecommendationsViewProps {
  segments: RoadSegment[];
  confidences: Record<string, ConfidenceResult>;
  recommendations: SegmentRecommendation[];
  selectedSegmentId: string;
  onSelectSegment: (id: string) => void;
  onUpdateApproval: (recId: string, status: ApprovalStatus, reviewerNote: string) => void;
  onNavigate: (module: ModuleId, segmentId?: string) => void;
}

const APPROVAL_OPTIONS: ApprovalStatus[] = [
  'Proposed',
  'Approved for Study',
  'Hold — Verify First',
  'Deferred',
];

export const RecommendationsView: React.FC<RecommendationsViewProps> = ({
  segments,
  confidences,
  recommendations,
  selectedSegmentId,
  onSelectSegment,
  onUpdateApproval,
  onNavigate,
}) => {
  const [scope, setScope] = useState<'segment' | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ApprovalStatus>('all');
  const [showCatalogue, setShowCatalogue] = useState(false);

  const visibleRecs = useMemo(
    () =>
      recommendations.filter((r) => {
        if (scope === 'segment' && r.segmentId !== selectedSegmentId) return false;
        if (statusFilter !== 'all' && r.approvalStatus !== statusFilter) return false;
        return true;
      }),
    [recommendations, scope, selectedSegmentId, statusFilter],
  );

  const counts = useMemo(
    () => ({
      total: recommendations.length,
      approved: recommendations.filter((r) => r.approvalStatus === 'Approved for Study').length,
      hold: recommendations.filter((r) => r.approvalStatus === 'Hold — Verify First').length,
      proposed: recommendations.filter((r) => r.approvalStatus === 'Proposed').length,
    }),
    [recommendations],
  );

  return (
    <div className="space-y-5">
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
              Engineering Interventions &amp; Verified IRC Reference Catalogue
            </h2>
            <p className="text-xs text-[#969B9A] mt-1 leading-relaxed">
              Only verified Indian Roads Congress (IRC) document codes and editions are referenced. Specific clause numbers are intentionally omitted until verified directly against the printed standard. Low-confidence segments trigger <strong className="text-[#EB8242]">Hold — Verify First</strong> rather than automatic approval.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCatalogue((v) => !v)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium bg-[#1B1D1F] border border-[#383C40] rounded-md text-[#F4F4F0] hover:border-[#F5D500]/50 whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#F5D500]" />
            <span>{showCatalogue ? 'Hide IRC Catalogue' : 'View Curated Catalogue (6)'}</span>
          </button>
        </div>

        <div className="mt-4 pt-4 border-t border-[#313438] flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-5 tabular text-[#969B9A]">
            <span>Total triggered: <strong className="font-mono text-[#F4F4F0]">{counts.total}</strong></span>
            <span>Approved for Study: <strong className="font-mono text-[#F5D500]">{counts.approved}</strong></span>
            <span>Hold — Verify First: <strong className="font-mono text-[#EB8242]">{counts.hold}</strong></span>
            <span>Proposed: <strong className="font-mono text-[#D4D6D4]">{counts.proposed}</strong></span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 p-0.5 bg-[#101112] border border-[#313438] rounded-md">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-2.5 py-1 rounded text-xs font-medium ${scope === 'all' ? 'bg-[#2A2D31] text-[#F5D500]' : 'text-[#969B9A]'}`}
              >
                All Segments
              </button>
              <button
                type="button"
                onClick={() => setScope('segment')}
                className={`px-2.5 py-1 rounded text-xs font-medium ${scope === 'segment' ? 'bg-[#2A2D31] text-[#F5D500]' : 'text-[#969B9A]'}`}
              >
                {selectedSegmentId} Only
              </button>
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ApprovalStatus)}
              className="h-8 px-2 text-xs border border-[#34383C] rounded-md bg-[#101112] text-[#F4F4F0]"
            >
              <option value="all">All statuses</option>
              {APPROVAL_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {showCatalogue && (
        <section className="bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 bg-[#1B1D1F] border-b border-[#313438]">
            <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
              Curated Intervention Catalogue — Verified IRC Editions
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-[#16181A] border-b border-[#313438] text-[#969B9A]">
                  <th className="py-2.5 px-4 font-medium">Intervention</th>
                  <th className="py-2.5 px-4 font-medium">Verified IRC Ref. &amp; Edition</th>
                  <th className="py-2.5 px-4 font-medium">Key Assumptions</th>
                  <th className="py-2.5 px-4 font-medium text-right">Illustrative Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E3135]">
                {INTERVENTION_CATALOGUE.map((item) => (
                  <tr key={item.id} className="align-top hover:bg-[#2A2D31]/50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#F4F4F0]">{item.title}</div>
                      <div className="text-[11px] text-[#969B9A]">{item.category}</div>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <div className="font-mono font-semibold text-[#F5D500]">
                        {item.ircRef}-{item.ircEdition?.split(' ')[0]}
                      </div>
                      <div className="text-[#F4F4F0]">{item.ircTitle}</div>
                      <div className="text-[11px] text-[#969B9A] mt-0.5">{item.ircVerificationNote}</div>
                    </td>
                    <td className="py-3 px-4 text-[#D4D6D4] max-w-sm">{item.assumptions}</td>
                    <td className="py-3 px-4 text-right font-mono tabular text-[#F4F4F0] whitespace-nowrap">
                      {formatLakhs(item.illustrativeRateInr * item.defaultQty)}
                      <span className="block text-[10px] text-[#969B9A]">
                        {item.defaultQty} {item.unit} (assumed)
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="space-y-4">
        {visibleRecs.length === 0 ? (
          <div className="bg-[#222426] border border-[#313438] rounded-lg p-8 text-center text-xs text-[#969B9A]">
            No recommendations match this filter.
          </div>
        ) : (
          visibleRecs.map((rec) => {
            const seg = segments.find((s) => s.id === rec.segmentId);
            const conf = confidences[rec.segmentId];
            return (
              <article key={rec.recId} className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#313438] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#969B9A]">
                      <button type="button" onClick={() => onSelectSegment(rec.segmentId)} className="font-mono font-semibold text-[#F5D500] hover:underline">
                        {rec.segmentId}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span>{seg?.chainage}</span>
                      <span aria-hidden="true">·</span>
                      <span>{rec.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular">Evidence {conf?.confidenceScore.toFixed(0)}/100 ({conf?.band})</span>
                    </div>
                    <h3 className="font-display text-base font-semibold text-[#F4F4F0] mt-1">
                      {rec.candidateIntervention}
                    </h3>
                  </div>

                  <select
                    id={`status-${rec.recId}`}
                    value={rec.approvalStatus}
                    onChange={(e) => onUpdateApproval(rec.recId, e.target.value as ApprovalStatus, rec.reviewerNote)}
                    className={`h-9 px-2.5 text-xs font-medium border rounded-md ${
                      rec.approvalStatus === 'Approved for Study'
                        ? 'bg-[#F5D500]/15 border-[#F5D500]/50 text-[#F5D500]'
                        : rec.approvalStatus === 'Hold — Verify First'
                        ? 'bg-[#EB8242]/12 border-[#EB8242]/45 text-[#EB8242]'
                        : rec.approvalStatus === 'Deferred'
                        ? 'bg-[#16181A] border-[#313438] text-[#969B9A]'
                        : 'bg-[#101112] border-[#383C40] text-[#F4F4F0]'
                    }`}
                  >
                    {APPROVAL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                {rec.evidenceGateWarning && (
                  <div className="text-xs text-[#EB8242] bg-[#EB8242]/10 border border-[#EB8242]/35 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span>Low-confidence evidence gate: verify on site before approving physical installation.</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('verification', rec.segmentId)}
                      className="inline-flex items-center gap-1 font-medium text-[#F5D500] hover:underline whitespace-nowrap"
                    >
                      <span>Open Field Verification</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="font-semibold text-[#F4F4F0] mb-1">Observed Problem</div>
                    <p className="text-[#D4D6D4] leading-relaxed">{rec.observedProblem}</p>
                  </div>
                  <div>
                    <div className="font-semibold text-[#F4F4F0] mb-1">Reason for Suggestion</div>
                    <p className="text-[#D4D6D4] leading-relaxed">{rec.reason}</p>
                  </div>
                  <div>
                    <div className="font-semibold text-[#F4F4F0] mb-1">IRC Reference (Verified Edition)</div>
                    {rec.ircRef ? (
                      <div className="text-[#D4D6D4] leading-relaxed">
                        <span className="font-mono font-semibold text-[#F5D500]">{rec.ircRef}</span> · <span className="text-[#F4F4F0]">{rec.ircEdition}</span>
                        <div className="text-[11px] text-[#969B9A] mt-0.5">{rec.ircTitle}</div>
                        <div className="text-[11px] text-[#969B9A] mt-1">{rec.ircVerificationNote}</div>
                      </div>
                    ) : (
                      <span className="text-[#969B9A]">No verified IRC edition cited.</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-[#313438] text-xs">
                  <div>
                    <span className="font-semibold text-[#F4F4F0]">Assumptions: </span>
                    <span className="text-[#969B9A]">{rec.assumptions}</span>
                  </div>
                  <div>
                    <label htmlFor={`note-${rec.recId}`} className="block font-semibold text-[#F4F4F0] mb-1">Engineer Reviewer Note</label>
                    <input
                      id={`note-${rec.recId}`}
                      type="text"
                      defaultValue={rec.reviewerNote}
                      onBlur={(e) => {
                        if (e.target.value !== rec.reviewerNote) onUpdateApproval(rec.recId, rec.approvalStatus, e.target.value);
                      }}
                      placeholder="Add engineering condition or site check remark..."
                      className="w-full h-8 px-2.5 bg-[#101112] border border-[#34383C] rounded text-xs text-[#F4F4F0]"
                    />
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
};
