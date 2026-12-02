import React, { useEffect, useState } from 'react';
import { ServerCrash, Shield, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuthUser, BcmPlan, PrivacyRecord } from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const ResiliencePrivacyView: React.FC<Props> = ({ currentUser }) => {
  const [bcmPlans, setBcmPlans] = useState<BcmPlan[]>([]);
  const [privacyRecords, setPrivacyRecords] = useState<PrivacyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // BCM Form
  const [processName, setProcessName] = useState('');
  const [criticality, setCriticality] = useState<BcmPlan['criticality']>('tier_1_mission_critical');
  const [rtoHours, setRtoHours] = useState(2);
  const [rpoHours, setRpoHours] = useState(0.5);
  const [failoverStrategy, setFailoverStrategy] = useState('');
  const [drillOutcome, setDrillOutcome] = useState<BcmPlan['drill_outcome']>('passed');

  // Privacy RoPA Form
  const [activity, setActivity] = useState('');
  const [lawfulBasis, setLawfulBasis] = useState('Contract Performance (Art. 6(1)(b))');
  const [dataSubjects, setDataSubjects] = useState('Retail Banking Customers');
  const [dataCategories, setDataCategories] = useState('Identity & Transaction Metadata');
  const [crossBorder, setCrossBorder] = useState('EU/EEA Only');
  const [retention, setRetention] = useState('5 Years');
  const [dpiaStatus, setDpiaStatus] = useState<PrivacyRecord['dpia_status']>('in_progress');

  const canManageBcm = ['admin', 'compliance_officer', 'bcm_lead', 'risk_manager'].includes(currentUser.role);
  const canManagePrivacy = ['admin', 'compliance_officer', 'privacy_counsel'].includes(currentUser.role);

  async function loadAll() {
    try {
      setLoading(true);
      const res = await apiRequest<{ bcm_plans: BcmPlan[]; privacy_records: PrivacyRecord[] }>(
        '/resilience-privacy'
      );
      setBcmPlans(res.bcm_plans);
      setPrivacyRecords(res.privacy_records);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load BCM and Privacy registers');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleAddBcm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/bcm', {
        method: 'POST',
        body: JSON.stringify({
          business_process: processName,
          criticality,
          rto_hours: rtoHours,
          rpo_hours: rpoHours,
          failover_strategy: failoverStrategy,
          drill_outcome: drillOutcome,
        }),
      });
      setProcessName('');
      setFailoverStrategy('');
      setNotice('Business continuity & BIA resilience plan recorded.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add BCM plan');
    }
  }

  async function handleAddPrivacy(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/privacy', {
        method: 'POST',
        body: JSON.stringify({
          processing_activity: activity,
          lawful_basis: lawfulBasis,
          data_subjects: dataSubjects,
          data_categories: dataCategories,
          cross_border_transfer: crossBorder,
          retention_period: retention,
          dpia_status: dpiaStatus,
        }),
      });
      setActivity('');
      setNotice('GDPR RoPA & DPIA processing activity added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add privacy record');
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Business Continuity (BIA / DR) &amp; Privacy Governance (RoPA / DPIA)
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          DORA operational resilience RTO/RPO recovery targets alongside GDPR Article 30 Records of Processing Activities and DPIA assessments.
        </p>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {loading ? (
        <div className="p-6 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
          Loading resilience and privacy governance registers...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* BCM & Operational Resilience */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ServerCrash className="w-4 h-4 text-[#0F766E]" />
              <h2 className="text-sm font-semibold text-slate-900">Business Impact Analysis &amp; DR Drills ({bcmPlans.length})</h2>
            </div>

            {canManageBcm && (
              <form onSubmit={handleAddBcm} className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input type="text" required value={processName} onChange={(e) => setProcessName(e.target.value)} placeholder="Critical business process..." className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                  <select value={criticality} onChange={(e) => setCriticality(e.target.value as BcmPlan['criticality'])} className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                    <option value="tier_1_mission_critical">Tier 1 — Mission Critical</option>
                    <option value="tier_2_essential">Tier 2 — Essential</option>
                    <option value="tier_3_support">Tier 3 — Support</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">RTO (hrs)</label>
                    <input type="number" step="0.25" min={0.25} value={rtoHours} onChange={(e) => setRtoHours(Number(e.target.value))} className="w-full px-2 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">RPO (hrs)</label>
                    <input type="number" step="0.1" min={0.1} value={rpoHours} onChange={(e) => setRpoHours(Number(e.target.value))} className="w-full px-2 py-1 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-0.5">Drill Status</label>
                    <select value={drillOutcome} onChange={(e) => setDrillOutcome(e.target.value as BcmPlan['drill_outcome'])} className="w-full px-2 py-1 text-xs border border-slate-300 rounded-md bg-white">
                      <option value="passed">Passed</option>
                      <option value="partial">Partial</option>
                      <option value="overdue">Overdue</option>
                    </select>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input type="text" required value={failoverStrategy} onChange={(e) => setFailoverStrategy(e.target.value)} placeholder="Active-active failover strategy & runbook..." className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                  <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md shrink-0">
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add BIA</span>
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-100">
              {bcmPlans.map((b) => (
                <div key={b.id} className="py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{b.business_process}</span>
                    <span className={`font-mono uppercase font-semibold ${b.drill_outcome === 'passed' ? 'text-emerald-700' : b.drill_outcome === 'partial' ? 'text-amber-700' : 'text-red-700'}`}>
                      Drill: {b.drill_outcome}
                    </span>
                  </div>
                  <p className="text-slate-600">{b.failover_strategy}</p>
                  <p className="text-[11px] text-slate-500 font-mono">
                    RTO: {b.rto_hours}h · RPO: {b.rpo_hours}h · Owner: {b.owner} · Next Drill: {b.next_drill_date}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Privacy RoPA & DPIA */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#0F766E]" />
              <h2 className="text-sm font-semibold text-slate-900">GDPR Article 30 RoPA &amp; DPIA Register ({privacyRecords.length})</h2>
            </div>

            {canManagePrivacy && (
              <form onSubmit={handleAddPrivacy} className="p-3.5 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input type="text" required value={activity} onChange={(e) => setActivity(e.target.value)} placeholder="Processing activity name..." className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                  <input type="text" required value={lawfulBasis} onChange={(e) => setLawfulBasis(e.target.value)} placeholder="Lawful basis (Art. 6)..." className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <input type="text" value={dataSubjects} onChange={(e) => setDataSubjects(e.target.value)} placeholder="Data subjects" className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                  <input type="text" value={dataCategories} onChange={(e) => setDataCategories(e.target.value)} placeholder="Data categories" className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                  <input type="text" value={crossBorder} onChange={(e) => setCrossBorder(e.target.value)} placeholder="Cross-border transfer" className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                  <input type="text" value={retention} onChange={(e) => setRetention(e.target.value)} placeholder="Retention" className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <select value={dpiaStatus} onChange={(e) => setDpiaStatus(e.target.value as PrivacyRecord['dpia_status'])} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                    <option value="approved">DPIA Approved</option>
                    <option value="in_progress">DPIA In Progress</option>
                    <option value="required">DPIA Required</option>
                  </select>
                  <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md">
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add RoPA Entry</span>
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-100">
              {privacyRecords.map((p) => (
                <div key={p.id} className="py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{p.processing_activity}</span>
                    <span className={`font-mono uppercase font-semibold ${p.dpia_status === 'approved' ? 'text-emerald-700' : p.dpia_status === 'in_progress' ? 'text-amber-700' : 'text-red-700'}`}>
                      DPIA: {p.dpia_status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    {p.lawful_basis} · Subjects: {p.data_subjects}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Categories: {p.data_categories} · Transfer: {p.cross_border_transfer} · Retention: {p.retention_period} · DPO: {p.dpo_owner}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
