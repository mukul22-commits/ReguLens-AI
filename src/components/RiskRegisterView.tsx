import React, { useEffect, useState } from 'react';
import { Plus, CheckCircle2, Trash2, ListChecks, Info } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { MitigationProgressSparkline } from './MitigationProgressSparkline.tsx';
import {
  getRiskBand,
  type AuthUser,
  type FrameworkControl,
  type MitigationTaskStatus,
  type Obligation,
  type RiskItem,
  type RiskMitigationTask,
} from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const RiskRegisterView: React.FC<Props> = ({ currentUser }) => {
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [controls, setControls] = useState<FrameworkControl[]>([]);
  const [matrixMode, setMatrixMode] = useState<'residual' | 'inherent'>('residual');
  const [heatmapColorBy, setHeatmapColorBy] = useState<'frequency' | 'severity'>('frequency');
  const [selectedCell, setSelectedCell] = useState<{ l: number; i: number } | null>(null);
  const [hoveredCell, setHoveredCell] = useState<{ l: number; i: number } | null>(null);
  const [showScoringGuide, setShowScoringGuide] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create risk fields
  const [title, setTitle] = useState('');
  const [statement, setStatement] = useState('');
  const [asset, setAsset] = useState('');
  const [inhL, setInhL] = useState(4);
  const [inhI, setInhI] = useState(5);
  const [mitPct, setMitPct] = useState(40);
  const [resL, setResL] = useState(2);
  const [resI, setResI] = useState(4);
  const [treatment, setTreatment] = useState<'mitigate' | 'avoid' | 'transfer' | 'accept'>('mitigate');
  const [owner, setOwner] = useState(currentUser.full_name);
  const [existingControls, setExistingControls] = useState('');
  const [obligationId, setObligationId] = useState('');
  const [controlPk, setControlPk] = useState('');

  // Mitigation task form & inline edit state
  const [addingTaskForRiskId, setAddingTaskForRiskId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskAssignee, setTaskAssignee] = useState(currentUser.full_name);
  const [taskDueDate, setTaskDueDate] = useState('2027-01-15');
  const [editingNoteTaskId, setEditingNoteTaskId] = useState<string | null>(null);
  const [taskNoteDraft, setTaskNoteDraft] = useState('');

  const canModify = ['compliance_officer', 'risk_manager', 'security_engineer', 'admin'].includes(
    currentUser.role
  );

  async function loadAll() {
    try {
      setLoading(true);
      const [rsk, obl, ctrl] = await Promise.all([
        apiRequest<{ risks: RiskItem[] }>('/risks'),
        apiRequest<{ obligations: Obligation[] }>('/obligations'),
        apiRequest<{ controls: FrameworkControl[] }>('/controls'),
      ]);
      setRisks(rsk.risks);
      setObligations(obl.obligations);
      setControls(ctrl.controls);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load risk register');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateRisk(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/risks', {
        method: 'POST',
        body: JSON.stringify({
          title,
          statement_cause_event_impact: statement,
          asset_process: asset,
          obligation_id: obligationId || null,
          control_pk: controlPk || null,
          inherent_likelihood: inhL,
          inherent_impact: inhI,
          mitigation_factor_pct: mitPct,
          residual_likelihood: resL,
          residual_impact: resI,
          existing_controls: existingControls,
          treatment_choice: treatment,
          action_owner: owner,
        }),
      });
      setShowForm(false);
      setTitle('');
      setStatement('');
      setAsset('');
      setNotice('Risk assessment recorded in register.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create risk item');
    }
  }

  async function handleAttachTask(e: React.FormEvent, riskId: string) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/risks/${riskId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle,
          description: taskDescription,
          assignee: taskAssignee,
          due_date: taskDueDate,
        }),
      });
      setAddingTaskForRiskId(null);
      setTaskTitle('');
      setTaskDescription('');
      setNotice('Mitigation task attached to risk.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach mitigation task');
    }
  }

  async function handleUpdateTask(
    riskId: string,
    task: RiskMitigationTask,
    updates: { status?: MitigationTaskStatus; progress_pct?: number; completion_notes?: string }
  ) {
    setError(null);
    try {
      await apiRequest(`/risks/${riskId}/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      setEditingNoteTaskId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update mitigation task');
    }
  }

  async function handleDeleteTask(riskId: string, taskId: string) {
    setError(null);
    try {
      await apiRequest(`/risks/${riskId}/tasks/${taskId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove mitigation task');
    }
  }

  function getSeverityCellColor(score: number): string {
    const band = getRiskBand(score);
    if (band === 'Critical') return 'bg-red-100 text-red-900 border-red-200';
    if (band === 'High') return 'bg-amber-100 text-amber-900 border-amber-200';
    if (band === 'Moderate') return 'bg-yellow-50 text-yellow-900 border-yellow-200';
    return 'bg-emerald-50 text-emerald-900 border-emerald-200';
  }

  function getBandThresholdLabel(score: number): string {
    const band = getRiskBand(score);
    if (band === 'Critical') return 'Critical · 17–25';
    if (band === 'High') return 'High · 10–16';
    if (band === 'Moderate') return 'Moderate · 5–9';
    return 'Low · 1–4';
  }

  function getFrequencyCellColor(count: number, maxCount: number): string {
    if (count === 0) return 'bg-slate-50 text-slate-400 border-slate-200';
    if (maxCount <= 1) return 'bg-amber-200 text-amber-950 border-amber-300';
    if (maxCount === 2) {
      return count === 1
        ? 'bg-amber-100 text-amber-900 border-amber-200'
        : 'bg-orange-400 text-white border-orange-500';
    }
    const ratio = count / maxCount;
    if (ratio <= 0.35) return 'bg-amber-100 text-amber-900 border-amber-200';
    if (ratio <= 0.65) return 'bg-amber-300 text-amber-950 border-amber-400';
    if (ratio < 0.9) return 'bg-orange-500 text-white border-orange-600';
    return 'bg-red-600 text-white border-red-700';
  }

  const coordinateMap = new Map<string, RiskItem[]>();
  for (let l = 1; l <= 5; l++) {
    for (let i = 1; i <= 5; i++) {
      coordinateMap.set(`${l}-${i}`, []);
    }
  }
  for (const r of risks) {
    const l = matrixMode === 'residual' ? r.residual_likelihood : r.inherent_likelihood;
    const i = matrixMode === 'residual' ? r.residual_impact : r.inherent_impact;
    const bucket = coordinateMap.get(`${l}-${i}`);
    if (bucket) bucket.push(r);
  }

  const maxFrequency = Math.max(
    0,
    ...Array.from(coordinateMap.values()).map((items) => items.length)
  );
  const occupiedCells = Array.from(coordinateMap.values()).filter((items) => items.length > 0).length;

  let hotspotCell: { l: number; i: number; count: number; score: number } | null = null;
  for (let l = 1; l <= 5; l++) {
    for (let i = 1; i <= 5; i++) {
      const count = coordinateMap.get(`${l}-${i}`)?.length ?? 0;
      const score = l * i;
      if (
        count > 0 &&
        (!hotspotCell ||
          count > hotspotCell.count ||
          (count === hotspotCell.count && score > hotspotCell.score))
      ) {
        hotspotCell = { l, i, count, score };
      }
    }
  }

  const inspectedCell = hoveredCell ?? selectedCell;
  const inspectedRisks = inspectedCell
    ? coordinateMap.get(`${inspectedCell.l}-${inspectedCell.i}`) ?? []
    : [];

  const displayedRisks = selectedCell
    ? coordinateMap.get(`${selectedCell.l}-${selectedCell.i}`) ?? []
    : risks;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Quantitative 5×5 Risk Register
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Approved Scoring Policy: 1–4 Low · 5–9 Moderate · 10–16 High · 17–25 Critical (Likelihood 1–5 × Impact 1–5).
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              onClick={() => {
                setMatrixMode('residual');
                setSelectedCell(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                matrixMode === 'residual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Residual Risk
            </button>
            <button
              onClick={() => {
                setMatrixMode('inherent');
                setSelectedCell(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                matrixMode === 'inherent' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Inherent Risk
            </button>
          </div>
          {canModify && (
            <button
              onClick={() => setShowForm(!showForm)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Assess Risk</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {showForm && (
        <form onSubmit={handleCreateRisk} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">New Risk Assessment</h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-slate-500">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Risk Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Asset / Business Process</label>
              <input
                type="text"
                required
                value={asset}
                onChange={(e) => setAsset(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Action Owner</label>
              <input
                type="text"
                required
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Risk Statement (Cause – Event – Impact)
            </label>
            <textarea
              rows={2}
              required
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inh. Likelihood (1–5)</label>
              <input type="number" min={1} max={5} value={inhL} onChange={(e) => setInhL(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inh. Impact (1–5)</label>
              <input type="number" min={1} max={5} value={inhI} onChange={(e) => setInhI(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mitigation %</label>
              <input type="number" min={0} max={80} value={mitPct} onChange={(e) => setMitPct(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Res. Likelihood (1–5)</label>
              <input type="number" min={1} max={5} value={resL} onChange={(e) => setResL(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Res. Impact (1–5)</label>
              <input type="number" min={1} max={5} value={resI} onChange={(e) => setResI(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Treatment</label>
              <select value={treatment} onChange={(e) => setTreatment(e.target.value as typeof treatment)} className="w-full px-2 py-1.5 text-sm border border-slate-300 rounded-md bg-white">
                <option value="mitigate">Mitigate</option>
                <option value="avoid">Avoid</option>
                <option value="transfer">Transfer</option>
                <option value="accept">Accept</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Existing Controls</label>
              <input type="text" value={existingControls} onChange={(e) => setExistingControls(e.target.value)} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Linked Obligation</label>
              <select value={obligationId} onChange={(e) => setObligationId(e.target.value)} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white">
                <option value="">None</option>
                {obligations.map((o) => (
                  <option key={o.id} value={o.id}>{o.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Affected Control</label>
              <select value={controlPk} onChange={(e) => setControlPk(e.target.value)} className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white">
                <option value="">None</option>
                {controls.map((c) => (
                  <option key={c.id} value={c.id}>{c.framework} · {c.control_id}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 bg-[#0F766E] text-white text-xs font-medium rounded-md">
              Record Risk Assessment
            </button>
          </div>
        </form>
      )}

      {/* 5x5 Matrix + Register Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 relative">
                <h2 className="text-sm font-semibold text-slate-900">
                  5×5 {matrixMode === 'residual' ? 'Residual' : 'Inherent'} Risk Heatmap
                </h2>
                <div
                  className="relative"
                  onMouseEnter={() => setShowScoringGuide(true)}
                  onMouseLeave={() => setShowScoringGuide(false)}
                >
                  <button
                    type="button"
                    aria-label="Toggle 5x5 risk scoring thresholds guide"
                    aria-expanded={showScoringGuide}
                    onClick={() => setShowScoringGuide((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 rounded transition-colors"
                  >
                    <Info className="w-3 h-3 text-[#0F766E]" />
                    <span>Thresholds</span>
                  </button>
                  {showScoringGuide && (
                    <div
                      role="tooltip"
                      className="absolute left-0 top-full mt-1.5 z-20 w-72 bg-white border border-slate-200 rounded-md shadow-md p-3 text-left space-y-2"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                        <span className="text-xs font-semibold text-slate-900">
                          5×5 Matrix Scoring Thresholds
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">L(1–5) × I(1–5)</span>
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex items-start gap-2">
                          <span className="w-2.5 h-2.5 mt-0.5 rounded-xs bg-emerald-100 border border-emerald-300 shrink-0" />
                          <div>
                            <span className="font-mono font-semibold text-emerald-900">1–4 Low</span>
                            <span className="text-slate-600"> — Acceptable baseline; routine quarterly review.</span>
                          </div>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="w-2.5 h-2.5 mt-0.5 rounded-xs bg-yellow-100 border border-yellow-300 shrink-0" />
                          <div>
                            <span className="font-mono font-semibold text-yellow-900">5–9 Moderate</span>
                            <span className="text-slate-600"> — Monitor controls; schedule targeted remediation.</span>
                          </div>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="w-2.5 h-2.5 mt-0.5 rounded-xs bg-amber-200 border border-amber-400 shrink-0" />
                          <div>
                            <span className="font-mono font-semibold text-amber-950">10–16 High</span>
                            <span className="text-slate-600"> — Mandatory active treatment plan & CRO tracking.</span>
                          </div>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="w-2.5 h-2.5 mt-0.5 rounded-xs bg-red-200 border border-red-400 shrink-0" />
                          <div>
                            <span className="font-mono font-semibold text-red-900">17–25 Critical</span>
                            <span className="text-slate-600"> — Immediate executive escalation & urgent mitigation.</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {heatmapColorBy === 'frequency'
                  ? 'Cell color intensity reflects risk concentration per coordinate'
                  : 'Cell color reflects policy severity band (Likelihood × Impact)'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setHeatmapColorBy('frequency')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  heatmapColorBy === 'frequency'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Frequency
              </button>
              <button
                type="button"
                onClick={() => setHeatmapColorBy('severity')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  heatmapColorBy === 'severity'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Severity
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs border border-slate-200 rounded-md bg-slate-50 p-2.5">
            <div>
              <span className="text-[11px] text-slate-500 block">Total Risks</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">{risks.length}</span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Occupied Cells</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {occupiedCells}/25
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Top Hotspot</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {hotspotCell ? `L${hotspotCell.l}×I${hotspotCell.i} (${hotspotCell.count})` : '—'}
              </span>
            </div>
          </div>

          <div
            className="grid grid-cols-6 gap-1.5 text-center text-xs"
            onMouseLeave={() => setHoveredCell(null)}
          >
            <div className="text-[11px] font-medium text-slate-500 flex items-end justify-center pb-1">
              Imp ↓ / Lik →
            </div>
            {[1, 2, 3, 4, 5].map((l) => (
              <div key={l} className="font-mono font-semibold text-slate-600 py-1">
                L{l}
              </div>
            ))}

            {[5, 4, 3, 2, 1].map((impact) => (
              <React.Fragment key={impact}>
                <div className="font-mono font-semibold text-slate-600 flex items-center justify-center">
                  I{impact}
                </div>
                {[1, 2, 3, 4, 5].map((likelihood) => {
                  const score = impact * likelihood;
                  const band = getRiskBand(score);
                  const cellRisks = coordinateMap.get(`${likelihood}-${impact}`) ?? [];
                  const count = cellRisks.length;
                  const sharePct = risks.length > 0 ? Math.round((count / risks.length) * 100) : 0;
                  const isSelected = selectedCell?.l === likelihood && selectedCell?.i === impact;
                  const colorClass =
                    heatmapColorBy === 'frequency'
                      ? getFrequencyCellColor(count, maxFrequency)
                      : getSeverityCellColor(score);

                  return (
                    <button
                      key={`${impact}-${likelihood}`}
                      type="button"
                      aria-label={`Likelihood ${likelihood} Impact ${impact}, score ${score} (${band}), ${count} risks`}
                      title={`L${likelihood} × I${impact} · Score ${score} (${band}) · ${count} risk${count === 1 ? '' : 's'} (${sharePct}%)`}
                      onMouseEnter={() => setHoveredCell({ l: likelihood, i: impact })}
                      onFocus={() => setHoveredCell({ l: likelihood, i: impact })}
                      onClick={() =>
                        setSelectedCell(isSelected ? null : { l: likelihood, i: impact })
                      }
                      className={`h-14 rounded border flex flex-col items-center justify-center transition-all px-1 ${colorClass} ${
                        isSelected ? 'ring-2 ring-slate-900 ring-offset-1' : 'hover:opacity-90'
                      }`}
                    >
                      {heatmapColorBy === 'frequency' ? (
                        <>
                          <span className="font-mono text-sm font-semibold tabular-nums leading-none">
                            {count}
                          </span>
                          <span className="font-mono text-[10px] opacity-80 tabular-nums mt-1 leading-none">
                            S{score}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="font-mono text-xs font-semibold tabular-nums leading-none">
                            {score}
                          </span>
                          {count > 0 && (
                            <span className="text-[10px] font-mono font-medium tabular-nums mt-1 leading-none">
                              {count} {count === 1 ? 'risk' : 'risks'}
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {heatmapColorBy === 'frequency' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-700">Frequency:</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-slate-50 border border-slate-200 inline-block" />
                    <span className="font-mono tabular-nums">0</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-amber-100 border border-amber-200 inline-block" />
                    <span>Low</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-amber-300 border border-amber-400 inline-block" />
                    <span>Med</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-orange-500 border border-orange-600 inline-block" />
                    <span>High</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-red-600 border border-red-700 inline-block" />
                    <span className="font-mono tabular-nums">
                      Peak{maxFrequency > 0 ? ` (${maxFrequency})` : ''}
                    </span>
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-700">Severity Fill:</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-emerald-50 border border-emerald-200 inline-block" />
                    <span>Low (1–4)</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-yellow-50 border border-yellow-200 inline-block" />
                    <span>Moderate (5–9)</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-amber-100 border border-amber-200 inline-block" />
                    <span>High (10–16)</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded-xs bg-red-100 border border-red-200 inline-block" />
                    <span>Critical (17–25)</span>
                  </span>
                </div>
              )}

              {selectedCell && (
                <button
                  type="button"
                  onClick={() => setSelectedCell(null)}
                  className="text-xs font-medium text-[#0F766E] hover:underline"
                >
                  Clear filter
                </button>
              )}
            </div>

            {/* Always-visible 5x5 Matrix Severity Threshold Legend */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t border-slate-100">
              <div
                title="Scores 1–4: Acceptable baseline risk; routine quarterly monitoring"
                className="flex items-center gap-1.5 px-2 py-1 rounded border border-emerald-200 bg-emerald-50/70 text-emerald-900"
              >
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-400 shrink-0" />
                <span className="font-mono tabular-nums font-medium">1–4 Low</span>
              </div>
              <div
                title="Scores 5–9: Moderate exposure; track controls and schedule remediation"
                className="flex items-center gap-1.5 px-2 py-1 rounded border border-yellow-200 bg-yellow-50/80 text-yellow-900"
              >
                <span className="w-2.5 h-2.5 rounded-xs bg-yellow-400 shrink-0" />
                <span className="font-mono tabular-nums font-medium">5–9 Mod</span>
              </div>
              <div
                title="Scores 10–16: High exposure; active treatment plan and CRO tracking required"
                className="flex items-center gap-1.5 px-2 py-1 rounded border border-amber-200 bg-amber-50 text-amber-900"
              >
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 shrink-0" />
                <span className="font-mono tabular-nums font-medium">10–16 High</span>
              </div>
              <div
                title="Scores 17–25: Critical exposure; immediate executive escalation and mitigation"
                className="flex items-center gap-1.5 px-2 py-1 rounded border border-red-200 bg-red-50 text-red-900"
              >
                <span className="w-2.5 h-2.5 rounded-xs bg-red-600 shrink-0" />
                <span className="font-mono tabular-nums font-medium">17–25 Crit</span>
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1">
            {inspectedCell ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    L{inspectedCell.l} × I{inspectedCell.i} · Score {inspectedCell.l * inspectedCell.i} (
                    {getBandThresholdLabel(inspectedCell.l * inspectedCell.i)})
                  </span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    {inspectedRisks.length} risk{inspectedRisks.length === 1 ? '' : 's'}
                  </span>
                </div>
                {inspectedRisks.length > 0 ? (
                  <p className="text-slate-600 truncate">
                    {inspectedRisks.map((item) => item.title).join(' · ')}
                  </p>
                ) : (
                  <p className="text-slate-500">No risks currently recorded at this coordinate.</p>
                )}
              </>
            ) : (
              <p className="text-slate-500">
                Hover over or click any cell to inspect risks and filter the register by exact Likelihood × Impact coordinates.
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Risk Register & Mitigation Tasks ({displayedRisks.length})
            </h2>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading risk register...</div>
          ) : displayedRisks.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 text-center">
              No risks match the selected filter.
            </div>
          ) : (
            displayedRisks.map((r) => {
              const tasks = r.mitigation_tasks ?? [];
              const completedCount = tasks.filter((t) => t.status === 'completed').length;
              const avgProgress =
                tasks.length > 0
                  ? Math.round(tasks.reduce((sum, t) => sum + t.progress_pct, 0) / tasks.length)
                  : 0;

              return (
                <div key={r.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{r.asset_process}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">Treatment: {r.treatment_choice}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">Status: {r.status}</span>
                        {r.control_code && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{r.control_code}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 mt-1">{r.title}</h3>
                    </div>

                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
                      <div className="text-right">
                        <span className="text-slate-500 block font-sans">Inherent</span>
                        <span className="font-semibold text-slate-800">
                          {r.inherent_score} ({r.inherent_band})
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 block font-sans">Residual</span>
                        <span
                          className={`font-semibold ${
                            r.residual_band === 'Critical'
                              ? 'text-red-700'
                              : r.residual_band === 'High'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {r.residual_score} ({r.residual_band})
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed">{r.statement_cause_event_impact}</p>
                  <p className="text-xs text-slate-500">
                    Mitigation ({r.mitigation_factor_pct}%): {r.existing_controls || 'None documented'} · Owner: {r.action_owner} · Authority: {r.acceptance_authority}
                  </p>

                  {/* Mitigation Task Progress & Task List */}
                  <div className="border-t border-slate-100 pt-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-slate-700">
                        <ListChecks className="w-3.5 h-3.5 text-[#0F766E]" />
                        <span className="font-semibold">
                          Mitigation Action Plan ({tasks.length})
                        </span>
                        {tasks.length > 0 && (
                          <span className="font-mono text-slate-500 tabular-nums">
                            · {completedCount}/{tasks.length} completed · {avgProgress}% overall
                          </span>
                        )}
                      </div>

                      {canModify && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddingTaskForRiskId(addingTaskForRiskId === r.id ? null : r.id);
                            setTaskTitle('');
                            setTaskDescription('');
                            setTaskAssignee(r.action_owner || currentUser.full_name);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Attach Mitigation Task</span>
                        </button>
                      )}
                    </div>

                    {(tasks.length > 0 || (r.mitigation_progress_history?.length ?? 0) > 0) && (
                      <div className="space-y-2">
                        {tasks.length > 0 && (
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#0F766E] transition-all duration-200"
                              style={{ width: `${avgProgress}%` }}
                            />
                          </div>
                        )}
                        <MitigationProgressSparkline
                          history={r.mitigation_progress_history ?? []}
                          currentAvgProgress={avgProgress}
                        />
                      </div>
                    )}

                    {addingTaskForRiskId === r.id && (
                      <form
                        onSubmit={(e) => handleAttachTask(e, r.id)}
                        className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div className="sm:col-span-2">
                            <label className="block text-xs font-medium text-slate-700 mb-1">Task Title</label>
                            <input
                              type="text"
                              required
                              minLength={3}
                              value={taskTitle}
                              onChange={(e) => setTaskTitle(e.target.value)}
                              placeholder="e.g. Deploy automated key rotation & alerting"
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">Target Due Date</label>
                            <input
                              type="date"
                              value={taskDueDate}
                              onChange={(e) => setTaskDueDate(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">Task Assignee</label>
                            <input
                              type="text"
                              required
                              value={taskAssignee}
                              onChange={(e) => setTaskAssignee(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">Implementation Scope (Optional)</label>
                            <input
                              type="text"
                              value={taskDescription}
                              onChange={(e) => setTaskDescription(e.target.value)}
                              placeholder="Deliverable or verification criteria..."
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setAddingTaskForRiskId(null)}
                            className="px-2.5 py-1 text-xs text-slate-600"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="px-3 py-1 bg-[#0F766E] text-white text-xs font-medium rounded-md"
                          >
                            Add Task
                          </button>
                        </div>
                      </form>
                    )}

                    {tasks.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        No mitigation tasks attached yet. Attach specific tasks to track concrete risk reduction work.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                        {tasks.map((t) => (
                          <div key={t.id} className="p-3 text-xs space-y-2">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  {t.status === 'completed' && (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  )}
                                  <span
                                    className={`font-medium ${
                                      t.status === 'completed' ? 'text-slate-500 line-through' : 'text-slate-900'
                                    }`}
                                  >
                                    {t.title}
                                  </span>
                                </div>
                                {t.description && (
                                  <p className="text-slate-600 mt-0.5">{t.description}</p>
                                )}
                                <p className="text-slate-500 mt-1">
                                  Assignee: {t.assignee} · Due <span className="font-mono tabular-nums">{t.due_date}</span> ·{' '}
                                  <span className="font-mono font-medium text-slate-800 tabular-nums">
                                    {t.progress_pct}%
                                  </span>
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {canModify ? (
                                  <>
                                    <select
                                      aria-label={`Status for ${t.title}`}
                                      value={t.status}
                                      onChange={(e) =>
                                        handleUpdateTask(r.id, t, {
                                          status: e.target.value as MitigationTaskStatus,
                                        })
                                      }
                                      className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                                    >
                                      <option value="todo">To Do</option>
                                      <option value="in_progress">In Progress</option>
                                      <option value="blocked">Blocked</option>
                                      <option value="completed">Completed</option>
                                    </select>
                                    <input
                                      type="number"
                                      aria-label={`Progress percentage for ${t.title}`}
                                      min={0}
                                      max={100}
                                      step={5}
                                      value={t.progress_pct}
                                      onChange={(e) => {
                                        const val = Math.min(100, Math.max(0, Number(e.target.value)));
                                        handleUpdateTask(r.id, t, {
                                          progress_pct: val,
                                          status: val === 100 ? 'completed' : t.status === 'completed' ? 'in_progress' : t.status,
                                        });
                                      }}
                                      className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded text-right"
                                    />
                                    <button
                                      type="button"
                                      title="Update progress notes"
                                      onClick={() => {
                                        setEditingNoteTaskId(editingNoteTaskId === t.id ? null : t.id);
                                        setTaskNoteDraft(t.completion_notes || '');
                                      }}
                                      className="px-2 py-1 text-xs text-slate-600 border border-slate-200 rounded hover:bg-slate-50"
                                    >
                                      Note
                                    </button>
                                    <button
                                      type="button"
                                      title="Remove task"
                                      onClick={() => handleDeleteTask(r.id, t.id)}
                                      className="p-1 text-slate-400 hover:text-red-600"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <span
                                    className={`font-medium uppercase ${
                                      t.status === 'completed'
                                        ? 'text-emerald-700'
                                        : t.status === 'blocked'
                                          ? 'text-red-700'
                                          : 'text-slate-700'
                                    }`}
                                  >
                                    {t.status.replace('_', ' ')}
                                  </span>
                                )}
                              </div>
                            </div>

                            {t.completion_notes && editingNoteTaskId !== t.id && (
                              <p className="text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-100">
                                Progress note: {t.completion_notes}
                              </p>
                            )}

                            {editingNoteTaskId === t.id && (
                              <div className="flex items-center gap-2 pt-1">
                                <input
                                  type="text"
                                  value={taskNoteDraft}
                                  onChange={(e) => setTaskNoteDraft(e.target.value)}
                                  placeholder="Add implementation progress or blocker details..."
                                  className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateTask(r.id, t, { completion_notes: taskNoteDraft })
                                  }
                                  className="px-2.5 py-1 bg-[#0F766E] text-white text-xs rounded"
                                >
                                  Save Note
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
