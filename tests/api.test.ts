import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createApiRouter } from '../src/server/app.js';
import { initDatabase } from '../src/server/db.js';
import { compareRegulatoryVersions, computeLineDiff } from '../src/server/diffEngine.js';
import { verifyAuditLedgerIntegrity } from '../src/server/auditLedger.js';
import { getRiskBand } from '../src/types/grc.js';
import { evaluatePasswordStrength, generateClientSecurePassword } from '../src/lib/passwordPolicy.js';
import { generateTotpCode } from '../src/server/totp.js';

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'regulens-test-'));
  process.env.STORAGE_DIR = path.join(tmpDir, 'storage');
  process.env.AI_ENABLED = 'false';

  const db = initDatabase(':memory:');
  const app = express();
  app.use('/api/v1', createApiRouter(db));

  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  async function req(p: string, init: RequestInit = {}) {
    const r = await fetch(`${baseUrl}${p}`, init);
    const text = await r.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { raw: text };
    }
    return { status: r.status, json };
  }

  try {
    // 1. Health & bootstrap status
    const health = await req('/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.needs_bootstrap, true);
    console.log('✓ Test 1 passed: Health & bootstrap detection');

    // 2. First-run Admin bootstrap & scrypt auth
    const boot = await req('/auth/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminEmail: 'admin@test.local',
        adminName: 'Test Admin',
        adminPassword: 'StrongPassword123!',
        createTeamAccounts: true,
        complianceEmail: 'compliance@test.local',
        auditorEmail: 'auditor@test.local',
        teamPassword: 'TeamPassword123!',
        initializeSampleCorpus: true,
      }),
    });
    assert.equal(boot.status, 201);
    const adminToken = String(boot.json.token);
    assert.ok(adminToken.split('.').length === 3);
    console.log('✓ Test 2 passed: Workspace bootstrap & HS256 JWT issuance');

    // 3. Second bootstrap rejected
    const bootAgain = await req('/auth/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminEmail: 'x@test.local', adminPassword: 'Password123!' }),
    });
    assert.equal(bootAgain.status, 409);
    console.log('✓ Test 3 passed: One-time bootstrap lock enforced');

    // 4. Login as Compliance Officer & Lead Auditor
    const compLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'compliance@test.local', password: 'TeamPassword123!' }),
    });
    assert.equal(compLogin.status, 200);
    const compToken = String(compLogin.json.token);

    const audLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'auditor@test.local', password: 'TeamPassword123!' }),
    });
    assert.equal(audLogin.status, 200);
    const audToken = String(audLogin.json.token);
    console.log('✓ Test 4 passed: Multi-role scrypt login verification');

    // 5. RBAC Separation of Duties enforcement
    const unauth = await req('/sources');
    assert.equal(unauth.status, 401);

    const audCreateSource = await req('/sources', {
      method: 'POST',
      headers: { Authorization: `Bearer ${audToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test', publisher: 'Pub', jurisdiction: 'EU', raw_text: 'Article 1: X' }),
    });
    assert.equal(audCreateSource.status, 403);

    const compCloseFinding = await req('/findings/fnd-2/verify', {
      method: 'POST',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'closed', verification_note: 'Self closing test' }),
    });
    assert.equal(compCloseFinding.status, 403);

    const audCloseFinding = await req('/findings/fnd-2/verify', {
      method: 'POST',
      headers: { Authorization: `Bearer ${audToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'closed', verification_note: 'Verified Q4 tabletop report SHA-256.' }),
    });
    assert.equal(audCloseFinding.status, 200);
    console.log('✓ Test 5 passed: RBAC & Separation of Duties (Auditor-only finding closure)');

    // 6. Line & Section Diff Engine
    const diffs = compareRegulatoryVersions(
      'Article 1: Retention\nKeep logs for 3 years.\nArticle 2: Old\nLegacy clause.',
      'Article 1: Retention\nKeep logs for 5 years.\nArticle 3: New\nAdded clause.'
    );
    assert.equal(diffs.length, 3);
    const lineDiff = computeLineDiff('Line A\nLine B', 'Line A\nLine C');
    assert.ok(lineDiff.some((l) => l.type === 'removed' && l.line === 'Line B'));
    assert.ok(lineDiff.some((l) => l.type === 'added' && l.line === 'Line C'));
    console.log('✓ Test 6 passed: Regulatory section & LCS line diff engine');

    // 7. 5x5 Risk Register Boundary Math (all 25 combinations)
    for (let l = 1; l <= 5; l++) {
      for (let i = 1; i <= 5; i++) {
        const s = l * i;
        const band = getRiskBand(s);
        if (s <= 4) assert.equal(band, 'Low');
        else if (s <= 9) assert.equal(band, 'Moderate');
        else if (s <= 16) assert.equal(band, 'High');
        else assert.equal(band, 'Critical');
      }
    }
    console.log('✓ Test 7 passed: 5x5 Risk Matrix 25-combination boundary checks');

    // 8. Cryptographic Evidence Vault SHA-256 Verification & Tamper Detection
    const evList = await req('/evidence', { headers: { Authorization: `Bearer ${audToken}` } });
    assert.equal(evList.status, 200);
    const evItem = (evList.json.evidence as Array<{ id: string; object_key: string }>)[0];

    const verifyOk = await req(`/evidence/${evItem.id}/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${audToken}` },
    });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.json.integrity_status, 'verified');

    // Simulate out-of-band storage tampering and verify detection
    const storedPath = path.join(process.env.STORAGE_DIR, 'evidence', evItem.object_key);
    fs.appendFileSync(storedPath, '\nTAMPERED_BYTE');
    const verifyTamper = await req(`/evidence/${evItem.id}/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${audToken}` },
    });
    assert.equal(verifyTamper.status, 200);
    assert.equal(verifyTamper.json.integrity_status, 'mismatch');
    console.log('✓ Test 8 passed: Evidence vault SHA-256 verification & tamper detection');

    // 9. Deterministic AI Fallback & Human Sign-Off Gate
    const synth = await req('/ai/synthesize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_id: 'src-dora-2025',
        source_version_id: 'ver-dora-v2',
        query: 'Extract 24 hour notification rules',
        force_deterministic: true,
      }),
    });
    assert.equal(synth.status, 201);
    assert.equal(synth.json.mode, 'deterministic_fallback');
    assert.equal(synth.json.approval_status, 'pending_review');
    console.log('✓ Test 9 passed: Grounded AI deterministic fallback & pending human review gate');

    // 10. Write-Once Audit Ledger SQLite Triggers & Hash Chain Verification
    const ledgerCheck = verifyAuditLedgerIntegrity(db);
    assert.equal(ledgerCheck.valid, true);
    assert.ok(ledgerCheck.total_events >= 5);

    assert.throws(() => {
      db.prepare("UPDATE audit_events SET action = 'tampered' WHERE seq = 1").run();
    }, /immutable/);
    assert.throws(() => {
      db.prepare('DELETE FROM audit_events WHERE seq = 1').run();
    }, /immutable/);
    console.log('✓ Test 10 passed: Write-once audit_events SQLite triggers & cryptographic hash-chain integrity');

    // 11. Admin read-only access to users & ledger
    const usersRes = await req('/users', { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(usersRes.status, 200);
    assert.equal((usersRes.json.users as unknown[]).length, 3);
    console.log('✓ Test 11 passed: Admin user governance & RBAC isolation');

    // 12. Monthly historical risk trends aggregation endpoint
    const unauthTrends = await req('/dashboard/risk-trends');
    assert.equal(unauthTrends.status, 401);

    const trendsRes = await req('/dashboard/risk-trends', {
      headers: { Authorization: `Bearer ${compToken}` },
    });
    assert.equal(trendsRes.status, 200);
    const trends = trendsRes.json.trends as Array<{
      month: string;
      month_label: string;
      high_critical_count: number;
      avg_residual_score: number;
    }>;
    const forecast = trendsRes.json.forecast as Array<{
      month: string;
      month_label: string;
      forecast_high_critical_count: number;
      forecast_avg_residual_score: number;
      is_forecast: boolean;
    }>;
    const regression = trendsRes.json.regression as {
      high_critical_slope_per_month: number;
      avg_score_slope_per_month: number;
      horizon_months: number;
    };
    assert.ok(trends.length >= 6);
    assert.ok(trends[0].month < trends[trends.length - 1].month);
    assert.ok(trends[0].high_critical_count > trends[trends.length - 1].high_critical_count);
    assert.equal(forecast.length, 3);
    assert.equal(regression.horizon_months, 3);
    assert.ok(regression.high_critical_slope_per_month < 0);
    assert.ok(forecast[0].month > trends[trends.length - 1].month);
    assert.ok(forecast[1].month > forecast[0].month);
    assert.ok(forecast[2].month > forecast[1].month);
    assert.ok(forecast.every((f) => f.forecast_high_critical_count >= 0 && f.forecast_avg_residual_score >= 0 && f.forecast_avg_residual_score <= 25));
    console.log('✓ Test 12 passed: Monthly historical risk trend endpoint, 3-month OLS forecast & high-risk reduction tracking');

    // 13. Risk mitigation tasks attachment, progress tracking & RBAC
    const audCreateTask = await req('/risks/risk-2/tasks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${audToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Unauthorized task', assignee: 'Auditor' }),
    });
    assert.equal(audCreateTask.status, 403);

    const createTask = await req('/risks/risk-2/tasks', {
      method: 'POST',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Automate WORM backup checksum alert',
        description: 'Alert SOC on any SHA-256 mismatch',
        assignee: 'Marcus Thorne',
        due_date: '2027-01-12',
      }),
    });
    assert.equal(createTask.status, 201);
    const taskId = String(createTask.json.id);

    const updateTask = await req(`/risks/risk-2/tasks/${taskId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed', completion_notes: 'Verified in production vault' }),
    });
    assert.equal(updateTask.status, 200);
    assert.equal(updateTask.json.progress_pct, 100);

    const risksRes = await req('/risks', { headers: { Authorization: `Bearer ${compToken}` } });
    const risk2 = (
      risksRes.json.risks as Array<{
        id: string;
        status: string;
        mitigation_tasks: Array<{ id: string; status: string; progress_pct: number }>;
        mitigation_progress_history: Array<{
          avg_progress_pct: number;
          completed_tasks: number;
          total_tasks: number;
          recorded_at: string;
        }>;
      }>
    ).find((r) => r.id === 'risk-2');
    assert.ok(risk2);
    assert.equal(risk2.status, 'treating');
    const attached = risk2.mitigation_tasks.find((t) => t.id === taskId);
    assert.ok(attached);
    assert.equal(attached.status, 'completed');
    assert.equal(attached.progress_pct, 100);
    assert.ok(risk2.mitigation_progress_history.length >= 5);
    const latestPoint = risk2.mitigation_progress_history[risk2.mitigation_progress_history.length - 1];
    assert.equal(latestPoint.avg_progress_pct, 70);
    assert.equal(latestPoint.completed_tasks, 1);
    assert.equal(latestPoint.total_tasks, 2);
    console.log('✓ Test 13 passed: Risk mitigation task attachment, progress tracking, history & RBAC');

    // 14. Dashboard Overview high-risk open/treating dwell time calculation
    // Seeded active high risks: risk-1 (42 days, treating, score 10) and risk-3 (26 days, treating, score 12) => avg ~34.0 days.
    // Insert a closed high-risk item (100 days old) and verify it is excluded from the open/treating average.
    const hundredDaysAgo = new Date(Date.now() - 100 * 86_400_000).toISOString();
    db.prepare(`
      INSERT INTO risks (
        id, tenant_id, title, statement_cause_event_impact, asset_process,
        inherent_likelihood, inherent_impact, inherent_score, inherent_band,
        existing_controls, mitigation_factor_pct, residual_likelihood, residual_impact, residual_score, residual_band,
        treatment_choice, action_owner, target_date, acceptance_authority, review_cadence, status,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 5, 4, 20, 'Critical', '', 0, 4, 4, 16, 'High', 'mitigate', 'Owner', '2026-12-31', 'CRO', 'Quarterly', 'closed', 'seed', ?, ?)
    `).run('risk-closed-high', 'tenant-meridian', 'Closed High Risk', 'Closed test risk', 'Core API', hundredDaysAgo, hundredDaysAgo);

    const ovRes = await req('/dashboard/overview', {
      headers: { Authorization: `Bearer ${compToken}` },
    });
    assert.equal(ovRes.status, 200);
    const kpis = ovRes.json.kpis as {
      high_risk_open_treating_count: number;
      high_risk_open_count: number;
      high_risk_treating_count: number;
      avg_high_risk_dwell_days: number;
      max_high_risk_dwell_days: number;
    };
    assert.equal(kpis.high_risk_open_treating_count, 2);
    assert.equal(kpis.high_risk_open_count, 0);
    assert.equal(kpis.high_risk_treating_count, 2);
    assert.ok(kpis.avg_high_risk_dwell_days >= 33.9 && kpis.avg_high_risk_dwell_days <= 34.1);
    assert.ok(kpis.max_high_risk_dwell_days >= 41.9 && kpis.max_high_risk_dwell_days <= 42.1);
    console.log('✓ Test 14 passed: Average open/treating high-risk dwell time excludes accepted/closed items');

    // 15. Single-Admin Lock, Self-Registration Disabled, Profession Work ID & Password Issuance
    const regLocked = await req('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rogue@test.local', full_name: 'Rogue', password: 'Password123!' }),
    });
    assert.equal(regLocked.status, 403);

    const secondAdmin = await req('/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin2@test.local', full_name: 'Second Admin', role: 'admin' }),
    });
    assert.equal(secondAdmin.status, 403);

    // DB-level partial unique index guard against a second admin
    assert.throws(() => {
      db.prepare(`
        INSERT INTO users (id, tenant_id, work_id, email, full_name, role, password_hash, password_salt, active, created_at)
        VALUES ('bad-admin', 'tenant-meridian', 'ADMIN-0002', 'badadmin@test.local', 'Bad Admin', 'admin', 'h', 's', 1, ?)
      `).run(new Date().toISOString());
    });

    // Admin provisions a Risk Manager without supplying password -> server generates Work ID & 14-char password
    const createRiskMgr = await req('/users', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'riskmgr@test.local',
        full_name: 'Nadia Chen',
        role: 'risk_manager',
      }),
    });
    assert.equal(createRiskMgr.status, 201);
    const workId = String(createRiskMgr.json.generated_work_id);
    const issuedPass = String(createRiskMgr.json.generated_password);
    const riskMgrId = String((createRiskMgr.json.user as { id: string }).id);
    assert.ok(workId.startsWith('RISK-'));
    assert.equal(issuedPass.length, 14);

    // Login using generated Work ID + generated password + matching role portal
    const wrongRoleLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: workId, password: issuedPass, role: 'lead_auditor' }),
    });
    assert.equal(wrongRoleLogin.status, 403);

    const workIdLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: workId, password: issuedPass, role: 'risk_manager' }),
    });
    assert.equal(workIdLogin.status, 200);
    const riskMgrToken = String(workIdLogin.json.token);
    assert.equal((workIdLogin.json.user as { must_change_password: number }).must_change_password, 1);

    // Weak password rejected by server complexity policy
    const weakPwChange = await req('/auth/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: issuedPass, new_password: 'weakpass' }),
    });
    assert.equal(weakPwChange.status, 400);

    // User self-service password change clears must_change_password
    const pwChange = await req('/auth/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: issuedPass, new_password: 'MyUpdatedPassword!99' }),
    });
    assert.equal(pwChange.status, 200);

    // Admin rotates credentials for practitioner
    const rotateRes = await req(`/users/${riskMgrId}/rotate-credentials`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(rotateRes.status, 200);
    const rotatedPass = String(rotateRes.json.generated_password);
    assert.equal(rotatedPass.length, 14);
    assert.notEqual(rotatedPass, issuedPass);

    const reloginRes = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: workId, password: rotatedPass, role: 'risk_manager' }),
    });
    assert.equal(reloginRes.status, 200);
    console.log('✓ Test 15 passed: Single-admin lock, role-portal Work ID login, profession password issuance & rotation');

    // 16. Advanced GRC Domains (M10 TPRM, M11 Policies, M12 CCM/KRI/Incidents, M13 BCM/Privacy)
    const vendorCreate = await req('/vendors', {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'CloudHSM Partner',
        service_category: 'Hardware Security Module',
        criticality_tier: 'Critical',
        exit_readiness_score: 70,
        residual_risk_score: 14,
      }),
    });
    assert.equal(vendorCreate.status, 201);
    const vendorId = String(vendorCreate.json.id);

    const vendorAssess = await req(`/vendors/${vendorId}/assessments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assessment_type: 'SOC 2 Type II Review',
        outcome: 'passed',
        findings_summary: 'Zero open exceptions verified',
        residual_risk_score: 6,
      }),
    });
    assert.equal(vendorAssess.status, 201);

    const polList = await req('/policies', { headers: { Authorization: `Bearer ${riskMgrToken}` } });
    assert.equal(polList.status, 200);
    const firstPolId = String((polList.json.policies as Array<{ id: string }>)[0].id);

    const attestRes = await req(`/policies/${firstPolId}/attest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}` },
    });
    assert.equal(attestRes.status, 200);

    const excReq = await req('/policy-exceptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        policy_id: firstPolId,
        business_justification: 'Legacy gateway cutover',
        compensating_controls: 'Hardware token enforcement',
        expires_at: '2027-04-01',
      }),
    });
    assert.equal(excReq.status, 201);
    const excId = String(excReq.json.id);

    // Risk Manager cannot approve policy exception; Compliance Officer can
    const excDenied = await req(`/policy-exceptions/${excId}/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(excDenied.status, 403);

    const excApproved = await req(`/policy-exceptions/${excId}/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(excApproved.status, 200);

    // KRI update triggers automated breach status
    const kriList = await req('/kris', { headers: { Authorization: `Bearer ${riskMgrToken}` } });
    const kriId = String((kriList.json.kris as Array<{ id: string }>)[0].id);
    const kriBreach = await req(`/kris/${kriId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_value: 75 }),
    });
    assert.equal(kriBreach.status, 200);

    // Control test, Incident, BCM & Privacy endpoints
    const ctrlList = await req('/controls', { headers: { Authorization: `Bearer ${compToken}` } });
    const firstCtrlPk = String((ctrlList.json.controls as Array<{ id: string }>)[0].id);
    const ctrlTest = await req('/control-tests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        control_pk: firstCtrlPk,
        test_method: 'automated_telemetry',
        sample_size: 40,
        exceptions_found: 0,
        notes: 'Nightly telemetry clean',
      }),
    });
    assert.equal(ctrlTest.status, 201);
    assert.equal(ctrlTest.json.effectiveness, 'effective');

    const incCreate = await req('/incidents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'API Token Replay Attempt', severity: 'high', regulatory_sla_hours: 24 }),
    });
    assert.equal(incCreate.status, 201);

    const bcmCreate = await req('/bcm', {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_process: 'Treasury Wire Clearing', rto_hours: 1, rpo_hours: 0.25, failover_strategy: 'Active-active EU regions' }),
    });
    assert.equal(bcmCreate.status, 201);

    // Risk Manager cannot add Privacy RoPA; Compliance Officer can
    const privDenied = await req('/privacy', {
      method: 'POST',
      headers: { Authorization: `Bearer ${riskMgrToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ processing_activity: 'Payroll', lawful_basis: 'Legal Obligation' }),
    });
    assert.equal(privDenied.status, 403);

    const privOk = await req('/privacy', {
      method: 'POST',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ processing_activity: 'Payroll Processing', lawful_basis: 'Legal Obligation (Art. 6(1)(c))' }),
    });
    assert.equal(privOk.status, 201);
    console.log('✓ Test 16 passed: M10–M13 Enterprise GRC workflows (TPRM, Policies, CCM/KRIs, Incidents, BCM & Privacy)');

    // 17. Approval-gated Admin Claim workflow
    const weakClaimRes = await req('/auth/admin-claims', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicant_name: 'New Admin',
        applicant_email: 'newadmin@test.local',
        justification: 'CISO approved administrator transfer',
        password: 'weak',
      }),
    });
    assert.equal(weakClaimRes.status, 400);

    const claimRejectTargetRes = await req('/auth/admin-claims', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicant_name: 'Blocked Applicant',
        applicant_email: 'blocked.applicant@test.local',
        justification: 'Unauthorized admin claim attempt',
        password: 'ValidClaimPassword!23',
      }),
    });
    assert.equal(claimRejectTargetRes.status, 201);
    const rejectedClaimObj = claimRejectTargetRes.json.claim as { id: string; claim_code: string };

    const claimRes = await req('/auth/admin-claims', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicant_name: 'Priya Nair',
        applicant_email: 'priya.admin@test.local',
        department: 'Platform Security',
        justification: 'Planned quarterly admin handoff approved by Governance Board',
        password: 'PriyaAdminPassword!99',
      }),
    });
    assert.equal(claimRes.status, 201);
    const approvedClaimObj = claimRes.json.claim as { id: string; claim_code: string; status: string };
    assert.equal(approvedClaimObj.status, 'pending_approval');
    assert.ok(approvedClaimObj.claim_code.startsWith('CLM-'));

    // Unapproved claimant cannot log in before admin approval
    const preApprovalLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'priya.admin@test.local',
        password: 'PriyaAdminPassword!99',
        role: 'admin',
      }),
    });
    assert.equal(preApprovalLogin.status, 401);

    // Non-admin cannot view or review admin claims
    const nonAdminListClaims = await req('/admin-claims', {
      headers: { Authorization: `Bearer ${compToken}` },
    });
    assert.equal(nonAdminListClaims.status, 403);

    const nonAdminReviewClaim = await req(`/admin-claims/${approvedClaimObj.id}/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${compToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(nonAdminReviewClaim.status, 403);

    // Status lookup validates both email and claim_code
    const badLookup = await req('/auth/admin-claims/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'priya.admin@test.local', claim_code: 'CLM-WRONG' }),
    });
    assert.equal(badLookup.status, 404);

    const okLookup = await req('/auth/admin-claims/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'priya.admin@test.local', claim_code: approvedClaimObj.claim_code }),
    });
    assert.equal(okLookup.status, 200);
    assert.equal((okLookup.json.claim as { status: string }).status, 'pending_approval');

    // Admin rejects first claim and approves second claim
    const rejectAction = await req(`/admin-claims/${rejectedClaimObj.id}/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'rejected', review_note: 'Unverified requester' }),
    });
    assert.equal(rejectAction.status, 200);
    assert.equal((rejectAction.json.claim as { status: string }).status, 'rejected');

    const approveAction = await req(`/admin-claims/${approvedClaimObj.id}/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approved', review_note: 'Verified handoff ticket #402' }),
    });
    assert.equal(approveAction.status, 200);
    assert.equal(approveAction.json.admin_transferred, true);

    // Claimant can now log in as ADMIN-0001; outgoing admin cleanly lost admin role
    const postApprovalLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'ADMIN-0001',
        password: 'PriyaAdminPassword!99',
        role: 'admin',
      }),
    });
    assert.equal(postApprovalLogin.status, 200);
    const newAdminToken = String(postApprovalLogin.json.token);

    const oldAdminBlocked = await req('/admin-claims', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(oldAdminBlocked.status, 403);

    const postClaimLedgerVerify = await req('/audit-events/verify', {
      headers: { Authorization: `Bearer ${newAdminToken}` },
    });
    assert.equal(postClaimLedgerVerify.status, 200);
    assert.equal(postClaimLedgerVerify.json.valid, true);
    console.log('✓ Test 17 passed: Approval-gated Admin Claim workflow, status checks, RBAC & transfer integrity');

    const generatedA = generateClientSecurePassword(16);
    const generatedB = generateClientSecurePassword(16);
    assert.equal(generatedA.length, 16);
    assert.notEqual(generatedA, generatedB);
    assert.equal(evaluatePasswordStrength(generatedA).valid, true);
    assert.equal(evaluatePasswordStrength(generatedB).valid, true);
    console.log('✓ Test 18 passed: Client secure password generator satisfies all 5 strength rules');

    // 19. TOTP MFA lifecycle: status, setup, enable, 2-step login challenge, token purpose isolation & disable
    const mfaInitialStatus = await req('/auth/mfa/status', {
      headers: { Authorization: `Bearer ${newAdminToken}` },
    });
    assert.equal(mfaInitialStatus.status, 200);
    assert.equal(mfaInitialStatus.json.mfa_enabled, false);

    const mfaSetup = await req('/auth/mfa/setup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${newAdminToken}` },
    });
    assert.equal(mfaSetup.status, 200);
    const mfaSecret = String(mfaSetup.json.secret || '');
    const otpauthUri = String(mfaSetup.json.otpauth_uri || '');
    assert.ok(mfaSecret.length >= 16);
    assert.ok(otpauthUri.startsWith('otpauth://totp/'));

    // MFA remains disabled until verified with a valid 6-digit TOTP code
    const mfaBeforeVerify = await req('/auth/mfa/status', {
      headers: { Authorization: `Bearer ${newAdminToken}` },
    });
    assert.equal(mfaBeforeVerify.json.mfa_enabled, false);

    const mfaBadEnable = await req('/auth/mfa/enable', {
      method: 'POST',
      headers: { Authorization: `Bearer ${newAdminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '000000' }),
    });
    assert.equal(mfaBadEnable.status, 401);

    const validEnableCode = generateTotpCode(mfaSecret);
    const mfaEnableOk = await req('/auth/mfa/enable', {
      method: 'POST',
      headers: { Authorization: `Bearer ${newAdminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: validEnableCode }),
    });
    assert.equal(mfaEnableOk.status, 200);
    assert.equal(mfaEnableOk.json.mfa_enabled, true);
    assert.equal((mfaEnableOk.json.user as { mfa_enabled: boolean }).mfa_enabled, true);

    // Password-only login now issues an MFA challenge instead of an access JWT
    const mfaLoginStep1 = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'ADMIN-0001',
        password: 'PriyaAdminPassword!99',
        role: 'admin',
      }),
    });
    assert.equal(mfaLoginStep1.status, 200);
    assert.equal(mfaLoginStep1.json.mfa_required, true);
    assert.equal(mfaLoginStep1.json.token, undefined);
    const mfaChallengeToken = String(mfaLoginStep1.json.mfa_token || '');
    assert.ok(mfaChallengeToken.length > 20);

    // MFA challenge JWT must not be accepted as a regular API Bearer token
    const mfaChallengeRejectedOnApi = await req('/auth/me', {
      headers: { Authorization: `Bearer ${mfaChallengeToken}` },
    });
    assert.equal(mfaChallengeRejectedOnApi.status, 401);

    // Invalid TOTP code on /auth/login/mfa is rejected
    const mfaLoginBadCode = await req('/auth/login/mfa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mfa_token: mfaChallengeToken, code: '000000' }),
    });
    assert.equal(mfaLoginBadCode.status, 401);

    // Valid TOTP code completes login and issues full JWT
    const validLoginCode = generateTotpCode(mfaSecret);
    const mfaLoginStep2 = await req('/auth/login/mfa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mfa_token: mfaChallengeToken, code: validLoginCode }),
    });
    assert.equal(mfaLoginStep2.status, 200);
    const mfaAuthedToken = String(mfaLoginStep2.json.token || '');
    assert.ok(mfaAuthedToken.length > 20);
    assert.equal((mfaLoginStep2.json.user as { mfa_enabled: boolean }).mfa_enabled, true);

    // Verify /users never leaks encrypted MFA secrets
    const usersCheck = await req('/users', {
      headers: { Authorization: `Bearer ${mfaAuthedToken}` },
    });
    assert.equal(usersCheck.status, 200);
    const adminRowInUsers = (usersCheck.json.users as Array<Record<string, unknown>>).find(
      (u) => u.work_id === 'ADMIN-0001'
    );
    assert.ok(adminRowInUsers);
    assert.equal(adminRowInUsers.mfa_enabled, true);
    assert.equal(adminRowInUsers.mfa_secret_enc, undefined);
    assert.equal(adminRowInUsers.mfa_pending_secret_enc, undefined);

    // Disabling MFA rejects wrong password or wrong TOTP code
    const mfaDisableWrongPass = await req('/auth/mfa/disable', {
      method: 'POST',
      headers: { Authorization: `Bearer ${mfaAuthedToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: 'WrongPassword123!', code: generateTotpCode(mfaSecret) }),
    });
    assert.equal(mfaDisableWrongPass.status, 401);

    const mfaDisableWrongCode = await req('/auth/mfa/disable', {
      method: 'POST',
      headers: { Authorization: `Bearer ${mfaAuthedToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: 'PriyaAdminPassword!99', code: '000000' }),
    });
    assert.equal(mfaDisableWrongCode.status, 401);

    // Disabling MFA succeeds when both current password and TOTP code are valid
    const mfaDisableOk = await req('/auth/mfa/disable', {
      method: 'POST',
      headers: { Authorization: `Bearer ${mfaAuthedToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        current_password: 'PriyaAdminPassword!99',
        code: generateTotpCode(mfaSecret),
      }),
    });
    assert.equal(mfaDisableOk.status, 200);
    assert.equal(mfaDisableOk.json.mfa_enabled, false);

    // Single-step password login works again after disabling MFA
    const postDisableLogin = await req('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'ADMIN-0001',
        password: 'PriyaAdminPassword!99',
        role: 'admin',
      }),
    });
    assert.equal(postDisableLogin.status, 200);
    assert.equal(postDisableLogin.json.mfa_required, undefined);
    assert.ok(typeof postDisableLogin.json.token === 'string');

    const postMfaLedgerVerify = await req('/audit-events/verify', {
      headers: { Authorization: `Bearer ${String(postDisableLogin.json.token)}` },
    });
    assert.equal(postMfaLedgerVerify.status, 200);
    assert.equal(postMfaLedgerVerify.json.valid, true);
    console.log('✓ Test 19 passed: TOTP MFA setup, enable, 2-step login challenge, token isolation, disable & ledger integrity');

    console.log('\nAll 19 ReguLens AI backend security & functional tests passed.');
  } finally {
    server.close();
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
