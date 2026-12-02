import React, { useEffect, useState } from 'react';
import { Plus, CheckCircle2, RotateCcw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuditFinding, AuditPlan, AuthUser, EvidenceItem, FrameworkControl } from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const AuditsRemediationView: React.FC<Props> = ({ currentUser }) => {
  const [audits, setAudits] = useState<AuditPlan[]>([]);
  const [findings, setFindings] = useState<AuditFinding[]>([]);
  const [controls, setControls] = useState<FrameworkControl[]>([]);
  const [evidenceList, setEvidenceList] = useState<EvidenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Audit
  const [showAuditForm, setShowAuditForm] = useState(false);
  const [auditTitle, setAuditTitle] = useState('');
  const [auditFramework, setAuditFramework] = useState('AICPA SOC 2');
  const [auditScope, setAuditScope] = useState('');
  const [auditProcedures, setAuditProcedures] = useState('');

  // Create Finding
  const [showFindingForm, setShowFindingForm] = useState(false);
  const [findingAuditId, setFindingAuditId] = useState('');
  const [findingControlPk, setFindingControlPk] = useState('');
  const [findingTitle, setFindingTitle] = useState('');
  const [findingSeverity, setFindingSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');
  const [findingObs, setFindingObs] = useState('');
  const [findingOwner, setFindingOwner] = useState('Elena Vance (CISO)');

  // Remediation / Verification inline state
  const [remediatingId, setRemediatingId] = useState<string | null>(null);
  const [rootCause, setRootCause] = useState('');
  const [correctiveAction, setCorrectiveAction] = useState('');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState('');

  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [verificationNote, setVerificationNote] = useState('');

  const isLeadAuditor = currentUser.role === 'lead_auditor';
  const canPlanAudit = currentUser.role === 'lead_auditor' || currentUser.role === 'admin';
  const canRemediate = currentUser.role === 'compliance_officer' || currentUser.role === 'admin';

  async function loadAll() {
    try {
      setLoading(true);
      const [audRes, ctrlRes, evRes] = await Promise.all([
        apiRequest<{ audits: AuditPlan[]; findings: AuditFinding[] }>('/audits'),
        apiRequest<{ controls: FrameworkControl[] }>('/controls'),
        apiRequest<{ evidence: EvidenceItem[] }>('/evidence'),
      ]);
      setAudits(audRes.audits);
      setFindings(audRes.findings);
      setControls(ctrlRes.controls);
      setEvidenceList(evRes.evidence);
      if (audRes.audits.length > 0 && !findingAuditId) {
        setFindingAuditId(audRes.audits[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audits & findings');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateAudit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/audits', {
        method: 'POST',
        body: JSON.stringify({
          title: auditTitle,
          framework: auditFramework,
          scope: auditScope,
          test_procedures: auditProcedures,
        }),
      });
      setShowAuditForm(false);
      setAuditTitle('');
      setAuditScope('');
      setAuditProcedures('');
      setNotice('Audit plan created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create audit plan');
    }
  }

  async function handleCreateFinding(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/findings', {
        method: 'POST',
        body: JSON.stringify({
          audit_id: findingAuditId,
          control_pk: findingControlPk || null,
          title: findingTitle,
          severity: findingSeverity,
          observation: findingObs,
          action_owner: findingOwner,
        }),
      });
      setShowFindingForm(false);
      setFindingTitle('');
      setFindingObs('');
      setNotice('Audit finding recorded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record finding');
    }
  }

  async function handleSubmitRemediation(e: React.FormEvent, findingId: string) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest(`/findings/${findingId}/remediate`, {
        method: 'PATCH',
        body: JSON.stringify({
          root_cause: rootCause,
          corrective_action: correctiveAction,
          evidence_id: selectedEvidenceId || null,
        }),
      });
      setRemediatingId(null);
      setRootCause('');
      setCorrectiveAction('');
      setNotice('Corrective action submitted for independent Lead Auditor verification.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit remediation');
    }
  }

  async function handleVerifyDecision(findingId: string, decision: 'closed' | 'reopened') {
    setError(null);
    try {
      await apiRequest(`/findings/${findingId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision, verification_note: verificationNote }),
      });
      setVerifyingId(null);
      setVerificationNote('');
      setNotice(`Finding marked as ${decision}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Audit Execution & Remediation Closure
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Separation of Duties: Compliance Officers submit corrective actions and evidence; only a Lead Auditor can verify and close findings.
          </p>
        </div>

        {canPlanAudit && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowAuditForm(!showAuditForm)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 bg-white rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Audit Plan</span>
            </button>
            <button
              onClick={() => setShowFindingForm(!showFindingForm)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Finding</span>
            </button>
          </div>
        )}
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {showAuditForm && (
        <form onSubmit={handleCreateAudit} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="text-base font-semibold text-slate-900">Create Audit Plan</h2>
            <button type="button" onClick={() => setShowAuditForm(false)} className="text-xs text-slate-500">Cancel</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Audit Title</label>
              <input type="text" required value={auditTitle} onChange={(e) => setAuditTitle(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Framework</label>
              <select value={auditFramework} onChange={(e) => setAuditFramework(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                <option value="ISO/IEC 27001:2022">ISO/IEC 27001:2022</option>
                <option value="AICPA SOC 2">AICPA SOC 2</option>
                <option value="NIST SP 800-53 Rev 5">NIST SP 800-53 Rev 5</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Scope</label>
            <input type="text" required value={auditScope} onChange={(e) => setAuditScope(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Test Procedures</label>
            <textarea rows={3} required value={auditProcedures} onChange={(e) => setAuditProcedures(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 bg-[#0F766E] text-white text-xs font-medium rounded-md">Save Audit Plan</button>
          </div>
        </form>
      )}

      {showFindingForm && (
        <form onSubmit={handleCreateFinding} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="text-base font-semibold text-slate-900">Record Audit Finding</h2>
            <button type="button" onClick={() => setShowFindingForm(false)} className="text-xs text-slate-500">Cancel</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Audit Plan</label>
              <select value={findingAuditId} onChange={(e) => setFindingAuditId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                {audits.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Control</label>
              <select value={findingControlPk} onChange={(e) => setFindingControlPk(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                <option value="">General</option>
                {controls.map((c) => <option key={c.id} value={c.id}>{c.framework} · {c.control_id}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
              <select value={findingSeverity} onChange={(e) => setFindingSeverity(e.target.value as typeof findingSeverity)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Finding Title</label>
              <input type="text" required value={findingTitle} onChange={(e) => setFindingTitle(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Action Owner</label>
              <input type="text" required value={findingOwner} onChange={(e) => setFindingOwner(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observation</label>
            <textarea rows={2} required value={findingObs} onChange={(e) => setFindingObs(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 bg-[#0F766E] text-white text-xs font-medium rounded-md">Record Finding</button>
          </div>
        </form>
      )}

      {/* Audit Plans */}
      <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Active Audit Plans ({audits.length})</h2>
        </div>
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading audit plans...</div>
        ) : (
          audits.map((a) => (
            <div key={a.id} className="p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">
                    {a.framework} · Period {a.period_start} to {a.period_end} · Lead: {a.lead_auditor_name || 'Lead Auditor'}
                  </p>
                  <h3 className="text-base font-semibold text-slate-900 mt-0.5">{a.title}</h3>
                </div>
                <span className="text-xs font-mono text-slate-700 tabular-nums">
                  {a.open_finding_count ?? 0} open / {a.finding_count ?? 0} total findings
                </span>
              </div>
              <p className="text-xs text-slate-700">{a.scope}</p>
              <p className="text-xs text-slate-500 whitespace-pre-line">Test Procedures: {a.test_procedures}</p>
            </div>
          ))
        )}
      </div>

      {/* Findings & Remediation Lifecycle */}
      <div className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Findings & Corrective Actions ({findings.length})</h2>
        {findings.map((f) => (
          <div key={f.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span
                    className={`font-semibold uppercase ${
                      f.severity === 'critical' || f.severity === 'high' ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {f.severity} severity
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{f.audit_title}</span>
                  {f.control_code && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{f.control_code}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>Owner: {f.action_owner}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Due {f.due_date}</span>
                </div>
                <h3 className="text-sm font-semibold text-slate-900 mt-1">{f.title}</h3>
              </div>

              <span
                className={`text-xs font-semibold uppercase whitespace-nowrap shrink-0 ${
                  f.status === 'closed'
                    ? 'text-emerald-700'
                    : f.status === 'reopened'
                      ? 'text-red-700'
                      : f.status === 'pending_verification'
                        ? 'text-teal-700'
                        : 'text-amber-700'
                }`}
              >
                {f.status.replace('_', ' ')}
              </span>
            </div>

            <p className="text-xs text-slate-700">{f.observation}</p>
            {f.corrective_action && (
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs space-y-1">
                <p className="font-medium text-slate-900">Corrective Action: {f.corrective_action}</p>
                {f.root_cause && <p className="text-slate-600">Root Cause: {f.root_cause}</p>}
                {f.evidence_title && <p className="text-teal-800">Linked Evidence: {f.evidence_title}</p>}
                {f.verification_note && <p className="text-emerald-800">Auditor Verification Note: {f.verification_note}</p>}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {canRemediate && f.status !== 'closed' && (
                <button
                  onClick={() => {
                    setRemediatingId(remediatingId === f.id ? null : f.id);
                    setCorrectiveAction(f.corrective_action || '');
                    setRootCause(f.root_cause || '');
                    setSelectedEvidenceId(f.evidence_id || '');
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Submit Remediation & Evidence
                </button>
              )}

              {isLeadAuditor && f.status !== 'closed' && (
                <button
                  onClick={() => setVerifyingId(verifyingId === f.id ? null : f.id)}
                  className="px-3 py-1.5 text-xs font-medium text-[#0F766E] border border-teal-700/30 rounded-md hover:bg-teal-50"
                >
                  Independent Closure Verification
                </button>
              )}
              {!isLeadAuditor && f.status === 'pending_verification' && (
                <span className="text-xs text-slate-500">
                  Awaiting Lead Auditor role sign-off (Separation of Duties enforced).
                </span>
              )}
            </div>

            {remediatingId === f.id && (
              <form onSubmit={(e) => handleSubmitRemediation(e, f.id)} className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Root Cause</label>
                    <input type="text" value={rootCause} onChange={(e) => setRootCause(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Attach Vault Evidence</label>
                    <select value={selectedEvidenceId} onChange={(e) => setSelectedEvidenceId(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                      <option value="">None</option>
                      {evidenceList.map((ev) => (
                        <option key={ev.id} value={ev.id}>{ev.title} ({ev.sha256_hash.slice(0, 10)}…)</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Corrective Action Taken</label>
                  <textarea rows={2} required value={correctiveAction} onChange={(e) => setCorrectiveAction(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setRemediatingId(null)} className="px-3 py-1 text-xs text-slate-600">Cancel</button>
                  <button type="submit" className="px-3 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md">Submit for Verification</button>
                </div>
              </form>
            )}

            {verifyingId === f.id && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Lead Auditor Verification Rationale (Mandatory)
                  </label>
                  <input
                    type="text"
                    value={verificationNote}
                    onChange={(e) => setVerificationNote(e.target.value)}
                    placeholder="Document independent evidence inspection and closure decision..."
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleVerifyDecision(f.id, 'closed')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded-md"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Verify & Close Finding</span>
                  </button>
                  <button
                    onClick={() => handleVerifyDecision(f.id, 'reopened')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-600 text-white text-xs font-medium rounded-md"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reopen Finding</span>
                  </button>
                  <button onClick={() => setVerifyingId(null)} className="px-3 py-1.5 text-xs text-slate-600">Cancel</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
