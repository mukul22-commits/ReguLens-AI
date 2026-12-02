import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { getRiskBand, type RiskBand, type RiskItem } from '../types/grc.ts';

interface Props {
  risks: RiskItem[];
  onInspectMatrix: () => void;
}

interface CategoryBucket {
  band: RiskBand;
  label: string;
  range: string;
  count: number;
  pct: number;
  color: string;
}

const BAND_META: Array<{ band: RiskBand; range: string; color: string }> = [
  { band: 'Critical', range: '17–25', color: '#DC2626' },
  { band: 'High', range: '10–16', color: '#D97706' },
  { band: 'Moderate', range: '5–9', color: '#CA8A04' },
  { band: 'Low', range: '1–4', color: '#059669' },
];

export const RiskCategoryDistributionCard: React.FC<Props> = ({ risks, onInspectMatrix }) => {
  const [scoreMode, setScoreMode] = useState<'residual' | 'inherent'>('residual');

  const total = risks.length;
  const counts: Record<RiskBand, number> = {
    Critical: 0,
    High: 0,
    Moderate: 0,
    Low: 0,
  };

  for (const r of risks) {
    const score = scoreMode === 'residual' ? r.residual_score : r.inherent_score;
    const band = getRiskBand(score);
    counts[band] += 1;
  }

  const buckets: CategoryBucket[] = BAND_META.map((m) => ({
    band: m.band,
    label: `${m.band} (${m.range})`,
    range: m.range,
    count: counts[m.band],
    pct: total > 0 ? Math.round((counts[m.band] / total) * 100) : 0,
    color: m.color,
  }));

  const criticalCount = counts.Critical;
  const highCount = counts.High;
  const topHeavyCount = criticalCount + highCount;
  const criticalShare = total > 0 ? criticalCount / total : 0;
  const topHeavyShare = total > 0 ? topHeavyCount / total : 0;
  const topHeavyPct = Math.round(topHeavyShare * 100);
  const controlledPct = 100 - topHeavyPct;

  let postureLabel = 'Balanced Profile';
  let postureTone = 'bg-emerald-50 border-emerald-200 text-emerald-900';
  let postureDetail = `${controlledPct}% of scored items sit within Low or Moderate bands.`;
  let PostureIcon = CheckCircle2;

  if (total === 0) {
    postureLabel = 'No Risks Scored';
    postureTone = 'bg-slate-50 border-slate-200 text-slate-700';
    postureDetail = 'Add risk assessments to evaluate 5×5 category concentration.';
    PostureIcon = ShieldAlert;
  } else if (criticalShare >= 0.25 || topHeavyShare >= 0.5) {
    postureLabel = 'Top-Heavy Profile';
    postureTone = 'bg-red-50 border-red-200 text-red-900';
    postureDetail = `${topHeavyPct}% of risks cluster in High/Critical zones (${criticalCount} Critical, ${highCount} High).`;
    PostureIcon = AlertTriangle;
  } else if (topHeavyShare >= 0.3) {
    postureLabel = 'Moderately Elevated Profile';
    postureTone = 'bg-amber-50 border-amber-200 text-amber-900';
    postureDetail = `${topHeavyPct}% of risks sit in High/Critical zones; prioritize active treatment.`;
    PostureIcon = ShieldAlert;
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3.5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            5×5 Heatmap Category Distribution
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Concentration across severity bands ({total} scored item{total === 1 ? '' : 's'})
          </p>
        </div>

        <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md shrink-0">
          <button
            type="button"
            onClick={() => setScoreMode('residual')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
              scoreMode === 'residual'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Residual
          </button>
          <button
            type="button"
            onClick={() => setScoreMode('inherent')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
              scoreMode === 'inherent'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Inherent
          </button>
        </div>
      </div>

      {/* Top-Heavy Profile Diagnostic Banner */}
      <div className={`border rounded-md px-3 py-2.5 flex items-start gap-2.5 ${postureTone}`}>
        <PostureIcon className="w-4 h-4 mt-0.5 shrink-0" />
        <div className="min-w-0 text-xs">
          <p className="font-semibold">{postureLabel}</p>
          <p className="opacity-90 mt-0.5">{postureDetail}</p>
        </div>
      </div>

      {/* Proportional Distribution Bar */}
      {total > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Critical + High Share</span>
            <span className="font-mono font-semibold text-slate-800 tabular-nums">
              {topHeavyCount}/{total} ({topHeavyPct}%)
            </span>
          </div>
          <div
            className="w-full h-2.5 bg-slate-100 rounded-xs overflow-hidden flex border border-slate-200/70"
            role="img"
            aria-label={`Risk distribution: ${counts.Critical} Critical, ${counts.High} High, ${counts.Moderate} Moderate, ${counts.Low} Low`}
          >
            {buckets.map((b) =>
              b.count > 0 ? (
                <div
                  key={b.band}
                  style={{
                    width: `${(b.count / total) * 100}%`,
                    backgroundColor: b.color,
                  }}
                  title={`${b.label}: ${b.count} risk${b.count === 1 ? '' : 's'} (${b.pct}%)`}
                />
              ) : null
            )}
          </div>
        </div>
      )}

      {/* Horizontal Category Bar Chart ordered Critical -> Low */}
      {total === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-slate-500">
          No risk distribution data available.
        </div>
      ) : (
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={buckets}
              layout="vertical"
              margin={{ top: 2, right: 20, left: 6, bottom: 2 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={106}
                tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                formatter={(value) => [`${String(value)} risks`, 'Count']}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  fontSize: '12px',
                  color: '#0F172A',
                }}
              />
              <Bar dataKey="count" barSize={18} radius={[0, 3, 3, 0]}>
                {buckets.map((b) => (
                  <Cell key={b.band} fill={b.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Compact Tabular Summary + Matrix Link */}
      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600">
          {buckets.map((b) => (
            <span key={b.band} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-xs inline-block shrink-0"
                style={{ backgroundColor: b.color }}
              />
              <span>
                {b.band}: <strong className="text-slate-900">{b.count}</strong> ({b.pct}%)
              </span>
            </span>
          ))}
        </div>

        <button
          type="button"
          onClick={onInspectMatrix}
          className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
        >
          Inspect 5×5 Matrix
        </button>
      </div>
    </div>
  );
};
