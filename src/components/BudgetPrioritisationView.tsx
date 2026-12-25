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
import { ArrowRight } from 'lucide-react';
import { formatInr, formatLakhs } from '../engine/calculations';
import { BudgetPackage, ModuleId, PrioritisationMode } from '../types/roadshield';

interface BudgetPrioritisationViewProps {
  budgetInr: number;
  mode: PrioritisationMode;
  deferLowConfidence: boolean;
  packages: BudgetPackage[];
  onChangeBudgetSettings: (
    budgetInr: number,
    mode?: PrioritisationMode,
    deferLowConfidence?: boolean,
  ) => void;
  onLogSnapshot: (budgetInr: number) => void;
  onNavigate: (module: ModuleId, segmentId?: string) => void;
}

const PRESETS_LAKHS = [5, 8, 12, 20, 30];

export const BudgetPrioritisationView: React.FC<BudgetPrioritisationViewProps> = ({
  budgetInr,
  mode,
  deferLowConfidence,
  packages,
  onChangeBudgetSettings,
  onLogSnapshot,
  onNavigate,
}) => {
  const [inputLakhs, setInputLakhs] = useState(() => String(budgetInr / 100000));

  const selectedPackages = useMemo(() => packages.filter((p) => p.selected), [packages]);
  const allocatedInr = useMemo(
    () => selectedPackages.reduce((s, p) => s + p.packageCostInr, 0),
    [selectedPackages],
  );
  const remainingInr = Math.max(0, budgetInr - allocatedInr);
  const avgEvidence = useMemo(() => {
    if (selectedPackages.length === 0) return 0;
    return (
      selectedPackages.reduce((s, p) => s + p.confidenceScore, 0) / selectedPackages.length
    );
  }, [selectedPackages]);

  const applyBudgetLakhs = (lakhs: number) => {
    const clean = Math.max(0, Math.min(500, Number.isFinite(lakhs) ? lakhs : 0));
    setInputLakhs(String(clean));
    const inr = Math.round(clean * 100000);
    onChangeBudgetSettings(inr);
    onLogSnapshot(inr);
  };

  const chartData = useMemo(
    () =>
      packages.map((p) => ({
        id: p.segmentId,
        costLakhs: p.packageCostLakhs,
        priorityIndex: p.priorityIndex,
        status: p.status,
      })),
    [packages],
  );

  return (
    <div className="space-y-5">
      {/* Controls & Transparent Priority Index Documentation */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5 space-y-4">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-7 space-y-2.5">
            <h2 className="font-display text-base font-semibold text-[#F4F4F0]">
              Budget Prioritisation (Transparent Greedy Baseline)
            </h2>
            <p className="text-xs text-[#969B9A] leading-relaxed">
              Candidate intervention packages are ranked using an explicitly documented heuristic{' '}
              <strong className="text-[#F4F4F0]">Priority Index</strong> and selected greedily
              until the remaining budget cannot cover the next package. This index is{' '}
              <strong className="text-[#F4F4F0]">not</strong> a proven safety benefit or predicted
              crash-reduction value.
            </p>
            <div className="bg-[#16181A] border border-[#313438] rounded-md px-3.5 py-2.5 text-[11px] font-mono text-[#F4F4F0] leading-relaxed">
              E = 0.50 + 0.50 × (Confidence / 100) &nbsp;|&nbsp; B = 1 + 0.15 × (Indicators − 1)
              <br />
              Need Score = Screening Index × E × B &nbsp;|&nbsp; Priority Index = Need Score ÷
              max(Cost in ₹ Lakhs, 0.5)
            </div>
          </div>

          <div className="xl:col-span-5 space-y-3 bg-[#1B1D1F] border border-[#313438] rounded-md p-4">
            <div>
              <label
                htmlFor="budget-lakhs-input"
                className="block text-xs font-medium text-[#F4F4F0] mb-1.5"
              >
                Available Pilot Budget (₹ Lakhs)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="budget-lakhs-input"
                  type="number"
                  min={0}
                  max={500}
                  step="1"
                  value={inputLakhs}
                  onChange={(e) => setInputLakhs(e.target.value)}
                  className="flex-1 h-9 px-3 bg-[#16181A] text-[#F4F4F0] border border-[#383C40] rounded-md font-mono text-sm tabular"
                />
                <button
                  type="button"
                  onClick={() => applyBudgetLakhs(Number(inputLakhs))}
                  className="h-9 px-4 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md whitespace-nowrap transition-colors"
                >
                  Apply Budget
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {PRESETS_LAKHS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => applyBudgetLakhs(val)}
                    className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
                      Math.abs(budgetInr / 100000 - val) < 0.01
                        ? 'bg-[#F5D500] text-[#101112] font-semibold border-[#F5D500]'
                        : 'bg-[#16181A] text-[#D4D6D4] border-[#383C40] hover:border-[#F5D500]/50'
                    }`}
                  >
                    ₹{val}L
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2.5 border-t border-[#313438] space-y-2.5 text-xs">
              <div className="flex items-center gap-1 p-1 bg-[#16181A] border border-[#313438] rounded-md">
                <button
                  type="button"
                  onClick={() => onChangeBudgetSettings(budgetInr, 'cost_effective')}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded transition-colors ${
                    mode === 'cost_effective'
                      ? 'bg-[#F5D500]/15 text-[#F5D500] border border-[#F5D500]/40'
                      : 'text-[#969B9A] hover:text-[#F4F4F0] border border-transparent'
                  }`}
                >
                  Priority Index / ₹L
                </button>
                <button
                  type="button"
                  onClick={() => onChangeBudgetSettings(budgetInr, 'need_first')}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded transition-colors ${
                    mode === 'need_first'
                      ? 'bg-[#F5D500]/15 text-[#F5D500] border border-[#F5D500]/40'
                      : 'text-[#969B9A] hover:text-[#F4F4F0] border border-transparent'
                  }`}
                >
                  Need Score First
                </button>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-[#D4D6D4] select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={deferLowConfidence}
                  onChange={(e) => onChangeBudgetSettings(budgetInr, mode, e.target.checked)}
                  className="accent-[#F5D500]"
                />
                <span>Hold low-confidence segments for field verification before funding</span>
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Allocation Summary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Total Budget</div>
          <div className="font-display text-2xl font-bold text-[#F4F4F0] tabular mt-1">
            {formatLakhs(budgetInr)}
          </div>
          <div className="text-[11px] font-mono text-[#969B9A]">{formatInr(budgetInr)}</div>
        </div>
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Allocated (Greedy)</div>
          <div className="font-display text-2xl font-bold text-[#F5D500] tabular mt-1">
            {formatLakhs(allocatedInr)}
          </div>
          <div className="text-[11px] text-[#969B9A] tabular">
            {budgetInr > 0
              ? `${Math.round((allocatedInr / budgetInr) * 100)}% utilised`
              : '0% utilised'}
          </div>
        </div>
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Remaining Balance</div>
          <div className="font-display text-2xl font-bold text-[#F4F4F0] tabular mt-1">
            {formatLakhs(remainingInr)}
          </div>
          <div className="text-[11px] text-[#969B9A]">Illustrative contingency</div>
        </div>
        <div className="bg-[#222426] border border-[#313438] rounded-lg p-4">
          <div className="text-xs text-[#969B9A]">Selected Packages</div>
          <div className="font-display text-2xl font-bold text-[#F4F4F0] tabular mt-1">
            {selectedPackages.length}{' '}
            <span className="text-xs font-sans font-normal text-[#969B9A]">
              of {packages.length}
            </span>
          </div>
          <div className="text-[11px] text-[#969B9A] tabular">
            Avg evidence: {avgEvidence.toFixed(1)} / 100
          </div>
        </div>
      </section>

      {/* Allocation Bar Chart */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-base font-semibold text-[#F4F4F0]">
            Package Cost (₹ Lakhs) by Greedy Rank
          </h3>
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#969B9A]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#F5D500]" /> Selected
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#EB8242]" /> Deferred — Verify First
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#464A50]" /> Exceeds Budget
            </span>
          </div>
        </div>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 16, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#313438" vertical={false} />
              <XAxis dataKey="id" tick={{ fontSize: 11, fill: '#969B9A' }} axisLine={{ stroke: '#313438' }} />
              <YAxis tick={{ fontSize: 11, fill: '#969B9A' }} unit="L" axisLine={{ stroke: '#313438' }} />
              <Tooltip
                formatter={(value: unknown) => [`₹${Number(value).toFixed(2)} Lakhs`, 'Package Cost']}
                contentStyle={{
                  backgroundColor: '#1B1D1F',
                  borderColor: '#383C40',
                  borderRadius: 6,
                  fontSize: 12,
                  color: '#F4F4F0',
                }}
                labelStyle={{ color: '#F5D500', fontFamily: 'IBM Plex Mono, monospace' }}
              />
              <Bar dataKey="costLakhs" radius={[4, 4, 0, 0]} maxBarSize={44}>
                {chartData.map((entry) => (
                  <Cell
                    key={entry.id}
                    fill={
                      entry.status === 'Selected'
                        ? '#F5D500'
                        : entry.status === 'Deferred — Verify First'
                        ? '#EB8242'
                        : '#464A50'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Ranked Candidate Intervention Packages Table */}
      <section className="bg-[#222426] border border-[#313438] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 bg-[#1B1D1F] border-b border-[#313438]">
          <h3 className="font-display text-base font-semibold text-[#F4F4F0]">
            Ranked Intervention Packages
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-[#1B1D1F] border-b border-[#313438] text-[#969B9A]">
                <th className="py-2.5 px-3 font-medium text-right">Rank</th>
                <th className="py-2.5 px-3 font-medium">Segment Package</th>
                <th className="py-2.5 px-3 font-medium">Indicators Addressed</th>
                <th className="py-2.5 px-3 font-medium text-right">Cost</th>
                <th className="py-2.5 px-3 font-medium text-right">Evidence</th>
                <th className="py-2.5 px-3 font-medium text-right">Priority Index</th>
                <th className="py-2.5 px-3 font-medium">Status &amp; Selection Reason</th>
                <th className="py-2.5 px-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2E3135]">
              {packages.map((pkg) => (
                <tr
                  key={pkg.segmentId}
                  className={`align-top transition-colors ${
                    pkg.selected ? 'bg-[#F5D500]/[0.04]' : 'hover:bg-[#1B1D1F]/70'
                  }`}
                >
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular text-[#F4F4F0]">
                    #{pkg.rank}
                  </td>
                  <td className="py-3 px-3 max-w-[220px]">
                    <div className="font-semibold text-[#F4F4F0]">
                      <span className="font-mono text-[#F5D500]">{pkg.segmentId}</span> ·{' '}
                      {pkg.chainage}
                    </div>
                    <div className="text-[11px] text-[#969B9A]">
                      {pkg.interventionCount} candidate item(s)
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[#D4D6D4]">
                    {pkg.indicatorsAddressed.join(', ')}
                    <div className="text-[11px] text-[#969B9A] tabular">
                      Screening: {pkg.screeningIndex.toFixed(1)} ({pkg.screeningCategory})
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular whitespace-nowrap">
                    <div className="font-semibold text-[#F4F4F0]">
                      {formatLakhs(pkg.packageCostInr)}
                    </div>
                    {pkg.selected && (
                      <div className="text-[10px] text-[#969B9A]">
                        cum. {formatLakhs(pkg.cumulativeCostInr)}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular whitespace-nowrap">
                    <div
                      className={`font-medium ${
                        pkg.requiresVerification ? 'text-[#EB8242]' : 'text-[#40B37E]'
                      }`}
                    >
                      {pkg.confidenceScore.toFixed(1)}
                    </div>
                    <div className="text-[10px] text-[#969B9A]">{pkg.confidenceBand}</div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular text-[#F4F4F0] whitespace-nowrap">
                    {mode === 'cost_effective'
                      ? pkg.priorityIndex.toFixed(1)
                      : pkg.rawNeedScore.toFixed(1)}
                    <span className="block text-[10px] font-normal text-[#969B9A]">
                      {mode === 'cost_effective' ? 'per ₹L' : 'need score'}
                    </span>
                  </td>
                  <td className="py-3 px-3 max-w-xs">
                    <div
                      className={`font-semibold ${
                        pkg.status === 'Selected'
                          ? 'text-[#F5D500]'
                          : pkg.status === 'Deferred — Verify First'
                          ? 'text-[#EB8242]'
                          : 'text-[#969B9A]'
                      }`}
                    >
                      {pkg.status}
                    </div>
                    <div className="text-[11px] text-[#D4D6D4] mt-0.5 leading-snug">
                      {pkg.selectionReason}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(
                          pkg.requiresVerification ? 'verification' : 'recommendations',
                          pkg.segmentId,
                        )
                      }
                      className="inline-flex items-center gap-1 text-[#F5D500] font-medium hover:underline"
                    >
                      <span>{pkg.requiresVerification ? 'Verify' : 'Inspect'}</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
