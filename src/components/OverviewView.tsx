import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api.ts';
import { RiskCategoryDistributionCard } from './RiskCategoryDistributionCard.tsx';
import type {
  AuditEventRecord,
  ChangeRecord,
  RiskForecastPoint,
  RiskItem,
  RiskMonthlyTrend,
  RiskTrendRegressionMeta,
} from '../types/grc.ts';

export type NavSection =
  | 'role-landing-view'
  | 'overview'
  | 'sources'
  | 'obligations'
  | 'risks'
  | 'vendors'
  | 'policies'
  | 'ccm'
  | 'resilience'
  | 'evidence'
  | 'audits'
  | 'ai'
  | 'ledger';

interface OverviewKpis {
  sources_count: number;
  versions_count: number;
  pending_changes: number;
  obligations_total: number;
  obligations_approved: number;
  controls_total: number;
  mapped_controls: number;
  high_critical_residual_risks: number;
  high_risk_open_treating_count: number;
  high_risk_open_count: number;
  high_risk_treating_count: number;
  avg_high_risk_dwell_days: number;
  max_high_risk_dwell_days: number;
  total_risks: number;
  evidence_total: number;
  evidence_verified: number;
  open_findings: number;
  closed_findings: number;
  pending_ai_reviews: number;
  vendors_total?: number;
  vendors_critical?: number;
  policies_total?: number;
  pending_exceptions?: number;
  kris_alerting?: number;
  active_incidents?: number;
  bcm_plans_total?: number;
  privacy_ropa_total?: number;
  audit_events_count: number;
  ledger_valid: boolean;
}

interface OverviewViewProps {
  onNavigate: (section: NavSection) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({ onNavigate }) => {
  const [kpis, setKpis] = useState<OverviewKpis | null>(null);
  const [changes, setChanges] = useState<ChangeRecord[]>([]);
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [riskTrends, setRiskTrends] = useState<RiskMonthlyTrend[]>([]);
  const [riskForecast, setRiskForecast] = useState<RiskForecastPoint[]>([]);
  const [regressionMeta, setRegressionMeta] = useState<RiskTrendRegressionMeta | null>(null);
  const [events, setEvents] = useState<AuditEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const [ov, chg, rsk, trd, ev] = await Promise.all([
          apiRequest<{ kpis: OverviewKpis }>('/dashboard/overview'),
          apiRequest<{ changes: ChangeRecord[] }>('/changes'),
          apiRequest<{ risks: RiskItem[] }>('/risks'),
          apiRequest<{
            trends: RiskMonthlyTrend[];
            forecast?: RiskForecastPoint[];
            regression?: RiskTrendRegressionMeta;
          }>('/dashboard/risk-trends'),
          apiRequest<{ events: AuditEventRecord[] }>('/audit-events'),
        ]);
        if (!active) return;
        setKpis(ov.kpis);
        setChanges(chg.changes.slice(0, 5));
        setRisks(rsk.risks);
        setRiskTrends(trd.trends);
        setRiskForecast(trd.forecast ?? []);
        setRegressionMeta(trd.regression ?? null);
        setEvents(ev.events.slice(0, 6));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load overview');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (error || !kpis) {
    return (
      <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
        {error || 'Overview unavailable.'}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Enterprise Compliance & Risk Posture
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Live database metrics across regulatory ingestion, obligation traceability, risk treatment, evidence integrity, and audit closure.
          </p>
        </div>
        <button
          onClick={() => onNavigate('sources')}
          className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <span>Review Regulatory Changes</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 5-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Regulatory Sources & Diffs</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2 font-mono">
            {kpis.sources_count}
          </p>
          <p className="text-xs text-slate-600 mt-2">
            {kpis.versions_count} versions · {kpis.pending_changes} pending review
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Obligations & Control Coverage</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2 font-mono">
            {kpis.obligations_approved}/{kpis.obligations_total}
          </p>
          <p className="text-xs text-slate-600 mt-2">
            {kpis.mapped_controls} of {kpis.controls_total} framework controls mapped
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Residual High & Critical Risks</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2 font-mono">
            {kpis.high_critical_residual_risks}
          </p>
          <p className="text-xs text-slate-600 mt-2">
            Across {kpis.total_risks} scored register items (5×5)
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('risks')}
          className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-5 text-left transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Avg. High-Risk Open/Treating Age</p>
          <div className="flex items-baseline gap-1.5 mt-2">
            <p className="text-3xl font-semibold text-slate-900 tabular-nums font-mono">
              {kpis.avg_high_risk_dwell_days.toFixed(1)}
            </p>
            <span className="text-xs font-medium text-slate-500">days</span>
          </div>
          <p className="text-xs text-slate-600 mt-2">
            {kpis.high_risk_open_treating_count > 0
              ? `${kpis.high_risk_open_count} open · ${kpis.high_risk_treating_count} treating (max ${kpis.max_high_risk_dwell_days.toFixed(1)}d)`
              : 'No high-risk items pending acceptance or closure'}
          </p>
        </button>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Evidence Vault & Audit Findings</p>
          <p className="text-3xl font-semibold text-slate-900 tabular-nums mt-2 font-mono">
            {kpis.evidence_verified}/{kpis.evidence_total}
          </p>
          <p className="text-xs text-slate-600 mt-2">
            SHA-256 verified · {kpis.open_findings} open findings
          </p>
        </div>
      </div>

      {/* Extended Enterprise GRC Domain Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('vendors')}
          className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-4 text-left transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Third-Party Vendor Risk (TPRM)</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.vendors_total ?? 0} vendors
          </p>
          <p className="text-xs text-slate-600 mt-1">
            {kpis.vendors_critical ?? 0} Critical ICT · DORA Art. 28
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('policies')}
          className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-4 text-left transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Policies &amp; Workforce Attestation</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.policies_total ?? 0} active
          </p>
          <p className="text-xs text-slate-600 mt-1">
            {kpis.pending_exceptions ?? 0} exception requests pending
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ccm')}
          className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-4 text-left transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">CCM Telemetry &amp; Incidents</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.kris_alerting ?? 0} KRI alerts
          </p>
          <p className="text-xs text-slate-600 mt-1">
            {kpis.active_incidents ?? 0} active incidents · Reg SLA clocks
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('resilience')}
          className="bg-white border border-slate-200 hover:border-slate-300 rounded-lg p-4 text-left transition-colors"
        >
          <p className="text-xs font-medium text-slate-500">Resilience (BIA) &amp; Privacy (RoPA)</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {kpis.bcm_plans_total ?? 0} BIA · {kpis.privacy_ropa_total ?? 0} RoPA
          </p>
          <p className="text-xs text-slate-600 mt-1">
            RTO/RPO drills &amp; GDPR Art. 30 DPIAs
          </p>
        </button>
      </div>

      {/* Executive Risk Analytics Row: Historical Trend + 5x5 Category Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                High &amp; Critical Risk Trend &amp; 3-Month Forecast
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Historical snapshots (score ≥ 10 &amp; mean residual score) with OLS linear regression 3-month projection
              </p>
            </div>
            {riskTrends.length >= 2 && (
              <div className="text-right shrink-0">
                <div className="text-xs font-mono text-slate-700 tabular-nums">
                  {riskTrends[0].high_critical_count} → {riskTrends[riskTrends.length - 1].high_critical_count} actual
                  {riskForecast.length > 0 && (
                    <span className="text-sky-700">
                      {' '}
                      → {riskForecast[riskForecast.length - 1].forecast_high_critical_count} projected
                    </span>
                  )}
                </div>
                {regressionMeta && (
                  <p className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                    Regression slope: {regressionMeta.high_critical_slope_per_month >= 0 ? '+' : ''}
                    {regressionMeta.high_critical_slope_per_month}/mo
                  </p>
                )}
              </div>
            )}
          </div>

          {riskTrends.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500">
              No monthly risk snapshots recorded yet.
            </div>
          ) : (
            <div className="h-72 w-full flex-1 min-h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={[
                    ...riskTrends.map((t, idx) =>
                      idx === riskTrends.length - 1 && riskForecast.length > 0
                        ? {
                            ...t,
                            forecast_high_critical_count: t.high_critical_count,
                            forecast_avg_residual_score: t.avg_residual_score,
                          }
                        : t
                    ),
                    ...riskForecast,
                  ]}
                  margin={{ top: 10, right: 20, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="month_label"
                    tick={{ fontSize: 12, fill: '#475569' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="count"
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <YAxis
                    yAxisId="score"
                    orientation="right"
                    domain={[0, 25]}
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={40}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#0F172A',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  {riskTrends.length > 0 && riskForecast.length > 0 && (
                    <ReferenceLine
                      yAxisId="count"
                      x={riskTrends[riskTrends.length - 1].month_label}
                      stroke="#94A3B8"
                      strokeDasharray="3 3"
                      label={{
                        value: 'Forecast →',
                        position: 'insideTopRight',
                        fontSize: 11,
                        fill: '#64748B',
                      }}
                    />
                  )}
                  <Line
                    yAxisId="count"
                    type="monotone"
                    dataKey="high_critical_count"
                    name="Residual High & Critical Items"
                    stroke="#DC2626"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#DC2626' }}
                    activeDot={{ r: 6 }}
                  />
                  <Line
                    yAxisId="count"
                    type="monotone"
                    dataKey="inherent_high_critical_count"
                    name="Inherent High & Critical Baseline"
                    stroke="#94A3B8"
                    strokeWidth={1.75}
                    strokeDasharray="4 4"
                    dot={{ r: 3, fill: '#94A3B8' }}
                  />
                  <Line
                    yAxisId="score"
                    type="monotone"
                    dataKey="avg_residual_score"
                    name="Avg. Residual Risk Score (out of 25)"
                    stroke="#0F766E"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: '#0F766E' }}
                  />
                  <Line
                    yAxisId="count"
                    type="monotone"
                    dataKey="forecast_high_critical_count"
                    name="3-Mo Forecast (High & Critical)"
                    stroke="#0284C7"
                    strokeWidth={2.25}
                    strokeDasharray="6 4"
                    dot={{ r: 4, fill: '#FFFFFF', stroke: '#0284C7', strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                  />
                  <Line
                    yAxisId="score"
                    type="monotone"
                    dataKey="forecast_avg_residual_score"
                    name="3-Mo Forecast (Avg. Score)"
                    stroke="#0EA5E9"
                    strokeWidth={1.75}
                    strokeDasharray="3 3"
                    dot={{ r: 3, fill: '#FFFFFF', stroke: '#0EA5E9', strokeWidth: 1.75 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5">
          <RiskCategoryDistributionCard
            risks={risks}
            onInspectMatrix={() => onNavigate('risks')}
          />
        </div>
      </div>

      {/* Main Two-Column Analytical Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Pending Regulatory Change Queue */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent Regulatory Deltas</h2>
              <p className="text-xs text-slate-500 mt-0.5">Detected additions, modifications, and deletions awaiting or completing analyst review</p>
            </div>
            <button
              onClick={() => onNavigate('sources')}
              className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
            >
              Open Diff Queue
            </button>
          </div>
          {changes.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No version comparisons recorded yet. Upload two versions of a regulatory document to compute deltas.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {changes.map((c) => (
                <div key={c.id} className="px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-slate-50/70">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-800">{c.section_ref}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{c.change_type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{c.source_title}</span>
                    </div>
                    <p className="text-sm text-slate-800 mt-1">{c.semantic_summary}</p>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                      c.disposition === 'approved'
                        ? 'text-emerald-700'
                        : c.disposition === 'rejected'
                          ? 'text-red-700'
                          : c.disposition === 'deferred'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                    }`}
                  >
                    {c.disposition.charAt(0).toUpperCase() + c.disposition.slice(1)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Residual Risk & Ledger Integrity Summary */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-slate-900">Top Residual Risk Exposures</h2>
              <button
                onClick={() => onNavigate('risks')}
                className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
              >
                5×5 Matrix
              </button>
            </div>
            {risks.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No risk items scored yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {risks.slice(0, 4).map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{r.title}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {r.action_owner} · {r.treatment_choice}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {r.residual_score}/25
                      </span>
                      <span
                        className={`block text-xs font-medium ${
                          r.residual_band === 'Critical'
                            ? 'text-red-700'
                            : r.residual_band === 'High'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {r.residual_band}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-base font-semibold text-slate-900">Audit Ledger & AI Oversight</h2>
              <button
                onClick={() => onNavigate('ledger')}
                className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
              >
                Verify Chain
              </button>
            </div>
            <div className="flex items-center gap-2 text-sm py-2">
              {kpis.ledger_valid ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="text-slate-800">
                    Write-once ledger verified ({kpis.audit_events_count} chained events)
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                  <span className="text-red-700 font-medium">Ledger integrity alert detected</span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Pending AI human sign-offs: <span className="font-mono font-medium text-slate-800 tabular-nums">{kpis.pending_ai_reviews}</span>
            </p>
            <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
              {events.slice(0, 4).map((ev) => (
                <div key={ev.id} className="flex items-center justify-between text-xs gap-2">
                  <span className="font-mono text-slate-700 truncate">{ev.action}</span>
                  <span className="text-slate-500 font-mono tabular-nums shrink-0">
                    #{ev.seq} · {ev.created_at.slice(11, 19)}Z
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
