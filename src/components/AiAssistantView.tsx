import React, { useEffect, useState } from 'react';
import { Send, CheckCircle2, XCircle, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AiSynthesis, AuthUser, RegulatorySource, RegulatoryVersion } from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const AiAssistantView: React.FC<Props> = ({ currentUser }) => {
  const [sources, setSources] = useState<RegulatorySource[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [versions, setVersions] = useState<RegulatoryVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [query, setQuery] = useState('Extract mandatory incident reporting timelines, cryptographic retention controls, and board oversight obligations.');
  const [forceDeterministic, setForceDeterministic] = useState(false);

  const [syntheses, setSyntheses] = useState<AiSynthesis[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const canApprove = currentUser.role === 'compliance_officer' || currentUser.role === 'admin';

  async function loadAll() {
    try {
      const [srcRes, synRes] = await Promise.all([
        apiRequest<{ sources: RegulatorySource[] }>('/sources'),
        apiRequest<{ syntheses: AiSynthesis[] }>('/ai/syntheses'),
      ]);
      setSources(srcRes.sources);
      setSyntheses(synRes.syntheses);
      if (srcRes.sources.length > 0 && !selectedSourceId) {
        setSelectedSourceId(srcRes.sources[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI synthesis history');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!selectedSourceId) return;
    apiRequest<{ versions: RegulatoryVersion[] }>(`/sources/${selectedSourceId}`)
      .then((res) => {
        setVersions(res.versions);
        if (res.versions.length > 0) {
          setSelectedVersionId(res.versions[res.versions.length - 1].id);
        }
      })
      .catch(() => {});
  }, [selectedSourceId]);

  async function handleSynthesize(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setRunning(true);
    try {
      const res = await apiRequest<{ mode: string; candidate_obligations: unknown[] }>('/ai/synthesize', {
        method: 'POST',
        body: JSON.stringify({
          source_id: selectedSourceId,
          source_version_id: selectedVersionId,
          query,
          force_deterministic: forceDeterministic,
        }),
      });
      setNotice(
        `Advisory synthesis completed via ${res.mode === 'gemini' ? 'Gemini 4 Hydrogen' : 'Deterministic Rule Fallback'} (${res.candidate_obligations.length} candidate obligations). Awaiting Compliance Officer sign-off.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Synthesis failed');
    } finally {
      setRunning(false);
    }
  }

  async function handleHumanReview(id: string, decision: 'approved' | 'rejected', promote: boolean) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ promoted_obligation_ids: string[] }>(`/ai/syntheses/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewer_note: reviewNotes[id] || `Reviewed by ${currentUser.full_name}`,
          promote_obligations: promote,
        }),
      });
      setNotice(
        decision === 'approved'
          ? `Synthesis approved (${res.promoted_obligation_ids.length} obligation(s) promoted to active register).`
          : 'Synthesis draft rejected and logged.'
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval action failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Grounded Regulatory AI Assistant
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Sandboxed synthesis treating regulatory documents as untrusted data inside delimited blocks, with citation verification, deterministic fallback, and mandatory human sign-off.
        </p>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      <form onSubmit={handleSynthesize} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Regulatory Source</label>
            <select
              value={selectedSourceId}
              onChange={(e) => setSelectedSourceId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              {sources.map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Pinned Version</label>
            <select
              value={selectedVersionId}
              onChange={(e) => setSelectedVersionId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>{v.version_label} · {v.sha256_hash.slice(0, 12)}…</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Compliance Analysis Prompt</label>
          <textarea
            rows={2}
            required
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={forceDeterministic}
              onChange={(e) => setForceDeterministic(e.target.checked)}
            />
            <span>Run Deterministic Rule Engine Fallback (offline rule extraction without external LLM call)</span>
          </label>
          <button
            type="submit"
            disabled={running || !selectedVersionId}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{running ? 'Synthesizing & Verifying Citations...' : 'Run Grounded Synthesis'}</span>
          </button>
        </div>
      </form>

      <div className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Advisory Synthesis Queue ({syntheses.length})</h2>
        {syntheses.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
            No AI syntheses executed yet. Select a regulatory source above to generate a cited advisory draft.
          </div>
        ) : (
          syntheses.map((syn) => (
            <div key={syn.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-800">{syn.model_provider}</span>
                    <span aria-hidden="true">·</span>
                    <span>{syn.prompt_version}</span>
                    <span aria-hidden="true">·</span>
                    <span>{syn.source_title} ({syn.version_label})</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900 mt-1">Query: {syn.query}</p>
                </div>

                <span
                  className={`text-xs font-semibold uppercase whitespace-nowrap shrink-0 ${
                    syn.approval_status === 'approved'
                      ? 'text-emerald-700'
                      : syn.approval_status === 'rejected'
                        ? 'text-red-700'
                        : 'text-amber-700'
                  }`}
                >
                  {syn.approval_status.replace('_', ' ')}
                </span>
              </div>

              {syn.injection_flags.length > 0 && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Prompt-Injection Signal Isolated in Untrusted Document</span>
                  </div>
                  {syn.injection_flags.map((flag, i) => (
                    <p key={i} className="font-mono">{flag}</p>
                  ))}
                </div>
              )}

              <div className="text-sm text-slate-800 leading-relaxed">{syn.summary}</div>

              {syn.candidate_obligations.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    Candidate Obligations ({syn.candidate_obligations.length})
                  </p>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {syn.candidate_obligations.map((cand, idx) => (
                      <div key={idx} className="p-3 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{cand.title}</span>
                          <span className="font-mono text-slate-600">
                            {cand.section_ref} · {cand.suggested_framework_control} ·{' '}
                            <span className={cand.citation_verified ? 'text-emerald-700' : 'text-red-700'}>
                              {cand.citation_verified ? 'Citation Verified' : 'Unverified Citation'}
                            </span>
                          </span>
                        </div>
                        <p className="text-slate-700">{cand.requirement_text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {syn.citations.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700">Source Passages Cited</p>
                  {syn.citations.map((cit, idx) => (
                    <div key={idx} className="text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded border border-slate-200">
                      <span className="font-mono font-semibold text-slate-800">{cit.section_ref}</span>
                      {' — '}
                      <span>“{cit.excerpt}”</span>
                      <span className={`ml-2 font-medium ${cit.verified_in_source ? 'text-emerald-700' : 'text-red-700'}`}>
                        [{cit.verified_in_source ? 'Matched in source' : 'Flagged'}]
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {syn.approval_status === 'pending_review' && canApprove && (
                <div className="border-t border-slate-100 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <input
                    type="text"
                    value={reviewNotes[syn.id] || ''}
                    onChange={(e) => setReviewNotes({ ...reviewNotes, [syn.id]: e.target.value })}
                    placeholder="Reviewer sign-off note..."
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleHumanReview(syn.id, 'approved', true)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve & Promote Obligations</span>
                    </button>
                    <button
                      onClick={() => handleHumanReview(syn.id, 'rejected', false)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-600 text-white text-xs font-medium rounded-md"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject Draft</span>
                    </button>
                  </div>
                </div>
              )}

              {syn.approval_status !== 'pending_review' && (
                <p className="text-xs text-slate-500 border-t border-slate-100 pt-2">
                  Signed off as <span className="font-medium uppercase">{syn.approval_status}</span> by {syn.reviewer_name || 'Reviewer'}
                  {syn.reviewer_note ? ` — ${syn.reviewer_note}` : ''}
                </p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
