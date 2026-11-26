import { BarChart3 } from 'lucide-react';
import { formatMinorCurrency } from '../lib/currency';
import type { CurrencyCode, DashboardTimeSeriesPoint } from '../types/tipstars';

interface EarningsTrendChartProps {
  currency: CurrencyCode;
  series: DashboardTimeSeriesPoint[];
  title?: string;
}

export function EarningsTrendChart({
  currency,
  series,
  title = 'Net Earnings & Gross Support Trend',
}: EarningsTrendChartProps) {
  if (!series || series.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6 text-center">
        <BarChart3 className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-[#0B1D33]">No settled chart data in {currency} yet</p>
        <p className="mt-1 text-xs text-slate-500">
          Settled tips in {currency} will appear here automatically from the financial ledger.
        </p>
      </div>
    );
  }

  const maxVal = Math.max(...series.map((p) => p.grossMinor), 1);
  const svgW = 640;
  const svgH = 210;
  const padLeft = 16;
  const padRight = 16;
  const padTop = 20;
  const padBottom = 34;
  const chartW = svgW - padLeft - padRight;
  const chartH = svgH - padTop - padBottom;
  const slotW = chartW / Math.max(series.length, 1);
  const barW = Math.min(34, Math.max(10, slotW * 0.56));

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#0B1D33]">{title}</h3>
          <p className="text-xs text-slate-500">Authoritative ledger totals ({currency})</p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />
            Gross
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#4CA60E]" />
            Net
          </span>
        </div>
      </div>

      <div className="mt-4 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          role="img"
          aria-label={`${title} in ${currency}`}
          className="h-52 w-full min-w-[360px]"
        >
          {/* Baseline & horizontal guides */}
          {[0, 0.5, 1].map((ratio) => {
            const y = padTop + chartH * (1 - ratio);
            return (
              <line
                key={ratio}
                x1={padLeft}
                y1={y}
                x2={svgW - padRight}
                y2={y}
                stroke="#E2E8F0"
                strokeDasharray={ratio === 0 ? undefined : '4 4'}
                strokeWidth="1"
              />
            );
          })}

          {series.map((pt, idx) => {
            const cx = padLeft + slotW * idx + slotW / 2;
            const grossH = Math.max(4, (pt.grossMinor / maxVal) * chartH);
            const netH = Math.max(3, (pt.netMinor / maxVal) * chartH);
            const x = cx - barW / 2;
            const grossY = padTop + chartH - grossH;
            const netY = padTop + chartH - netH;

            return (
              <g key={pt.date}>
                <title>
                  {`${pt.date}: Gross ${formatMinorCurrency(pt.grossMinor, currency)} · Net ${formatMinorCurrency(
                    pt.netMinor,
                    currency
                  )} (${pt.tipCount} tip${pt.tipCount === 1 ? '' : 's'})`}
                </title>
                <rect
                  x={x}
                  y={grossY}
                  width={barW}
                  height={grossH}
                  rx="4"
                  fill="#E2E8F0"
                />
                <rect
                  x={x}
                  y={netY}
                  width={barW}
                  height={netH}
                  rx="4"
                  fill="#4CA60E"
                />
                <text
                  x={cx}
                  y={svgH - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#64748B"
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

interface CurrencyBreakdownBarsProps {
  items: Array<{
    currency: CurrencyCode;
    netMinor: number;
    tipCount: number;
  }>;
}

export function CurrencyBreakdownBars({ items }: CurrencyBreakdownBarsProps) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-6 text-center">
        <p className="text-sm font-medium text-[#0B1D33]">No currency activity recorded yet</p>
        <p className="mt-1 text-xs text-slate-500">
          Multi-currency support totals appear once tips settle on the ledger.
        </p>
      </div>
    );
  }

  const totalCount = Math.max(
    items.reduce((acc, item) => acc + item.tipCount, 0),
    1
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <h3 className="text-sm font-semibold text-[#0B1D33]">Currency Distribution</h3>
      <p className="text-xs text-slate-500">Share of settled tips and net earnings per currency</p>
      <div className="mt-4 space-y-3">
        {items.map((item) => {
          const pct = Math.round((item.tipCount / totalCount) * 100);
          return (
            <div key={item.currency}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0B1D33]">
                  {item.currency} · <span className="font-normal text-slate-500">{item.tipCount} tip(s)</span>
                </span>
                <span className="font-mono tabular-nums font-medium text-[#0B1D33]">
                  {formatMinorCurrency(item.netMinor, item.currency)} ({pct}%)
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#0B1D33]"
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
