export type UserRole =
  | 'admin'
  | 'compliance_officer'
  | 'lead_auditor'
  | 'risk_manager'
  | 'tprm_analyst'
  | 'security_engineer'
  | 'privacy_counsel'
  | 'bcm_lead';

export interface ProfessionOption {
  role: Exclude<UserRole, 'admin'>;
  profession: string;
  department: string;
  workIdPrefix: string;
  scopeSummary: string;
}

export const PROFESSION_OPTIONS: ProfessionOption[] = [
  {
    role: 'compliance_officer',
    profession: 'Compliance Officer',
    department: 'Regulatory Compliance',
    workIdPrefix: 'COMP',
    scopeSummary: 'Regulatory diffs, obligations, policy lifecycle, findings remediation',
  },
  {
    role: 'lead_auditor',
    profession: 'Lead / Internal Auditor',
    department: 'Internal Audit & Assurance',
    workIdPrefix: 'AUD',
    scopeSummary: 'Audit planning, findings issuance, independent closure verification',
  },
  {
    role: 'risk_manager',
    profession: 'Enterprise Risk Manager',
    department: 'Enterprise Risk Management',
    workIdPrefix: 'RISK',
    scopeSummary: '5×5 risk quantification, mitigation tasks, KRI monitoring, BCM',
  },
  {
    role: 'tprm_analyst',
    profession: 'Third-Party Risk (TPRM) Analyst',
    department: 'Vendor & Supply Chain Risk',
    workIdPrefix: 'TPRM',
    scopeSummary: 'Vendor onboarding, SOC 2 due diligence, exit readiness scoring',
  },
  {
    role: 'security_engineer',
    profession: 'Security Controls Engineer',
    department: 'Cybersecurity & CCM',
    workIdPrefix: 'SEC',
    scopeSummary: 'Continuous control testing, KRI telemetry, incident SLA response',
  },
  {
    role: 'privacy_counsel',
    profession: 'Privacy Counsel / DPO',
    department: 'Data Privacy & Legal',
    workIdPrefix: 'PRIV',
    scopeSummary: 'GDPR RoPA, DPIAs, policy exceptions, regulatory obligations',
  },
  {
    role: 'bcm_lead',
    profession: 'Business Continuity (BCM) Lead',
    department: 'Operational Resilience',
    workIdPrefix: 'BCM',
    scopeSummary: 'BIA, RTO/RPO resilience plans, DR failover drills, incidents',
  },
];

export type FrameworkName = 'ISO/IEC 27001:2022' | 'AICPA SOC 2' | 'NIST SP 800-53 Rev 5';

export type RiskBand = 'Low' | 'Moderate' | 'High' | 'Critical';

export interface AuthUser {
  id: string;
  tenant_id: string;
  work_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  profession: string;
  department: string;
  must_change_password: number;
  active: number;
  mfa_enabled: boolean;
  created_at: string;
}

export type AdminClaimStatus = 'pending_approval' | 'approved' | 'rejected';

export interface AdminClaimRequest {
  id: string;
  tenant_id: string;
  claim_code: string;
  applicant_name: string;
  applicant_email: string;
  department: string;
  justification: string;
  status: AdminClaimStatus;
  reviewer_id: string | null;
  reviewer_email: string | null;
  review_note: string;
  reviewed_at: string | null;
  created_at: string;
}

export interface RegulatorySource {
  id: string;
  tenant_id: string;
  title: string;
  publisher: string;
  jurisdiction: string;
  instrument_type: string;
  source_url: string;
  created_by: string;
  created_at: string;
  latest_version?: RegulatoryVersion | null;
  version_count?: number;
}

export interface RegulatoryVersion {
  id: string;
  source_id: string;
  tenant_id: string;
  version_label: string;
  effective_date: string;
  publication_date: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_hash: string;
  parser_version: string;
  parsing_status: string;
  parsing_notes: string;
  raw_text: string;
  uploaded_by: string;
  created_at: string;
  section_count?: number;
}

export interface RegulatorySection {
  id: string;
  version_id: string;
  section_ref: string;
  heading: string;
  content: string;
  line_start: number;
  line_end: number;
  order_index: number;
}

export interface ChangeRecord {
  id: string;
  tenant_id: string;
  source_id: string;
  source_title?: string;
  prior_version_id: string;
  new_version_id: string;
  prior_version_label?: string;
  new_version_label?: string;
  change_type: 'added' | 'modified' | 'deleted';
  section_ref: string;
  old_text: string;
  new_text: string;
  semantic_summary: string;
  confidence: number;
  disposition: 'pending' | 'approved' | 'rejected' | 'deferred';
  reviewer_id: string | null;
  reviewer_name?: string | null;
  rationale: string;
  reviewed_at: string | null;
  created_at: string;
}

export interface FrameworkControl {
  id: string;
  framework: FrameworkName;
  framework_version: string;
  control_id: string;
  domain: string;
  title: string;
  statement: string;
  implementation_guidance: string;
  mapped_obligation_count?: number;
}

export interface Obligation {
  id: string;
  tenant_id: string;
  title: string;
  requirement_text: string;
  source_id: string;
  source_title?: string;
  source_version_id: string;
  version_label?: string;
  section_ref: string;
  change_record_id: string | null;
  applicability: 'applicable' | 'conditional' | 'not_applicable';
  owner: string;
  due_date: string;
  status: 'draft' | 'active' | 'in_review' | 'compliant';
  approved_by: string | null;
  approved_at: string | null;
  created_by: string;
  created_at: string;
  mappings?: ObligationMapping[];
}

export interface ObligationMapping {
  id: string;
  obligation_id: string;
  control_pk: string;
  framework: FrameworkName;
  framework_version: string;
  control_id: string;
  control_title: string;
  mapping_rationale: string;
  mapped_by: string;
  created_at: string;
}

export type MitigationTaskStatus = 'todo' | 'in_progress' | 'completed' | 'blocked';

export interface RiskMitigationTask {
  id: string;
  tenant_id: string;
  risk_id: string;
  title: string;
  description: string;
  assignee: string;
  due_date: string;
  status: MitigationTaskStatus;
  progress_pct: number;
  completion_notes: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface MitigationProgressPoint {
  id?: string;
  recorded_at: string;
  avg_progress_pct: number;
  completed_tasks: number;
  total_tasks: number;
}

export interface RiskItem {
  id: string;
  tenant_id: string;
  title: string;
  statement_cause_event_impact: string;
  asset_process: string;
  obligation_id: string | null;
  obligation_title?: string | null;
  control_pk: string | null;
  control_code?: string | null;
  inherent_likelihood: number;
  inherent_impact: number;
  inherent_score: number;
  inherent_band: RiskBand;
  existing_controls: string;
  mitigation_factor_pct: number;
  residual_likelihood: number;
  residual_impact: number;
  residual_score: number;
  residual_band: RiskBand;
  treatment_choice: 'mitigate' | 'avoid' | 'transfer' | 'accept';
  action_owner: string;
  target_date: string;
  acceptance_authority: string;
  review_cadence: string;
  status: 'open' | 'treating' | 'accepted' | 'closed';
  created_by: string;
  created_at: string;
  updated_at: string;
  mitigation_tasks?: RiskMitigationTask[];
  mitigation_progress_history?: MitigationProgressPoint[];
}

export interface EvidenceItem {
  id: string;
  tenant_id: string;
  title: string;
  description: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_hash: string;
  object_key: string;
  linked_type: 'control' | 'audit' | 'finding' | 'obligation' | 'general';
  linked_id: string;
  access_classification: 'restricted' | 'confidential' | 'internal';
  integrity_status: 'verified' | 'mismatch' | 'missing' | 'pending';
  last_verified_at: string | null;
  legal_hold: number;
  uploaded_by: string;
  uploader_name?: string;
  created_at: string;
}

export interface AuditPlan {
  id: string;
  tenant_id: string;
  title: string;
  framework: string;
  scope: string;
  period_start: string;
  period_end: string;
  lead_auditor_id: string;
  lead_auditor_name?: string;
  test_procedures: string;
  sampling_notes: string;
  status: 'planned' | 'in_progress' | 'completed';
  created_at: string;
  finding_count?: number;
  open_finding_count?: number;
}

export interface AuditFinding {
  id: string;
  tenant_id: string;
  audit_id: string;
  audit_title?: string;
  control_pk: string | null;
  control_code?: string | null;
  title: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  observation: string;
  root_cause: string;
  corrective_action: string;
  action_owner: string;
  due_date: string;
  status: 'open' | 'in_remediation' | 'pending_verification' | 'closed' | 'reopened';
  evidence_id: string | null;
  evidence_title?: string | null;
  verified_by: string | null;
  verification_note: string;
  verified_at: string | null;
  created_at: string;
}

export interface AiCandidateObligation {
  title: string;
  requirement_text: string;
  section_ref: string;
  confidence: number;
  suggested_framework_control: string;
  citation_verified: boolean;
}

export interface AiCitation {
  section_ref: string;
  excerpt: string;
  verified_in_source: boolean;
}

export interface AiSynthesis {
  id: string;
  tenant_id: string;
  source_id: string;
  source_title?: string;
  source_version_id: string;
  version_label?: string;
  query: string;
  model_provider: string;
  prompt_version: string;
  summary: string;
  candidate_obligations: AiCandidateObligation[];
  citations: AiCitation[];
  injection_flags: string[];
  mode: 'gemini' | 'deterministic_fallback';
  approval_status: 'pending_review' | 'approved' | 'rejected';
  reviewer_id: string | null;
  reviewer_name?: string | null;
  reviewer_note: string;
  reviewed_at: string | null;
  created_by: string;
  created_at: string;
}

export interface AuditEventRecord {
  seq: number;
  id: string;
  tenant_id: string;
  actor_id: string;
  actor_email: string;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string;
  before_digest: string;
  after_digest: string;
  payload_json: string;
  correlation_id: string;
  prev_hash: string;
  event_hash: string;
  created_at: string;
}

export interface RiskMonthlyTrend {
  month: string;
  month_label: string;
  inherent_high_critical_count: number;
  high_critical_count: number;
  moderate_count: number;
  low_count: number;
  avg_residual_score: number;
  avg_inherent_score: number;
}

export interface RiskForecastPoint {
  month: string;
  month_label: string;
  forecast_high_critical_count: number;
  forecast_avg_residual_score: number;
  is_forecast: true;
}

export interface RiskTrendRegressionMeta {
  high_critical_slope_per_month: number;
  avg_score_slope_per_month: number;
  horizon_months: number;
}

export interface VendorAssessment {
  id: string;
  vendor_id: string;
  assessment_type: string;
  outcome: 'passed' | 'conditional' | 'failed';
  findings_summary: string;
  assessor: string;
  assessed_at: string;
  next_review_date: string;
}

export interface VendorRecord {
  id: string;
  tenant_id: string;
  name: string;
  service_category: string;
  criticality_tier: 'Critical' | 'High' | 'Moderate' | 'Low';
  data_access_level: 'restricted' | 'confidential' | 'internal';
  soc2_iso_status: 'certified' | 'pending_review' | 'gap_identified';
  exit_readiness_score: number;
  residual_risk_score: number;
  contract_renewal_date: string;
  owner: string;
  status: 'active' | 'under_review' | 'exiting';
  last_assessed_at: string;
  created_at: string;
  assessments?: VendorAssessment[];
}

export interface PolicyException {
  id: string;
  tenant_id: string;
  policy_id: string;
  policy_title?: string;
  requester: string;
  business_justification: string;
  compensating_controls: string;
  expires_at: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  approver_name: string | null;
  created_at: string;
}

export interface PolicyRecord {
  id: string;
  tenant_id: string;
  code: string;
  title: string;
  category: string;
  version: string;
  owner: string;
  status: 'draft' | 'in_review' | 'published' | 'retired';
  effective_date: string;
  next_review_date: string;
  summary: string;
  created_at: string;
  attestation_count?: number;
  user_attested?: boolean;
}

export interface KriMetric {
  id: string;
  tenant_id: string;
  name: string;
  category: string;
  current_value: number;
  unit: string;
  target_threshold: number;
  critical_threshold: number;
  direction: 'higher_is_better' | 'lower_is_better';
  status: 'healthy' | 'warning' | 'breached';
  linked_control_code: string;
  owner: string;
  updated_at: string;
}

export interface ControlTestRun {
  id: string;
  tenant_id: string;
  control_pk: string;
  control_code?: string;
  framework?: string;
  test_method: 'automated_telemetry' | 'sampling_inspection' | 'tabletop_walkthrough';
  sample_size: number;
  exceptions_found: number;
  effectiveness: 'effective' | 'partially_effective' | 'ineffective';
  tester_name: string;
  notes: string;
  tested_at: string;
}

export interface SecurityIncident {
  id: string;
  tenant_id: string;
  title: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  regulatory_sla_hours: number;
  detected_at: string;
  sla_deadline: string;
  notification_submitted: number;
  containment_status: 'investigating' | 'contained' | 'eradicated' | 'closed';
  lead_responder: string;
  root_cause_summary: string;
  created_at: string;
}

export interface BcmPlan {
  id: string;
  tenant_id: string;
  business_process: string;
  criticality: 'tier_1_mission_critical' | 'tier_2_essential' | 'tier_3_support';
  rto_hours: number;
  rpo_hours: number;
  failover_strategy: string;
  last_drill_date: string;
  drill_outcome: 'passed' | 'partial' | 'overdue';
  next_drill_date: string;
  owner: string;
}

export interface PrivacyRecord {
  id: string;
  tenant_id: string;
  processing_activity: string;
  lawful_basis: string;
  data_subjects: string;
  data_categories: string;
  cross_border_transfer: string;
  retention_period: string;
  dpia_status: 'approved' | 'in_progress' | 'required';
  dpo_owner: string;
  updated_at: string;
}

export function getRiskBand(score: number): RiskBand {
  if (score >= 17) return 'Critical';
  if (score >= 10) return 'High';
  if (score >= 5) return 'Moderate';
  return 'Low';
}
