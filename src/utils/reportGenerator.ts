import { RATE_SCHEDULE_VERSION } from '../data/pilotCorridor';
import { formatInr, formatLakhs } from '../engine/calculations';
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

function esc(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ReportPayload {
  scopeSegmentId: string | 'ALL';
  config: ScreeningConfig;
  budgetInr: number;
  segments: RoadSegment[];
  screenings: Record<string, ScreeningResult>;
  confidences: Record<string, ConfidenceResult>;
  inspections: InspectionRecord[];
  recommendations: SegmentRecommendation[];
  boqLines: DraftBoqLine[];
  budgetPackages: BudgetPackage[];
}

export function downloadHtmlReport(payload: ReportPayload) {
  const isAll = payload.scopeSegmentId === 'ALL';
  const targetSegments = isAll
    ? payload.segments
    : payload.segments.filter((s) => s.id === payload.scopeSegmentId);
  const targetIds = new Set(targetSegments.map((s) => s.id));

  const targetInspections = payload.inspections.filter((i) => targetIds.has(i.segmentId));
  const targetRecs = payload.recommendations.filter((r) => targetIds.has(r.segmentId));
  const targetBoq = payload.boqLines.filter((b) => targetIds.has(b.segmentId));
  const targetPackages = payload.budgetPackages.filter((p) => targetIds.has(p.segmentId));

  const totalBoq = targetBoq.reduce((sum, l) => sum + l.amountInr, 0);
  const allocated = targetPackages
    .filter((p) => p.selected)
    .reduce((sum, p) => sum + p.packageCostInr, 0);

  const generatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const scopeLabel = isAll
    ? 'Full 15 km Pilot Corridor (RS-01 to RS-15)'
    : `${targetSegments[0]?.id} — ${targetSegments[0]?.chainage} (${targetSegments[0]?.label})`;

  const segmentRows = targetSegments
    .map((seg) => {
      const sc = payload.screenings[seg.id];
      const cf = payload.confidences[seg.id];
      return `
      <tr>
        <td><strong>${esc(seg.id)}</strong><br><span class="muted">${esc(seg.chainage)}</span></td>
        <td>${esc(seg.label)}<br><span class="muted">${esc(seg.contextType)}</span></td>
        <td class="num">${sc.screeningIndex.toFixed(1)}<br><span class="muted">${esc(sc.category)}</span></td>
        <td class="num">${cf.confidenceScore.toFixed(1)}<br><span class="muted">${esc(cf.band)}</span></td>
        <td>${cf.requiresVerification ? 'Verification Required' : 'Adequate for Study'}</td>
        <td>${cf.missingCriticalFields.length > 0 ? esc(cf.missingCriticalFields.join(', ')) : 'None'}</td>
      </tr>`;
    })
    .join('');

  const indicatorRows = targetSegments
    .map((seg) => {
      const sc = payload.screenings[seg.id];
      return sc.breakdown
        .map(
          (b) => `
      <tr>
        <td>${esc(seg.id)}</td>
        <td>${esc(b.label)}</td>
        <td>${esc(b.observedText)}</td>
        <td>${esc(b.source)}</td>
        <td class="num">${b.effectiveWeight.toFixed(1)}%</td>
        <td class="num">${b.isMissing ? 'Unknown' : b.contribution.toFixed(1)}</td>
        <td>${b.isMissing ? 'Missing' : b.origin === 'field_verified' ? 'Field-Verified' : 'Simulated Desk'}</td>
      </tr>`,
        )
        .join('');
    })
    .join('');

  const inspectionRows =
    targetInspections.length === 0
      ? '<tr><td colspan="7" class="muted">No field inspection records submitted for this selection yet.</td></tr>'
      : targetInspections
          .map(
            (i) => `
      <tr>
        <td>${esc(i.segmentId)}</td>
        <td>${esc(i.date)}<br><span class="muted">${esc(i.inspectorName)}</span></td>
        <td>${esc(i.gpsLocation)}</td>
        <td class="num">${i.roadWidthM !== null ? `${i.roadWidthM.toFixed(1)} m` : 'Unknown'}</td>
        <td class="num">${i.sightDistanceM !== null ? `${Math.round(i.sightDistanceM)} m` : 'Unknown'}</td>
        <td>Signs: ${esc(i.signVisibility)}<br>Obstruction: ${esc(i.sightObstruction)}<br>Night: ${esc(i.nightVisibility)}</td>
        <td>${esc(i.notes)}${i.isDemoRecord ? '<br><span class="muted">[Simulated Demo Record]</span>' : ''}</td>
      </tr>`,
          )
          .join('');

  const recRows =
    targetRecs.length === 0
      ? '<tr><td colspan="5" class="muted">No candidate interventions triggered under current thresholds.</td></tr>'
      : targetRecs
          .map(
            (r) => `
      <tr>
        <td>${esc(r.segmentId)}</td>
        <td><strong>${esc(r.candidateIntervention)}</strong><br><span class="muted">${esc(r.observedProblem)}</span></td>
        <td>${r.ircRef ? `<strong>${esc(r.ircRef)}-${esc(r.ircEdition?.split(' ')[0] ?? '')}</strong><br><span class="muted">${esc(r.ircTitle)}</span>` : '—'}</td>
        <td>${esc(r.assumptions)}${r.evidenceGateWarning ? '<br><strong>Gate: Verify on site before physical work.</strong>' : ''}</td>
        <td>${esc(r.approvalStatus)}${r.reviewerNote ? `<br><span class="muted">${esc(r.reviewerNote)}</span>` : ''}</td>
      </tr>`,
          )
          .join('');

  const boqRows =
    targetBoq.length === 0
      ? '<tr><td colspan="6" class="muted">No draft BOQ items generated.</td></tr>'
      : targetBoq
          .map(
            (l) => `
      <tr>
        <td>${esc(l.segmentId)}</td>
        <td>${esc(l.itemDescription)}<br><span class="muted">${esc(l.rateSource)}</span></td>
        <td class="num">${l.quantity} <span class="muted">(${esc(l.quantityBasis)})</span></td>
        <td>${esc(l.unit)}</td>
        <td class="num">${esc(formatInr(l.rateInr))}</td>
        <td class="num"><strong>${esc(formatInr(l.amountInr))}</strong></td>
      </tr>`,
          )
          .join('');

  const budgetRows =
    targetPackages.length === 0
      ? '<tr><td colspan="6" class="muted">No packages available for prioritisation.</td></tr>'
      : targetPackages
          .map(
            (p) => `
      <tr>
        <td class="num">#${p.rank}</td>
        <td><strong>${esc(p.segmentId)}</strong> · ${esc(p.chainage)}</td>
        <td class="num">${esc(formatLakhs(p.packageCostInr))}</td>
        <td class="num">${p.priorityIndex.toFixed(1)}</td>
        <td class="num">${p.confidenceScore.toFixed(1)} (${esc(p.confidenceBand)})</td>
        <td><strong>${esc(p.status)}</strong><br><span class="muted">${esc(p.selectionReason)}</span></td>
      </tr>`,
          )
          .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>RoadShield AI — Engineering Screening Report</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111C18; background: #fff; margin: 0; padding: 32px; line-height: 1.45; font-size: 13px; }
  .header { border-bottom: 2px solid #056947; padding-bottom: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
  h1 { margin: 0 0 4px 0; font-size: 22px; color: #056947; }
  h2 { font-size: 15px; margin: 26px 0 10px 0; padding-bottom: 4px; border-bottom: 1px solid #DDE4E1; color: #111C18; }
  .disclaimer { background: #F6F8F7; border: 1px solid #DDE4E1; padding: 12px 14px; border-radius: 6px; margin-bottom: 20px; font-size: 12px; color: #43554E; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
  .kpi { border: 1px solid #DDE4E1; border-radius: 6px; padding: 10px 12px; }
  .kpi .label { font-size: 11px; color: #64766F; margin-bottom: 4px; }
  .kpi .val { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px; }
  th, td { border: 1px solid #DDE4E1; padding: 7px 9px; text-align: left; vertical-align: top; }
  th { background: #F6F8F7; font-weight: 600; color: #111C18; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .muted { color: #64766F; font-size: 11px; }
  .total-row td { background: #ECF6F2; font-weight: 600; }
  footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #DDE4E1; font-size: 11px; color: #64766F; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>RoadShield AI — Rural Road Safety Engineering Report</h1>
      <div class="muted">Scope: ${esc(scopeLabel)} · Generated: ${esc(generatedAt)}</div>
    </div>
    <div style="text-align:right">
      <div style="font-weight:600;font-size:12px">PROTOTYPE DECISION SUPPORT</div>
      <div class="muted">Tamil Nadu Rural Pilot Dataset (Simulated)</div>
    </div>
  </div>

  <div class="disclaimer">
    <strong>Important Engineering Disclaimer:</strong> This report is generated by a prototype decision-support tool using clearly labelled simulated demonstration data where field surveys are unavailable. Screening indices (0–100) do <strong>not</strong> predict accident probability or guarantee crash reduction. Evidence Confidence is reported separately from Screening Index. Draft BOQ quantities and rates are <strong>illustrative and not tender-ready</strong>. Qualified road safety engineer verification and reference to printed IRC standards are mandatory prior to design or procurement.
  </div>

  <div class="kpi-grid">
    <div class="kpi"><div class="label">Segments Covered</div><div class="val">${targetSegments.length}</div></div>
    <div class="kpi"><div class="label">Screening Weights</div><div class="val" style="font-size:12px">C:${payload.config.weights.sharpCurve}% · J:${payload.config.weights.junctionDensity}% · A:${payload.config.weights.alignmentChange}% · P:${payload.config.weights.activityProximity}%</div></div>
    <div class="kpi"><div class="label">Illustrative BOQ Total</div><div class="val">${esc(formatLakhs(totalBoq))}</div></div>
    <div class="kpi"><div class="label">Budget Allocated (${esc(formatLakhs(payload.budgetInr))})</div><div class="val">${esc(formatLakhs(allocated))}</div></div>
  </div>

  <h2>1. Segment Details, Risk Screening & Evidence Confidence</h2>
  <table>
    <thead><tr><th>Segment</th><th>Description</th><th class="num">Screening Index (0–100)</th><th class="num">Confidence (0–100)</th><th>Verification Gate</th><th>Missing Critical Evidence</th></tr></thead>
    <tbody>${segmentRows}</tbody>
  </table>

  <h2>2. Screening Indicator Breakdown</h2>
  <table>
    <thead><tr><th>Seg</th><th>Indicator</th><th>Observed Value</th><th>Data Source</th><th class="num">Eff. Weight</th><th class="num">Contribution</th><th>Status</th></tr></thead>
    <tbody>${indicatorRows}</tbody>
  </table>

  <h2>3. Field Verification Observations</h2>
  <table>
    <thead><tr><th>Seg</th><th>Date & Inspector</th><th>Location (Demo/Field)</th><th class="num">Road Width</th><th class="num">Sight Dist.</th><th>Visibility & Obstruction</th><th>Notes</th></tr></thead>
    <tbody>${inspectionRows}</tbody>
  </table>

  <h2>4. Candidate Engineering Recommendations (Verified IRC Editions Only)</h2>
  <table>
    <thead><tr><th>Seg</th><th>Candidate Intervention & Trigger</th><th>IRC Reference & Edition</th><th>Assumptions & Gate</th><th>Approval Status</th></tr></thead>
    <tbody>${recRows}</tbody>
  </table>

  <h2>5. Preliminary Draft BOQ (Illustrative — Not Tender-Ready)</h2>
  <p class="muted">Rate schedule note: ${esc(RATE_SCHEDULE_VERSION)}</p>
  <table>
    <thead><tr><th>Seg</th><th>Item Description</th><th class="num">Qty (Basis)</th><th>Unit</th><th class="num">Illustrative Rate</th><th class="num">Amount</th></tr></thead>
    <tbody>
      ${boqRows}
      <tr class="total-row"><td colspan="5" style="text-align:right">Illustrative Preliminary Total</td><td class="num">${esc(formatInr(totalBoq))}</td></tr>
    </tbody>
  </table>

  <h2>6. Budget Prioritisation (Greedy Baseline)</h2>
  <p class="muted">Priority Index = [Screening Index × (0.50 + 0.50 × Confidence/100) × (1 + 0.15 × (Indicators−1))] ÷ max(Package Cost ₹L, 0.5). Heuristic ranking score only — not a proven safety benefit.</p>
  <table>
    <thead><tr><th class="num">Rank</th><th>Segment</th><th class="num">Package Cost</th><th class="num">Priority Index</th><th class="num">Evidence Strength</th><th>Selection Status & Reason</th></tr></thead>
    <tbody>${budgetRows}</tbody>
  </table>

  <h2>7. Data Sources, Verified Standards & Limitations</h2>
  <ul>
    <li>Corridor coordinates and desk baseline indicators are synthetic demonstration records for a 15 km illustrative Tamil Nadu rural corridor. They do not represent a surveyed real-world highway.</li>
    <li>Verified IRC editions referenced in the intervention catalogue: IRC:67-2022 (Fourth Revision), IRC:35-2015 (Second Revision), IRC:79-2019 (First Revision), IRC:99-2018 (First Revision), IRC:SP:20-2002, and IRC:SP:88-2019 (First Revision). Specific clause numbers are intentionally omitted until verified directly against the printed standards.</li>
    <li>All unit rates and quantities in the Draft BOQ are illustrative placeholder estimates — NOT official Tamil Nadu Highways Schedule of Rates (SoR).</li>
  </ul>

  <footer>RoadShield AI — Engineering Decision-Support Prototype · Generated ${esc(generatedAt)}</footer>
</body>
</html>`;

  const fname = isAll
    ? 'roadshield_ai_corridor_report.html'
    : `roadshield_ai_${payload.scopeSegmentId.toLowerCase()}_report.html`;
  triggerDownload(fname, html, 'text/html;charset=utf-8');
}

function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadScreeningCsv(
  segments: RoadSegment[],
  screenings: Record<string, ScreeningResult>,
  confidences: Record<string, ConfidenceResult>,
) {
  const headers = [
    'Segment ID',
    'Chainage',
    'Label',
    'Screening Index (0-100)',
    'Screening Category',
    'Evidence Confidence (0-100)',
    'Confidence Band',
    'Verification Required',
    'Sharp Curve',
    'Junction Density',
    'Alignment Change',
    'Activity Proximity',
    'Road Width Status',
    'Sight Distance Status',
    'Sign Condition Status',
    'Traffic Volume Status',
    'Missing Critical Fields',
    'Data Type',
  ];

  const rows = segments.map((s) => {
    const sc = screenings[s.id];
    const cf = confidences[s.id];
    return [
      s.id,
      s.chainage,
      s.label,
      sc.screeningIndex,
      sc.category,
      cf.confidenceScore,
      cf.band,
      cf.requiresVerification ? 'Yes' : 'No',
      s.indicators.sharpCurve.value ?? 'Unknown',
      s.indicators.junctionDensity.value ?? 'Unknown',
      s.indicators.alignmentChange.value ?? 'Unknown',
      s.indicators.activityProximity.value ?? 'Unknown',
      s.evidence.roadWidth.valueLabel,
      s.evidence.sightDistance.valueLabel,
      s.evidence.signCondition.valueLabel,
      s.evidence.trafficVolume.valueLabel,
      cf.missingCriticalFields.join('; ') || 'None',
      'Simulated Pilot / Demo',
    ]
      .map(csvCell)
      .join(',');
  });

  triggerDownload(
    'roadshield_ai_screening_summary.csv',
    [headers.map(csvCell).join(','), ...rows].join('\n'),
    'text/csv;charset=utf-8',
  );
}

export function downloadBoqCsv(boqLines: DraftBoqLine[]) {
  const headers = [
    'Line ID',
    'Segment ID',
    'Item Description',
    'Quantity',
    'Quantity Basis',
    'Unit',
    'Illustrative Rate (INR)',
    'Amount (INR)',
    'Approval Status',
    'Rate Source',
  ];
  const rows = boqLines.map((l) =>
    [
      l.lineId,
      l.segmentId,
      l.itemDescription,
      l.quantity,
      l.quantityBasis,
      l.unit,
      l.rateInr,
      l.amountInr,
      l.approvalStatus,
      l.rateSource,
    ]
      .map(csvCell)
      .join(','),
  );
  triggerDownload(
    'roadshield_ai_draft_boq_illustrative.csv',
    [headers.map(csvCell).join(','), ...rows].join('\n'),
    'text/csv;charset=utf-8',
  );
}
