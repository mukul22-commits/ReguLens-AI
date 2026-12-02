import React, { useEffect, useState } from 'react';
import { Link2, Plus, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type {
  AuthUser,
  FrameworkControl,
  Obligation,
  RegulatorySource,
  RegulatoryVersion,
} from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const ObligationsControlsView: React.FC<Props> = ({ currentUser }) => {
  const [tab, setTab] = useState<'obligations' | 'controls'>('obligations');
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [controls, setControls] = useState<FrameworkControl[]>([]);
  const [sources, setSources] = useState<RegulatorySource[]>([]);
  const [frameworkFilter, setFrameworkFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create obligation form
  const [showCreateObl, setShowCreateObl] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newReqText, setNewReqText] = useState('');
  const [newSourceId, setNewSourceId] = useState('');
  const [newVersionId, setNewVersionId] = useState('');
  const [sourceVersions, setSourceVersions] = useState<RegulatoryVersion[]>([]);
  const [newSectionRef, setNewSectionRef] = useState('Article 1');
  const [newOwner, setNewOwner] = useState(currentUser.full_name);
  const [newDueDate, setNewDueDate] = useState('2027-01-31');

  // Map control state
  const [mappingOblId, setMappingOblId] = useState<string | null>(null);
  const [selectedControlPk, setSelectedControlPk] = useState('');
  const [mappingRationale, setMappingRationale] = useState('');

  const canModify = ['compliance_officer', 'privacy_counsel', 'security_engineer', 'admin'].includes(
    currentUser.role
  );

  async function loadAll() {
    try {
      setLoading(true);
      const [oblRes, ctrlRes, srcRes] = await Promise.all([
        apiRequest<{ obligations: Obligation[] }>('/obligations'),
        apiRequest<{ controls: FrameworkControl[] }>('/controls'),
        apiRequest<{ sources: RegulatorySource[] }>('/sources'),
      ]);
      setObligations(oblRes.obligations);
      setControls(ctrlRes.controls);
      setSources(srcRes.sources);
      if (ctrlRes.controls.length > 0 && !selectedControlPk) {
        setSelectedControlPk(ctrlRes.controls[0].id);
      }
      if (srcRes.sources.length > 0 && !newSourceId) {
        setNewSourceId(srcRes.sources[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load obligations & controls');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!newSourceId) return;
    apiRequest<{ versions: RegulatoryVersion[] }>(`/sources/${newSourceId}`)
      .then((res) => {
        setSourceVersions(res.versions);
        if (res.versions.length > 0) {
          setNewVersionId(res.versions[res.versions.length - 1].id);
        }
      })
      .catch(() => {});
  }, [newSourceId]);

  async function handleCreateObligation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/obligations', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle,
          requirement_text: newReqText,
          source_id: newSourceId,
          source_version_id: newVersionId,
          section_ref: newSectionRef,
          owner: newOwner,
          due_date: newDueDate,
        }),
      });
      setShowCreateObl(false);
      setNewTitle('');
      setNewReqText('');
      setNotice('Obligation record created and linked to source version.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create obligation');
    }
  }

  async function handleUpdateStatus(id: string, status: Obligation['status']) {
    setError(null);
    try {
      await apiRequest(`/obligations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice(`Obligation status updated to ${status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update obligation');
    }
  }

  async function handleCreateMapping(e: React.FormEvent) {
    e.preventDefault();
    if (!mappingOblId) return;
    setError(null);
    try {
      await apiRequest(`/obligations/${mappingOblId}/mappings`, {
        method: 'POST',
        body: JSON.stringify({
          control_pk: selectedControlPk,
          mapping_rationale: mappingRationale,
        }),
      });
      setMappingOblId(null);
      setMappingRationale('');
      setNotice('Version-pinned control mapping recorded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to map control');
    }
  }

  const filteredControls = controls.filter((c) => {
    const matchesFramework = frameworkFilter === 'ALL' || c.framework === frameworkFilter;
    const q = search.toLowerCase().trim();
    const matchesQuery =
      !q ||
      c.control_id.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q) ||
      c.statement.toLowerCase().includes(q);
    return matchesFramework && matchesQuery;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Obligation Traceability & Multi-Framework Controls
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Trace statutory requirements back to exact source versions and map them across ISO/IEC 27001:2022, AICPA SOC 2, and NIST SP 800-53 Rev 5.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              onClick={() => setTab('obligations')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                tab === 'obligations' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Obligations ({obligations.length})
            </button>
            <button
              onClick={() => setTab('controls')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                tab === 'controls' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Control Catalog ({controls.length})
            </button>
          </div>

          {canModify && tab === 'obligations' && (
            <button
              onClick={() => setShowCreateObl(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Obligation</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {showCreateObl && (
        <form onSubmit={handleCreateObligation} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">Create Structured Obligation</h2>
            <button type="button" onClick={() => setShowCreateObl(false)} className="text-xs text-slate-500">
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Obligation Title</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Accountable Owner</label>
              <input
                type="text"
                required
                value={newOwner}
                onChange={(e) => setNewOwner(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Regulatory Source</label>
              <select
                value={newSourceId}
                onChange={(e) => setNewSourceId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Version</label>
                <select
                  value={newVersionId}
                  onChange={(e) => setNewVersionId(e.target.value)}
                  className="w-full px-2 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {sourceVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.version_label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Section Ref</label>
                <input
                  type="text"
                  required
                  value={newSectionRef}
                  onChange={(e) => setNewSectionRef(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                <input
                  type="date"
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Requirement Text</label>
            <textarea
              rows={3}
              required
              value={newReqText}
              onChange={(e) => setNewReqText(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 bg-[#0F766E] text-white text-xs font-medium rounded-md"
            >
              Save Obligation
            </button>
          </div>
        </form>
      )}

      {tab === 'obligations' ? (
        <div className="space-y-4">
          {loading ? (
            <div className="p-8 bg-white border border-slate-200 rounded-lg text-sm text-slate-500">
              Loading obligation register...
            </div>
          ) : obligations.length === 0 ? (
            <div className="p-8 bg-white border border-slate-200 rounded-lg text-center text-sm text-slate-500">
              No obligations tracked yet.
            </div>
          ) : (
            obligations.map((obl) => (
              <div key={obl.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800">{obl.section_ref}</span>
                      <span aria-hidden="true">·</span>
                      <span>{obl.source_title} ({obl.version_label})</span>
                      <span aria-hidden="true">·</span>
                      <span>Owner: {obl.owner}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Due {obl.due_date}</span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-1">{obl.title}</h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-medium ${
                        obl.status === 'compliant'
                          ? 'text-emerald-700'
                          : obl.status === 'active'
                            ? 'text-teal-700'
                            : 'text-amber-700'
                      }`}
                    >
                      Status: {obl.status.replace('_', ' ')}
                    </span>
                    {canModify && (
                      <select
                        value={obl.status}
                        onChange={(e) => handleUpdateStatus(obl.id, e.target.value as Obligation['status'])}
                        className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        <option value="draft">Draft</option>
                        <option value="in_review">In Review</option>
                        <option value="active">Active</option>
                        <option value="compliant">Compliant</option>
                      </select>
                    )}
                  </div>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">{obl.requirement_text}</p>

                <div className="border-t border-slate-100 pt-3">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-medium text-slate-600">
                      Mapped Framework Controls ({obl.mappings?.length ?? 0})
                    </p>
                    {canModify && (
                      <button
                        onClick={() => setMappingOblId(mappingOblId === obl.id ? null : obl.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Map Framework Control</span>
                      </button>
                    )}
                  </div>

                  {obl.mappings && obl.mappings.length > 0 ? (
                    <div className="divide-y divide-slate-100">
                      {obl.mappings.map((m) => (
                        <div key={m.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-mono font-semibold text-slate-900">
                              {m.framework} ({m.framework_version}) · {m.control_id}
                            </span>
                            <span className="text-slate-700"> — {m.control_title}</span>
                          </div>
                          <span className="text-slate-500">{m.mapping_rationale}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">No controls mapped yet.</p>
                  )}

                  {mappingOblId === obl.id && (
                    <form onSubmit={handleCreateMapping} className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Control</label>
                          <select
                            value={selectedControlPk}
                            onChange={(e) => setSelectedControlPk(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            {controls.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.framework} · {c.control_id} — {c.title}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Mapping Rationale</label>
                          <input
                            type="text"
                            required
                            minLength={5}
                            value={mappingRationale}
                            onChange={(e) => setMappingRationale(e.target.value)}
                            placeholder="Explain how this control satisfies the obligation..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setMappingOblId(null)}
                          className="px-3 py-1 text-xs text-slate-600"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-3 py-1 bg-[#0F766E] text-white text-xs font-medium rounded-md"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirm Mapping</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {['ALL', 'ISO/IEC 27001:2022', 'AICPA SOC 2', 'NIST SP 800-53 Rev 5'].map((fw) => (
                <button
                  key={fw}
                  onClick={() => setFrameworkFilter(fw)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    frameworkFilter === fw ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {fw === 'ALL' ? 'All Frameworks' : fw}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search control ID or statement..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-64"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Control ID</th>
                  <th className="py-3 px-4">Framework & Version</th>
                  <th className="py-3 px-4">Title & Statement</th>
                  <th className="py-3 px-4 text-right">Mapped Obligations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredControls.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {c.control_id}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <span className="font-medium text-slate-800">{c.framework}</span>
                      <span className="block text-slate-500">{c.domain} · {c.framework_version}</span>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 text-sm">{c.title}</p>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{c.statement}</p>
                      <p className="text-xs text-slate-500 mt-1">Guidance: {c.implementation_guidance}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 font-medium">
                      {c.mapped_obligation_count ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
