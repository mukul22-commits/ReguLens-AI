import React, { useEffect, useState } from 'react';
import { Activity, AlertOctagon, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type {
  AuthUser,
  ControlTestRun,
  FrameworkControl,
  KriMetric,
  SecurityIncident,
} from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const CcmIncidentsView: React.FC<Props> = ({ currentUser }) => {
  const [kris, setKris] = useState<KriMetric[]>([]);
  const [controlTests, setControlTests] = useState<ControlTestRun[]>([]);
  const [incidents, setIncidents] = useState<SecurityIncident[]>([]);
  const [controls, setControls] = useState<FrameworkControl[]>([]);
  const [kriDrafts, setKriDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Control test form
  const [testControlPk, setTestControlPk] = useState('');
  const [testMethod, setTestMethod] = useState<ControlTestRun['test_method']>('automated_telemetry');
  const [sampleSize, setSampleSize] = useState(50);
  const [exceptionsFound, setExceptionsFound] = useState(0);
  const [testNotes, setTestNotes] = useState('');

  // Incident form
  const [incTitle, setIncTitle] = useState('');
  const [incSeverity, setIncSeverity] = useState<SecurityIncident['severity']>('high');
  const [incSlaHours, setIncSlaHours] = useState(24);
  const [incSummary, setIncSummary] = useState('');

  const canUpdateKri = ['admin', 'compliance_officer', 'risk_manager', 'security_engineer'].includes(
    currentUser.role
  );
  const canLogControlTest = ['admin', 'compliance_officer', 'security_engineer', 'lead_auditor'].includes(
    currentUser.role
  );
  const canManageIncident = ['admin', 'compliance_officer', 'security_engineer', 'risk_manager', 'bcm_lead'].includes(
    currentUser.role
  );

  async function loadAll() {
    try {
      setLoading(true);
      const [kriRes, incRes, ctrlRes] = await Promise.all([
        apiRequest<{ kris: KriMetric[]; control_tests: ControlTestRun[] }>('/kris'),
        apiRequest<{ incidents: SecurityIncident[] }>('/incidents'),
        apiRequest<{ controls: FrameworkControl[] }>('/controls'),
      ]);
      setKris(kriRes.kris);
      setControlTests(kriRes.control_tests);
      setIncidents(incRes.incidents);
      setControls(ctrlRes.controls);
      if (ctrlRes.controls.length > 0 && !testControlPk) {
        setTestControlPk(ctrlRes.controls[0].id);
      }
      const initialDrafts: Record<string, string> = {};
      kriRes.kris.forEach((k) => {
        initialDrafts[k.id] = String(k.current_value);
      });
      setKriDrafts(initialDrafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load CCM & incident telemetry');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleUpdateKri(kriId: string) {
    setError(null);
    setNotice(null);
    const val = Number(kriDrafts[kriId]);
    if (!Number.isFinite(val)) return;
    try {
      const res = await apiRequest<{ status: string }>(`/kris/${kriId}`, {
        method: 'PATCH',
        body: JSON.stringify({ current_value: val }),
      });
      setNotice(`KRI updated (threshold status: ${res.status.toUpperCase()}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update KRI');
    }
  }

  async function handleRecordControlTest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ effectiveness: string }>('/control-tests', {
        method: 'POST',
        body: JSON.stringify({
          control_pk: testControlPk,
          test_method: testMethod,
          sample_size: sampleSize,
          exceptions_found: exceptionsFound,
          notes: testNotes,
        }),
      });
      setTestNotes('');
      setNotice(`Control effectiveness run logged (${res.effectiveness.replace(/_/g, ' ')}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log control test');
    }
  }

  async function handleLogIncident(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/incidents', {
        method: 'POST',
        body: JSON.stringify({
          title: incTitle,
          severity: incSeverity,
          regulatory_sla_hours: incSlaHours,
          root_cause_summary: incSummary,
        }),
      });
      setIncTitle('');
      setIncSummary('');
      setNotice('Security incident logged with automated regulatory SLA deadline.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log incident');
    }
  }

  async function handleUpdateIncident(
    id: string,
    payload: { containment_status?: string; notification_submitted?: boolean }
  ) {
    setError(null);
    try {
      await apiRequest(`/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update incident');
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Continuous Control Monitoring (CCM), KRIs &amp; Incident SLA Tracker
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Real-time Key Risk Indicators with automated breach thresholds, operating effectiveness control testing, and DORA / GDPR regulatory breach SLA clocks.
        </p>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {loading ? (
        <div className="p-6 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
          Loading KRI telemetry and incident registers...
        </div>
      ) : (
        <>
          {/* KRI Telemetry Grid */}
          <div>
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Key Risk Indicators (KRIs)</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {kris.map((k) => (
                <div key={k.id} className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-slate-500">{k.linked_control_code} · {k.category}</span>
                      <span
                        className={`text-[11px] font-mono font-semibold uppercase ${
                          k.status === 'healthy'
                            ? 'text-emerald-700'
                            : k.status === 'warning'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {k.status}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mt-1">{k.name}</h3>
                    <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-2">
                      {k.current_value} <span className="text-xs font-normal text-slate-500">{k.unit}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono">
                      Target: {k.target_threshold} · Critical: {k.critical_threshold} ({k.direction.replace(/_/g, ' ')})
                    </p>
                  </div>

                  {canUpdateKri && (
                    <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                      <input
                        type="number"
                        step="0.1"
                        value={kriDrafts[k.id] ?? ''}
                        onChange={(e) => setKriDrafts((prev) => ({ ...prev, [k.id]: e.target.value }))}
                        className="w-24 px-2 py-1 text-xs font-mono border border-slate-300 rounded-md"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateKri(k.id)}
                        className="px-2.5 py-1 bg-[#0F766E] text-white text-xs font-medium rounded-md"
                      >
                        Update Reading
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Continuous Control Effectiveness Testing */}
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#0F766E]" />
                <h2 className="text-sm font-semibold text-slate-900">Control Operating Effectiveness Tests</h2>
              </div>

              {canLogControlTest && (
                <form onSubmit={handleRecordControlTest} className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">Framework Control</label>
                      <select value={testControlPk} onChange={(e) => setTestControlPk(e.target.value)} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                        {controls.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.framework} · {c.control_id} — {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">Test Method</label>
                      <select value={testMethod} onChange={(e) => setTestMethod(e.target.value as ControlTestRun['test_method'])} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                        <option value="automated_telemetry">Automated Telemetry</option>
                        <option value="sampling_inspection">Sampling Inspection</option>
                        <option value="tabletop_walkthrough">Tabletop Walkthrough</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">Sample Size</label>
                      <input type="number" min={1} value={sampleSize} onChange={(e) => setSampleSize(Number(e.target.value))} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">Exceptions</label>
                      <input type="number" min={0} value={exceptionsFound} onChange={(e) => setExceptionsFound(Number(e.target.value))} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                    </div>
                    <div className="flex items-end">
                      <button type="submit" className="w-full py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md">
                        Record Test
                      </button>
                    </div>
                  </div>
                  <input type="text" value={testNotes} onChange={(e) => setTestNotes(e.target.value)} placeholder="Evidence & sample population notes..." className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                </form>
              )}

              <div className="divide-y divide-slate-100">
                {controlTests.map((t) => (
                  <div key={t.id} className="py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-900">
                        {t.control_code || t.control_pk} <span className="font-normal text-slate-500">({t.framework})</span>
                      </span>
                      <span
                        className={`font-mono uppercase font-semibold ${
                          t.effectiveness === 'effective'
                            ? 'text-emerald-700'
                            : t.effectiveness === 'partially_effective'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {t.effectiveness.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-slate-600">{t.notes || 'Automated sampling check completed.'}</p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Sample: {t.sample_size} · Exceptions: {t.exceptions_found} · {t.tester_name} · {t.tested_at.slice(0, 10)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Security Incident & Regulatory Breach SLA Tracker */}
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2">
                <AlertOctagon className="w-4 h-4 text-red-700" />
                <h2 className="text-sm font-semibold text-slate-900">Security Incident &amp; Regulatory Notification SLAs</h2>
              </div>

              {canManageIncident && (
                <form onSubmit={handleLogIncident} className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">Incident Title</label>
                      <input type="text" required value={incTitle} onChange={(e) => setIncTitle(e.target.value)} placeholder="e.g. Privileged Token Anomaly" className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">Severity</label>
                      <select value={incSeverity} onChange={(e) => setIncSeverity(e.target.value as SecurityIncident['severity'])} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">Reg SLA (hrs)</label>
                      <input type="number" min={1} value={incSlaHours} onChange={(e) => setIncSlaHours(Number(e.target.value))} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input type="text" value={incSummary} onChange={(e) => setIncSummary(e.target.value)} placeholder="Root cause & impact scope..." className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                    <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md shrink-0">
                      <Plus className="w-3.5 h-3.5" />
                      <span>Log Incident</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-slate-100">
                {incidents.map((inc) => (
                  <div key={inc.id} className="py-3 text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className={`font-mono uppercase font-semibold mr-2 ${inc.severity === 'critical' ? 'text-red-700' : 'text-amber-700'}`}>
                          [{inc.severity}]
                        </span>
                        <span className="font-semibold text-slate-900">{inc.title}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-600 shrink-0">
                        SLA: {inc.regulatory_sla_hours}h
                      </span>
                    </div>
                    <p className="text-slate-600">{inc.root_cause_summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-slate-500">
                        Deadline: {inc.sla_deadline.slice(0, 16).replace('T', ' ')}Z · Lead: {inc.lead_responder}
                      </span>
                      {canManageIncident && (
                        <div className="flex items-center gap-2">
                          <select
                            value={inc.containment_status}
                            onChange={(e) => handleUpdateIncident(inc.id, { containment_status: e.target.value })}
                            className="px-2 py-0.5 border border-slate-300 rounded bg-white text-[11px]"
                          >
                            <option value="investigating">Investigating</option>
                            <option value="contained">Contained</option>
                            <option value="eradicated">Eradicated</option>
                            <option value="closed">Closed</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateIncident(inc.id, {
                                notification_submitted: inc.notification_submitted !== 1,
                              })
                            }
                            className={`px-2 py-0.5 border rounded font-medium ${
                              inc.notification_submitted === 1
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-amber-300 text-amber-800'
                            }`}
                          >
                            {inc.notification_submitted === 1 ? 'Regulator Notified' : 'Mark Notified'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
