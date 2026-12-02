import React, { useEffect, useState } from 'react';
import { Building2, Plus, ClipboardCheck } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuthUser, VendorRecord } from '../types/grc.ts';

interface Props {
  currentUser: AuthUser;
}

export const VendorRiskView: React.FC<Props> = ({ currentUser }) => {
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Onboarding modal/panel
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [serviceCategory, setServiceCategory] = useState('Cloud Infrastructure');
  const [criticalityTier, setCriticalityTier] = useState<VendorRecord['criticality_tier']>('High');
  const [dataAccessLevel, setDataAccessLevel] = useState<VendorRecord['data_access_level']>('confidential');
  const [soc2Status, setSoc2Status] = useState<VendorRecord['soc2_iso_status']>('pending_review');
  const [exitReadinessScore, setExitReadinessScore] = useState(65);
  const [residualRiskScore, setResidualRiskScore] = useState(12);
  const [contractRenewalDate, setContractRenewalDate] = useState('2027-06-30');
  const [owner, setOwner] = useState(currentUser.full_name);

  // Assessment drawer state
  const [assessingVendorId, setAssessingVendorId] = useState<string | null>(null);
  const [assessmentType, setAssessmentType] = useState('Annual SOC 2 Type II & DORA Exit Review');
  const [outcome, setOutcome] = useState<'passed' | 'conditional' | 'failed'>('conditional');
  const [findingsSummary, setFindingsSummary] = useState('');
  const [nextReviewDate, setNextReviewDate] = useState('2027-06-30');
  const [nextExitScore, setNextExitScore] = useState(75);
  const [nextRiskScore, setNextRiskScore] = useState(9);

  const canOnboard = ['admin', 'compliance_officer', 'tprm_analyst', 'risk_manager'].includes(currentUser.role);
  const canAssess = ['admin', 'compliance_officer', 'tprm_analyst', 'risk_manager', 'security_engineer'].includes(
    currentUser.role
  );

  async function loadVendors() {
    try {
      setLoading(true);
      const res = await apiRequest<{ vendors: VendorRecord[] }>('/vendors');
      setVendors(res.vendors);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load third-party vendor register');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadVendors();
  }, []);

  async function handleOnboardVendor(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/vendors', {
        method: 'POST',
        body: JSON.stringify({
          name,
          service_category: serviceCategory,
          criticality_tier: criticalityTier,
          data_access_level: dataAccessLevel,
          soc2_iso_status: soc2Status,
          exit_readiness_score: exitReadinessScore,
          residual_risk_score: residualRiskScore,
          contract_renewal_date: contractRenewalDate,
          owner,
        }),
      });
      setName('');
      setShowCreate(false);
      setNotice('Third-party vendor onboarded and logged to the audit ledger.');
      await loadVendors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to onboard vendor');
    }
  }

  async function handleLogAssessment(e: React.FormEvent, vendorId: string) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/vendors/${vendorId}/assessments`, {
        method: 'POST',
        body: JSON.stringify({
          assessment_type: assessmentType,
          outcome,
          findings_summary: findingsSummary,
          next_review_date: nextReviewDate,
          exit_readiness_score: nextExitScore,
          residual_risk_score: nextRiskScore,
        }),
      });
      setAssessingVendorId(null);
      setFindingsSummary('');
      setNotice('Vendor due diligence assessment recorded.');
      await loadVendors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record assessment');
    }
  }

  const criticalCount = vendors.filter((v) => v.criticality_tier === 'Critical').length;
  const gapCount = vendors.filter((v) => v.soc2_iso_status !== 'certified').length;
  const avgExit =
    vendors.length > 0
      ? Math.round(vendors.reduce((sum, v) => sum + v.exit_readiness_score, 0) / vendors.length)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Third-Party &amp; ICT Vendor Risk Management (TPRM)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            DORA Article 28 ICT third-party register, SOC 2 / ISO 27001 assurance tracking, exit-strategy readiness, and vendor due diligence assessments.
          </p>
        </div>

        {canOnboard && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreate ? 'Close Form' : 'Onboard Vendor'}</span>
          </button>
        )}
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Tracked ICT &amp; Critical Vendors</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1.5">
            {vendors.length} <span className="text-xs font-normal text-slate-500">({criticalCount} Critical Tier)</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Pending Assurance / Gaps</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-amber-700 mt-1.5">{gapCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Mean DORA Exit Readiness</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1.5">{avgExit}%</p>
        </div>
      </div>

      {showCreate && canOnboard && (
        <form onSubmit={handleOnboardVendor} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Onboard Third-Party Service Provider</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vendor Name</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Stripe Payments Europe" className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Service Category</label>
              <input type="text" required value={serviceCategory} onChange={(e) => setServiceCategory(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Business Owner</label>
              <input type="text" required value={owner} onChange={(e) => setOwner(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Criticality Tier</label>
              <select value={criticalityTier} onChange={(e) => setCriticalityTier(e.target.value as VendorRecord['criticality_tier'])} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Moderate">Moderate</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Data Access</label>
              <select value={dataAccessLevel} onChange={(e) => setDataAccessLevel(e.target.value as VendorRecord['data_access_level'])} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                <option value="restricted">Restricted</option>
                <option value="confidential">Confidential</option>
                <option value="internal">Internal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">SOC 2 / ISO Status</label>
              <select value={soc2Status} onChange={(e) => setSoc2Status(e.target.value as VendorRecord['soc2_iso_status'])} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                <option value="certified">Certified</option>
                <option value="pending_review">Pending Review</option>
                <option value="gap_identified">Gap Identified</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Exit Score (%)</label>
              <input type="number" min={0} max={100} value={exitReadinessScore} onChange={(e) => setExitReadinessScore(Number(e.target.value))} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Risk Score (1–25)</label>
              <input type="number" min={1} max={25} value={residualRiskScore} onChange={(e) => setResidualRiskScore(Number(e.target.value))} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Renewal Date</label>
              <input type="date" value={contractRenewalDate} onChange={(e) => setContractRenewalDate(e.target.value)} className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md font-mono" />
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md">
              Save Vendor Record
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-6 bg-white border border-slate-200 rounded-lg text-xs text-slate-500">
          Loading vendor risk register...
        </div>
      ) : (
        <div className="space-y-4">
          {vendors.map((v) => {
            const isAssessing = assessingVendorId === v.id;
            return (
              <div key={v.id} className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
                      <h3 className="text-base font-semibold text-slate-900">{v.name}</h3>
                      <span className="px-2 py-0.5 border border-slate-200 bg-slate-50 rounded text-[11px] font-medium text-slate-700">
                        {v.criticality_tier} Tier
                      </span>
                      <span
                        className={`text-xs font-medium uppercase ${
                          v.soc2_iso_status === 'certified'
                            ? 'text-emerald-700'
                            : v.soc2_iso_status === 'gap_identified'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {v.soc2_iso_status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      {v.service_category} · Data Classification: <span className="font-medium capitalize">{v.data_access_level}</span> · Owner: {v.owner} · Renewal: <span className="font-mono">{v.contract_renewal_date}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-5 shrink-0">
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">Exit Readiness</p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-slate-900">{v.exit_readiness_score}%</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">Residual Risk</p>
                      <p className={`font-mono text-sm font-semibold tabular-nums ${v.residual_risk_score >= 12 ? 'text-red-700' : 'text-slate-900'}`}>
                        {v.residual_risk_score}/25
                      </p>
                    </div>
                    {canAssess && (
                      <button
                        type="button"
                        onClick={() => {
                          setAssessingVendorId(isAssessing ? null : v.id);
                          setNextExitScore(v.exit_readiness_score);
                          setNextRiskScore(v.residual_risk_score);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 hover:bg-slate-50 rounded-md text-xs font-medium text-slate-700"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>{isAssessing ? 'Cancel' : 'Log Assessment'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isAssessing && (
                  <form onSubmit={(e) => handleLogAssessment(e, v.id)} className="mt-4 pt-4 border-t border-slate-200 space-y-3 bg-slate-50/70 p-4 rounded-md">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">Assessment Scope</label>
                        <input type="text" required value={assessmentType} onChange={(e) => setAssessmentType(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Outcome</label>
                        <select value={outcome} onChange={(e) => setOutcome(e.target.value as 'passed' | 'conditional' | 'failed')} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white">
                          <option value="passed">Passed</option>
                          <option value="conditional">Conditional</option>
                          <option value="failed">Failed</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Next Review</label>
                        <input type="date" value={nextReviewDate} onChange={(e) => setNextReviewDate(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">Findings Summary</label>
                        <input type="text" required value={findingsSummary} onChange={(e) => setFindingsSummary(e.target.value)} placeholder="Summarize bridge letter, sub-processors, or exit drill findings..." className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Updated Exit Score (%)</label>
                        <input type="number" min={0} max={100} value={nextExitScore} onChange={(e) => setNextExitScore(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Updated Risk Score (1–25)</label>
                        <input type="number" min={1} max={25} value={nextRiskScore} onChange={(e) => setNextRiskScore(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono" />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button type="submit" className="px-3.5 py-1.5 bg-[#0F766E] text-white text-xs font-medium rounded-md">
                        Submit Assessment
                      </button>
                    </div>
                  </form>
                )}

                {v.assessments && v.assessments.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-1.5">
                    {v.assessments.slice(0, 2).map((a) => (
                      <div key={a.id} className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <span className="font-medium text-slate-800">{a.assessment_type}</span> — {a.findings_summary}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {a.outcome.toUpperCase()} · {a.assessor} ({a.assessed_at})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
