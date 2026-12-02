import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Plus, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuthUser, PolicyException, PolicyRecord } from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const PoliciesGovernanceView: React.FC<Props> = ({ currentUser }) => {
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [exceptions, setExceptions] = useState<PolicyException[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Publish policy
  const [showPublish, setShowPublish] = useState(false);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Information Security');
  const [version, setVersion] = useState('v1.0');
  const [nextReviewDate, setNextReviewDate] = useState('2027-12-01');
  const [summary, setSummary] = useState('');

  // Exception request
  const [showExceptionForm, setShowExceptionForm] = useState(false);
  const [excPolicyId, setExcPolicyId] = useState('');
  const [justification, setJustification] = useState('');
  const [compensatingControls, setCompensatingControls] = useState('');
  const [expiresAt, setExpiresAt] = useState('2027-03-31');

  const canPublishOrReview = ['admin', 'compliance_officer', 'privacy_counsel'].includes(currentUser.role);

  async function loadPolicies() {
    try {
      setLoading(true);
      const res = await apiRequest<{ policies: PolicyRecord[]; exceptions: PolicyException[] }>('/policies');
      setPolicies(res.policies);
      setExceptions(res.exceptions);
      if (res.policies.length > 0 && !excPolicyId) {
        setExcPolicyId(res.policies[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load policy lifecycle data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPolicies();
  }, []);

  async function handlePublishPolicy(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/policies', {
        method: 'POST',
        body: JSON.stringify({ code, title, category, version, next_review_date: nextReviewDate, summary }),
      });
      setCode('');
      setTitle('');
      setSummary('');
      setShowPublish(false);
      setNotice('Corporate policy published and opened for workforce attestation.');
      await loadPolicies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish policy');
    }
  }

  async function handleAttest(policyId: string) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/policies/${policyId}/attest`, { method: 'POST' });
      setNotice('Workforce policy attestation signed and recorded to audit ledger.');
      await loadPolicies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attestation failed');
    }
  }

  async function handleRequestException(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/policy-exceptions', {
        method: 'POST',
        body: JSON.stringify({
          policy_id: excPolicyId,
          business_justification: justification,
          compensating_controls: compensatingControls,
          expires_at: expiresAt,
        }),
      });
      setJustification('');
      setCompensatingControls('');
      setShowExceptionForm(false);
      setNotice('Policy exception submitted for Compliance / Privacy review.');
      await loadPolicies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request exception');
    }
  }

  async function handleReviewException(exceptionId: string, decision: 'approved' | 'rejected') {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/policy-exceptions/${exceptionId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setNotice(`Policy exception ${decision}.`);
      await loadPolicies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Exception review failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Policy Lifecycle, Workforce Attestations &amp; Exceptions
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Controlled policy repository with practitioner attestation tracking and time-bound compensating-control exception approvals.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowExceptionForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-md"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Request Exception</span>
          </button>
          {canPublishOrReview && (
            <button
              type="button"
              onClick={() => setShowPublish((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Publish Policy</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {showPublish && canPublishOrReview && (
        <form onSubmit={handlePublishPolicy} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Publish New Corporate Policy</h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Policy Code</label>
              <input type="text" required placeholder="POL-CRY-04" value={code} onChange={(e) => setCode(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
              <input type="text" required placeholder="Cryptographic Key Management Standard" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Version</label>
              <input type="text" required value={version} onChange={(e) => setVersion(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <input type="text" required value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Next Review Date</label>
              <input type="date" value={nextReviewDate} onChange={(e) => setNextReviewDate(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Summary</label>
              <input type="text" required value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Key rotation, HSM custody, and TLS 1.3 rules" className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md">
              Publish Policy
            </button>
          </div>
        </form>
      )}

      {showExceptionForm && (
        <form onSubmit={handleRequestException} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Request Time-Bound Policy Exception</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Policy</label>
              <select value={excPolicyId} onChange={(e) => setExcPolicyId(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expiration Date</label>
              <input type="date" required value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Business Justification</label>
              <input type="text" required value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Legacy clearing gateway migration in progress..." className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Compensating Controls</label>
              <input type="text" required value={compensatingControls} onChange={(e) => setCompensatingControls(e.target.value)} placeholder="Dedicated VPC ACLs, daily anomaly telemetry, dual approval" className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md">
              Submit Exception Request
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-6 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
          Loading policies and exceptions...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            {policies.map((p) => (
              <div key={p.id} className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <BookOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="font-mono font-semibold text-[#0F766E]">{p.code}</span>
                      <span className="font-mono text-slate-500">{p.version}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600">{p.category}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-1">{p.title}</h3>
                    <p className="text-xs text-slate-600 mt-1">{p.summary}</p>
                    <p className="text-[11px] text-slate-500 mt-2 font-mono">
                      Owner: {p.owner} · Next Review: {p.next_review_date} · Attestations: {p.attestation_count ?? 0}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {p.user_attested ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 border border-emerald-200 rounded text-xs font-medium text-emerald-800">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Attested
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAttest(p.id)}
                        className="px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md"
                      >
                        Attest Policy
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Policy Exception Register ({exceptions.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {exceptions.map((ex) => (
                <div key={ex.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{ex.policy_title || ex.policy_id}</span>
                    <span
                      className={`font-mono uppercase font-semibold ${
                        ex.status === 'approved'
                          ? 'text-emerald-700'
                          : ex.status === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {ex.status}
                    </span>
                  </div>
                  <p className="text-slate-700">{ex.business_justification}</p>
                  <p className="text-slate-500">
                    <span className="font-medium text-slate-700">Compensating Controls:</span> {ex.compensating_controls}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <span>
                      Requester: {ex.requester} · Expires <span className="font-mono">{ex.expires_at}</span>
                    </span>
                    {ex.status === 'pending' && canPublishOrReview && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleReviewException(ex.id, 'approved')}
                          className="px-2 py-0.5 border border-emerald-300 text-emerald-700 hover:bg-emerald-50 rounded font-medium"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewException(ex.id, 'rejected')}
                          className="px-2 py-0.5 border border-red-300 text-red-700 hover:bg-red-50 rounded font-medium"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
