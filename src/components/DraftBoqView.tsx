import React, { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { RATE_SCHEDULE_VERSION } from '../data/pilotCorridor';
import { formatInr, formatLakhs } from '../engine/calculations';
import { downloadBoqCsv } from '../utils/reportGenerator';
import {
  ApprovalStatus,
  BoqItemOverride,
  DraftBoqLine,
  RoadSegment,
} from '../types/roadshield';

interface DraftBoqViewProps {
  segments: RoadSegment[];
  boqLines: DraftBoqLine[];
  selectedSegmentId: string;
  onUpdateBoq: (recId: string, patch: BoqItemOverride) => void;
  onResetBoq: () => void;
}

export const DraftBoqView: React.FC<DraftBoqViewProps> = ({
  segments,
  boqLines,
  selectedSegmentId,
  onUpdateBoq,
  onResetBoq,
}) => {
  const [segmentFilter, setSegmentFilter] = useState<'ALL' | string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ApprovalStatus>('ALL');

  const filteredLines = useMemo(() => {
    return boqLines.filter((l) => {
      if (segmentFilter !== 'ALL' && l.segmentId !== segmentFilter) return false;
      if (statusFilter !== 'ALL' && l.approvalStatus !== statusFilter) return false;
      return true;
    });
  }, [boqLines, segmentFilter, statusFilter]);

  const totals = useMemo(() => {
    const filteredTotal = filteredLines.reduce((s, l) => s + l.amountInr, 0);
    const assumedCount = filteredLines.filter((l) => l.quantityBasis === 'Assumed').length;
    const measuredCount = filteredLines.filter((l) => l.quantityBasis === 'Measured').length;
    const approvedTotal = filteredLines
      .filter((l) => l.approvalStatus === 'Approved for Study')
      .reduce((s, l) => s + l.amountInr, 0);
    return { filteredTotal, assumedCount, measuredCount, approvedTotal };
  }, [filteredLines]);

  return (
    <div className="space-y-5">
      {/* Not Tender-Ready Notice & Summary */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
              Preliminary Draft Bill of Quantities (Illustrative — Not Tender-Ready)
            </h2>
            <p className="text-xs text-[#969B9A] mt-1 leading-relaxed">
              Rate-schedule source:{' '}
              <strong className="text-[#F4F4F0]">{RATE_SCHEDULE_VERSION}</strong>. All unit rates
              and assumed quantities are strictly illustrative placeholders for screening-level
              budgeting. They are <strong className="text-[#F4F4F0]">not</strong> official Tamil
              Nadu Highways Schedule of Rates (SoR) and must not be used for tendering or
              procurement without detailed engineering estimates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadBoqCsv(filteredLines)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md whitespace-nowrap transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export BOQ CSV</span>
            </button>
            <button
              type="button"
              onClick={onResetBoq}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#D4D6D4] bg-[#1B1D1F] border border-[#383C40] hover:bg-[#2A2D31] rounded-md whitespace-nowrap transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Edits</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[#313438] text-xs tabular">
          <div>
            <div className="text-[#969B9A]">Filtered Preliminary Total</div>
            <div className="font-display text-2xl font-bold text-[#F4F4F0] mt-0.5">
              {formatLakhs(totals.filteredTotal)}
            </div>
            <div className="text-[11px] font-mono text-[#969B9A]">
              {formatInr(totals.filteredTotal)}
            </div>
          </div>
          <div>
            <div className="text-[#969B9A]">Approved-for-Study Subset</div>
            <div className="font-display text-2xl font-bold text-[#F5D500] mt-0.5">
              {formatLakhs(totals.approvedTotal)}
            </div>
            <div className="text-[11px] text-[#969B9A]">Still requires detailed design</div>
          </div>
          <div>
            <div className="text-[#969B9A]">Active Line Items</div>
            <div className="font-display text-2xl font-bold text-[#F4F4F0] mt-0.5">
              {filteredLines.length}
            </div>
            <div className="text-[11px] text-[#969B9A]">
              {totals.assumedCount} assumed · {totals.measuredCount} measured
            </div>
          </div>
          <div>
            <div className="text-[#969B9A]">Quick Segment Filter</div>
            <div className="mt-1.5 flex items-center gap-2">
              <select
                value={segmentFilter}
                onChange={(e) => setSegmentFilter(e.target.value)}
                className="h-8 px-2 text-xs border border-[#383C40] rounded-md bg-[#16181A] text-[#F4F4F0] font-mono"
                aria-label="Filter BOQ by segment"
              >
                <option value="ALL">All segments</option>
                <option value={selectedSegmentId}>Active ({selectedSegmentId})</option>
                {segments
                  .filter((s) => s.id !== selectedSegmentId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.id}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Filter Toolbar + Editable BOQ Table */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 bg-[#1B1D1F] border-b border-[#313438] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-[#D4D6D4]">
            Edit quantities, basis, or illustrative unit rates inline — Budget Prioritisation and
            Report update automatically.
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ApprovalStatus)}
            className="h-8 px-2 text-xs border border-[#383C40] rounded-md bg-[#16181A] text-[#F4F4F0]"
            aria-label="Filter BOQ by approval status"
          >
            <option value="ALL">All statuses</option>
            <option value="Approved for Study">Approved for Study</option>
            <option value="Proposed">Proposed</option>
            <option value="Hold — Verify First">Hold — Verify First</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#1B1D1F] border-b border-[#313438] text-[#969B9A]">
                <th className="py-2.5 px-3 font-medium">Seg</th>
                <th className="py-2.5 px-3 font-medium">Item Description &amp; Source</th>
                <th className="py-2.5 px-3 font-medium text-right">Quantity</th>
                <th className="py-2.5 px-3 font-medium">Basis</th>
                <th className="py-2.5 px-3 font-medium">Unit</th>
                <th className="py-2.5 px-3 font-medium text-right">Rate (₹)</th>
                <th className="py-2.5 px-3 font-medium text-right">Amount (₹)</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E3135]">
              {filteredLines.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#969B9A]">
                    No BOQ lines match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredLines.map((line) => (
                  <tr key={line.lineId} className="align-top hover:bg-[#1B1D1F]/70 transition-colors">
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#F5D500] whitespace-nowrap">
                      {line.segmentId}
                    </td>
                    <td className="py-2.5 px-3 max-w-sm">
                      <div className="font-medium text-[#F4F4F0]">{line.itemDescription}</div>
                      <div className="text-[11px] text-[#969B9A] mt-0.5">
                        {line.rateSource}
                        {line.isUserEdited ? ' · Edited by user' : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={line.quantity}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          onUpdateBoq(line.recId, { quantity: v });
                        }}
                        className="w-20 h-8 px-2 text-right font-mono tabular bg-[#16181A] text-[#F4F4F0] border border-[#383C40] rounded"
                        aria-label={`Quantity for ${line.lineId}`}
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={line.quantityBasis}
                        onChange={(e) =>
                          onUpdateBoq(line.recId, {
                            quantityBasis: e.target.value as 'Assumed' | 'Measured',
                          })
                        }
                        className="h-8 px-1.5 text-xs bg-[#16181A] text-[#F4F4F0] border border-[#383C40] rounded"
                        aria-label={`Quantity basis for ${line.lineId}`}
                      >
                        <option value="Assumed">Assumed</option>
                        <option value="Measured">Measured</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-[#D4D6D4] whitespace-nowrap">{line.unit}</td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        step="100"
                        value={line.rateInr}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          onUpdateBoq(line.recId, { unitRateInr: v });
                        }}
                        className="w-24 h-8 px-2 text-right font-mono tabular bg-[#16181A] text-[#F4F4F0] border border-[#383C40] rounded"
                        aria-label={`Rate for ${line.lineId}`}
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular text-[#F4F4F0] whitespace-nowrap">
                      {formatInr(line.amountInr)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-[11px] font-medium whitespace-nowrap ${
                        line.approvalStatus === 'Approved for Study'
                          ? 'text-[#F5D500]'
                          : line.approvalStatus === 'Hold — Verify First'
                          ? 'text-[#EB8242]'
                          : 'text-[#969B9A]'
                      }`}
                    >
                      {line.approvalStatus}
                    </td>
                  </tr>
                ))
              )}
              {filteredLines.length > 0 && (
                <tr className="bg-[#1B1D1F] border-t border-[#383C40] font-semibold">
                  <td colSpan={6} className="py-3 px-3 text-right text-[#F4F4F0]">
                    Illustrative Preliminary Total (Unverified — Not Tender-Ready)
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular text-[#F5D500] whitespace-nowrap">
                    {formatInr(totals.filteredTotal)}
                  </td>
                  <td className="py-3 px-3 text-[11px] text-[#D4D6D4]">
                    {formatLakhs(totals.filteredTotal)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
