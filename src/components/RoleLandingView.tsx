import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  UserCog,
  Scale,
  ClipboardCheck,
  Grid2x2,
  Building2,
  Activity,
  FileCheck2,
  ServerCrash,
  ShieldCheck,
  Plus,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { NavSection } from './OverviewView.tsx';
import {
  D3BarChart,
  D3DonutChart,
  type D3BarDatum,
  type D3DonutDatum,
} from './RoleD3Charts.tsx';
import type {
  AdminClaimRequest,
  AiSynthesis,
  AuditEventRecord,
  AuditFinding,
  AuditPlan,
  AuthUser,
  BcmPlan,
  ChangeRecord,
  ControlTestRun,
  EvidenceItem,
  KriMetric,
  Obligation,
  PolicyException,
  PolicyRecord,
  PrivacyRecord,
  RiskItem,
  SecurityIncident,
  UserRole,
  VendorRecord,
} from '../types/grc.ts';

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
  pending_admin_claims?: number;
  audit_events_count: number;
  ledger_valid: boolean;
}

interface RoleKpiCard {
  label: string;
  value: string;
  detail: string;
  target: NavSection;
  tone?: 'default' | 'warn' | 'good';
}

interface RoleLandingViewProps {
  currentUser: AuthUser;
  onNavigate: (section: NavSection) => void;
  onCurrentUserUpdated?: (user: AuthUser) => void;
}

interface RoleHeaderConfig {
  title: string;
  subtitle: string;
  primaryCtaLabel: string;
  primaryCtaTarget: NavSection;
  secondaryCtaLabel: string;
  secondaryCtaTarget: NavSection;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_HEADER_CONFIG: Record<UserRole, RoleHeaderConfig> = {
  admin: {
    title: 'System Administrator Command View',
    subtitle: 'Single-admin IAM governance, practitioner Work ID & password issuance, role coverage, and SHA-256 audit ledger verification.',
    primaryCtaLabel: 'Manage Users & IAM',
    primaryCtaTarget: 'ledger',
    secondaryCtaLabel: 'Executive Overview',
    secondaryCtaTarget: 'overview',
    icon: UserCog,
  },
  compliance_officer: {
    title: 'Compliance Officer Workspace',
    subtitle: 'Regulatory delta disposition, statutory obligation traceability, framework control mapping, policy exceptions, and AI synthesis sign-off.',
    primaryCtaLabel: 'Review Regulatory Diffs',
    primaryCtaTarget: 'sources',
    secondaryCtaLabel: 'Obligations & Controls',
    secondaryCtaTarget: 'obligations',
    icon: Scale,
  },
  lead_auditor: {
    title: 'Lead Auditor Assurance View',
    subtitle: 'Independent audit engagements, corrective action verification gates, and cryptographic evidence integrity checks.',
    primaryCtaLabel: 'Verify Audit Findings',
    primaryCtaTarget: 'audits',
    secondaryCtaLabel: 'Inspect Evidence Vault',
    secondaryCtaTarget: 'evidence',
    icon: ClipboardCheck,
  },
  risk_manager: {
    title: 'Enterprise Risk Manager View',
    subtitle: '5×5 inherent vs. residual risk posture, high-risk dwell velocity, mitigation task progress, and early-warning KRIs.',
    primaryCtaLabel: 'Open 5×5 Risk Register',
    primaryCtaTarget: 'risks',
    secondaryCtaLabel: 'Monitor KRI Thresholds',
    secondaryCtaTarget: 'ccm',
    icon: Grid2x2,
  },
  tprm_analyst: {
    title: 'Third-Party Risk (TPRM) Analyst View',
    subtitle: 'Critical ICT vendor tiering, SOC 2 / ISO 27001 certification gaps, DORA Art. 28 exit readiness, and contract renewals.',
    primaryCtaLabel: 'Open Vendor Register',
    primaryCtaTarget: 'vendors',
    secondaryCtaLabel: 'Policy Exceptions',
    secondaryCtaTarget: 'policies',
    icon: Building2,
  },
  security_engineer: {
    title: 'Security Controls Engineer View',
    subtitle: 'Continuous control monitoring telemetry, breached KRIs, automated control effectiveness, and regulatory incident SLA clocks.',
    primaryCtaLabel: 'Open CCM & Incidents',
    primaryCtaTarget: 'ccm',
    secondaryCtaLabel: 'Verify Evidence Vault',
    secondaryCtaTarget: 'evidence',
    icon: Activity,
  },
  privacy_counsel: {
    title: 'Privacy Counsel & DPO View',
    subtitle: 'GDPR Article 30 Record of Processing Activities (RoPA), DPIA sign-off pipeline, cross-border transfers, and policy exceptions.',
    primaryCtaLabel: 'Open Privacy RoPA & DPIAs',
    primaryCtaTarget: 'resilience',
    secondaryCtaLabel: 'Review Policy Exceptions',
    secondaryCtaTarget: 'policies',
    icon: FileCheck2,
  },
  bcm_lead: {
    title: 'Business Continuity (BCM) Lead View',
    subtitle: 'Tier-1 mission-critical BIA plans, RTO/RPO recovery adherence, DR failover drill readiness, and active operational incidents.',
    primaryCtaLabel: 'Open BCM & BIA Plans',
    primaryCtaTarget: 'resilience',
    secondaryCtaLabel: 'Active Incident SLAs',
    secondaryCtaTarget: 'ccm',
    icon: ServerCrash,
  },
};

export const RoleLandingView: React.FC<RoleLandingViewProps> = ({
  currentUser,
  onNavigate,
  onCurrentUserUpdated,
}) => {
  const [kpis, setKpis] = useState<OverviewKpis | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [adminClaims, setAdminClaims] = useState<AdminClaimRequest[]>([]);
  const [events, setEvents] = useState<AuditEventRecord[]>([]);
  const [changes, setChanges] = useState<ChangeRecord[]>([]);
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [syntheses, setSyntheses] = useState<AiSynthesis[]>([]);
  const [audits, setAudits] = useState<AuditPlan[]>([]);
  const [findings, setFindings] = useState<AuditFinding[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [exceptions, setExceptions] = useState<PolicyException[]>([]);
  const [kris, setKris] = useState<KriMetric[]>([]);
  const [controlTests, setControlTests] = useState<ControlTestRun[]>([]);
  const [incidents, setIncidents] = useState<SecurityIncident[]>([]);
  const [bcmPlans, setBcmPlans] = useState<BcmPlan[]>([]);
  const [privacyRecords, setPrivacyRecords] = useState<PrivacyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Create Remediation Task / Audit Finding Modal state
  const [showRemediationModal, setShowRemediationModal] = useState(false);
  const [submittingTask, setSubmittingTask] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Risk mitigation remediation fields (non-auditor roles)
  const [selectedRiskId, setSelectedRiskId] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskAssignee, setTaskAssignee] = useState(currentUser.full_name);
  const [taskDueDate, setTaskDueDate] = useState(() =>
    new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  );
  const [taskStatus, setTaskStatus] = useState<'todo' | 'in_progress' | 'blocked'>('todo');
  const [taskProgressPct, setTaskProgressPct] = useState(0);

  // Audit finding remediation fields (lead_auditor Separation of Duties)
  const [selectedAuditId, setSelectedAuditId] = useState('');
  const [findingTitle, setFindingTitle] = useState('');
  const [findingSeverity, setFindingSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');
  const [findingObservation, setFindingObservation] = useState('');
  const [findingCorrectiveAction, setFindingCorrectiveAction] = useState('');
  const [findingOwner, setFindingOwner] = useState('Elena Vance');
  const [findingDueDate, setFindingDueDate] = useState(() =>
    new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  );

  useEffect(() => {
    let active = true;

    async function loadRoleData() {
      try {
        if (refreshNonce === 0) setLoading(true);
        setError(null);

        const basePromise = apiRequest<{ kpis: OverviewKpis }>('/dashboard/overview');
        const role = currentUser.role;

        if (role === 'admin') {
          const [ov, usr, ev, rsk, clm] = await Promise.all([
            basePromise,
            apiRequest<{ users: AuthUser[] }>('/users'),
            apiRequest<{ events: AuditEventRecord[] }>('/audit-events'),
            apiRequest<{ risks: RiskItem[] }>('/risks'),
            apiRequest<{ claims: AdminClaimRequest[] }>('/admin-claims'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setUsers(usr.users);
          setEvents(ev.events.slice(0, 8));
          setRisks(rsk.risks);
          setAdminClaims(clm.claims);
        } else if (role === 'compliance_officer') {
          const [ov, chg, obl, pol, syn, aud, rsk] = await Promise.all([
            basePromise,
            apiRequest<{ changes: ChangeRecord[] }>('/changes'),
            apiRequest<{ obligations: Obligation[] }>('/obligations'),
            apiRequest<{ policies: PolicyRecord[]; exceptions: PolicyException[] }>('/policies'),
            apiRequest<{ syntheses: AiSynthesis[] }>('/ai/syntheses'),
            apiRequest<{ audits: AuditPlan[]; findings: AuditFinding[] }>('/audits'),
            apiRequest<{ risks: RiskItem[] }>('/risks'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setChanges(chg.changes);
          setObligations(obl.obligations);
          setPolicies(pol.policies);
          setExceptions(pol.exceptions);
          setSyntheses(syn.syntheses);
          setFindings(aud.findings);
          setRisks(rsk.risks);
        } else if (role === 'lead_auditor') {
          const [ov, aud, evd] = await Promise.all([
            basePromise,
            apiRequest<{ audits: AuditPlan[]; findings: AuditFinding[] }>('/audits'),
            apiRequest<{ evidence: EvidenceItem[] }>('/evidence'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setAudits(aud.audits);
          setFindings(aud.findings);
          setEvidence(evd.evidence);
        } else if (role === 'risk_manager') {
          const [ov, rsk, kriRes] = await Promise.all([
            basePromise,
            apiRequest<{ risks: RiskItem[] }>('/risks'),
            apiRequest<{ kris: KriMetric[]; control_tests: ControlTestRun[] }>('/kris'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setRisks(rsk.risks);
          setKris(kriRes.kris);
        } else if (role === 'tprm_analyst') {
          const [ov, vnd, pol, rsk] = await Promise.all([
            basePromise,
            apiRequest<{ vendors: VendorRecord[] }>('/vendors'),
            apiRequest<{ policies: PolicyRecord[]; exceptions: PolicyException[] }>('/policies'),
            apiRequest<{ risks: RiskItem[] }>('/risks'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setVendors(vnd.vendors);
          setExceptions(pol.exceptions);
          setRisks(rsk.risks);
        } else if (role === 'security_engineer') {
          const [ov, kriRes, incRes, evdRes, rsk] = await Promise.all([
            basePromise,
            apiRequest<{ kris: KriMetric[]; control_tests: ControlTestRun[] }>('/kris'),
            apiRequest<{ incidents: SecurityIncident[] }>('/incidents'),
            apiRequest<{ evidence: EvidenceItem[] }>('/evidence'),
            apiRequest<{ risks: RiskItem[] }>('/risks'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setKris(kriRes.kris);
          setControlTests(kriRes.control_tests);
          setIncidents(incRes.incidents);
          setEvidence(evdRes.evidence);
          setRisks(rsk.risks);
        } else if (role === 'privacy_counsel') {
          const [ov, rpRes, polRes, oblRes, rsk] = await Promise.all([
            basePromise,
            apiRequest<{ bcm_plans: BcmPlan[]; privacy_records: PrivacyRecord[] }>('/resilience-privacy'),
            apiRequest<{ policies: PolicyRecord[]; exceptions: PolicyException[] }>('/policies'),
            apiRequest<{ obligations: Obligation[] }>('/obligations'),
            apiRequest<{ risks: RiskItem[] }>('/risks'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setPrivacyRecords(rpRes.privacy_records);
          setPolicies(polRes.policies);
          setExceptions(polRes.exceptions);
          setObligations(oblRes.obligations);
          setRisks(rsk.risks);
        } else if (role === 'bcm_lead') {
          const [ov, rpRes, incRes, rsk] = await Promise.all([
            basePromise,
            apiRequest<{ bcm_plans: BcmPlan[]; privacy_records: PrivacyRecord[] }>('/resilience-privacy'),
            apiRequest<{ incidents: SecurityIncident[] }>('/incidents'),
            apiRequest<{ risks: RiskItem[] }>('/risks'),
          ]);
          if (!active) return;
          setKpis(ov.kpis);
          setBcmPlans(rpRes.bcm_plans);
          setIncidents(incRes.incidents);
          setRisks(rsk.risks);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load role workspace');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadRoleData();
    return () => {
      active = false;
    };
  }, [currentUser.role, refreshNonce]);

  function openRemediationModal() {
    setModalError(null);
    if (currentUser.role === 'lead_auditor') {
      if (!selectedAuditId && audits.length > 0) {
        setSelectedAuditId(audits[0].id);
      }
    } else {
      if (!selectedRiskId && risks.length > 0) {
        setSelectedRiskId(risks[0].id);
      }
      setTaskAssignee(currentUser.full_name);
    }
    setShowRemediationModal(true);
  }

  async function handleCreateRemediation(e: React.FormEvent) {
    e.preventDefault();
    setModalError(null);
    setSubmittingTask(true);
    try {
      if (currentUser.role === 'lead_auditor') {
        if (!selectedAuditId) {
          throw new Error('Select an audit engagement first.');
        }
        await apiRequest('/findings', {
          method: 'POST',
          body: JSON.stringify({
            audit_id: selectedAuditId,
            title: findingTitle,
            severity: findingSeverity,
            observation: findingObservation,
            corrective_action: findingCorrectiveAction,
            action_owner: findingOwner,
            due_date: findingDueDate,
          }),
        });
        setNotice(`Remediation finding "${findingTitle.trim()}" logged and added to your assurance queue.`);
        setFindingTitle('');
        setFindingObservation('');
        setFindingCorrectiveAction('');
      } else {
        if (!selectedRiskId) {
          throw new Error('Select a risk item to attach the remediation task.');
        }
        await apiRequest(`/risks/${selectedRiskId}/tasks`, {
          method: 'POST',
          body: JSON.stringify({
            title: taskTitle,
            description: taskDescription,
            assignee: taskAssignee,
            due_date: taskDueDate,
            status: taskStatus,
            progress_pct: taskProgressPct,
          }),
        });
        setNotice(`Remediation task "${taskTitle.trim()}" created and synced with your live dashboard.`);
        setTaskTitle('');
        setTaskDescription('');
        setTaskStatus('todo');
        setTaskProgressPct(0);
      }
      setShowRemediationModal(false);
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to create remediation item');
    } finally {
      setSubmittingTask(false);
    }
  }

  async function handleQuickClaimReview(claim: AdminClaimRequest, decision: 'approved' | 'rejected') {
    try {
      const res = await apiRequest<{
        claim: AdminClaimRequest;
        admin_transferred: boolean;
        updated_current_user: AuthUser;
      }>(`/admin-claims/${claim.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      if (decision === 'approved' && res.admin_transferred && res.updated_current_user) {
        onCurrentUserUpdated?.(res.updated_current_user);
        setNotice(
          `Approved Admin claim ${claim.claim_code}. ADMIN-0001 transferred to ${claim.applicant_name}.`
        );
        return;
      }
      setNotice(
        decision === 'approved'
          ? `Approved Admin claim ${claim.claim_code}.`
          : `Rejected Admin claim ${claim.claim_code}.`
      );
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process admin claim');
    }
  }

  const header = ROLE_HEADER_CONFIG[currentUser.role];
  const HeaderIcon = header.icon;

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-20 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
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
        {error || 'Role landing workspace unavailable.'}
      </div>
    );
  }

  const kpiCards = buildRoleKpiCards(currentUser.role, kpis, {
    users,
    changes,
    obligations,
    syntheses,
    audits,
    findings,
    evidence,
    risks,
    vendors,
    policies,
    exceptions,
    kris,
    controlTests,
    incidents,
    bcmPlans,
    privacyRecords,
  });

  const roleCharts = buildRoleD3Charts(currentUser.role, {
    users,
    events,
    changes,
    obligations,
    syntheses,
    audits,
    findings,
    evidence,
    risks,
    vendors,
    policies,
    exceptions,
    kris,
    controlTests,
    incidents,
    bcmPlans,
    privacyRecords,
  });

  return (
    <div className="space-y-8">
      {/* Role Identity Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 bg-[#0F172A] text-[#2DD4BF] rounded-lg shrink-0 mt-0.5">
            <HeaderIcon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
              <span className="font-mono font-semibold text-[#0F766E]">{currentUser.work_id}</span>
              <span aria-hidden="true">·</span>
              <span>{currentUser.profession}</span>
              <span aria-hidden="true">·</span>
              <span>{currentUser.department}</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {header.title}
            </h1>
            <p className="text-sm text-slate-600 mt-1 max-w-3xl">
              {header.subtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openRemediationModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-medium rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#2DD4BF]" />
            <span>
              {currentUser.role === 'lead_auditor' ? 'New Remediation Finding' : 'New Remediation Task'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate(header.secondaryCtaTarget)}
            className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-md transition-colors whitespace-nowrap"
          >
            {header.secondaryCtaLabel}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(header.primaryCtaTarget)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md transition-colors whitespace-nowrap"
          >
            <span>{header.primaryCtaLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-teal-50 border border-teal-200 rounded-md flex items-center justify-between gap-3 text-xs text-teal-900">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-teal-700 hover:text-teal-950 font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Job-Function KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.target)}
            className="bg-white border border-slate-200 hover:border-[#0F766E]/60 rounded-lg p-5 text-left transition-colors group"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium text-slate-500">{card.label}</p>
              <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#0F766E] transition-colors shrink-0 mt-0.5" />
            </div>
            <p
              className={`text-3xl font-semibold tabular-nums mt-2 font-mono ${
                card.tone === 'warn'
                  ? 'text-amber-700'
                  : card.tone === 'good'
                    ? 'text-emerald-700'
                    : 'text-slate-900'
              }`}
            >
              {card.value}
            </p>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">{card.detail}</p>
          </button>
        ))}
      </div>

      {/* Custom D3 Role-Filtered Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7">
          <D3BarChart
            title={roleCharts.bar.title}
            subtitle={roleCharts.bar.subtitle}
            data={roleCharts.bar.data}
            primaryLegend={roleCharts.bar.primaryLegend}
            primaryColor={roleCharts.bar.primaryColor}
            secondaryLegend={roleCharts.bar.secondaryLegend}
            secondaryColor={roleCharts.bar.secondaryColor}
            unit={roleCharts.bar.unit}
            maxValue={roleCharts.bar.maxValue}
            actionLabel={roleCharts.bar.actionLabel}
            onAction={() => onNavigate(roleCharts.bar.target)}
          />
        </div>
        <div className="lg:col-span-5">
          <D3DonutChart
            title={roleCharts.donut.title}
            subtitle={roleCharts.donut.subtitle}
            data={roleCharts.donut.data}
            centerValue={roleCharts.donut.centerValue}
            centerLabel={roleCharts.donut.centerLabel}
            actionLabel={roleCharts.donut.actionLabel}
            onAction={() => onNavigate(roleCharts.donut.target)}
          />
        </div>
      </div>

      {/* Role-Specific Operational Panels */}
      {currentUser.role === 'admin' && (
        <div className="space-y-6">
          {adminClaims.some((c) => c.status === 'pending_approval') && (
            <div className="bg-amber-50/70 border border-amber-300 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Pending Admin Account Claim Approvals ({adminClaims.filter((c) => c.status === 'pending_approval').length})
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Approve or reject unauthenticated requests to claim the System Administrator (<span className="font-mono">ADMIN-0001</span>) account.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('ledger')}
                  className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap"
                >
                  Open Full IAM Queue →
                </button>
              </div>
              <div className="space-y-2.5">
                {adminClaims
                  .filter((c) => c.status === 'pending_approval')
                  .map((claim) => (
                    <div
                      key={claim.id}
                      className="bg-white border border-amber-200 rounded-md p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-semibold text-slate-900">{claim.claim_code}</span>
                          <span className="font-medium text-slate-900">{claim.applicant_name}</span>
                          <span className="font-mono text-slate-500">{claim.applicant_email}</span>
                        </div>
                        <p className="text-slate-600 mt-0.5 truncate">Justification: {claim.justification}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleQuickClaimReview(claim, 'approved')}
                          className="px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D655E] text-white font-medium rounded-md"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickClaimReview(claim, 'rejected')}
                          className="px-3 py-1.5 border border-red-200 text-red-700 hover:bg-red-50 font-medium rounded-md"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Provisioned Practitioner Accounts</h2>
                <p className="text-xs text-slate-500 mt-0.5">Work IDs and role assignments issued under your sole Admin authority</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('ledger')}
                className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap"
              >
                Issue / Rotate Credentials
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {users.slice(0, 7).map((u) => (
                <div key={u.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#0F766E]">{u.work_id}</span>
                      <span className="font-medium text-slate-900 truncate">{u.full_name}</span>
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {u.profession} · {u.email}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`text-xs font-medium ${u.active === 1 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {u.active === 1 ? 'Active' : 'Inactive'}
                    </span>
                    {u.must_change_password === 1 && (
                      <span className="block text-[11px] text-amber-700">Temp password</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Hash-Chained Audit Ledger</h2>
              <button
                type="button"
                onClick={() => onNavigate('ledger')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Verify Integrity
              </button>
            </div>
            <div className="flex items-center gap-2 text-sm">
              {kpis.ledger_valid ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="text-slate-800">SHA-256 chain intact ({kpis.audit_events_count} events)</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                  <span className="text-red-700 font-medium">Ledger integrity alert</span>
                </>
              )}
            </div>
            <div className="border-t border-slate-100 pt-3 space-y-2">
              {events.slice(0, 6).map((ev) => (
                <div key={ev.id} className="flex items-center justify-between text-xs gap-2">
                  <span className="font-mono text-slate-700 truncate">{ev.action}</span>
                  <span className="text-slate-500 font-mono tabular-nums shrink-0">
                    #{ev.seq} · {ev.actor_role}
                  </span>
                </div>
              ))}
            </div>
          </div>
          </div>
        </div>
      )}

      {currentUser.role === 'compliance_officer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Regulatory Delta Disposition Queue</h2>
                <p className="text-xs text-slate-500 mt-0.5">Detected regulatory amendments requiring Compliance Officer review</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('sources')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Open Diff Engine
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {changes.slice(0, 6).map((c) => (
                <div key={c.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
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
                    className={`text-xs font-medium shrink-0 ${
                      c.disposition === 'approved'
                        ? 'text-emerald-700'
                        : c.disposition === 'pending'
                          ? 'text-amber-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {c.disposition}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Pending Approvals &amp; Sign-Offs</h2>
              <button
                type="button"
                onClick={() => onNavigate('ai')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                AI Review Queue
              </button>
            </div>
            <div className="space-y-3 text-xs">
              {exceptions.filter((e) => e.status === 'pending').slice(0, 3).map((ex) => (
                <div key={ex.id} className="p-3 bg-amber-50/60 border border-amber-200 rounded-md">
                  <p className="font-medium text-slate-900">Policy Exception: {ex.policy_title || ex.policy_id}</p>
                  <p className="text-slate-600 mt-0.5 truncate">Requested by {ex.requester} · expires {ex.expires_at}</p>
                </div>
              ))}
              {syntheses.filter((s) => s.approval_status === 'pending_review').slice(0, 3).map((syn) => (
                <div key={syn.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                  <p className="font-medium text-slate-900">AI Synthesis: {syn.query}</p>
                  <p className="text-slate-600 mt-0.5">{syn.candidate_obligations.length} candidate obligations awaiting sign-off</p>
                </div>
              ))}
              {exceptions.filter((e) => e.status === 'pending').length === 0 &&
                syntheses.filter((s) => s.approval_status === 'pending_review').length === 0 && (
                  <p className="text-slate-500 py-3">All policy exceptions and AI syntheses are reviewed.</p>
                )}
            </div>
          </div>
        </div>
      )}

      {currentUser.role === 'lead_auditor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Independent Finding Verification Queue</h2>
                <p className="text-xs text-slate-500 mt-0.5">Separation-of-Duties gate: only Auditors can verify and close remediated findings</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('audits')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Open Audits
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {findings.slice(0, 6).map((f) => (
                <div key={f.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{f.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {f.audit_title} · Owner: {f.action_owner} · Due {f.due_date}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`text-xs font-medium ${
                        f.status === 'closed'
                          ? 'text-emerald-700'
                          : f.status === 'pending_verification'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {f.status.replace(/_/g, ' ')}
                    </span>
                    <span className="block text-[11px] uppercase text-slate-500">{f.severity}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Audit Engagements &amp; Evidence</h2>
              <button
                type="button"
                onClick={() => onNavigate('evidence')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Evidence Vault
              </button>
            </div>
            {audits.slice(0, 4).map((a) => (
              <div key={a.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 truncate">{a.title}</p>
                  <span className="font-mono text-[11px] text-[#0F766E] shrink-0">{a.framework}</span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  {a.open_finding_count ?? 0} open findings · status: {a.status.replace(/_/g, ' ')}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {currentUser.role === 'risk_manager' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Top Residual Risk Exposures (5×5)</h2>
                <p className="text-xs text-slate-500 mt-0.5">Active risks ranked by residual likelihood × impact score</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('risks')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Open 5×5 Matrix
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {risks.slice(0, 6).map((r) => (
                <div key={r.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{r.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {r.asset_process} · Owner: {r.action_owner} · {r.treatment_choice}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {r.inherent_score} → {r.residual_score}/25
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
                      {r.residual_band} ({r.status})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Key Risk Indicator (KRI) Watchlist</h2>
              <button
                type="button"
                onClick={() => onNavigate('ccm')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Open KRI Telemetry
              </button>
            </div>
            {kris.slice(0, 5).map((k) => (
              <div key={k.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 truncate">{k.name}</p>
                  <p className="text-[11px] text-slate-500">Target {k.target_threshold}{k.unit} · Control {k.linked_control_code || 'N/A'}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {k.current_value}{k.unit}
                  </span>
                  <span
                    className={`block text-[11px] font-medium capitalize ${
                      k.status === 'breached'
                        ? 'text-red-700'
                        : k.status === 'warning'
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {k.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {currentUser.role === 'tprm_analyst' && (
        <div className="bg-white border border-slate-200 rounded-lg">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">ICT Third-Party Vendor Due Diligence Queue</h2>
              <p className="text-xs text-slate-500 mt-0.5">Ranked by residual vendor risk score, SOC 2 / ISO assurance, and DORA exit readiness</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('vendors')}
              className="text-xs font-medium text-[#0F766E] hover:underline"
            >
              Assess Vendors
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {vendors.map((v) => (
              <div key={v.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-slate-900">{v.name}</p>
                    <span className="text-xs font-mono text-slate-600">{v.criticality_tier}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {v.service_category} · Owner: {v.owner} · Renewal {v.contract_renewal_date}
                  </p>
                </div>
                <div className="flex items-center gap-6 text-right text-xs">
                  <div>
                    <span className="block text-slate-500">Exit Readiness</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">{v.exit_readiness_score}%</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Risk Score</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">{v.residual_risk_score}/25</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Assurance</span>
                    <span
                      className={`font-medium ${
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
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {currentUser.role === 'security_engineer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Continuous Control Telemetry &amp; KRIs</h2>
                <p className="text-xs text-slate-500 mt-0.5">Live control indicators against target and critical breach thresholds</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('ccm')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Log Control Test
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {kris.map((k) => (
                <div key={k.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{k.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {k.category} · Control {k.linked_control_code || 'General'} · Target {k.target_threshold}{k.unit}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {k.current_value}{k.unit}
                    </span>
                    <span
                      className={`block text-xs font-medium capitalize ${
                        k.status === 'breached'
                          ? 'text-red-700'
                          : k.status === 'warning'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {k.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Active Incident SLA Clocks</h2>
              <button
                type="button"
                onClick={() => onNavigate('ccm')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Manage Incidents
              </button>
            </div>
            {incidents.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No security incidents recorded.</p>
            ) : (
              incidents.slice(0, 5).map((inc) => (
                <div key={inc.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900 truncate">{inc.title}</p>
                    <span className="font-mono text-[11px] uppercase text-amber-700 shrink-0">{inc.severity}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Status: {inc.containment_status} · SLA {inc.regulatory_sla_hours}h ·{' '}
                    {inc.notification_submitted ? 'Regulator notified' : 'Notification pending'}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {currentUser.role === 'privacy_counsel' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">GDPR Art. 30 RoPA &amp; DPIA Pipeline</h2>
                <p className="text-xs text-slate-500 mt-0.5">Lawful basis inventory, cross-border transfers, and DPIA review status</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('resilience')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Open RoPA Registry
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {privacyRecords.map((rec) => (
                <div key={rec.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{rec.processing_activity}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {rec.lawful_basis} · Transfer: {rec.cross_border_transfer} · Retention: {rec.retention_period}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      rec.dpia_status === 'approved'
                        ? 'text-emerald-700'
                        : rec.dpia_status === 'required'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    DPIA {rec.dpia_status.replace(/_/g, ' ')}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Policy Exceptions &amp; Obligations</h2>
              <button
                type="button"
                onClick={() => onNavigate('policies')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Review Policies
              </button>
            </div>
            {exceptions.slice(0, 4).map((ex) => (
              <div key={ex.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 truncate">{ex.policy_title || ex.policy_id}</p>
                  <span className="text-[11px] font-medium capitalize text-amber-700">{ex.status}</span>
                </div>
                <p className="text-xs text-slate-600 mt-1 truncate">{ex.business_justification}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {currentUser.role === 'bcm_lead' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Business Continuity (BIA) &amp; DR Drill Readiness</h2>
                <p className="text-xs text-slate-500 mt-0.5">Mission-critical recovery time/point objectives and failover validation status</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('resilience')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Manage BCM Plans
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {bcmPlans.map((plan) => (
                <div key={plan.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{plan.business_process}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {plan.failover_strategy} · Next drill {plan.next_drill_date}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      RTO {plan.rto_hours}h · RPO {plan.rpo_hours}h
                    </span>
                    <span
                      className={`block text-xs font-medium capitalize ${
                        plan.drill_outcome === 'passed'
                          ? 'text-emerald-700'
                          : plan.drill_outcome === 'overdue'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      Drill {plan.drill_outcome}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Operational Incident Feed</h2>
              <button
                type="button"
                onClick={() => onNavigate('ccm')}
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                Incident Console
              </button>
            </div>
            {incidents.slice(0, 5).map((inc) => (
              <div key={inc.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 truncate">{inc.title}</p>
                  <span className="font-mono text-[11px] uppercase text-amber-700 shrink-0">{inc.severity}</span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  {inc.containment_status} · Lead: {inc.lead_responder}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subtle footer link to shared Executive Overview */}
      <div className="flex items-center justify-between px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
          <span>Viewing job-function workspace for <strong>{currentUser.profession}</strong> ({currentUser.work_id}).</span>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('overview')}
          className="font-medium text-[#0F766E] hover:underline whitespace-nowrap"
        >
          View Cross-Enterprise Executive Overview →
        </button>
      </div>

      {/* In-Dashboard Remediation Task / Finding Modal */}
      {showRemediationModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remediation-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
              <div>
                <h2 id="remediation-modal-title" className="text-base font-semibold text-slate-900">
                  {currentUser.role === 'lead_auditor'
                    ? 'Issue Audit Finding & Corrective Action'
                    : 'Create Remediation Task'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Role context: {currentUser.profession} ({currentUser.work_id})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRemediationModal(false)}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRemediation} className="p-6 space-y-4">
              {modalError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                  {modalError}
                </div>
              )}

              {currentUser.role === 'lead_auditor' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Audit Engagement
                    </label>
                    <select
                      required
                      value={selectedAuditId}
                      onChange={(e) => setSelectedAuditId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
                    >
                      {audits.length === 0 ? (
                        <option value="">No audit plans available</option>
                      ) : (
                        audits.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.title} ({a.framework})
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Finding Title
                      </label>
                      <input
                        type="text"
                        required
                        minLength={3}
                        value={findingTitle}
                        onChange={(e) => setFindingTitle(e.target.value)}
                        placeholder="e.g. Privileged PAM session timeout gap"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
                      <select
                        value={findingSeverity}
                        onChange={(e) =>
                          setFindingSeverity(e.target.value as 'low' | 'medium' | 'high' | 'critical')
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      >
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Audit Observation
                    </label>
                    <textarea
                      required
                      rows={2}
                      value={findingObservation}
                      onChange={(e) => setFindingObservation(e.target.value)}
                      placeholder="Describe control deficiency observed during testing..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Required Corrective Action
                    </label>
                    <input
                      type="text"
                      value={findingCorrectiveAction}
                      onChange={(e) => setFindingCorrectiveAction(e.target.value)}
                      placeholder="e.g. Enforce 15-minute idle session termination"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Remediation Owner
                      </label>
                      <input
                        type="text"
                        required
                        value={findingOwner}
                        onChange={(e) => setFindingOwner(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Target Due Date
                      </label>
                      <input
                        type="date"
                        required
                        value={findingDueDate}
                        onChange={(e) => setFindingDueDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Linked Risk Exposure (5×5 Register)
                    </label>
                    <select
                      required
                      value={selectedRiskId}
                      onChange={(e) => setSelectedRiskId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-700"
                    >
                      {risks.length === 0 ? (
                        <option value="">No risks available</option>
                      ) : (
                        risks.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title} ({r.residual_band} · {r.residual_score}/25)
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Remediation Task Title
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      placeholder="e.g. Deploy automated WORM integrity verification check"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Action Plan &amp; Evidence Expected
                    </label>
                    <textarea
                      rows={2}
                      value={taskDescription}
                      onChange={(e) => setTaskDescription(e.target.value)}
                      placeholder="Specify implementation steps and closing evidence required..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Assignee
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={taskAssignee}
                        onChange={(e) => setTaskAssignee(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Due Date
                      </label>
                      <input
                        type="date"
                        required
                        value={taskDueDate}
                        onChange={(e) => setTaskDueDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Initial Status
                      </label>
                      <select
                        value={taskStatus}
                        onChange={(e) => {
                          const next = e.target.value as 'todo' | 'in_progress' | 'blocked';
                          setTaskStatus(next);
                          if (next === 'in_progress' && taskProgressPct === 0) {
                            setTaskProgressPct(25);
                          } else if (next === 'todo') {
                            setTaskProgressPct(0);
                          }
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      >
                        <option value="todo">To Do (Pending)</option>
                        <option value="in_progress">In Progress</option>
                        <option value="blocked">Blocked</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Progress ({taskProgressPct}%)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={95}
                        step={5}
                        value={taskProgressPct}
                        onChange={(e) => setTaskProgressPct(Number(e.target.value))}
                        className="w-full mt-2 accent-[#0F766E]"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowRemediationModal(false)}
                  className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTask}
                  className="px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md disabled:opacity-50"
                >
                  {submittingTask
                    ? 'Saving...'
                    : currentUser.role === 'lead_auditor'
                      ? 'Issue Finding & Refresh View'
                      : 'Create Remediation Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

function buildRoleKpiCards(
  role: UserRole,
  kpis: OverviewKpis,
  data: {
    users: AuthUser[];
    changes: ChangeRecord[];
    obligations: Obligation[];
    syntheses: AiSynthesis[];
    audits: AuditPlan[];
    findings: AuditFinding[];
    evidence: EvidenceItem[];
    risks: RiskItem[];
    vendors: VendorRecord[];
    policies: PolicyRecord[];
    exceptions: PolicyException[];
    kris: KriMetric[];
    controlTests: ControlTestRun[];
    incidents: SecurityIncident[];
    bcmPlans: BcmPlan[];
    privacyRecords: PrivacyRecord[];
  }
): RoleKpiCard[] {
  switch (role) {
    case 'admin': {
      const activeUsers = data.users.filter((u) => u.active === 1).length;
      const pendingRotation = data.users.filter((u) => u.must_change_password === 1).length;
      const staffedRoles = new Set(data.users.filter((u) => u.role !== 'admin' && u.active === 1).map((u) => u.role)).size;
      return [
        {
          label: 'Active Workspace Accounts',
          value: `${activeUsers}/${data.users.length}`,
          detail: 'Sole Admin + provisioned practitioner Work IDs',
          target: 'ledger',
          tone: 'good',
        },
        {
          label: 'Pending Password Rotations',
          value: String(pendingRotation),
          detail:
            (kpis.pending_admin_claims ?? 0) > 0
              ? `${kpis.pending_admin_claims} Admin claim(s) awaiting your approval`
              : 'Accounts still on Admin-issued temporary passwords',
          target: 'ledger',
          tone: pendingRotation > 0 || (kpis.pending_admin_claims ?? 0) > 0 ? 'warn' : 'good',
        },
        {
          label: 'Practitioner Roles Staffed',
          value: `${staffedRoles}/7`,
          detail: 'Distinct GRC professions covered by active accounts',
          target: 'ledger',
        },
        {
          label: 'Audit Ledger Events',
          value: String(kpis.audit_events_count),
          detail: kpis.ledger_valid ? 'SHA-256 hash chain verified intact' : 'Hash chain integrity alert',
          target: 'ledger',
          tone: kpis.ledger_valid ? 'good' : 'warn',
        },
      ];
    }

    case 'compliance_officer': {
      const pendingChanges = data.changes.filter((c) => c.disposition === 'pending').length;
      const pendingExceptions = data.exceptions.filter((e) => e.status === 'pending').length;
      const pendingAi = data.syntheses.filter((s) => s.approval_status === 'pending_review').length;
      return [
        {
          label: 'Pending Regulatory Diffs',
          value: String(pendingChanges),
          detail: `Across ${kpis.sources_count} sources (${kpis.versions_count} versions)`,
          target: 'sources',
          tone: pendingChanges > 0 ? 'warn' : 'good',
        },
        {
          label: 'Obligations Approved',
          value: `${kpis.obligations_approved}/${kpis.obligations_total}`,
          detail: 'Active or compliant statutory requirements',
          target: 'obligations',
        },
        {
          label: 'Framework Control Coverage',
          value: `${kpis.mapped_controls}/${kpis.controls_total}`,
          detail: 'ISO 27001, SOC 2 & NIST 800-53 controls mapped',
          target: 'obligations',
        },
        {
          label: 'Pending Exceptions & AI Sign-Offs',
          value: String(pendingExceptions + pendingAi),
          detail: `${pendingExceptions} policy exceptions · ${pendingAi} AI reviews`,
          target: pendingAi > 0 ? 'ai' : 'policies',
          tone: pendingExceptions + pendingAi > 0 ? 'warn' : 'good',
        },
      ];
    }

    case 'lead_auditor': {
      const activeAudits = data.audits.filter((a) => a.status !== 'completed').length;
      const pendingVerify = data.findings.filter((f) => f.status === 'pending_verification').length;
      const openFindings = data.findings.filter((f) => f.status !== 'closed').length;
      return [
        {
          label: 'Active Audit Engagements',
          value: `${activeAudits}/${data.audits.length}`,
          detail: 'Planned or in-progress assurance reviews',
          target: 'audits',
        },
        {
          label: 'Awaiting Auditor Verification',
          value: String(pendingVerify),
          detail: 'Remediated findings pending independent closure',
          target: 'audits',
          tone: pendingVerify > 0 ? 'warn' : 'good',
        },
        {
          label: 'Total Open Findings',
          value: String(openFindings),
          detail: `${kpis.closed_findings} findings independently closed`,
          target: 'audits',
          tone: openFindings > 0 ? 'warn' : 'good',
        },
        {
          label: 'SHA-256 Verified Evidence',
          value: `${kpis.evidence_verified}/${kpis.evidence_total}`,
          detail: 'Cryptographically verified audit artifacts',
          target: 'evidence',
          tone: kpis.evidence_verified === kpis.evidence_total ? 'good' : 'warn',
        },
      ];
    }

    case 'risk_manager': {
      const allTasks = data.risks.flatMap((r) => r.mitigation_tasks ?? []);
      const avgTaskPct =
        allTasks.length > 0
          ? Math.round(allTasks.reduce((sum, t) => sum + t.progress_pct, 0) / allTasks.length)
          : 0;
      const alertingKris = data.kris.filter((k) => k.status !== 'healthy').length;
      return [
        {
          label: 'Residual High & Critical Risks',
          value: String(kpis.high_critical_residual_risks),
          detail: `Out of ${kpis.total_risks} scored 5×5 register items`,
          target: 'risks',
          tone: kpis.high_critical_residual_risks > 0 ? 'warn' : 'good',
        },
        {
          label: 'Avg. High-Risk Dwell Age',
          value: `${kpis.avg_high_risk_dwell_days.toFixed(1)}d`,
          detail: `${kpis.high_risk_open_treating_count} open/treating (max ${kpis.max_high_risk_dwell_days.toFixed(1)}d)`,
          target: 'risks',
        },
        {
          label: 'Mitigation Task Completion',
          value: `${avgTaskPct}%`,
          detail: `Across ${allTasks.length} tracked treatment tasks`,
          target: 'risks',
          tone: avgTaskPct >= 60 ? 'good' : 'default',
        },
        {
          label: 'Alerting KRI Thresholds',
          value: String(alertingKris),
          detail: `${data.kris.filter((k) => k.status === 'breached').length} breached · ${data.kris.filter((k) => k.status === 'warning').length} warning`,
          target: 'ccm',
          tone: alertingKris > 0 ? 'warn' : 'good',
        },
      ];
    }

    case 'tprm_analyst': {
      const total = data.vendors.length;
      const criticalCount = data.vendors.filter((v) => v.criticality_tier === 'Critical').length;
      const gapCount = data.vendors.filter((v) => v.soc2_iso_status !== 'certified').length;
      const avgExit =
        total > 0 ? Math.round(data.vendors.reduce((s, v) => s + v.exit_readiness_score, 0) / total) : 0;
      const avgRisk =
        total > 0 ? (data.vendors.reduce((s, v) => s + v.residual_risk_score, 0) / total).toFixed(1) : '0.0';
      return [
        {
          label: 'Critical ICT Vendors',
          value: `${criticalCount}/${total}`,
          detail: 'DORA Art. 28 critical third-party dependencies',
          target: 'vendors',
        },
        {
          label: 'Avg. Exit Readiness Score',
          value: `${avgExit}%`,
          detail: 'Portability & continuity readiness across vendors',
          target: 'vendors',
          tone: avgExit >= 70 ? 'good' : 'warn',
        },
        {
          label: 'Certification Gaps / Pending',
          value: String(gapCount),
          detail: 'Vendors lacking current SOC 2 / ISO certification',
          target: 'vendors',
          tone: gapCount > 0 ? 'warn' : 'good',
        },
        {
          label: 'Mean Vendor Risk Score',
          value: `${avgRisk}/25`,
          detail: 'Average residual supplier risk rating',
          target: 'vendors',
        },
      ];
    }

    case 'security_engineer': {
      const breached = data.kris.filter((k) => k.status === 'breached').length;
      const warning = data.kris.filter((k) => k.status === 'warning').length;
      const effectiveTests = data.controlTests.filter((t) => t.effectiveness === 'effective').length;
      const activeInc = data.incidents.filter((i) => i.containment_status !== 'closed').length;
      const pendingNotify = data.incidents.filter((i) => i.containment_status !== 'closed' && !i.notification_submitted).length;
      return [
        {
          label: 'Breached & Warning KRIs',
          value: String(breached + warning),
          detail: `${breached} critical breach · ${warning} warning threshold`,
          target: 'ccm',
          tone: breached + warning > 0 ? 'warn' : 'good',
        },
        {
          label: 'Effective Control Runs',
          value: `${effectiveTests}/${data.controlTests.length}`,
          detail: 'Automated & sampling CCM control tests passing',
          target: 'ccm',
          tone: data.controlTests.length > 0 && effectiveTests === data.controlTests.length ? 'good' : 'default',
        },
        {
          label: 'Active Security Incidents',
          value: String(activeInc),
          detail: `${pendingNotify} awaiting regulatory SLA notification`,
          target: 'ccm',
          tone: activeInc > 0 ? 'warn' : 'good',
        },
        {
          label: 'Verified Vault Evidence',
          value: `${kpis.evidence_verified}/${kpis.evidence_total}`,
          detail: 'Cryptographic SHA-256 artifact integrity',
          target: 'evidence',
        },
      ];
    }

    case 'privacy_counsel': {
      const dpiaPending = data.privacyRecords.filter((p) => p.dpia_status !== 'approved').length;
      const crossBorder = data.privacyRecords.filter(
        (p) => p.cross_border_transfer && !p.cross_border_transfer.toLowerCase().startsWith('none')
      ).length;
      const pendingExceptions = data.exceptions.filter((e) => e.status === 'pending').length;
      return [
        {
          label: 'GDPR Art. 30 RoPA Records',
          value: String(data.privacyRecords.length),
          detail: 'Documented data processing activities',
          target: 'resilience',
        },
        {
          label: 'DPIAs Required / In Progress',
          value: String(dpiaPending),
          detail: 'Impact assessments awaiting DPO approval',
          target: 'resilience',
          tone: dpiaPending > 0 ? 'warn' : 'good',
        },
        {
          label: 'Cross-Border Transfers',
          value: String(crossBorder),
          detail: 'Activities subject to SCCs / adequacy checks',
          target: 'resilience',
        },
        {
          label: 'Pending Policy Exceptions',
          value: String(pendingExceptions),
          detail: `${data.policies.length} active governance policies`,
          target: 'policies',
          tone: pendingExceptions > 0 ? 'warn' : 'good',
        },
      ];
    }

    case 'bcm_lead': {
      const tier1 = data.bcmPlans.filter((b) => b.criticality === 'tier_1_mission_critical').length;
      const drillAlerts = data.bcmPlans.filter((b) => b.drill_outcome !== 'passed').length;
      const minRto =
        data.bcmPlans.length > 0 ? Math.min(...data.bcmPlans.map((b) => b.rto_hours)) : 0;
      const minRpo =
        data.bcmPlans.length > 0 ? Math.min(...data.bcmPlans.map((b) => b.rpo_hours)) : 0;
      const activeInc = data.incidents.filter((i) => i.containment_status !== 'closed').length;
      return [
        {
          label: 'Tier-1 Mission Critical BIAs',
          value: `${tier1}/${data.bcmPlans.length}`,
          detail: 'Critical continuity plans under active governance',
          target: 'resilience',
        },
        {
          label: 'Drills Overdue or Partial',
          value: String(drillAlerts),
          detail: 'Failover tests requiring remediation or scheduling',
          target: 'resilience',
          tone: drillAlerts > 0 ? 'warn' : 'good',
        },
        {
          label: 'Tightest Tier-1 RTO / RPO',
          value: `${minRto}h / ${minRpo}h`,
          detail: 'Minimum recovery time & data loss targets',
          target: 'resilience',
        },
        {
          label: 'Active Operational Incidents',
          value: String(activeInc),
          detail: 'Open incidents monitored for continuity escalation',
          target: 'ccm',
          tone: activeInc > 0 ? 'warn' : 'good',
        },
      ];
    }
  }
}

interface RoleD3ChartBundle {
  bar: {
    title: string;
    subtitle: string;
    data: D3BarDatum[];
    primaryLegend?: string;
    primaryColor?: string;
    secondaryLegend?: string;
    secondaryColor?: string;
    unit?: string;
    maxValue?: number;
    actionLabel: string;
    target: NavSection;
  };
  donut: {
    title: string;
    subtitle: string;
    data: D3DonutDatum[];
    centerValue: string;
    centerLabel: string;
    actionLabel: string;
    target: NavSection;
  };
}

function buildRoleD3Charts(
  role: UserRole,
  data: {
    users: AuthUser[];
    events: AuditEventRecord[];
    changes: ChangeRecord[];
    obligations: Obligation[];
    syntheses: AiSynthesis[];
    audits: AuditPlan[];
    findings: AuditFinding[];
    evidence: EvidenceItem[];
    risks: RiskItem[];
    vendors: VendorRecord[];
    policies: PolicyRecord[];
    exceptions: PolicyException[];
    kris: KriMetric[];
    controlTests: ControlTestRun[];
    incidents: SecurityIncident[];
    bcmPlans: BcmPlan[];
    privacyRecords: PrivacyRecord[];
  }
): RoleD3ChartBundle {
  switch (role) {
    case 'admin': {
      const roleLabels: Array<{ role: UserRole; short: string }> = [
        { role: 'compliance_officer', short: 'Compliance' },
        { role: 'lead_auditor', short: 'Auditor' },
        { role: 'risk_manager', short: 'Risk Mgr' },
        { role: 'tprm_analyst', short: 'TPRM' },
        { role: 'security_engineer', short: 'Security' },
        { role: 'privacy_counsel', short: 'Privacy' },
        { role: 'bcm_lead', short: 'BCM' },
      ];
      const barData: D3BarDatum[] = roleLabels.map((item) => {
        const matched = data.users.filter((u) => u.role === item.role);
        const activeCount = matched.filter((u) => u.active === 1).length;
        const pendingRotate = matched.filter((u) => u.must_change_password === 1).length;
        return {
          label: item.short,
          value: activeCount,
          secondaryValue: pendingRotate,
          hint: `${activeCount} active · ${pendingRotate} pending password rotation`,
        };
      });

      const domainCounts = new Map<string, number>();
      data.events.forEach((ev) => {
        const domain = ev.action.split('.')[0] || 'system';
        domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
      });
      const palette = ['#0F766E', '#0284C7', '#D97706', '#6366F1', '#475569'];
      const donutData: D3DonutDatum[] = Array.from(domainCounts.entries())
        .slice(0, 5)
        .map(([domain, count], idx) => ({
          label: domain,
          value: count,
          color: palette[idx % palette.length],
        }));

      return {
        bar: {
          title: 'IAM Role Staffing & Pending Credential Rotations',
          subtitle: 'D3 comparison of active practitioner accounts vs. temporary password remediations by role',
          data: barData,
          primaryLegend: 'Active Accounts',
          primaryColor: '#0F766E',
          secondaryLegend: 'Pending Rotation',
          secondaryColor: '#D97706',
          actionLabel: 'Open IAM Console',
          target: 'ledger',
        },
        donut: {
          title: 'Recent Audit Ledger Events by Domain',
          subtitle: 'Distribution of write-once events across governance modules',
          data: donutData,
          centerValue: String(data.events.length),
          centerLabel: 'Recent Events',
          actionLabel: 'Inspect Ledger',
          target: 'ledger',
        },
      };
    }

    case 'compliance_officer': {
      const pendingDiffs = data.changes.filter((c) => c.disposition === 'pending').length;
      const draftObl = data.obligations.filter((o) => o.status === 'draft' || o.status === 'in_review').length;
      const openRemediation = data.findings.filter(
        (f) => f.status === 'open' || f.status === 'in_remediation' || f.status === 'reopened'
      ).length;
      const pendingExc = data.exceptions.filter((e) => e.status === 'pending').length;
      const pendingAi = data.syntheses.filter((s) => s.approval_status === 'pending_review').length;

      const barData: D3BarDatum[] = [
        { label: 'Reg Diffs', value: pendingDiffs, color: '#D97706', hint: 'Regulatory deltas awaiting disposition' },
        { label: 'Obligations', value: draftObl, color: '#0284C7', hint: 'Draft or in-review statutory obligations' },
        { label: 'Remediation', value: openRemediation, color: '#DC2626', hint: 'Audit findings awaiting remediation action' },
        { label: 'Exceptions', value: pendingExc, color: '#F59E0B', hint: 'Policy exceptions pending approval' },
        { label: 'AI Reviews', value: pendingAi, color: '#0F766E', hint: 'AI synthesis drafts requiring human sign-off' },
      ];

      const donutData: D3DonutDatum[] = [
        { label: 'Approved', value: data.changes.filter((c) => c.disposition === 'approved').length, color: '#0F766E' },
        { label: 'Pending', value: pendingDiffs, color: '#D97706' },
        { label: 'Deferred', value: data.changes.filter((c) => c.disposition === 'deferred').length, color: '#0284C7' },
        { label: 'Rejected', value: data.changes.filter((c) => c.disposition === 'rejected').length, color: '#DC2626' },
      ];

      return {
        bar: {
          title: 'Pending Remediation & Compliance Review Queue',
          subtitle: 'D3 workload breakdown filtered specifically for Compliance Officer action items',
          data: barData,
          primaryLegend: 'Pending Items',
          primaryColor: '#0F766E',
          actionLabel: 'Review Diffs',
          target: 'sources',
        },
        donut: {
          title: 'Regulatory Delta Disposition Status',
          subtitle: 'Coverage across all parsed regulatory amendments',
          data: donutData,
          centerValue: String(data.changes.length),
          centerLabel: 'Total Deltas',
          actionLabel: 'Open Obligations',
          target: 'obligations',
        },
      };
    }

    case 'lead_auditor': {
      const counts = {
        open: data.findings.filter((f) => f.status === 'open').length,
        in_remediation: data.findings.filter((f) => f.status === 'in_remediation').length,
        pending_verification: data.findings.filter((f) => f.status === 'pending_verification').length,
        reopened: data.findings.filter((f) => f.status === 'reopened').length,
        closed: data.findings.filter((f) => f.status === 'closed').length,
      };

      const barData: D3BarDatum[] = [
        { label: 'Open', value: counts.open, color: '#DC2626', hint: 'Newly issued findings awaiting remediation start' },
        { label: 'Remediating', value: counts.in_remediation, color: '#D97706', hint: 'Control owners actively implementing fixes' },
        { label: 'Verify Gate', value: counts.pending_verification, color: '#0284C7', hint: 'Ready for independent Auditor closure check' },
        { label: 'Reopened', value: counts.reopened, color: '#991B1B', hint: 'Failed verification and returned to owner' },
        { label: 'Closed', value: counts.closed, color: '#0F766E', hint: 'Independently verified and closed' },
      ];

      const openOnly = data.findings.filter((f) => f.status !== 'closed');
      const donutData: D3DonutDatum[] = [
        { label: 'Critical', value: openOnly.filter((f) => f.severity === 'critical').length, color: '#991B1B' },
        { label: 'High', value: openOnly.filter((f) => f.severity === 'high').length, color: '#DC2626' },
        { label: 'Medium', value: openOnly.filter((f) => f.severity === 'medium').length, color: '#D97706' },
        { label: 'Low', value: openOnly.filter((f) => f.severity === 'low').length, color: '#0284C7' },
      ];

      return {
        bar: {
          title: 'Audit Findings & Pending Remediation Lifecycle',
          subtitle: 'D3 assurance pipeline filtered for Lead Auditor verification gates',
          data: barData,
          primaryLegend: 'Finding Count',
          primaryColor: '#0284C7',
          actionLabel: 'Verify Findings',
          target: 'audits',
        },
        donut: {
          title: 'Open Findings by Severity',
          subtitle: 'Severity distribution excluding independently closed items',
          data: donutData,
          centerValue: String(openOnly.length),
          centerLabel: 'Open Findings',
          actionLabel: 'Inspect Audits',
          target: 'audits',
        },
      };
    }

    case 'risk_manager': {
      const allTasks = data.risks.flatMap((r) => r.mitigation_tasks ?? []);
      const todoCount = allTasks.filter((t) => t.status === 'todo').length;
      const inProgCount = allTasks.filter((t) => t.status === 'in_progress').length;
      const blockedCount = allTasks.filter((t) => t.status === 'blocked').length;
      const completedCount = allTasks.filter((t) => t.status === 'completed').length;

      const barData: D3BarDatum[] = [
        { label: 'To Do', value: todoCount, color: '#64748B', hint: 'Pending remediation tasks not yet started' },
        { label: 'In Progress', value: inProgCount, color: '#0284C7', hint: 'Active mitigation tasks underway' },
        { label: 'Blocked', value: blockedCount, color: '#DC2626', hint: 'Remediation tasks escalated or blocked' },
        { label: 'Completed', value: completedCount, color: '#0F766E', hint: 'Verified mitigation tasks completed' },
      ];

      const pendingTaskCount = todoCount + inProgCount + blockedCount;
      const donutData: D3DonutDatum[] = [
        { label: 'Critical (17–25)', value: data.risks.filter((r) => r.residual_band === 'Critical').length, color: '#DC2626' },
        { label: 'High (10–16)', value: data.risks.filter((r) => r.residual_band === 'High').length, color: '#D97706' },
        { label: 'Moderate (5–9)', value: data.risks.filter((r) => r.residual_band === 'Moderate').length, color: '#0284C7' },
        { label: 'Low (1–4)', value: data.risks.filter((r) => r.residual_band === 'Low').length, color: '#0F766E' },
      ];

      return {
        bar: {
          title: 'Pending Risk Remediation Tasks by Status',
          subtitle: `D3 live breakdown of ${pendingTaskCount} pending and ${completedCount} completed mitigation tasks across the 5×5 register`,
          data: barData,
          primaryLegend: 'Mitigation Tasks',
          primaryColor: '#0F766E',
          actionLabel: 'Manage Tasks',
          target: 'risks',
        },
        donut: {
          title: 'Residual Risk Band Distribution (5×5)',
          subtitle: 'Current risk posture after control mitigation factor',
          data: donutData,
          centerValue: String(data.risks.length),
          centerLabel: 'Scored Risks',
          actionLabel: '5×5 Matrix',
          target: 'risks',
        },
      };
    }

    case 'tprm_analyst': {
      const barData: D3BarDatum[] = data.vendors.slice(0, 6).map((v) => ({
        label: v.name.split(' ').slice(0, 2).join(' '),
        value: v.residual_risk_score,
        secondaryValue: Math.round((100 - v.exit_readiness_score) / 4),
        hint: `${v.criticality_tier} · Exit Readiness ${v.exit_readiness_score}% (${v.soc2_iso_status.replace(/_/g, ' ')})`,
      }));

      const donutData: D3DonutDatum[] = [
        { label: 'Certified', value: data.vendors.filter((v) => v.soc2_iso_status === 'certified').length, color: '#0F766E' },
        { label: 'Pending Review', value: data.vendors.filter((v) => v.soc2_iso_status === 'pending_review').length, color: '#D97706' },
        { label: 'Gap Identified', value: data.vendors.filter((v) => v.soc2_iso_status === 'gap_identified').length, color: '#DC2626' },
      ];

      return {
        bar: {
          title: 'Vendor Residual Risk vs. Exit Readiness Remediation Gap',
          subtitle: 'D3 comparison of supplier risk (/25) and scaled exit-plan gap (0–25) per ICT vendor',
          data: barData,
          primaryLegend: 'Residual Risk (/25)',
          primaryColor: '#DC2626',
          secondaryLegend: 'Exit Gap (scaled /25)',
          secondaryColor: '#D97706',
          maxValue: 25,
          actionLabel: 'Open TPRM Register',
          target: 'vendors',
        },
        donut: {
          title: 'Third-Party SOC 2 / ISO Assurance',
          subtitle: 'Current certification status across ICT suppliers',
          data: donutData,
          centerValue: String(data.vendors.length),
          centerLabel: 'ICT Vendors',
          actionLabel: 'Assess Vendors',
          target: 'vendors',
        },
      };
    }

    case 'security_engineer': {
      const breached = data.kris.filter((k) => k.status === 'breached').length;
      const warning = data.kris.filter((k) => k.status === 'warning').length;
      const failedTests = data.controlTests.filter((t) => t.effectiveness !== 'effective').length;
      const openInc = data.incidents.filter((i) => i.containment_status !== 'closed').length;
      const pendingNotify = data.incidents.filter(
        (i) => i.containment_status !== 'closed' && !i.notification_submitted
      ).length;

      const barData: D3BarDatum[] = [
        { label: 'KRI Breached', value: breached, color: '#DC2626', hint: 'Metrics violating critical threshold' },
        { label: 'KRI Warning', value: warning, color: '#D97706', hint: 'Metrics drifting from target SLA' },
        { label: 'Control Gaps', value: failedTests, color: '#B45309', hint: 'Partially effective or ineffective CCM test runs' },
        { label: 'Open Incidents', value: openInc, color: '#0284C7', hint: 'Active incidents under containment' },
        { label: 'SLA Notify Due', value: pendingNotify, color: '#991B1B', hint: 'Active incidents awaiting regulatory notification' },
      ];

      const donutData: D3DonutDatum[] = [
        { label: 'Effective', value: data.controlTests.filter((t) => t.effectiveness === 'effective').length, color: '#0F766E' },
        { label: 'Partial', value: data.controlTests.filter((t) => t.effectiveness === 'partially_effective').length, color: '#D97706' },
        { label: 'Ineffective', value: data.controlTests.filter((t) => t.effectiveness === 'ineffective').length, color: '#DC2626' },
      ];

      return {
        bar: {
          title: 'Security Control & Incident Remediation Backlog',
          subtitle: 'D3 live telemetry queue filtered for Security Controls Engineer remediation',
          data: barData,
          primaryLegend: 'Open Items',
          primaryColor: '#DC2626',
          actionLabel: 'Open CCM & SLAs',
          target: 'ccm',
        },
        donut: {
          title: 'CCM Control Test Effectiveness',
          subtitle: 'Automated telemetry & sampling verification runs',
          data: donutData,
          centerValue: String(data.controlTests.length),
          centerLabel: 'Test Runs',
          actionLabel: 'Log Control Test',
          target: 'ccm',
        },
      };
    }

    case 'privacy_counsel': {
      const dpiaRequired = data.privacyRecords.filter((p) => p.dpia_status === 'required').length;
      const dpiaInProg = data.privacyRecords.filter((p) => p.dpia_status === 'in_progress').length;
      const dpiaApproved = data.privacyRecords.filter((p) => p.dpia_status === 'approved').length;
      const transfers = data.privacyRecords.filter(
        (p) => p.cross_border_transfer && !p.cross_border_transfer.toLowerCase().startsWith('none')
      ).length;
      const pendingExc = data.exceptions.filter((e) => e.status === 'pending').length;

      const barData: D3BarDatum[] = [
        { label: 'DPIA Required', value: dpiaRequired, color: '#DC2626', hint: 'RoPA activities requiring immediate DPIA' },
        { label: 'DPIA Active', value: dpiaInProg, color: '#D97706', hint: 'DPIAs currently under DPO review' },
        { label: 'DPIA Approved', value: dpiaApproved, color: '#0F766E', hint: 'Completed and signed-off DPIAs' },
        { label: 'Cross-Border', value: transfers, color: '#0284C7', hint: 'Activities transferring data outside EEA' },
        { label: 'Policy Exc.', value: pendingExc, color: '#B45309', hint: 'Pending policy exception approvals' },
      ];

      const basisMap = new Map<string, number>();
      data.privacyRecords.forEach((rec) => {
        const key = rec.lawful_basis.split('(')[0].trim() || 'Other';
        basisMap.set(key, (basisMap.get(key) ?? 0) + 1);
      });
      const palette = ['#0F766E', '#0284C7', '#D97706', '#6366F1', '#475569'];
      const donutData: D3DonutDatum[] = Array.from(basisMap.entries()).map(([label, value], idx) => ({
        label,
        value,
        color: palette[idx % palette.length],
      }));

      return {
        bar: {
          title: 'DPIA & Privacy Governance Remediation Queue',
          subtitle: 'D3 breakdown of GDPR Art. 30 RoPA assessments, transfers, and exceptions',
          data: barData,
          primaryLegend: 'Records',
          primaryColor: '#0F766E',
          actionLabel: 'Open RoPA Registry',
          target: 'resilience',
        },
        donut: {
          title: 'GDPR Lawful Basis Coverage',
          subtitle: 'Distribution of documented processing activities by legal basis',
          data: donutData,
          centerValue: String(data.privacyRecords.length),
          centerLabel: 'RoPA Activities',
          actionLabel: 'Inspect RoPA',
          target: 'resilience',
        },
      };
    }

    case 'bcm_lead': {
      const barData: D3BarDatum[] = data.bcmPlans.slice(0, 6).map((plan) => ({
        label: plan.business_process.split(' ').slice(0, 2).join(' '),
        value: plan.rto_hours,
        color: plan.drill_outcome === 'overdue' ? '#DC2626' : plan.drill_outcome === 'partial' ? '#D97706' : '#0F766E',
        secondaryValue: plan.rpo_hours,
        secondaryColor: '#0284C7',
        hint: `Drill: ${plan.drill_outcome} · Next drill ${plan.next_drill_date}`,
      }));

      const donutData: D3DonutDatum[] = [
        { label: 'Passed', value: data.bcmPlans.filter((b) => b.drill_outcome === 'passed').length, color: '#0F766E' },
        { label: 'Partial', value: data.bcmPlans.filter((b) => b.drill_outcome === 'partial').length, color: '#D97706' },
        { label: 'Overdue', value: data.bcmPlans.filter((b) => b.drill_outcome === 'overdue').length, color: '#DC2626' },
      ];

      return {
        bar: {
          title: 'BIA Recovery Objectives (RTO vs. RPO Hours)',
          subtitle: 'D3 comparison of Recovery Time vs. Recovery Point targets (colored by drill remediation need)',
          data: barData,
          primaryLegend: 'RTO (hours)',
          primaryColor: '#0F766E',
          secondaryLegend: 'RPO (hours)',
          secondaryColor: '#0284C7',
          unit: 'h',
          actionLabel: 'Manage BCM Plans',
          target: 'resilience',
        },
        donut: {
          title: 'Failover DR Drill Readiness',
          subtitle: 'Operational continuity test outcomes across business processes',
          data: donutData,
          centerValue: String(data.bcmPlans.length),
          centerLabel: 'BIA Plans',
          actionLabel: 'Schedule Drills',
          target: 'resilience',
        },
      };
    }
  }
}
