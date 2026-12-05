import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_DB_PATH = process.env.DATABASE_PATH || './data/regulens.db';

export function resolveDbPath(customPath?: string): string {
  const target = customPath || DEFAULT_DB_PATH;
  if (target === ':memory:') return target;
  const resolved = path.resolve(process.cwd(), target);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return resolved;
}

export function initDatabase(customPath?: string): Database.Database {
  const dbPath = resolveDbPath(customPath);
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      work_id TEXT,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'compliance_officer', 'lead_auditor', 'risk_manager', 'tprm_analyst', 'security_engineer', 'privacy_counsel', 'bcm_lead')),
      profession TEXT NOT NULL DEFAULT 'Governance Specialist',
      department TEXT NOT NULL DEFAULT 'GRC Operations',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      mfa_enabled BOOLEAN NOT NULL DEFAULT 0 CHECK(mfa_enabled IN (0, 1)),
      mfa_secret_enc TEXT,
      mfa_pending_secret_enc TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE IF NOT EXISTS admin_claim_requests (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      claim_code TEXT NOT NULL UNIQUE,
      applicant_name TEXT NOT NULL,
      applicant_email TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'Platform Security & Governance',
      justification TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('pending_approval', 'approved', 'rejected')),
      reviewer_id TEXT,
      reviewer_email TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE IF NOT EXISTS regulatory_sources (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      publisher TEXT NOT NULL,
      jurisdiction TEXT NOT NULL,
      instrument_type TEXT NOT NULL,
      source_url TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE IF NOT EXISTS regulatory_versions (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      version_label TEXT NOT NULL,
      effective_date TEXT NOT NULL,
      publication_date TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      parser_version TEXT NOT NULL,
      parsing_status TEXT NOT NULL,
      parsing_notes TEXT NOT NULL DEFAULT '',
      raw_text TEXT NOT NULL,
      uploaded_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (source_id) REFERENCES regulatory_sources(id)
    );

    CREATE TABLE IF NOT EXISTS regulatory_sections (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL,
      section_ref TEXT NOT NULL,
      heading TEXT NOT NULL,
      content TEXT NOT NULL,
      line_start INTEGER NOT NULL,
      line_end INTEGER NOT NULL,
      order_index INTEGER NOT NULL,
      FOREIGN KEY (version_id) REFERENCES regulatory_versions(id)
    );

    CREATE TABLE IF NOT EXISTS change_records (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      source_id TEXT NOT NULL,
      prior_version_id TEXT NOT NULL,
      new_version_id TEXT NOT NULL,
      change_type TEXT NOT NULL CHECK(change_type IN ('added', 'modified', 'deleted')),
      section_ref TEXT NOT NULL,
      old_text TEXT NOT NULL,
      new_text TEXT NOT NULL,
      semantic_summary TEXT NOT NULL,
      confidence REAL NOT NULL,
      disposition TEXT NOT NULL DEFAULT 'pending' CHECK(disposition IN ('pending', 'approved', 'rejected', 'deferred')),
      reviewer_id TEXT,
      rationale TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (source_id) REFERENCES regulatory_sources(id),
      FOREIGN KEY (prior_version_id) REFERENCES regulatory_versions(id),
      FOREIGN KEY (new_version_id) REFERENCES regulatory_versions(id)
    );

    CREATE TABLE IF NOT EXISTS framework_controls (
      id TEXT PRIMARY KEY,
      framework TEXT NOT NULL,
      framework_version TEXT NOT NULL,
      control_id TEXT NOT NULL,
      domain TEXT NOT NULL,
      title TEXT NOT NULL,
      statement TEXT NOT NULL,
      implementation_guidance TEXT NOT NULL,
      UNIQUE(framework, framework_version, control_id)
    );

    CREATE TABLE IF NOT EXISTS obligations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      requirement_text TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_version_id TEXT NOT NULL,
      section_ref TEXT NOT NULL,
      change_record_id TEXT,
      applicability TEXT NOT NULL DEFAULT 'applicable' CHECK(applicability IN ('applicable', 'conditional', 'not_applicable')),
      owner TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'active', 'in_review', 'compliant')),
      approved_by TEXT,
      approved_at TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (source_id) REFERENCES regulatory_sources(id),
      FOREIGN KEY (source_version_id) REFERENCES regulatory_versions(id)
    );

    CREATE TABLE IF NOT EXISTS obligation_control_mappings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      obligation_id TEXT NOT NULL,
      control_pk TEXT NOT NULL,
      framework_version TEXT NOT NULL,
      mapping_rationale TEXT NOT NULL,
      mapped_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (obligation_id) REFERENCES obligations(id),
      FOREIGN KEY (control_pk) REFERENCES framework_controls(id),
      UNIQUE(obligation_id, control_pk)
    );

    CREATE TABLE IF NOT EXISTS risks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      statement_cause_event_impact TEXT NOT NULL,
      asset_process TEXT NOT NULL,
      obligation_id TEXT,
      control_pk TEXT,
      inherent_likelihood INTEGER NOT NULL CHECK(inherent_likelihood BETWEEN 1 AND 5),
      inherent_impact INTEGER NOT NULL CHECK(inherent_impact BETWEEN 1 AND 5),
      inherent_score INTEGER NOT NULL,
      inherent_band TEXT NOT NULL,
      existing_controls TEXT NOT NULL DEFAULT '',
      mitigation_factor_pct INTEGER NOT NULL DEFAULT 0 CHECK(mitigation_factor_pct BETWEEN 0 AND 80),
      residual_likelihood INTEGER NOT NULL CHECK(residual_likelihood BETWEEN 1 AND 5),
      residual_impact INTEGER NOT NULL CHECK(residual_impact BETWEEN 1 AND 5),
      residual_score INTEGER NOT NULL,
      residual_band TEXT NOT NULL,
      treatment_choice TEXT NOT NULL CHECK(treatment_choice IN ('mitigate', 'avoid', 'transfer', 'accept')),
      action_owner TEXT NOT NULL,
      target_date TEXT NOT NULL,
      acceptance_authority TEXT NOT NULL DEFAULT '',
      review_cadence TEXT NOT NULL DEFAULT 'Quarterly',
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'treating', 'accepted', 'closed')),
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_mitigation_tasks (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      risk_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      assignee TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo', 'in_progress', 'completed', 'blocked')),
      progress_pct INTEGER NOT NULL DEFAULT 0 CHECK(progress_pct BETWEEN 0 AND 100),
      completion_notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (risk_id) REFERENCES risks(id)
    );

    CREATE TABLE IF NOT EXISTS risk_mitigation_progress_history (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      risk_id TEXT NOT NULL,
      avg_progress_pct INTEGER NOT NULL CHECK(avg_progress_pct BETWEEN 0 AND 100),
      completed_tasks INTEGER NOT NULL DEFAULT 0,
      total_tasks INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (risk_id) REFERENCES risks(id)
    );

    CREATE TABLE IF NOT EXISTS evidence_items (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      object_key TEXT NOT NULL,
      linked_type TEXT NOT NULL DEFAULT 'general',
      linked_id TEXT NOT NULL DEFAULT '',
      access_classification TEXT NOT NULL DEFAULT 'restricted' CHECK(access_classification IN ('restricted', 'confidential', 'internal')),
      integrity_status TEXT NOT NULL DEFAULT 'verified' CHECK(integrity_status IN ('verified', 'mismatch', 'missing', 'pending')),
      last_verified_at TEXT,
      legal_hold INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audits (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      framework TEXT NOT NULL,
      scope TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      lead_auditor_id TEXT NOT NULL,
      test_procedures TEXT NOT NULL,
      sampling_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'in_progress', 'completed')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_findings (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      audit_id TEXT NOT NULL,
      control_pk TEXT,
      title TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('low', 'medium', 'high', 'critical')),
      observation TEXT NOT NULL,
      root_cause TEXT NOT NULL DEFAULT '',
      corrective_action TEXT NOT NULL DEFAULT '',
      action_owner TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'in_remediation', 'pending_verification', 'closed', 'reopened')),
      evidence_id TEXT,
      verified_by TEXT,
      verification_note TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (audit_id) REFERENCES audits(id)
    );

    CREATE TABLE IF NOT EXISTS ai_syntheses (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_version_id TEXT NOT NULL,
      query TEXT NOT NULL,
      model_provider TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      summary TEXT NOT NULL,
      candidate_obligations_json TEXT NOT NULL,
      citations_json TEXT NOT NULL,
      injection_flags_json TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('gemini', 'deterministic_fallback')),
      approval_status TEXT NOT NULL DEFAULT 'pending_review' CHECK(approval_status IN ('pending_review', 'approved', 'rejected')),
      reviewer_id TEXT,
      reviewer_note TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      tenant_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      before_digest TEXT NOT NULL,
      after_digest TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      event_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_monthly_snapshots (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      month TEXT NOT NULL,
      inherent_high_critical_count INTEGER NOT NULL DEFAULT 0,
      high_critical_count INTEGER NOT NULL DEFAULT 0,
      moderate_count INTEGER NOT NULL DEFAULT 0,
      low_count INTEGER NOT NULL DEFAULT 0,
      avg_residual_score REAL NOT NULL DEFAULT 0,
      avg_inherent_score REAL NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL,
      UNIQUE(tenant_id, month)
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      service_category TEXT NOT NULL,
      criticality_tier TEXT NOT NULL CHECK(criticality_tier IN ('Critical', 'High', 'Moderate', 'Low')),
      data_access_level TEXT NOT NULL CHECK(data_access_level IN ('restricted', 'confidential', 'internal')),
      soc2_iso_status TEXT NOT NULL CHECK(soc2_iso_status IN ('certified', 'pending_review', 'gap_identified')),
      exit_readiness_score INTEGER NOT NULL DEFAULT 50 CHECK(exit_readiness_score BETWEEN 0 AND 100),
      residual_risk_score INTEGER NOT NULL DEFAULT 10 CHECK(residual_risk_score BETWEEN 1 AND 25),
      contract_renewal_date TEXT NOT NULL,
      owner TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'under_review', 'exiting')),
      last_assessed_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vendor_assessments (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      vendor_id TEXT NOT NULL,
      assessment_type TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('passed', 'conditional', 'failed')),
      findings_summary TEXT NOT NULL,
      assessor TEXT NOT NULL,
      assessed_at TEXT NOT NULL,
      next_review_date TEXT NOT NULL,
      FOREIGN KEY (vendor_id) REFERENCES vendors(id)
    );

    CREATE TABLE IF NOT EXISTS policies (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      version TEXT NOT NULL,
      owner TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft', 'in_review', 'published', 'retired')),
      effective_date TEXT NOT NULL,
      next_review_date TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS policy_attestations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      policy_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_profession TEXT NOT NULL,
      attested_at TEXT NOT NULL,
      UNIQUE(policy_id, user_id),
      FOREIGN KEY (policy_id) REFERENCES policies(id)
    );

    CREATE TABLE IF NOT EXISTS policy_exceptions (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      policy_id TEXT NOT NULL,
      requester TEXT NOT NULL,
      business_justification TEXT NOT NULL,
      compensating_controls TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'expired')),
      approver_name TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (policy_id) REFERENCES policies(id)
    );

    CREATE TABLE IF NOT EXISTS kri_metrics (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      current_value REAL NOT NULL,
      unit TEXT NOT NULL,
      target_threshold REAL NOT NULL,
      critical_threshold REAL NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('higher_is_better', 'lower_is_better')),
      status TEXT NOT NULL CHECK(status IN ('healthy', 'warning', 'breached')),
      linked_control_code TEXT NOT NULL DEFAULT '',
      owner TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS control_tests (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      control_pk TEXT NOT NULL,
      test_method TEXT NOT NULL CHECK(test_method IN ('automated_telemetry', 'sampling_inspection', 'tabletop_walkthrough')),
      sample_size INTEGER NOT NULL DEFAULT 1,
      exceptions_found INTEGER NOT NULL DEFAULT 0,
      effectiveness TEXT NOT NULL CHECK(effectiveness IN ('effective', 'partially_effective', 'ineffective')),
      tester_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      tested_at TEXT NOT NULL,
      FOREIGN KEY (control_pk) REFERENCES framework_controls(id)
    );

    CREATE TABLE IF NOT EXISTS security_incidents (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('critical', 'high', 'medium', 'low')),
      regulatory_sla_hours INTEGER NOT NULL DEFAULT 24,
      detected_at TEXT NOT NULL,
      sla_deadline TEXT NOT NULL,
      notification_submitted INTEGER NOT NULL DEFAULT 0,
      containment_status TEXT NOT NULL CHECK(containment_status IN ('investigating', 'contained', 'eradicated', 'closed')),
      lead_responder TEXT NOT NULL,
      root_cause_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bcm_plans (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      business_process TEXT NOT NULL,
      criticality TEXT NOT NULL CHECK(criticality IN ('tier_1_mission_critical', 'tier_2_essential', 'tier_3_support')),
      rto_hours REAL NOT NULL,
      rpo_hours REAL NOT NULL,
      failover_strategy TEXT NOT NULL,
      last_drill_date TEXT NOT NULL,
      drill_outcome TEXT NOT NULL CHECK(drill_outcome IN ('passed', 'partial', 'overdue')),
      next_drill_date TEXT NOT NULL,
      owner TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS privacy_ropa (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      processing_activity TEXT NOT NULL,
      lawful_basis TEXT NOT NULL,
      data_subjects TEXT NOT NULL,
      data_categories TEXT NOT NULL,
      cross_border_transfer TEXT NOT NULL,
      retention_period TEXT NOT NULL,
      dpia_status TEXT NOT NULL CHECK(dpia_status IN ('approved', 'in_progress', 'required')),
      dpo_owner TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TRIGGER IF NOT EXISTS prevent_audit_events_update
    BEFORE UPDATE ON audit_events
    BEGIN
      SELECT RAISE(ABORT, 'audit_events ledger is write-once and immutable; updates are prohibited');
    END;

    CREATE TRIGGER IF NOT EXISTS prevent_audit_events_delete
    BEFORE DELETE ON audit_events
    BEGIN
      SELECT RAISE(ABORT, 'audit_events ledger is write-once and immutable; deletions are prohibited');
    END;
  `);

  // Safe migration for pre-existing users tables without work_id / expanded profession roles
  const userTableDef = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;

  if (userTableDef?.sql && (!userTableDef.sql.includes('work_id') || !userTableDef.sql.includes('risk_manager'))) {
    db.pragma('foreign_keys = OFF');
    const migrateUsers = db.transaction(() => {
      db.exec(`
        CREATE TABLE users_migrated (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          work_id TEXT,
          email TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('admin', 'compliance_officer', 'lead_auditor', 'risk_manager', 'tprm_analyst', 'security_engineer', 'privacy_counsel', 'bcm_lead')),
          profession TEXT NOT NULL DEFAULT 'Governance Specialist',
          department TEXT NOT NULL DEFAULT 'GRC Operations',
          must_change_password INTEGER NOT NULL DEFAULT 0,
          password_hash TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          mfa_enabled BOOLEAN NOT NULL DEFAULT 0 CHECK(mfa_enabled IN (0, 1)),
          mfa_secret_enc TEXT,
          mfa_pending_secret_enc TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (tenant_id) REFERENCES tenants(id)
        );
        INSERT INTO users_migrated (id, tenant_id, email, full_name, role, password_hash, password_salt, active, created_at)
        SELECT id, tenant_id, email, full_name, role, password_hash, password_salt, active, created_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_migrated RENAME TO users;
      `);
    });
    migrateUsers();
    db.pragma('foreign_keys = ON');
  }

  // Safe additive migration for existing databases adding MFA / TOTP columns
  const existingUserCols = (
    db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>
  ).map((c) => c.name);

  if (!existingUserCols.includes('mfa_enabled')) {
    db.exec('ALTER TABLE users ADD COLUMN mfa_enabled BOOLEAN NOT NULL DEFAULT 0 CHECK(mfa_enabled IN (0, 1))');
  }
  if (!existingUserCols.includes('mfa_secret_enc')) {
    db.exec('ALTER TABLE users ADD COLUMN mfa_secret_enc TEXT');
  }
  if (!existingUserCols.includes('mfa_pending_secret_enc')) {
    db.exec('ALTER TABLE users ADD COLUMN mfa_pending_secret_enc TEXT');
  }

  // Enforce strictly ONE admin account per tenant + unique work_id per tenant
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_single_admin_per_tenant
    ON users(tenant_id) WHERE role = 'admin';

    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_tenant_work_id
    ON users(tenant_id, work_id) WHERE work_id IS NOT NULL;
  `);

  // Backfill work_id/profession on any legacy rows that lack one
  const legacyUsers = db
    .prepare('SELECT id, role FROM users WHERE work_id IS NULL')
    .all() as Array<{ id: string; role: string }>;
  legacyUsers.forEach((u, index) => {
    const prefix =
      u.role === 'admin'
        ? 'ADMIN'
        : u.role === 'lead_auditor'
          ? 'AUD'
          : 'COMP';
    const workId = `${prefix}-${String(1000 + index).padStart(4, '0')}`;
    const profession =
      u.role === 'admin'
        ? 'System Administrator'
        : u.role === 'lead_auditor'
          ? 'Lead / Internal Auditor'
          : 'Compliance Officer';
    db.prepare('UPDATE users SET work_id = ?, profession = ? WHERE id = ?').run(workId, profession, u.id);
  });

  return db;
}
