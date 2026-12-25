import React, { useMemo, useState } from 'react';
import { Download, Printer, FileSpreadsheet } from 'lucide-react';
import { RATE_SCHEDULE_VERSION } from '../data/pilotCorridor';
import { formatInr, formatLakhs } from '../engine/calculations';
import {
  downloadBoqCsv,
  downloadHtmlReport,
  downloadScreeningCsv,
} from '../utils/reportGenerator';
import {
  BudgetPackage,
  ConfidenceResult,
  DraftBoqLine,
  InspectionRecord,
  RoadSegment,
  ScreeningConfig,
  ScreeningResult,
  SegmentRecommendation,
} from '../types/roadshield';

interface ReportViewProps {
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  inspections: InspectionRecord[];
  recommendations: SegmentRecommendation[];
  boqLines: DraftBoqLine[];
  budgetPackages: BudgetPackage[];
  config: ScreeningConfig;
  budgetInr: number;
  selectedSegmentId: string;
}

export const ReportView: React.FC<ReportViewProps> = ({
  segments,
  screenings,
  confidences,
  inspections,
  recommendations,
  boqLines,
  budgetPackages,
  config,
  budgetInr,
  selectedSegmentId,
}) => {
  const [scope, setScope] = useState<'ALL' | string>('ALL');

  const reportData = useMemo(() => {
    const isAll = scope === 'ALL';
    const targetSegments = isAll ? segments : segments.filter((s) => s.id === scope);
    const idSet = new Set(targetSegments.map((s) => s.id));
    const targetInspections = inspections.filter((i) => idSet.has(i.segmentId));
    const targetRecs = recommendations.filter((r) => idSet.has(r.segmentId));
    const targetBoq = boqLines.filter((b) => idSet.has(b.segmentId));
    const targetPackages = budgetPackages.filter((p) => idSet.has(p.segmentId));
    const totalBoqInr = targetBoq.reduce((s, l) => s + l.amountInr, 0);
    const allocatedInr = targetPackages
      .filter((p) => p.selected)
      .reduce((s, p) => s + p.packageCostInr, 0);
    return {
      isAll,
      targetSegments,
      targetInspections,
      targetRecs,
      targetBoq,
      targetPackages,
      totalBoqInr,
      allocatedInr,
    };
  }, [scope, segments, inspections, recommendations, boqLines, budgetPackages]);

  const handleDownloadHtml = () => {
    downloadHtmlReport({
      scopeSegmentId: scope,
      config,
      budgetInr,
      segments,
      screenings,
      confidences,
      inspections,
      recommendations,
      boqLines,
      budgetPackages,
    });
  };

  return (
    <div className="space-y-5">
      {/* Export Toolbar */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="report-scope" className="text-xs font-medium text-[#D4D6D4]">
            Report Scope
          </label>
          <select
            id="report-scope"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="h-9 px-3 text-xs font-mono bg-[#16181A] text-[#F4F4F0] border border-[#383C40] rounded-md"
          >
            <option value="ALL">Entire 15 km Corridor (RS-01 to RS-15)</option>
            <option value={selectedSegmentId}>Active Segment ({selectedSegmentId})</option>
            {segments
              .filter((s) => s.id !== selectedSegmentId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.chainage} — {s.label}
                </option>
              ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md whitespace-nowrap transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download HTML Report</span>
          </button>
          <button
            type="button"
            onClick={() => downloadScreeningCsv(reportData.targetSegments, screenings, confidences)}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#D4D6D4] bg-[#1B1D1F] border border-[#383C40] hover:bg-[#2A2D31] rounded-md whitespace-nowrap transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Screening CSV</span>
          </button>
          <button
            type="button"
            onClick={() => downloadBoqCsv(reportData.targetBoq)}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#D4D6D4] bg-[#1B1D1F] border border-[#383C40] hover:bg-[#2A2D31] rounded-md whitespace-nowrap transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>BOQ CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#D4D6D4] bg-[#1B1D1F] border border-[#383C40] hover:bg-[#2A2D31] rounded-md whitespace-nowrap transition-colors"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / PDF</span>
          </button>
        </div>
      </section>

      {/* Live Printable Report Sheet (dark on screen, crisp white paper on print) */}
      <article className="print-sheet bg-[#222426] border border-[#313438] rounded-lg p-6 lg:p-8 space-y-8 text-xs">
        {/* Report Title Block */}
        <div className="border-b-2 border-[#F5D500] pb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[11px] font-mono font-semibold text-[#F5D500] tracking-wide">
              ROADSHIELD AI · ENGINEERING DECISION-SUPPORT REPORT
            </div>
            <h2 className="font-display text-2xl font-bold text-[#F4F4F0] mt-1">
              {reportData.isAll
                ? '15 km Rural Pilot Corridor Safety Screening Summary'
                : `${reportData.targetSegments[0]?.id} — ${reportData.targetSegments[0]?.label}`}
            </h2>
            <div className="text-[#969B9A] mt-1">
              {reportData.targetSegments.length} segment(s) covered · Weights: Curve{' '}
              {config.weights.sharpCurve} / Junction {config.weights.junctionDensity} / Alignment{' '}
              {config.weights.alignmentChange} / Activity {config.weights.activityProximity}
            </div>
          </div>
          <div className="text-right tabular">
            <div className="text-[11px] text-[#969B9A]">Illustrative Draft BOQ Total</div>
            <div className="font-display text-xl font-bold text-[#F4F4F0]">
              {formatLakhs(reportData.totalBoqInr)}
            </div>
            <div className="text-[11px] text-[#F5D500]">
              Budget allocated: {formatLakhs(reportData.allocatedInr)} of {formatLakhs(budgetInr)}
            </div>
          </div>
        </div>

        {/* Disclaimer */}
        <div className="bg-[#1B1D1F] border border-[#313438] rounded-md p-4 text-[#D4D6D4] leading-relaxed">
          <strong className="text-[#F4F4F0]">Prototype Notice:</strong> This report combines
          simulated pilot corridor data with any field inspections logged during this session.
          Screening scores (0–100) are relative indicators and do{' '}
          <strong className="text-[#F4F4F0]">not</strong> predict accidents or guarantee crash
          reduction. Evidence Confidence is evaluated independently. Draft BOQ quantities and rates
          are illustrative and <strong className="text-[#F4F4F0]">not tender-ready</strong>. Review
          by a qualified road safety engineer is required before physical works.
        </div>

        {/* 1. Segment Details, Scores & Missing Evidence */}
        <section className="space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0] border-b border-[#313438] pb-1.5">
            1. Segment Details, Risk Screening, Evidence Confidence &amp; Missing Evidence
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B1D1F] border border-[#313438] text-[#969B9A]">
                  <th className="py-2 px-3 font-medium">Segment</th>
                  <th className="py-2 px-3 font-medium">Description</th>
                  <th className="py-2 px-3 font-medium text-right">Screening</th>
                  <th className="py-2 px-3 font-medium text-right">Confidence</th>
                  <th className="py-2 px-3 font-medium">Verification Gate</th>
                  <th className="py-2 px-3 font-medium">Missing Critical Fields</th>
                </tr>
              </thead>
              <tbody>
                {reportData.targetSegments.map((seg) => {
                  const sc = screenings[seg.id];
                  const cf = confidences[seg.id];
                  return (
                    <tr key={seg.id} className="border-b border-[#2E3135]">
                      <td className="py-2 px-3 font-mono font-semibold text-[#F4F4F0] whitespace-nowrap">
                        {seg.id} · {seg.chainage}
                      </td>
                      <td className="py-2 px-3 text-[#D4D6D4]">{seg.label}</td>
                      <td className="py-2 px-3 text-right font-mono tabular whitespace-nowrap text-[#F4F4F0]">
                        <strong>{sc.screeningIndex.toFixed(1)}</strong> ({sc.category})
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular whitespace-nowrap text-[#F4F4F0]">
                        <strong>{cf.confidenceScore.toFixed(1)}</strong> ({cf.band})
                      </td>
                      <td
                        className={`py-2 px-3 font-medium whitespace-nowrap ${
                          cf.requiresVerification ? 'text-[#EB8242]' : 'text-[#40B37E]'
                        }`}
                      >
                        {cf.requiresVerification ? 'Verify First' : 'Adequate'}
                      </td>
                      <td className="py-2 px-3 text-[#969B9A]">
                        {cf.missingCriticalFields.length > 0
                          ? cf.missingCriticalFields.join(', ')
                          : 'None'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* 2. Field Observations */}
        <section className="space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0] border-b border-[#313438] pb-1.5">
            2. Field Verification Observations ({reportData.targetInspections.length})
          </h3>
          {reportData.targetInspections.length === 0 ? (
            <p className="text-[#969B9A]">No inspection records logged for this scope.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#1B1D1F] border border-[#313438] text-[#969B9A]">
                    <th className="py-2 px-3 font-medium">Seg / Date</th>
                    <th className="py-2 px-3 font-medium">Inspector &amp; Location</th>
                    <th className="py-2 px-3 font-medium text-right">Width / Sight</th>
                    <th className="py-2 px-3 font-medium">Signs / Obstruction / Night</th>
                    <th className="py-2 px-3 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {reportData.targetInspections.map((i) => (
                    <tr key={i.id} className="border-b border-[#2E3135] align-top">
                      <td className="py-2 px-3 font-mono whitespace-nowrap">
                        <strong className="text-[#F5D500]">{i.segmentId}</strong>
                        <br />
                        <span className="text-[#969B9A]">{i.date}</span>
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-[#F4F4F0]">{i.inspectorName}</div>
                        <div className="font-mono text-[11px] text-[#969B9A]">
                          {i.gpsLocation}
                          {i.isDemoRecord ? ' (Demo)' : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular whitespace-nowrap text-[#F4F4F0]">
                        {i.roadWidthM !== null ? `${i.roadWidthM.toFixed(1)} m` : 'Unknown'} /{' '}
                        {i.sightDistanceM !== null ? `${Math.round(i.sightDistanceM)} m` : 'Unknown'}
                      </td>
                      <td className="py-2 px-3 text-[#D4D6D4]">
                        {i.signVisibility} · {i.sightObstruction} · {i.nightVisibility}
                      </td>
                      <td className="py-2 px-3 text-[#D4D6D4] max-w-xs">{i.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 3. Suggested Interventions */}
        <section className="space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0] border-b border-[#313438] pb-1.5">
            3. Suggested Engineering Interventions ({reportData.targetRecs.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B1D1F] border border-[#313438] text-[#969B9A]">
                  <th className="py-2 px-3 font-medium">Seg</th>
                  <th className="py-2 px-3 font-medium">Candidate Intervention</th>
                  <th className="py-2 px-3 font-medium">IRC Ref. (Verified Edition)</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {reportData.targetRecs.map((r) => (
                  <tr key={r.recId} className="border-b border-[#2E3135] align-top">
                    <td className="py-2 px-3 font-mono font-semibold text-[#F5D500]">
                      {r.segmentId}
                    </td>
                    <td className="py-2 px-3">
                      <div className="font-medium text-[#F4F4F0]">{r.candidateIntervention}</div>
                      <div className="text-[11px] text-[#969B9A]">{r.observedProblem}</div>
                    </td>
                    <td className="py-2 px-3 font-mono text-[#F4F4F0] whitespace-nowrap">
                      {r.ircRef ? `${r.ircRef} (${r.ircEdition})` : '—'}
                    </td>
                    <td className="py-2 px-3 font-medium text-[#D4D6D4] whitespace-nowrap">
                      {r.approvalStatus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. Draft Quantities & Estimated Cost */}
        <section className="space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0] border-b border-[#313438] pb-1.5">
            4. Preliminary Draft Quantities &amp; Illustrative Cost ({RATE_SCHEDULE_VERSION})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B1D1F] border border-[#313438] text-[#969B9A]">
                  <th className="py-2 px-3 font-medium">Seg</th>
                  <th className="py-2 px-3 font-medium">Item</th>
                  <th className="py-2 px-3 font-medium text-right">Qty (Basis)</th>
                  <th className="py-2 px-3 font-medium text-right">Illustrative Rate</th>
                  <th className="py-2 px-3 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {reportData.targetBoq.map((l) => (
                  <tr key={l.lineId} className="border-b border-[#2E3135]">
                    <td className="py-2 px-3 font-mono text-[#F5D500]">{l.segmentId}</td>
                    <td className="py-2 px-3 text-[#F4F4F0]">{l.itemDescription}</td>
                    <td className="py-2 px-3 text-right font-mono tabular whitespace-nowrap text-[#D4D6D4]">
                      {l.quantity} {l.unit} ({l.quantityBasis})
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular whitespace-nowrap text-[#D4D6D4]">
                      {formatInr(l.rateInr)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold tabular whitespace-nowrap text-[#F4F4F0]">
                      {formatInr(l.amountInr)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-[#1B1D1F] font-semibold">
                  <td colSpan={4} className="py-2.5 px-3 text-right text-[#F4F4F0]">
                    Total Illustrative Preliminary Estimate (Not Tender-Ready)
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular text-[#F5D500]">
                    {formatInr(reportData.totalBoqInr)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 5. Budget Prioritisation */}
        <section className="space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0] border-b border-[#313438] pb-1.5">
            5. Budget Prioritisation Summary (Budget: {formatLakhs(budgetInr)})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#1B1D1F] border border-[#313438] text-[#969B9A]">
                  <th className="py-2 px-3 font-medium text-right">Rank</th>
                  <th className="py-2 px-3 font-medium">Segment</th>
                  <th className="py-2 px-3 font-medium text-right">Cost</th>
                  <th className="py-2 px-3 font-medium text-right">Priority Index</th>
                  <th className="py-2 px-3 font-medium">Selection Status &amp; Reason</th>
                </tr>
              </thead>
              <tbody>
                {reportData.targetPackages.map((p) => (
                  <tr key={p.segmentId} className="border-b border-[#2E3135]">
                    <td className="py-2 px-3 text-right font-mono tabular text-[#F4F4F0]">
                      #{p.rank}
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold text-[#F4F4F0]">
                      {p.segmentId}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular text-[#D4D6D4]">
                      {formatLakhs(p.packageCostInr)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular text-[#D4D6D4]">
                      {p.priorityIndex.toFixed(1)}
                    </td>
                    <td className="py-2 px-3 text-[#D4D6D4]">
                      <strong
                        className={
                          p.selected
                            ? 'text-[#F5D500]'
                            : p.status === 'Deferred — Verify First'
                            ? 'text-[#EB8242]'
                            : 'text-[#969B9A]'
                        }
                      >
                        {p.status}
                      </strong>{' '}
                      — {p.selectionReason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 6. Data Sources & Limitations */}
        <section className="space-y-2 border-t border-[#313438] pt-4 text-[#969B9A] leading-relaxed">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F0]">
            6. Data Sources, Verified Standards &amp; Key Limitations
          </h3>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              Corridor coordinates, baseline geometric indicators, and initial demo inspection
              (RS-04) are synthetic demonstration records and do not represent a surveyed real road.
            </li>
            <li>
              Verified IRC standards &amp; editions referenced:{' '}
              <strong className="text-[#F4F4F0]">IRC:67-2022</strong> (4th Rev.),{' '}
              <strong className="text-[#F4F4F0]">IRC:35-2015</strong> (2nd Rev.),{' '}
              <strong className="text-[#F4F4F0]">IRC:79-2019</strong> (1st Rev.),{' '}
              <strong className="text-[#F4F4F0]">IRC:99-2018</strong> (1st Rev.),{' '}
              <strong className="text-[#F4F4F0]">IRC:SP:20-2002</strong>, and{' '}
              <strong className="text-[#F4F4F0]">IRC:SP:88-2019</strong> (1st Rev.). Specific
              clause numbers must be confirmed by a qualified engineer directly against the printed
              standard.
            </li>
            <li>
              All quantities marked <em>Assumed</em> and all unit rates are illustrative
              placeholders — not official Tamil Nadu Highways Schedule of Rates (SoR).
            </li>
            <li>
              The Screening Index and Priority Index are transparent heuristic triage tools, not
              predictive crash models or proven safety-benefit calculations.
            </li>
          </ul>
        </section>
      </article>
    </div>
  );
};
