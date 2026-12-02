import React, { useEffect, useState } from 'react';
import { FileUp, GitCompare, Plus, Check, X, Clock } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type {
  AuthUser,
  ChangeRecord,
  RegulatorySection,
  RegulatorySource,
  RegulatoryVersion,
} from '../types/grc.ts';

interface LineDiffEntry {
  type: 'equal' | 'added' | 'removed';
  line: string;
  priorLineNumber: number | null;
  newLineNumber: number | null;
}

interface Props {
  currentUser: AuthUser;
}

export const RegulatorySourcesView: React.FC<Props> = ({ currentUser }) => {
  const [tab, setTab] = useState<'sources' | 'changes'>('sources');
  const [sources, setSources] = useState<RegulatorySource[]>([]);
  const [changes, setChanges] = useState<ChangeRecord[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [sourceVersions, setSourceVersions] = useState<Array<RegulatoryVersion & { sections: RegulatorySection[] }>>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);

  const [diffView, setDiffView] = useState<{
    priorLabel: string;
    nextLabel: string;
    lines: LineDiffEntry[];
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Ingest Source Modal/Drawer state
  const [showIngestForm, setShowIngestForm] = useState(false);
  const [ingestMode, setIngestMode] = useState<'new_source' | 'new_version'>('new_source');
  const [title, setTitle] = useState('');
  const [publisher, setPublisher] = useState('');
  const [jurisdiction, setJurisdiction] = useState('');
  const [instrumentType, setInstrumentType] = useState('Statutory Circular');
  const [versionLabel, setVersionLabel] = useState('v1.0');
  const [effectiveDate, setEffectiveDate] = useState('2026-12-31');
  const [rawText, setRawText] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Change Review state
  const [reviewingChangeId, setReviewingChangeId] = useState<string | null>(null);
  const [reviewRationale, setReviewRationale] = useState('');
  const [createObligationOnApprove, setCreateObligationOnApprove] = useState(true);
  const [obligationOwner, setObligationOwner] = useState(currentUser.full_name);

  const canModify = ['admin', 'compliance_officer', 'privacy_counsel'].includes(currentUser.role);

  async function loadAll() {
    try {
      setLoading(true);
      const [srcRes, chgRes] = await Promise.all([
        apiRequest<{ sources: RegulatorySource[] }>('/sources'),
        apiRequest<{ changes: ChangeRecord[] }>('/changes'),
      ]);
      setSources(srcRes.sources);
      setChanges(chgRes.changes);
      if (srcRes.sources.length > 0 && !selectedSourceId) {
        setSelectedSourceId(srcRes.sources[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load regulatory corpus');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!selectedSourceId) return;
    let active = true;
    apiRequest<{ versions: Array<RegulatoryVersion & { sections: RegulatorySection[] }> }>(
      `/sources/${selectedSourceId}`
    )
      .then((res) => {
        if (!active) return;
        setSourceVersions(res.versions);
        if (res.versions.length > 0) {
          setSelectedVersionId(res.versions[res.versions.length - 1].id);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load versions');
      });
    return () => {
      active = false;
    };
  }, [selectedSourceId]);

  async function handleIngestSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const formData = new FormData();
      if (uploadFile) {
        formData.append('file', uploadFile);
      } else {
        formData.append('raw_text', rawText);
      }
      formData.append('version_label', versionLabel);
      formData.append('effective_date', effectiveDate);

      if (ingestMode === 'new_source') {
        formData.append('title', title);
        formData.append('publisher', publisher);
        formData.append('jurisdiction', jurisdiction);
        formData.append('instrument_type', instrumentType);
        const res = await apiRequest<{ source_id: string; sha256_hash: string; section_count: number }>('/sources', {
          method: 'POST',
          body: formData,
        });
        setNotice(`Source ingested cleanly (${res.section_count} sections parsed, SHA-256 ${res.sha256_hash.slice(0, 16)}…).`);
        setSelectedSourceId(res.source_id);
      } else if (selectedSourceId) {
        const res = await apiRequest<{ detected_changes: number; sha256_hash: string }>(
          `/sources/${selectedSourceId}/versions`,
          { method: 'POST', body: formData }
        );
        setNotice(`New version ingested (${res.detected_changes} regulatory delta(s) detected against prior version).`);
        setTab('changes');
      }

      setShowIngestForm(false);
      setTitle('');
      setPublisher('');
      setJurisdiction('');
      setRawText('');
      setUploadFile(null);
      await loadAll();
      if (selectedSourceId) {
        const detail = await apiRequest<{ versions: Array<RegulatoryVersion & { sections: RegulatorySection[] }> }>(
          `/sources/${selectedSourceId}`
        );
        setSourceVersions(detail.versions);
        if (detail.versions.length > 0) {
          setSelectedVersionId(detail.versions[detail.versions.length - 1].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ingestion failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenLineDiff(priorId: string, newId: string) {
    try {
      const res = await apiRequest<{
        prior: { version_label: string };
        next: { version_label: string };
        line_diff: LineDiffEntry[];
      }>(`/changes/diff?priorId=${encodeURIComponent(priorId)}&newId=${encodeURIComponent(newId)}`);
      setDiffView({
        priorLabel: res.prior.version_label,
        nextLabel: res.next.version_label,
        lines: res.line_diff,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute line diff');
    }
  }

  async function handleReviewDecision(changeId: string, disposition: 'approved' | 'rejected' | 'deferred') {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ created_obligation_id: string | null }>(`/changes/${changeId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          disposition,
          rationale: reviewRationale,
          create_obligation: disposition === 'approved' && createObligationOnApprove,
          obligation_owner: obligationOwner,
        }),
      });
      setReviewingChangeId(null);
      setReviewRationale('');
      setNotice(
        res.created_obligation_id
          ? `Change ${disposition} and linked obligation created.`
          : `Change disposition recorded as ${disposition}.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review submission failed');
    }
  }

  const activeVersion = sourceVersions.find((v) => v.id === selectedVersionId) ?? sourceVersions[sourceVersions.length - 1];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Regulatory Ingestion & Change Intelligence
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Ingest statutory circulars (PDF/TXT), verify SHA-256 fingerprints, compare versions line-by-line, and adjudicate deltas.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              onClick={() => setTab('sources')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                tab === 'sources' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Source Library ({sources.length})
            </button>
            <button
              onClick={() => setTab('changes')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                tab === 'changes' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Change Queue ({changes.filter((c) => c.disposition === 'pending').length} pending)
            </button>
          </div>

          {canModify && (
            <button
              onClick={() => {
                setIngestMode('new_source');
                setVersionLabel('v1.0');
                setShowIngestForm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ingest Document</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>
      )}
      {notice && (
        <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>
      )}

      {showIngestForm && (
        <form onSubmit={handleIngestSubmit} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              {ingestMode === 'new_source' ? 'Ingest New Regulatory Source' : 'Upload New Version for Comparison'}
            </h2>
            <button
              type="button"
              onClick={() => setShowIngestForm(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Cancel
            </button>
          </div>

          {ingestMode === 'new_source' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. NIS2 Directive Implementing Act"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Publisher / Authority</label>
                <input
                  type="text"
                  required
                  value={publisher}
                  onChange={(e) => setPublisher(e.target.value)}
                  placeholder="e.g. European Commission"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Jurisdiction</label>
                <input
                  type="text"
                  required
                  value={jurisdiction}
                  onChange={(e) => setJurisdiction(e.target.value)}
                  placeholder="e.g. European Union"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Version Label</label>
              <input
                type="text"
                required
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Effective Date</label>
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Upload PDF / TXT / MD (Optional)</label>
              <input
                type="file"
                accept=".pdf,.txt,.md"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium"
              />
            </div>
          </div>

          {!uploadFile && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Or Paste Regulatory Text (use Section / Article headings for automatic clause parsing)
              </label>
              <textarea
                rows={5}
                required={!uploadFile}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'Article 1: Scope\nEntities shall maintain continuous monitoring...\n\nArticle 2: Reporting\nEntities must notify regulators within 24 hours...'}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
          )}

          <div className="flex justify-end gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md disabled:opacity-50"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>{submitting ? 'Parsing & Hashing...' : 'Ingest & Compute SHA-256'}</span>
            </button>
          </div>
        </form>
      )}

      {tab === 'sources' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Source List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Ingested Instruments</h2>
            </div>
            {loading ? (
              <div className="p-6 text-xs text-slate-500">Loading sources...</div>
            ) : sources.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">No regulatory sources ingested yet.</div>
            ) : (
              sources.map((src) => (
                <button
                  key={src.id}
                  onClick={() => setSelectedSourceId(src.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    selectedSourceId === src.id ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <p className="text-sm font-medium text-slate-900">{src.title}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    {src.publisher} · {src.jurisdiction} · {src.version_count ?? 0} version(s)
                  </p>
                </button>
              ))
            )}
          </div>

          {/* Version & Section Inspector */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg">
            {activeVersion ? (
              <>
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span>Version History</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Parser: {activeVersion.parser_version}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Effective {activeVersion.effective_date}</span>
                    </div>
                    <p className="text-xs font-mono text-slate-600 mt-1 break-all">
                      SHA-256: {activeVersion.sha256_hash}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={activeVersion.id}
                      onChange={(e) => setSelectedVersionId(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      {sourceVersions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.version_label} ({v.created_at.slice(0, 10)})
                        </option>
                      ))}
                    </select>
                    {canModify && (
                      <button
                        onClick={() => {
                          setIngestMode('new_version');
                          setVersionLabel(`v${sourceVersions.length + 1}.0`);
                          setShowIngestForm(true);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-[#0F766E] border border-teal-700/30 rounded-md hover:bg-teal-50 whitespace-nowrap shrink-0"
                      >
                        Upload New Version
                      </button>
                    )}
                    {sourceVersions.length >= 2 && (
                      <button
                        onClick={() =>
                          handleOpenLineDiff(
                            sourceVersions[sourceVersions.length - 2].id,
                            sourceVersions[sourceVersions.length - 1].id
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <GitCompare className="w-3.5 h-3.5" />
                        <span>Line Diff</span>
                      </button>
                    )}
                  </div>
                </div>

                {diffView && (
                  <div className="p-5 border-b border-slate-200 bg-slate-50">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-semibold text-slate-800">
                        Line-Level LCS Comparison: {diffView.priorLabel} → {diffView.nextLabel}
                      </p>
                      <button
                        onClick={() => setDiffView(null)}
                        className="text-xs text-slate-500 hover:text-slate-900"
                      >
                        Close Diff
                      </button>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md overflow-x-auto max-h-72 text-xs font-mono">
                      {diffView.lines.map((entry, idx) => (
                        <div
                          key={idx}
                          className={`px-3 py-1 flex gap-3 ${
                            entry.type === 'added'
                              ? 'bg-emerald-50 text-emerald-900'
                              : entry.type === 'removed'
                                ? 'bg-red-50 text-red-900 line-through'
                                : 'text-slate-700'
                          }`}
                        >
                          <span className="w-8 text-slate-400 tabular-nums shrink-0">
                            {entry.priorLineNumber ?? ''}
                          </span>
                          <span className="w-8 text-slate-400 tabular-nums shrink-0">
                            {entry.newLineNumber ?? ''}
                          </span>
                          <span className="w-4 shrink-0 font-bold">
                            {entry.type === 'added' ? '+' : entry.type === 'removed' ? '-' : ' '}
                          </span>
                          <span className="whitespace-pre-wrap">{entry.line || ' '}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="divide-y divide-slate-100">
                  {activeVersion.sections.map((sec) => (
                    <div key={sec.id} className="px-5 py-4">
                      <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                        <span className="font-mono font-semibold text-slate-900">
                          {sec.section_ref} — {sec.heading}
                        </span>
                        <span className="font-mono tabular-nums">
                          Lines {sec.line_start}–{sec.line_end}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                        {sec.content}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="p-8 text-center text-sm text-slate-500">
                Select a regulatory source to inspect parsed sections and SHA-256 provenance.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {changes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
              No regulatory change records found. Upload a second version of any source to run semantic and line-level diff detection.
            </div>
          ) : (
            changes.map((chg) => (
              <div key={chg.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">{chg.section_ref}</span>
                      <span aria-hidden="true">·</span>
                      <span className="uppercase font-medium text-slate-700">{chg.change_type}</span>
                      <span aria-hidden="true">·</span>
                      <span>{chg.source_title}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{chg.prior_version_label} → {chg.new_version_label}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mt-1">{chg.semantic_summary}</h3>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`text-xs font-medium ${
                        chg.disposition === 'approved'
                          ? 'text-emerald-700'
                          : chg.disposition === 'rejected'
                            ? 'text-red-700'
                            : chg.disposition === 'deferred'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                      }`}
                    >
                      Disposition: {chg.disposition.toUpperCase()}
                    </span>
                    <button
                      onClick={() => handleOpenLineDiff(chg.prior_version_id, chg.new_version_id)}
                      className="text-xs text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                    >
                      Full Version Diff
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="bg-red-50/50 border border-red-200/70 rounded-md p-3">
                    <p className="font-medium text-red-900 mb-1">Prior Version Text</p>
                    <p className="text-slate-700 whitespace-pre-line font-mono">
                      {chg.old_text || '(None — newly introduced section)'}
                    </p>
                  </div>
                  <div className="bg-emerald-50/50 border border-emerald-200/70 rounded-md p-3">
                    <p className="font-medium text-emerald-900 mb-1">New Version Text</p>
                    <p className="text-slate-700 whitespace-pre-line font-mono">
                      {chg.new_text || '(Removed in updated version)'}
                    </p>
                  </div>
                </div>

                {chg.rationale && (
                  <p className="text-xs text-slate-600">
                    Reviewer rationale ({chg.reviewer_name || 'Compliance Reviewer'}): {chg.rationale}
                  </p>
                )}

                {canModify && chg.disposition === 'pending' && (
                  <div className="border-t border-slate-100 pt-3">
                    {reviewingChangeId === chg.id ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Adjudication Rationale (Mandatory)
                            </label>
                            <input
                              type="text"
                              value={reviewRationale}
                              onChange={(e) => setReviewRationale(e.target.value)}
                              placeholder="Document applicability and compliance impact..."
                              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Obligation Owner (if promoted)
                            </label>
                            <input
                              type="text"
                              value={obligationOwner}
                              onChange={(e) => setObligationOwner(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                            />
                          </div>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={createObligationOnApprove}
                            onChange={(e) => setCreateObligationOnApprove(e.target.checked)}
                          />
                          <span>Automatically promote approved delta to an active Obligation record</span>
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleReviewDecision(chg.id, 'approved')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            onClick={() => handleReviewDecision(chg.id, 'deferred')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-600 text-white text-xs font-medium rounded-md"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>Defer</span>
                          </button>
                          <button
                            onClick={() => handleReviewDecision(chg.id, 'rejected')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-600 text-white text-xs font-medium rounded-md"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                          <button
                            onClick={() => setReviewingChangeId(null)}
                            className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => setReviewingChangeId(chg.id)}
                        className="px-3 py-1.5 text-xs font-medium text-[#0F766E] border border-teal-700/30 rounded-md hover:bg-teal-50"
                      >
                        Adjudicate Change
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
