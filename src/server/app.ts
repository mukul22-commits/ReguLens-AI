import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  PROFESSION_OPTIONS,
  getRiskBand,
  type AiCandidateObligation,
  type AuthUser,
  type UserRole,
} from '../types/grc.js';
import { evaluatePasswordStrength } from '../lib/passwordPolicy.js';
import { recordAuditEvent, verifyAuditLedgerIntegrity } from './auditLedger.js';
import {
  createAuthMiddleware,
  generateStrongPassword,
  generateUniqueWorkId,
  hashPassword,
  requireRoles,
  signAuthToken,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.js';
import {
  buildOtpAuthUri,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpSecret,
  verifyTotpCode,
} from './totp.js';
import {
  compareRegulatoryVersions,
  computeLineDiff,
  extractDocumentText,
  parseRegulatorySections,
} from './diffEngine.js';
import { runGroundedSynthesis } from './aiAssistant.js';
import {
  DEFAULT_TENANT_ID,
  ensureBaseFrameworkCatalog,
  seedAdvancedGrcModules,
  seedSampleGrcCorpus,
} from './seed.js';
import {
  readPrivateObject,
  storePrivateObject,
  validateUploadMetadata,
  verifyPrivateObjectHash,
} from './vault.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export function createApiRouter(db: Database.Database): express.Router {
  ensureBaseFrameworkCatalog(db);
  const existingUsersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (existingUsersCount > 0) {
    seedAdvancedGrcModules(db, DEFAULT_TENANT_ID, 'System Administrator');
  }

  const router = express.Router();
  router.use(express.json({ limit: '2mb' }));

  const requireAuth = createAuthMiddleware(db);

  // Health & bootstrap status
  router.get('/health', (_req, res) => {
    const userCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    const aiKey = process.env.GEMINI_API_KEY;
    const geminiConfigured = Boolean(
      process.env.AI_ENABLED !== 'false' && aiKey && aiKey !== 'MY_GEMINI_API_KEY' && aiKey.trim().length > 10
    );
    res.json({
      status: 'ok',
      service: 'regulens-ai-api',
      needs_bootstrap: userCount === 0,
      ai_enabled: process.env.AI_ENABLED !== 'false',
      gemini_configured: geminiConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  // First-run workspace bootstrap (creates initial Admin + optional team roles + optional sample corpus)
  router.post('/auth/bootstrap', (req, res) => {
    const existingCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    if (existingCount > 0) {
      res.status(409).json({ error: 'Workspace has already been initialized. Please sign in.' });
      return;
    }

    const {
      adminEmail,
      adminName,
      adminPassword,
      createTeamAccounts,
      complianceEmail,
      auditorEmail,
      teamPassword,
      initializeSampleCorpus,
    } = req.body as {
      adminEmail?: string;
      adminName?: string;
      adminPassword?: string;
      createTeamAccounts?: boolean;
      complianceEmail?: string;
      auditorEmail?: string;
      teamPassword?: string;
      initializeSampleCorpus?: boolean;
    };

    if (!adminEmail || !adminPassword) {
      res.status(400).json({ error: 'Admin email and password are required.' });
      return;
    }
    const adminPwCheck = evaluatePasswordStrength(adminPassword);
    if (!adminPwCheck.valid) {
      res.status(400).json({ error: adminPwCheck.error });
      return;
    }

    const normalizedAdminEmail = adminEmail.trim().toLowerCase();
    const adminId = crypto.randomUUID();
    const now = new Date().toISOString();
    const adminCred = hashPassword(adminPassword);
    const adminWorkId = 'ADMIN-0001';
    const adminFullName = (adminName || 'System Administrator').trim();

    db.prepare(`
      INSERT INTO users (
        id, tenant_id, work_id, email, full_name, role, profession, department,
        must_change_password, password_hash, password_salt, active, created_at
      ) VALUES (?, ?, ?, ?, ?, 'admin', 'System Administrator', 'Platform Security & Governance', 0, ?, ?, 1, ?)
    `).run(
      adminId,
      DEFAULT_TENANT_ID,
      adminWorkId,
      normalizedAdminEmail,
      adminFullName,
      adminCred.hash,
      adminCred.salt,
      now
    );

    const adminUser: AuthUser = {
      id: adminId,
      tenant_id: DEFAULT_TENANT_ID,
      work_id: adminWorkId,
      email: normalizedAdminEmail,
      full_name: adminFullName,
      role: 'admin',
      profession: 'System Administrator',
      department: 'Platform Security & Governance',
      must_change_password: 0,
      active: 1,
      mfa_enabled: false,
      created_at: now,
    };

    recordAuditEvent(db, {
      tenantId: DEFAULT_TENANT_ID,
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      actorRole: adminUser.role,
      action: 'workspace.bootstrapped',
      resourceType: 'user',
      resourceId: adminUser.id,
      afterState: { email: adminUser.email, work_id: adminWorkId, role: 'admin' },
    });

    const createdUsers: AuthUser[] = [adminUser];

    if (createTeamAccounts) {
      const sharedTeamPass = teamPassword && teamPassword.length >= 8 ? teamPassword : adminPassword;
      const compEmail = (complianceEmail || 'compliance@meridian.local').trim().toLowerCase();
      const audEmail = (auditorEmail || 'auditor@meridian.local').trim().toLowerCase();

      if (compEmail !== normalizedAdminEmail) {
        const compId = crypto.randomUUID();
        const compCred = hashPassword(sharedTeamPass);
        db.prepare(`
          INSERT INTO users (
            id, tenant_id, work_id, email, full_name, role, profession, department,
            must_change_password, password_hash, password_salt, active, created_at
          ) VALUES (?, ?, 'COMP-1001', ?, 'Elena Vance', 'compliance_officer', 'Compliance Officer', 'Regulatory Compliance', 0, ?, ?, 1, ?)
        `).run(compId, DEFAULT_TENANT_ID, compEmail, compCred.hash, compCred.salt, now);
        createdUsers.push({
          id: compId,
          tenant_id: DEFAULT_TENANT_ID,
          work_id: 'COMP-1001',
          email: compEmail,
          full_name: 'Elena Vance',
          role: 'compliance_officer',
          profession: 'Compliance Officer',
          department: 'Regulatory Compliance',
          must_change_password: 0,
          active: 1,
          mfa_enabled: false,
          created_at: now,
        });
      }

      if (audEmail !== normalizedAdminEmail && audEmail !== compEmail) {
        const audId = crypto.randomUUID();
        const audCred = hashPassword(sharedTeamPass);
        db.prepare(`
          INSERT INTO users (
            id, tenant_id, work_id, email, full_name, role, profession, department,
            must_change_password, password_hash, password_salt, active, created_at
          ) VALUES (?, ?, 'AUD-1002', ?, 'Julian Mercer', 'lead_auditor', 'Lead / Internal Auditor', 'Internal Audit & Assurance', 0, ?, ?, 1, ?)
        `).run(audId, DEFAULT_TENANT_ID, audEmail, audCred.hash, audCred.salt, now);
        createdUsers.push({
          id: audId,
          tenant_id: DEFAULT_TENANT_ID,
          work_id: 'AUD-1002',
          email: audEmail,
          full_name: 'Julian Mercer',
          role: 'lead_auditor',
          profession: 'Lead / Internal Auditor',
          department: 'Internal Audit & Assurance',
          must_change_password: 0,
          active: 1,
          mfa_enabled: false,
          created_at: now,
        });
      }
    }

    if (initializeSampleCorpus !== false) {
      seedSampleGrcCorpus(db, {
        id: adminUser.id,
        email: adminUser.email,
        role: adminUser.role,
        fullName: adminUser.full_name,
      });
    }

    const token = signAuthToken(adminUser);
    res.status(201).json({ token, user: adminUser, team_accounts: createdUsers });
  });

  // Login (supports Work ID or Email + Password, with optional role portal enforcement and TOTP MFA challenge)
  router.post('/auth/login', (req, res) => {
    const { identifier, email, password, role, totp_code } = req.body as {
      identifier?: string;
      email?: string;
      password?: string;
      role?: UserRole;
      totp_code?: string;
    };
    const rawIdentifier = (identifier || email || '').trim();
    if (!rawIdentifier || !password) {
      res.status(400).json({ error: 'Work ID (or Email) and password are required.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ? OR UPPER(work_id) = ?')
      .get(rawIdentifier.toLowerCase(), rawIdentifier.toUpperCase()) as
      | (Omit<AuthUser, 'mfa_enabled'> & {
          password_hash: string;
          password_salt: string;
          mfa_enabled?: number | boolean;
          mfa_secret_enc?: string | null;
        })
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash, row.password_salt)) {
      res.status(401).json({ error: 'Invalid Work ID / email or password.' });
      return;
    }

    if (row.active !== 1) {
      res.status(403).json({ error: 'Account is deactivated. Contact the System Administrator.' });
      return;
    }

    if (role && row.role !== role) {
      res.status(403).json({
        error: `Role mismatch: these credentials belong to "${row.profession}", not the selected login role.`,
      });
      return;
    }

    const mfaEnabled = Boolean(row.mfa_enabled);
    if (mfaEnabled) {
      if (!totp_code || totp_code.trim().length === 0) {
        const mfaToken = signMfaChallengeToken(row.id, row.tenant_id);
        res.json({
          mfa_required: true,
          mfa_token: mfaToken,
          user_preview: {
            work_id: row.work_id,
            email: row.email,
            full_name: row.full_name,
            profession: row.profession,
          },
        });
        return;
      }

      if (!row.mfa_secret_enc) {
        res.status(500).json({ error: 'MFA configuration is incomplete for this account.' });
        return;
      }

      const secret = decryptMfaSecret(row.mfa_secret_enc, row.id);
      if (!verifyTotpCode(secret, totp_code)) {
        res.status(401).json({ error: 'Invalid 6-digit authenticator code.' });
        return;
      }
    }

    const user: AuthUser = {
      id: row.id,
      tenant_id: row.tenant_id,
      work_id: row.work_id,
      email: row.email,
      full_name: row.full_name,
      role: row.role,
      profession: row.profession,
      department: row.department,
      must_change_password: row.must_change_password ?? 0,
      active: row.active,
      mfa_enabled: mfaEnabled,
      created_at: row.created_at,
    };

    recordAuditEvent(db, {
      tenantId: user.tenant_id,
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: user.id,
      payload: {
        work_id: user.work_id,
        profession: user.profession,
        role_portal: role || user.role,
        mfa_verified: mfaEnabled,
      },
    });

    const token = signAuthToken(user);
    res.json({ token, user });
  });

  // Second-factor TOTP verification for accounts with mfa_enabled = true
  router.post('/auth/login/mfa', (req, res) => {
    const { mfa_token, code } = req.body as { mfa_token?: string; code?: string };
    if (!mfa_token || !code) {
      res.status(400).json({ error: 'MFA challenge token and 6-digit code are required.' });
      return;
    }

    const challenge = verifyMfaChallengeToken(mfa_token);
    if (!challenge) {
      res.status(401).json({ error: 'MFA verification session expired. Please sign in with your password again.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE id = ? AND tenant_id = ?')
      .get(challenge.sub, challenge.tenant_id) as
      | (Omit<AuthUser, 'mfa_enabled'> & {
          mfa_enabled?: number | boolean;
          mfa_secret_enc?: string | null;
        })
      | undefined;

    if (!row || row.active !== 1 || !row.mfa_enabled || !row.mfa_secret_enc) {
      res.status(401).json({ error: 'Account is inactive or MFA is no longer active.' });
      return;
    }

    const secret = decryptMfaSecret(row.mfa_secret_enc, row.id);
    if (!verifyTotpCode(secret, code)) {
      res.status(401).json({ error: 'Invalid 6-digit authenticator code. Check your device clock and try again.' });
      return;
    }

    const user: AuthUser = {
      id: row.id,
      tenant_id: row.tenant_id,
      work_id: row.work_id,
      email: row.email,
      full_name: row.full_name,
      role: row.role,
      profession: row.profession,
      department: row.department,
      must_change_password: row.must_change_password ?? 0,
      active: row.active,
      mfa_enabled: true,
      created_at: row.created_at,
    };

    recordAuditEvent(db, {
      tenantId: user.tenant_id,
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: user.id,
      payload: {
        work_id: user.work_id,
        profession: user.profession,
        mfa_verified: true,
      },
    });

    const token = signAuthToken(user);
    res.json({ token, user });
  });

  // Self-registration disabled: strictly single Admin provisions all profession/work accounts
  router.post('/auth/register', (_req, res) => {
    res.status(403).json({
      error:
        'Public self-registration is disabled. Only the single System Administrator can issue Work IDs and passwords based on work role and profession.',
    });
  });

  // Submit an Admin Account Claim Request (requires approval from the active System Administrator)
  router.post('/auth/admin-claims', (req, res) => {
    const userCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    if (userCount === 0) {
      res.status(409).json({
        error: 'Workspace has not been initialized yet. Use First-Run Admin Setup to establish ADMIN-0001.',
      });
      return;
    }

    const { applicant_name, applicant_email, department, justification, password } = req.body as {
      applicant_name?: string;
      applicant_email?: string;
      department?: string;
      justification?: string;
      password?: string;
    };

    const cleanName = (applicant_name || '').trim();
    const cleanEmail = (applicant_email || '').trim().toLowerCase();
    const cleanDepartment = (department || 'Platform Security & Governance').trim();
    const cleanJustification = (justification || '').trim();

    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Full name (at least 2 characters) is required.' });
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'A valid work email address is required.' });
      return;
    }
    if (cleanJustification.length < 8) {
      res.status(400).json({ error: 'Please provide a clear justification (at least 8 characters) for claiming the Admin account.' });
      return;
    }
    if (!password) {
      res.status(400).json({ error: 'A strong password is required for the Admin claim request.' });
      return;
    }

    const pwCheck = evaluatePasswordStrength(password);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const existingPending = db
      .prepare(
        "SELECT id FROM admin_claim_requests WHERE tenant_id = ? AND LOWER(applicant_email) = ? AND status = 'pending_approval'"
      )
      .get(DEFAULT_TENANT_ID, cleanEmail) as { id: string } | undefined;

    if (existingPending) {
      res.status(409).json({
        error: 'An admin claim request for this email is already pending administrator approval.',
      });
      return;
    }

    const id = crypto.randomUUID();
    const claimCode = `CLM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const cred = hashPassword(password);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO admin_claim_requests (
        id, tenant_id, claim_code, applicant_name, applicant_email, department,
        justification, password_hash, password_salt, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?)
    `).run(
      id,
      DEFAULT_TENANT_ID,
      claimCode,
      cleanName,
      cleanEmail,
      cleanDepartment || 'Platform Security & Governance',
      cleanJustification,
      cred.hash,
      cred.salt,
      now
    );

    recordAuditEvent(db, {
      tenantId: DEFAULT_TENANT_ID,
      actorId: `claimant:${id}`,
      actorEmail: cleanEmail,
      actorRole: 'applicant',
      action: 'admin.claim_requested',
      resourceType: 'admin_claim_request',
      resourceId: id,
      afterState: {
        claim_code: claimCode,
        applicant_email: cleanEmail,
        applicant_name: cleanName,
        status: 'pending_approval',
      },
    });

    res.status(201).json({
      claim: {
        id,
        tenant_id: DEFAULT_TENANT_ID,
        claim_code: claimCode,
        applicant_name: cleanName,
        applicant_email: cleanEmail,
        department: cleanDepartment || 'Platform Security & Governance',
        justification: cleanJustification,
        status: 'pending_approval',
        reviewer_id: null,
        reviewer_email: null,
        review_note: '',
        reviewed_at: null,
        created_at: now,
      },
    });
  });

  // Check Admin Claim Approval status using Email + Claim Reference Code
  router.post('/auth/admin-claims/status', (req, res) => {
    const { email, claim_code } = req.body as { email?: string; claim_code?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanCode = (claim_code || '').trim().toUpperCase();

    if (!cleanEmail || !cleanCode) {
      res.status(400).json({ error: 'Work email and Claim Reference Code are required.' });
      return;
    }

    const claim = db
      .prepare(
        `SELECT id, tenant_id, claim_code, applicant_name, applicant_email, department, justification,
                status, reviewer_id, reviewer_email, review_note, reviewed_at, created_at
         FROM admin_claim_requests
         WHERE LOWER(applicant_email) = ? AND UPPER(claim_code) = ?`
      )
      .get(cleanEmail, cleanCode);

    if (!claim) {
      res.status(404).json({ error: 'No admin claim request found matching that email and claim code.' });
      return;
    }

    res.json({ claim });
  });

  router.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const { current_password, new_password } = req.body as {
      current_password?: string;
      new_password?: string;
    };
    if (!current_password || !new_password) {
      res.status(400).json({ error: 'current_password and new_password are required.' });
      return;
    }
    const newPwCheck = evaluatePasswordStrength(new_password);
    if (!newPwCheck.valid) {
      res.status(400).json({ error: newPwCheck.error });
      return;
    }

    const row = db
      .prepare('SELECT id, password_hash, password_salt FROM users WHERE id = ? AND tenant_id = ?')
      .get(req.user!.id, req.user!.tenant_id) as
      | { id: string; password_hash: string; password_salt: string }
      | undefined;
    if (!row || !verifyPassword(current_password, row.password_hash, row.password_salt)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextCred = hashPassword(new_password);
    db.prepare(
      'UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0 WHERE id = ? AND tenant_id = ?'
    ).run(nextCred.hash, nextCred.salt, req.user!.id, req.user!.tenant_id);

    recordAuditEvent(db, {
      tenantId: req.user!.tenant_id,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'auth.password_changed',
      resourceType: 'user',
      resourceId: req.user!.id,
    });

    res.json({ updated: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Self-service TOTP MFA status, setup, enable, and disable routes
  router.get('/auth/mfa/status', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ mfa_enabled: Boolean(req.user!.mfa_enabled) });
  });

  router.post('/auth/mfa/setup', requireAuth, (req: AuthenticatedRequest, res) => {
    const secret = generateTotpSecret(20);
    const encryptedPending = encryptMfaSecret(secret, req.user!.id);

    db.prepare('UPDATE users SET mfa_pending_secret_enc = ? WHERE id = ? AND tenant_id = ?').run(
      encryptedPending,
      req.user!.id,
      req.user!.tenant_id
    );

    const otpauthUri = buildOtpAuthUri({
      issuer: 'ReguLens AI',
      accountName: req.user!.email,
      secret,
      digits: 6,
      periodSeconds: 30,
    });

    recordAuditEvent(db, {
      tenantId: req.user!.tenant_id,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'auth.mfa_setup_initiated',
      resourceType: 'user',
      resourceId: req.user!.id,
    });

    res.json({
      secret,
      otpauth_uri: otpauthUri,
      issuer: 'ReguLens AI',
      account_name: req.user!.email,
      period_seconds: 30,
      digits: 6,
    });
  });

  router.post('/auth/mfa/enable', requireAuth, (req: AuthenticatedRequest, res) => {
    const { code } = req.body as { code?: string };
    if (!code || code.trim().length === 0) {
      res.status(400).json({ error: '6-digit verification code from your authenticator app is required.' });
      return;
    }

    const row = db
      .prepare('SELECT mfa_pending_secret_enc FROM users WHERE id = ? AND tenant_id = ?')
      .get(req.user!.id, req.user!.tenant_id) as { mfa_pending_secret_enc: string | null } | undefined;

    if (!row || !row.mfa_pending_secret_enc) {
      res.status(400).json({ error: 'No pending MFA setup found. Generate a new setup secret first.' });
      return;
    }

    const secret = decryptMfaSecret(row.mfa_pending_secret_enc, req.user!.id);
    if (!verifyTotpCode(secret, code)) {
      res.status(401).json({ error: 'Invalid 6-digit verification code. Verify the code and try again.' });
      return;
    }

    db.prepare(
      'UPDATE users SET mfa_enabled = 1, mfa_secret_enc = mfa_pending_secret_enc, mfa_pending_secret_enc = NULL WHERE id = ? AND tenant_id = ?'
    ).run(req.user!.id, req.user!.tenant_id);

    const updatedUser: AuthUser = {
      ...req.user!,
      mfa_enabled: true,
    };

    recordAuditEvent(db, {
      tenantId: req.user!.tenant_id,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'auth.mfa_enabled',
      resourceType: 'user',
      resourceId: req.user!.id,
      afterState: { mfa_enabled: true },
    });

    res.json({ mfa_enabled: true, user: updatedUser });
  });

  router.post('/auth/mfa/disable', requireAuth, (req: AuthenticatedRequest, res) => {
    const { current_password, code } = req.body as { current_password?: string; code?: string };
    if (!current_password || !code) {
      res.status(400).json({ error: 'Current password and 6-digit authenticator code are required to disable MFA.' });
      return;
    }

    const row = db
      .prepare(
        'SELECT password_hash, password_salt, mfa_enabled, mfa_secret_enc FROM users WHERE id = ? AND tenant_id = ?'
      )
      .get(req.user!.id, req.user!.tenant_id) as
      | {
          password_hash: string;
          password_salt: string;
          mfa_enabled: number | boolean;
          mfa_secret_enc: string | null;
        }
      | undefined;

    if (!row || !verifyPassword(current_password, row.password_hash, row.password_salt)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    if (!row.mfa_enabled || !row.mfa_secret_enc) {
      res.status(409).json({ error: 'MFA is not currently enabled on this account.' });
      return;
    }

    const secret = decryptMfaSecret(row.mfa_secret_enc, req.user!.id);
    if (!verifyTotpCode(secret, code)) {
      res.status(401).json({ error: 'Invalid 6-digit authenticator code.' });
      return;
    }

    db.prepare(
      'UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL, mfa_pending_secret_enc = NULL WHERE id = ? AND tenant_id = ?'
    ).run(req.user!.id, req.user!.tenant_id);

    const updatedUser: AuthUser = {
      ...req.user!,
      mfa_enabled: false,
    };

    recordAuditEvent(db, {
      tenantId: req.user!.tenant_id,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'auth.mfa_disabled',
      resourceType: 'user',
      resourceId: req.user!.id,
      beforeState: { mfa_enabled: true },
      afterState: { mfa_enabled: false },
    });

    res.json({ mfa_enabled: false, user: updatedUser });
  });

  // Admin: Single-Admin User & Profession Credential Governance
  router.get('/users', requireAuth, requireRoles(db, ['admin']), (req: AuthenticatedRequest, res) => {
    const rawUsers = db
      .prepare(
        `SELECT id, tenant_id, work_id, email, full_name, role, profession, department, must_change_password, active, mfa_enabled, created_at
         FROM users WHERE tenant_id = ? ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at DESC`
      )
      .all(req.user!.tenant_id) as Array<Omit<AuthUser, 'mfa_enabled'> & { mfa_enabled?: number | boolean }>;
    const users = rawUsers.map((u) => ({
      ...u,
      mfa_enabled: Boolean(u.mfa_enabled),
    }));
    res.json({ users });
  });

  router.post('/users', requireAuth, requireRoles(db, ['admin']), (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const {
      email,
      full_name,
      role,
      profession,
      department,
      password,
      require_password_change,
    } = req.body as {
      email?: string;
      full_name?: string;
      role?: UserRole;
      profession?: string;
      department?: string;
      password?: string;
      require_password_change?: boolean;
    };

    if (!email || !full_name || !role) {
      res.status(400).json({ error: 'email, full_name, and work role are required.' });
      return;
    }

    if (role === 'admin') {
      res.status(403).json({
        error: 'Only one System Administrator account is permitted in the workspace.',
      });
      return;
    }

    const profMeta = PROFESSION_OPTIONS.find((p) => p.role === role);
    if (!profMeta) {
      res.status(400).json({ error: 'Invalid work role / profession selected.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'User with this email already exists.' });
      return;
    }

    if (password && password.trim().length > 0) {
      const customPwCheck = evaluatePasswordStrength(password.trim());
      if (!customPwCheck.valid) {
        res.status(400).json({ error: customPwCheck.error });
        return;
      }
    }

    const issuedPassword =
      password && password.trim().length > 0 ? password.trim() : generateStrongPassword(14);
    const workId = generateUniqueWorkId(db, tenantId, profMeta.workIdPrefix);
    const resolvedProfession = (profession || profMeta.profession).trim();
    const resolvedDepartment = (department || profMeta.department).trim();
    const mustChange = require_password_change !== false ? 1 : 0;

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const cred = hashPassword(issuedPassword);

    db.prepare(`
      INSERT INTO users (
        id, tenant_id, work_id, email, full_name, role, profession, department,
        must_change_password, password_hash, password_salt, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id,
      tenantId,
      workId,
      normalizedEmail,
      full_name.trim(),
      role,
      resolvedProfession,
      resolvedDepartment,
      mustChange,
      cred.hash,
      cred.salt,
      now
    );

    recordAuditEvent(db, {
      tenantId,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'user.provisioned',
      resourceType: 'user',
      resourceId: id,
      afterState: {
        work_id: workId,
        email: normalizedEmail,
        role,
        profession: resolvedProfession,
        department: resolvedDepartment,
      },
    });

    res.status(201).json({
      user: {
        id,
        tenant_id: tenantId,
        work_id: workId,
        email: normalizedEmail,
        full_name: full_name.trim(),
        role,
        profession: resolvedProfession,
        department: resolvedDepartment,
        must_change_password: mustChange,
        active: 1,
        mfa_enabled: false,
        created_at: now,
      },
      generated_work_id: workId,
      generated_password: issuedPassword,
    });
  });

  router.post(
    '/users/:id/rotate-credentials',
    requireAuth,
    requireRoles(db, ['admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const target = db
        .prepare('SELECT id, work_id, email, full_name, role FROM users WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as
        | { id: string; work_id: string | null; email: string; full_name: string; role: UserRole }
        | undefined;

      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (target.role === 'admin') {
        res.status(403).json({
          error: 'The single Administrator account uses self-service password change rather than rotation.',
        });
        return;
      }

      const freshPassword = generateStrongPassword(14);
      const cred = hashPassword(freshPassword);
      db.prepare(
        'UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 1 WHERE id = ? AND tenant_id = ?'
      ).run(cred.hash, cred.salt, target.id, tenantId);

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'user.credentials_rotated',
        resourceType: 'user',
        resourceId: target.id,
        payload: { work_id: target.work_id, email: target.email },
      });

      res.json({
        id: target.id,
        work_id: target.work_id,
        email: target.email,
        generated_password: freshPassword,
      });
    }
  );

  router.patch(
    '/users/:id/status',
    requireAuth,
    requireRoles(db, ['admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { active } = req.body as { active?: boolean | number };
      const target = db
        .prepare('SELECT id, email, role, active FROM users WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as { id: string; email: string; role: UserRole; active: number } | undefined;

      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (target.role === 'admin') {
        res.status(403).json({ error: 'The sole System Administrator account cannot be deactivated.' });
        return;
      }

      const nextActive = active ? 1 : 0;
      db.prepare('UPDATE users SET active = ? WHERE id = ? AND tenant_id = ?').run(
        nextActive,
        target.id,
        tenantId
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'user.status_updated',
        resourceType: 'user',
        resourceId: target.id,
        beforeState: { active: target.active },
        afterState: { active: nextActive },
      });

      res.json({ updated: true, active: nextActive });
    }
  );

  // Admin: List and review pending/historical Admin Claim Requests
  router.get('/admin-claims', requireAuth, requireRoles(db, ['admin']), (req: AuthenticatedRequest, res) => {
    const claims = db
      .prepare(
        `SELECT id, tenant_id, claim_code, applicant_name, applicant_email, department, justification,
                status, reviewer_id, reviewer_email, review_note, reviewed_at, created_at
         FROM admin_claim_requests
         WHERE tenant_id = ?
         ORDER BY CASE WHEN status = 'pending_approval' THEN 0 ELSE 1 END, created_at DESC`
      )
      .all(req.user!.tenant_id);
    res.json({ claims });
  });

  router.post(
    '/admin-claims/:id/review',
    requireAuth,
    requireRoles(db, ['admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { decision, review_note } = req.body as {
        decision?: 'approved' | 'rejected';
        review_note?: string;
      };

      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: "decision must be 'approved' or 'rejected'." });
        return;
      }

      const claimRow = db
        .prepare('SELECT * FROM admin_claim_requests WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as
        | {
            id: string;
            tenant_id: string;
            claim_code: string;
            applicant_name: string;
            applicant_email: string;
            department: string;
            justification: string;
            password_hash: string;
            password_salt: string;
            status: 'pending_approval' | 'approved' | 'rejected';
            reviewer_id: string | null;
            reviewer_email: string | null;
            review_note: string;
            reviewed_at: string | null;
            created_at: string;
          }
        | undefined;

      if (!claimRow) {
        res.status(404).json({ error: 'Admin claim request not found.' });
        return;
      }
      if (claimRow.status !== 'pending_approval') {
        res.status(409).json({ error: `Admin claim request has already been ${claimRow.status}.` });
        return;
      }

      const cleanNote = (review_note || '').trim();
      const now = new Date().toISOString();

      let adminTransferred = false;
      let newAdminId: string | null = null;

      const executeReview = db.transaction(() => {
        const updateRes = db
          .prepare(
            `UPDATE admin_claim_requests
             SET status = ?, reviewer_id = ?, reviewer_email = ?, review_note = ?, reviewed_at = ?
             WHERE id = ? AND tenant_id = ? AND status = 'pending_approval'`
          )
          .run(decision, req.user!.id, req.user!.email, cleanNote, now, claimRow.id, tenantId);

        if (updateRes.changes === 0) {
          throw new Error('CONFLICT_ALREADY_REVIEWED');
        }

        if (decision === 'approved') {
          const currentAdmin = db
            .prepare("SELECT id, email, work_id FROM users WHERE tenant_id = ? AND role = 'admin'")
            .get(tenantId) as { id: string; email: string; work_id: string | null } | undefined;

          const existingApplicant = db
            .prepare('SELECT id, role FROM users WHERE tenant_id = ? AND LOWER(email) = ?')
            .get(tenantId, claimRow.applicant_email.toLowerCase()) as
            | { id: string; role: UserRole }
            | undefined;

          if (currentAdmin && existingApplicant && existingApplicant.id === currentAdmin.id) {
            db.prepare(
              `UPDATE users
               SET full_name = ?, department = ?, password_hash = ?, password_salt = ?, must_change_password = 0, active = 1,
                   mfa_enabled = 0, mfa_secret_enc = NULL, mfa_pending_secret_enc = NULL
               WHERE id = ? AND tenant_id = ?`
            ).run(
              claimRow.applicant_name,
              claimRow.department,
              claimRow.password_hash,
              claimRow.password_salt,
              currentAdmin.id,
              tenantId
            );
            newAdminId = currentAdmin.id;
            adminTransferred = false;
          } else {
            if (currentAdmin) {
              const demotedWorkId = generateUniqueWorkId(db, tenantId, 'COMP');
              db.prepare(
                `UPDATE users
                 SET role = 'compliance_officer', work_id = ?, profession = 'Compliance Officer', department = 'Regulatory Compliance'
                 WHERE id = ? AND tenant_id = ?`
              ).run(demotedWorkId, currentAdmin.id, tenantId);
            }

            if (existingApplicant) {
              db.prepare(
                `UPDATE users
                 SET role = 'admin', work_id = 'ADMIN-0001', full_name = ?, profession = 'System Administrator',
                     department = ?, password_hash = ?, password_salt = ?, must_change_password = 0, active = 1,
                     mfa_enabled = 0, mfa_secret_enc = NULL, mfa_pending_secret_enc = NULL
                 WHERE id = ? AND tenant_id = ?`
              ).run(
                claimRow.applicant_name,
                claimRow.department,
                claimRow.password_hash,
                claimRow.password_salt,
                existingApplicant.id,
                tenantId
              );
              newAdminId = existingApplicant.id;
            } else {
              newAdminId = crypto.randomUUID();
              db.prepare(
                `INSERT INTO users (
                  id, tenant_id, work_id, email, full_name, role, profession, department,
                  must_change_password, password_hash, password_salt, active, created_at
                ) VALUES (?, ?, 'ADMIN-0001', ?, ?, 'admin', 'System Administrator', ?, 0, ?, ?, 1, ?)`
              ).run(
                newAdminId,
                tenantId,
                claimRow.applicant_email.toLowerCase(),
                claimRow.applicant_name,
                claimRow.department,
                claimRow.password_hash,
                claimRow.password_salt,
                now
              );
            }
            adminTransferred = Boolean(currentAdmin);
          }
        }
      });

      try {
        executeReview();
      } catch (err) {
        if (err instanceof Error && err.message === 'CONFLICT_ALREADY_REVIEWED') {
          res.status(409).json({ error: 'Admin claim request has already been reviewed.' });
          return;
        }
        throw err;
      }

      const updatedClaim = db
        .prepare(
          `SELECT id, tenant_id, claim_code, applicant_name, applicant_email, department, justification,
                  status, reviewer_id, reviewer_email, review_note, reviewed_at, created_at
           FROM admin_claim_requests WHERE id = ? AND tenant_id = ?`
        )
        .get(claimRow.id, tenantId);

      const rawCurrentUser = db
        .prepare(
          `SELECT id, tenant_id, work_id, email, full_name, role, profession, department, must_change_password, active, mfa_enabled, created_at
           FROM users WHERE id = ? AND tenant_id = ?`
        )
        .get(req.user!.id, tenantId) as Omit<AuthUser, 'mfa_enabled'> & { mfa_enabled?: number | boolean };
      const updatedCurrentUser: AuthUser = {
        ...rawCurrentUser,
        mfa_enabled: Boolean(rawCurrentUser.mfa_enabled),
      };

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: decision === 'approved' ? 'admin.claim_approved' : 'admin.claim_rejected',
        resourceType: 'admin_claim_request',
        resourceId: claimRow.id,
        beforeState: { status: 'pending_approval', claim_code: claimRow.claim_code },
        afterState: {
          status: decision,
          claim_code: claimRow.claim_code,
          applicant_email: claimRow.applicant_email,
          new_admin_id: newAdminId,
          admin_transferred: adminTransferred,
        },
        payload: { review_note: cleanNote },
      });

      res.json({
        claim: updatedClaim,
        admin_transferred: adminTransferred,
        updated_current_user: updatedCurrentUser,
      });
    }
  );

  // Dashboard Overview
  router.get('/dashboard/overview', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const sourcesCount = (db.prepare('SELECT COUNT(*) as c FROM regulatory_sources WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const versionsCount = (db.prepare('SELECT COUNT(*) as c FROM regulatory_versions WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const pendingChanges = (db.prepare("SELECT COUNT(*) as c FROM change_records WHERE tenant_id = ? AND disposition = 'pending'").get(tenantId) as { c: number }).c;
    const obligationsTotal = (db.prepare('SELECT COUNT(*) as c FROM obligations WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const obligationsActive = (db.prepare("SELECT COUNT(*) as c FROM obligations WHERE tenant_id = ? AND status IN ('active','compliant')").get(tenantId) as { c: number }).c;
    const controlsTotal = (db.prepare('SELECT COUNT(*) as c FROM framework_controls').get() as { c: number }).c;
    const mappedControls = (db.prepare('SELECT COUNT(DISTINCT control_pk) as c FROM obligation_control_mappings WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const risks = db
      .prepare('SELECT inherent_score, residual_score, residual_band, status, created_at FROM risks WHERE tenant_id = ?')
      .all(tenantId) as Array<{
        inherent_score: number;
        residual_score: number;
        residual_band: string;
        status: string;
        created_at: string;
      }>;
    const nowMs = Date.now();
    const activeHighRisks = risks.filter(
      (r) => r.residual_score >= 10 && (r.status === 'open' || r.status === 'treating')
    );
    const activeHighRiskDurations = activeHighRisks.map((r) => {
      const createdMs = Date.parse(r.created_at);
      if (Number.isNaN(createdMs)) return 0;
      return Math.max(0, (nowMs - createdMs) / 86_400_000);
    });
    const avgHighRiskDwellDays =
      activeHighRiskDurations.length > 0
        ? Number(
            (
              activeHighRiskDurations.reduce((sum, days) => sum + days, 0) /
              activeHighRiskDurations.length
            ).toFixed(1)
          )
        : 0;
    const maxHighRiskDwellDays =
      activeHighRiskDurations.length > 0
        ? Number(Math.max(...activeHighRiskDurations).toFixed(1))
        : 0;

    const evidenceTotal = (db.prepare('SELECT COUNT(*) as c FROM evidence_items WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const evidenceVerified = (db.prepare("SELECT COUNT(*) as c FROM evidence_items WHERE tenant_id = ? AND integrity_status = 'verified'").get(tenantId) as { c: number }).c;
    const openFindings = (db.prepare("SELECT COUNT(*) as c FROM audit_findings WHERE tenant_id = ? AND status != 'closed'").get(tenantId) as { c: number }).c;
    const closedFindings = (db.prepare("SELECT COUNT(*) as c FROM audit_findings WHERE tenant_id = ? AND status = 'closed'").get(tenantId) as { c: number }).c;
    const pendingAi = (db.prepare("SELECT COUNT(*) as c FROM ai_syntheses WHERE tenant_id = ? AND approval_status = 'pending_review'").get(tenantId) as { c: number }).c;
    const vendorsTotal = (db.prepare('SELECT COUNT(*) as c FROM vendors WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const vendorsCritical = (db.prepare("SELECT COUNT(*) as c FROM vendors WHERE tenant_id = ? AND criticality_tier = 'Critical'").get(tenantId) as { c: number }).c;
    const policiesTotal = (db.prepare('SELECT COUNT(*) as c FROM policies WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const pendingExceptions = (db.prepare("SELECT COUNT(*) as c FROM policy_exceptions WHERE tenant_id = ? AND status = 'pending'").get(tenantId) as { c: number }).c;
    const krisAlerting = (db.prepare("SELECT COUNT(*) as c FROM kri_metrics WHERE tenant_id = ? AND status IN ('warning','breached')").get(tenantId) as { c: number }).c;
    const activeIncidents = (db.prepare("SELECT COUNT(*) as c FROM security_incidents WHERE tenant_id = ? AND containment_status != 'closed'").get(tenantId) as { c: number }).c;
    const bcmPlansTotal = (db.prepare('SELECT COUNT(*) as c FROM bcm_plans WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const privacyRopaTotal = (db.prepare('SELECT COUNT(*) as c FROM privacy_ropa WHERE tenant_id = ?').get(tenantId) as { c: number }).c;
    const pendingAdminClaims = (
      db
        .prepare("SELECT COUNT(*) as c FROM admin_claim_requests WHERE tenant_id = ? AND status = 'pending_approval'")
        .get(tenantId) as { c: number }
    ).c;
    const ledgerStatus = verifyAuditLedgerIntegrity(db);

    res.json({
      kpis: {
        sources_count: sourcesCount,
        versions_count: versionsCount,
        pending_changes: pendingChanges,
        obligations_total: obligationsTotal,
        obligations_approved: obligationsActive,
        controls_total: controlsTotal,
        mapped_controls: mappedControls,
        high_critical_residual_risks: risks.filter((r) => r.residual_score >= 10).length,
        high_risk_open_treating_count: activeHighRisks.length,
        high_risk_open_count: activeHighRisks.filter((r) => r.status === 'open').length,
        high_risk_treating_count: activeHighRisks.filter((r) => r.status === 'treating').length,
        avg_high_risk_dwell_days: avgHighRiskDwellDays,
        max_high_risk_dwell_days: maxHighRiskDwellDays,
        total_risks: risks.length,
        evidence_total: evidenceTotal,
        evidence_verified: evidenceVerified,
        open_findings: openFindings,
        closed_findings: closedFindings,
        pending_ai_reviews: pendingAi,
        vendors_total: vendorsTotal,
        vendors_critical: vendorsCritical,
        policies_total: policiesTotal,
        pending_exceptions: pendingExceptions,
        kris_alerting: krisAlerting,
        active_incidents: activeIncidents,
        bcm_plans_total: bcmPlansTotal,
        privacy_ropa_total: privacyRopaTotal,
        pending_admin_claims: pendingAdminClaims,
        audit_events_count: ledgerStatus.total_events,
        ledger_valid: ledgerStatus.valid,
      },
    });
  });

  // Historical Risk Trend Data (aggregated by month)
  router.get('/dashboard/risk-trends', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const currentMonth = new Date().toISOString().slice(0, 7);

    // Compute live current-month risk metrics from the risks register
    const liveRisks = db
      .prepare('SELECT inherent_score, residual_score FROM risks WHERE tenant_id = ?')
      .all(tenantId) as Array<{ inherent_score: number; residual_score: number }>;

    if (liveRisks.length > 0) {
      const inhHigh = liveRisks.filter((r) => r.inherent_score >= 10).length;
      const resHigh = liveRisks.filter((r) => r.residual_score >= 10).length;
      const mod = liveRisks.filter((r) => r.residual_score >= 5 && r.residual_score <= 9).length;
      const low = liveRisks.filter((r) => r.residual_score <= 4).length;
      const avgRes = Number(
        (liveRisks.reduce((acc, r) => acc + r.residual_score, 0) / liveRisks.length).toFixed(1)
      );
      const avgInh = Number(
        (liveRisks.reduce((acc, r) => acc + r.inherent_score, 0) / liveRisks.length).toFixed(1)
      );

      db.prepare(`
        INSERT INTO risk_monthly_snapshots (
          id, tenant_id, month, inherent_high_critical_count, high_critical_count,
          moderate_count, low_count, avg_residual_score, avg_inherent_score, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(tenant_id, month) DO UPDATE SET
          inherent_high_critical_count = excluded.inherent_high_critical_count,
          high_critical_count = excluded.high_critical_count,
          moderate_count = excluded.moderate_count,
          low_count = excluded.low_count,
          avg_residual_score = excluded.avg_residual_score,
          avg_inherent_score = excluded.avg_inherent_score,
          recorded_at = excluded.recorded_at
      `).run(
        crypto.randomUUID(),
        tenantId,
        currentMonth,
        inhHigh,
        resHigh,
        mod,
        low,
        avgRes,
        avgInh,
        new Date().toISOString()
      );
    }

    const rows = db
      .prepare(
        `SELECT month, inherent_high_critical_count, high_critical_count,
                moderate_count, low_count, avg_residual_score, avg_inherent_score
         FROM risk_monthly_snapshots
         WHERE tenant_id = ?
         ORDER BY month ASC`
      )
      .all(tenantId) as Array<{
      month: string;
      inherent_high_critical_count: number;
      high_critical_count: number;
      moderate_count: number;
      low_count: number;
      avg_residual_score: number;
      avg_inherent_score: number;
    }>;

    const formatted = rows.map((row) => {
      const [y, m] = row.month.split('-');
      const d = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
      const monthLabel = Number.isNaN(d.getTime())
        ? row.month
        : d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
      return {
        ...row,
        month_label: monthLabel,
      };
    });

    function fitLinearRegression(values: number[]): { slope: number; intercept: number } {
      const n = values.length;
      if (n === 0) return { slope: 0, intercept: 0 };
      if (n === 1) return { slope: 0, intercept: values[0] };
      const meanX = (n - 1) / 2;
      const meanY = values.reduce((acc, v) => acc + v, 0) / n;
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) {
        const dx = i - meanX;
        num += dx * (values[i] - meanY);
        den += dx * dx;
      }
      const slope = den === 0 ? 0 : num / den;
      const intercept = meanY - slope * meanX;
      return { slope, intercept };
    }

    const forecastHorizon = 3;
    const countReg = fitLinearRegression(formatted.map((r) => r.high_critical_count));
    const scoreReg = fitLinearRegression(formatted.map((r) => r.avg_residual_score));

    const forecast: Array<{
      month: string;
      month_label: string;
      forecast_high_critical_count: number;
      forecast_avg_residual_score: number;
      is_forecast: true;
    }> = [];

    if (formatted.length > 0) {
      const [lastYearStr, lastMonthStr] = formatted[formatted.length - 1].month.split('-');
      const baseYear = Number(lastYearStr);
      const baseMonthIdx = Number(lastMonthStr) - 1;
      const baseX = formatted.length - 1;

      for (let step = 1; step <= forecastHorizon; step++) {
        const d = new Date(Date.UTC(baseYear, baseMonthIdx + step, 1));
        const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        const monthLabel = d.toLocaleDateString('en-US', {
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        });
        const x = baseX + step;
        const rawCount = countReg.slope * x + countReg.intercept;
        const rawScore = scoreReg.slope * x + scoreReg.intercept;
        forecast.push({
          month: ym,
          month_label: monthLabel,
          forecast_high_critical_count: Number(Math.max(0, rawCount).toFixed(1)),
          forecast_avg_residual_score: Number(Math.min(25, Math.max(0, rawScore)).toFixed(1)),
          is_forecast: true,
        });
      }
    }

    res.json({
      trends: formatted,
      forecast,
      regression: {
        high_critical_slope_per_month: Number(countReg.slope.toFixed(2)),
        avg_score_slope_per_month: Number(scoreReg.slope.toFixed(2)),
        horizon_months: forecastHorizon,
      },
    });
  });

  // =========================================================================
  // M01: Regulatory Document Ingestion
  // =========================================================================
  router.get('/sources', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const sources = db
      .prepare('SELECT * FROM regulatory_sources WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;

    const enriched = sources.map((src) => {
      const versions = db
        .prepare('SELECT * FROM regulatory_versions WHERE source_id = ? AND tenant_id = ? ORDER BY created_at DESC')
        .all(src.id, tenantId) as Array<Record<string, unknown>>;
      return {
        ...src,
        version_count: versions.length,
        latest_version: versions[0] ?? null,
      };
    });

    res.json({ sources: enriched });
  });

  router.get('/sources/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const source = db
      .prepare('SELECT * FROM regulatory_sources WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId);
    if (!source) {
      res.status(404).json({ error: 'Regulatory source not found.' });
      return;
    }

    const versions = db
      .prepare('SELECT * FROM regulatory_versions WHERE source_id = ? AND tenant_id = ? ORDER BY created_at ASC')
      .all(req.params.id, tenantId) as Array<Record<string, unknown>>;

    const versionsWithSections = versions.map((v) => {
      const sections = db
        .prepare('SELECT * FROM regulatory_sections WHERE version_id = ? ORDER BY order_index ASC')
        .all(v.id);
      return { ...v, section_count: sections.length, sections };
    });

    res.json({ source, versions: versionsWithSections });
  });

  router.post(
    '/sources',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'privacy_counsel']),
    upload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const tenantId = req.user!.tenant_id;
        const {
          title,
          publisher,
          jurisdiction,
          instrument_type,
          source_url,
          version_label,
          effective_date,
          publication_date,
          raw_text,
        } = req.body as Record<string, string>;

        if (!title || !publisher || !jurisdiction) {
          res.status(400).json({ error: 'title, publisher, and jurisdiction are required.' });
          return;
        }

        let fileBuffer: Buffer;
        let filename: string;
        let mimeType: string;

        if (req.file) {
          validateUploadMetadata(req.file.originalname, req.file.mimetype, req.file.size);
          fileBuffer = req.file.buffer;
          filename = req.file.originalname;
          mimeType = req.file.mimetype;
        } else if (raw_text && raw_text.trim().length > 0) {
          fileBuffer = Buffer.from(raw_text, 'utf8');
          filename = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)}.txt`;
          mimeType = 'text/plain';
        } else {
          res.status(400).json({ error: 'Either a regulatory file (PDF/TXT/MD) or raw_text must be provided.' });
          return;
        }

        const extracted = await extractDocumentText(fileBuffer, mimeType, filename);
        const stored = storePrivateObject('sources', tenantId, fileBuffer);
        const sections = parseRegulatorySections(extracted.text);

        const sourceId = crypto.randomUUID();
        const versionId = crypto.randomUUID();
        const now = new Date().toISOString();

        db.prepare(`
          INSERT INTO regulatory_sources (id, tenant_id, title, publisher, jurisdiction, instrument_type, source_url, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          sourceId,
          tenantId,
          title.trim(),
          publisher.trim(),
          jurisdiction.trim(),
          (instrument_type || 'Statutory Circular').trim(),
          (source_url || '').trim(),
          req.user!.id,
          now
        );

        db.prepare(`
          INSERT INTO regulatory_versions (
            id, source_id, tenant_id, version_label, effective_date, publication_date,
            filename, mime_type, size_bytes, sha256_hash, storage_key, parser_version,
            parsing_status, parsing_notes, raw_text, uploaded_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          versionId,
          sourceId,
          tenantId,
          (version_label || 'v1.0').trim(),
          effective_date || now.slice(0, 10),
          publication_date || now.slice(0, 10),
          filename,
          mimeType,
          fileBuffer.length,
          stored.sha256Hash,
          stored.objectKey,
          extracted.parserVersion,
          'parsed',
          extracted.notes,
          extracted.text,
          req.user!.id,
          now
        );

        for (const s of sections) {
          db.prepare(`
            INSERT INTO regulatory_sections (id, version_id, section_ref, heading, content, line_start, line_end, order_index)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(s.id, versionId, s.section_ref, s.heading, s.content, s.line_start, s.line_end, s.order_index);
        }

        recordAuditEvent(db, {
          tenantId,
          actorId: req.user!.id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'regulatory_source.ingested',
          resourceType: 'regulatory_source',
          resourceId: sourceId,
          afterState: { version_id: versionId, sha256: stored.sha256Hash, sections: sections.length },
        });

        res.status(201).json({
          source_id: sourceId,
          version_id: versionId,
          sha256_hash: stored.sha256Hash,
          section_count: sections.length,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to ingest regulatory source';
        res.status(400).json({ error: msg });
      }
    }
  );

  router.post(
    '/sources/:id/versions',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'privacy_counsel']),
    upload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const tenantId = req.user!.tenant_id;
        const source = db
          .prepare('SELECT * FROM regulatory_sources WHERE id = ? AND tenant_id = ?')
          .get(req.params.id, tenantId) as { id: string; title: string } | undefined;

        if (!source) {
          res.status(404).json({ error: 'Regulatory source not found.' });
          return;
        }

        const { version_label, effective_date, publication_date, raw_text } = req.body as Record<string, string>;

        let fileBuffer: Buffer;
        let filename: string;
        let mimeType: string;

        if (req.file) {
          validateUploadMetadata(req.file.originalname, req.file.mimetype, req.file.size);
          fileBuffer = req.file.buffer;
          filename = req.file.originalname;
          mimeType = req.file.mimetype;
        } else if (raw_text && raw_text.trim().length > 0) {
          fileBuffer = Buffer.from(raw_text, 'utf8');
          filename = `${source.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}_${(version_label || 'v2').replace(/[^a-z0-9.]/gi, '_')}.txt`;
          mimeType = 'text/plain';
        } else {
          res.status(400).json({ error: 'Either a file upload or raw_text is required.' });
          return;
        }

        const priorVersion = db
          .prepare('SELECT * FROM regulatory_versions WHERE source_id = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT 1')
          .get(source.id, tenantId) as { id: string; raw_text: string } | undefined;

        const extracted = await extractDocumentText(fileBuffer, mimeType, filename);
        const stored = storePrivateObject('sources', tenantId, fileBuffer);
        const sections = parseRegulatorySections(extracted.text);

        const versionId = crypto.randomUUID();
        const now = new Date().toISOString();

        db.prepare(`
          INSERT INTO regulatory_versions (
            id, source_id, tenant_id, version_label, effective_date, publication_date,
            filename, mime_type, size_bytes, sha256_hash, storage_key, parser_version,
            parsing_status, parsing_notes, raw_text, uploaded_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          versionId,
          source.id,
          tenantId,
          (version_label || `v${Date.now()}`).trim(),
          effective_date || now.slice(0, 10),
          publication_date || now.slice(0, 10),
          filename,
          mimeType,
          fileBuffer.length,
          stored.sha256Hash,
          stored.objectKey,
          extracted.parserVersion,
          'parsed',
          extracted.notes,
          extracted.text,
          req.user!.id,
          now
        );

        for (const s of sections) {
          db.prepare(`
            INSERT INTO regulatory_sections (id, version_id, section_ref, heading, content, line_start, line_end, order_index)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(s.id, versionId, s.section_ref, s.heading, s.content, s.line_start, s.line_end, s.order_index);
        }

        let detectedChangesCount = 0;
        if (priorVersion) {
          const detected = compareRegulatoryVersions(priorVersion.raw_text, extracted.text);
          detectedChangesCount = detected.length;
          for (const chg of detected) {
            db.prepare(`
              INSERT INTO change_records (
                id, tenant_id, source_id, prior_version_id, new_version_id, change_type,
                section_ref, old_text, new_text, semantic_summary, confidence, disposition, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
            `).run(
              crypto.randomUUID(),
              tenantId,
              source.id,
              priorVersion.id,
              versionId,
              chg.change_type,
              chg.section_ref,
              chg.old_text,
              chg.new_text,
              chg.semantic_summary,
              chg.confidence,
              now
            );
          }
        }

        recordAuditEvent(db, {
          tenantId,
          actorId: req.user!.id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'regulatory_version.ingested',
          resourceType: 'regulatory_version',
          resourceId: versionId,
          afterState: {
            source_id: source.id,
            sha256: stored.sha256Hash,
            detected_changes: detectedChangesCount,
          },
        });

        res.status(201).json({
          version_id: versionId,
          sha256_hash: stored.sha256Hash,
          section_count: sections.length,
          detected_changes: detectedChangesCount,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to ingest new version';
        res.status(400).json({ error: msg });
      }
    }
  );

  // =========================================================================
  // M02: Regulatory Change Intelligence
  // =========================================================================
  router.get('/changes', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const rows = db
      .prepare(
        `SELECT c.*, s.title as source_title,
          pv.version_label as prior_version_label,
          nv.version_label as new_version_label,
          u.full_name as reviewer_name
         FROM change_records c
         JOIN regulatory_sources s ON c.source_id = s.id
         JOIN regulatory_versions pv ON c.prior_version_id = pv.id
         JOIN regulatory_versions nv ON c.new_version_id = nv.id
         LEFT JOIN users u ON c.reviewer_id = u.id
         WHERE c.tenant_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(tenantId);
    res.json({ changes: rows });
  });

  router.get('/changes/diff', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const { priorId, newId } = req.query as { priorId?: string; newId?: string };
    if (!priorId || !newId) {
      res.status(400).json({ error: 'priorId and newId query parameters are required.' });
      return;
    }

    const priorVer = db
      .prepare('SELECT id, version_label, raw_text, sha256_hash FROM regulatory_versions WHERE id = ? AND tenant_id = ?')
      .get(priorId, tenantId) as { id: string; version_label: string; raw_text: string; sha256_hash: string } | undefined;
    const newVer = db
      .prepare('SELECT id, version_label, raw_text, sha256_hash FROM regulatory_versions WHERE id = ? AND tenant_id = ?')
      .get(newId, tenantId) as { id: string; version_label: string; raw_text: string; sha256_hash: string } | undefined;

    if (!priorVer || !newVer) {
      res.status(404).json({ error: 'Requested regulatory versions not found.' });
      return;
    }

    const lines = computeLineDiff(priorVer.raw_text, newVer.raw_text);
    res.json({ prior: priorVer, next: newVer, line_diff: lines });
  });

  router.post(
    '/changes/:id/review',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'privacy_counsel', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { disposition, rationale, create_obligation, obligation_owner, obligation_due_date } = req.body as {
        disposition?: 'approved' | 'rejected' | 'deferred';
        rationale?: string;
        create_obligation?: boolean;
        obligation_owner?: string;
        obligation_due_date?: string;
      };

      if (!disposition || !['approved', 'rejected', 'deferred'].includes(disposition)) {
        res.status(400).json({ error: 'Valid disposition (approved, rejected, deferred) is required.' });
        return;
      }
      if (!rationale || rationale.trim().length < 5) {
        res.status(400).json({ error: 'Reviewer rationale (at least 5 characters) is mandatory.' });
        return;
      }

      const change = db
        .prepare('SELECT * FROM change_records WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as Record<string, unknown> | undefined;

      if (!change) {
        res.status(404).json({ error: 'Change record not found.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(`
        UPDATE change_records
        SET disposition = ?, reviewer_id = ?, rationale = ?, reviewed_at = ?
        WHERE id = ? AND tenant_id = ?
      `).run(disposition, req.user!.id, rationale.trim(), now, req.params.id, tenantId);

      let createdObligationId: string | null = null;
      if (disposition === 'approved' && create_obligation) {
        createdObligationId = crypto.randomUUID();
        const requirementText = String(change.new_text || change.old_text || '').trim();
        db.prepare(`
          INSERT INTO obligations (
            id, tenant_id, title, requirement_text, source_id, source_version_id, section_ref,
            change_record_id, applicability, owner, due_date, status, approved_by, approved_at, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'applicable', ?, ?, 'active', ?, ?, ?, ?)
        `).run(
          createdObligationId,
          tenantId,
          `${change.section_ref}: ${String(change.semantic_summary).slice(0, 72)}`,
          requirementText,
          change.source_id,
          change.new_version_id,
          change.section_ref,
          change.id,
          (obligation_owner || req.user!.full_name).trim(),
          obligation_due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          req.user!.id,
          now,
          req.user!.id,
          now
        );
      }

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'change_record.reviewed',
        resourceType: 'change_record',
        resourceId: req.params.id,
        beforeState: { disposition: change.disposition },
        afterState: { disposition, created_obligation_id: createdObligationId },
        payload: { rationale: rationale.trim() },
      });

      res.json({ updated: true, disposition, created_obligation_id: createdObligationId });
    }
  );

  // =========================================================================
  // M03 & M04: Obligation Traceability & Multi-Framework Controls
  // =========================================================================
  router.get('/controls', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const framework = req.query.framework as string | undefined;
    const controls = framework && framework !== 'ALL'
      ? db.prepare('SELECT * FROM framework_controls WHERE framework = ? ORDER BY control_id ASC').all(framework)
      : db.prepare('SELECT * FROM framework_controls ORDER BY framework ASC, control_id ASC').all();

    const counts = db
      .prepare('SELECT control_pk, COUNT(*) as cnt FROM obligation_control_mappings WHERE tenant_id = ? GROUP BY control_pk')
      .all(tenantId) as Array<{ control_pk: string; cnt: number }>;
    const countMap = new Map(counts.map((c) => [c.control_pk, c.cnt]));

    const enriched = (controls as Array<Record<string, unknown>>).map((c) => ({
      ...c,
      mapped_obligation_count: countMap.get(String(c.id)) ?? 0,
    }));

    res.json({ controls: enriched });
  });

  router.get('/obligations', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const obligations = db
      .prepare(
        `SELECT o.*, s.title as source_title, v.version_label
         FROM obligations o
         JOIN regulatory_sources s ON o.source_id = s.id
         JOIN regulatory_versions v ON o.source_version_id = v.id
         WHERE o.tenant_id = ?
         ORDER BY o.created_at DESC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const mappings = db
      .prepare(
        `SELECT m.*, fc.framework, fc.control_id, fc.title as control_title
         FROM obligation_control_mappings m
         JOIN framework_controls fc ON m.control_pk = fc.id
         WHERE m.tenant_id = ?`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const enriched = obligations.map((o) => ({
      ...o,
      mappings: mappings.filter((m) => m.obligation_id === o.id),
    }));

    res.json({ obligations: enriched });
  });

  router.post(
    '/obligations',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'privacy_counsel', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { title, requirement_text, source_id, source_version_id, section_ref, applicability, owner, due_date } =
        req.body as Record<string, string>;

      if (!title || !requirement_text || !source_id || !source_version_id || !section_ref || !owner) {
        res.status(400).json({ error: 'title, requirement_text, source_id, source_version_id, section_ref, and owner are required.' });
        return;
      }

      const ver = db
        .prepare('SELECT id FROM regulatory_versions WHERE id = ? AND source_id = ? AND tenant_id = ?')
        .get(source_version_id, source_id, tenantId);
      if (!ver) {
        res.status(404).json({ error: 'Referenced regulatory source/version not found in tenant.' });
        return;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO obligations (
          id, tenant_id, title, requirement_text, source_id, source_version_id, section_ref,
          applicability, owner, due_date, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
      `).run(
        id,
        tenantId,
        title.trim(),
        requirement_text.trim(),
        source_id,
        source_version_id,
        section_ref.trim(),
        applicability || 'applicable',
        owner.trim(),
        due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        req.user!.id,
        now
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'obligation.created',
        resourceType: 'obligation',
        resourceId: id,
        afterState: { title: title.trim(), section_ref },
      });

      res.status(201).json({ id });
    }
  );

  router.patch(
    '/obligations/:id',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'privacy_counsel', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const existing = db
        .prepare('SELECT * FROM obligations WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Obligation not found.' });
        return;
      }

      const { status, owner, due_date } = req.body as { status?: string; owner?: string; due_date?: string };
      const nextStatus = status || String(existing.status);
      if (!['draft', 'active', 'in_review', 'compliant'].includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid obligation status.' });
        return;
      }

      const now = new Date().toISOString();
      const approvedBy = nextStatus === 'active' || nextStatus === 'compliant' ? req.user!.id : existing.approved_by;
      const approvedAt = nextStatus === 'active' || nextStatus === 'compliant' ? now : existing.approved_at;

      db.prepare(`
        UPDATE obligations SET status = ?, owner = ?, due_date = ?, approved_by = ?, approved_at = ?
        WHERE id = ? AND tenant_id = ?
      `).run(
        nextStatus,
        (owner || String(existing.owner)).trim(),
        due_date || String(existing.due_date),
        approvedBy,
        approvedAt,
        req.params.id,
        tenantId
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'obligation.updated',
        resourceType: 'obligation',
        resourceId: req.params.id,
        beforeState: { status: existing.status },
        afterState: { status: nextStatus },
      });

      res.json({ updated: true, status: nextStatus });
    }
  );

  router.post(
    '/obligations/:id/mappings',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'security_engineer', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { control_pk, mapping_rationale } = req.body as { control_pk?: string; mapping_rationale?: string };
      if (!control_pk || !mapping_rationale || mapping_rationale.trim().length < 5) {
        res.status(400).json({ error: 'control_pk and mapping_rationale (min 5 chars) are required.' });
        return;
      }

      const obl = db.prepare('SELECT id FROM obligations WHERE id = ? AND tenant_id = ?').get(req.params.id, tenantId);
      if (!obl) {
        res.status(404).json({ error: 'Obligation not found.' });
        return;
      }

      const ctrl = db.prepare('SELECT id, framework_version FROM framework_controls WHERE id = ?').get(control_pk) as
        | { id: string; framework_version: string }
        | undefined;
      if (!ctrl) {
        res.status(404).json({ error: 'Framework control not found.' });
        return;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      try {
        db.prepare(`
          INSERT INTO obligation_control_mappings (
            id, tenant_id, obligation_id, control_pk, framework_version, mapping_rationale, mapped_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, tenantId, req.params.id, control_pk, ctrl.framework_version, mapping_rationale.trim(), req.user!.id, now);
      } catch {
        res.status(409).json({ error: 'This obligation is already mapped to the selected control.' });
        return;
      }

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'obligation_control.mapped',
        resourceType: 'obligation_control_mapping',
        resourceId: id,
        afterState: { obligation_id: req.params.id, control_pk, framework_version: ctrl.framework_version },
      });

      res.status(201).json({ id });
    }
  );

  // =========================================================================
  // M05: Quantitative 5x5 Risk Register & Mitigation Task Tracking
  // =========================================================================
  function recordMitigationProgressSnapshot(
    tenantId: string,
    riskId: string,
    recordedAt?: string
  ): { avg_progress_pct: number; completed_tasks: number; total_tasks: number } {
    const riskTasks = db
      .prepare('SELECT status, progress_pct FROM risk_mitigation_tasks WHERE risk_id = ? AND tenant_id = ?')
      .all(riskId, tenantId) as Array<{ status: string; progress_pct: number }>;
    const totalTasks = riskTasks.length;
    const completedTasks = riskTasks.filter((t) => t.status === 'completed').length;
    const avgProgress =
      totalTasks > 0
        ? Math.round(riskTasks.reduce((sum, t) => sum + t.progress_pct, 0) / totalTasks)
        : 0;

    db.prepare(`
      INSERT INTO risk_mitigation_progress_history (
        id, tenant_id, risk_id, avg_progress_pct, completed_tasks, total_tasks, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      tenantId,
      riskId,
      avgProgress,
      completedTasks,
      totalTasks,
      recordedAt || new Date().toISOString()
    );

    return { avg_progress_pct: avgProgress, completed_tasks: completedTasks, total_tasks: totalTasks };
  }

  router.get('/risks', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const rows = db
      .prepare(
        `SELECT r.*, o.title as obligation_title, fc.control_id as control_code
         FROM risks r
         LEFT JOIN obligations o ON r.obligation_id = o.id
         LEFT JOIN framework_controls fc ON r.control_pk = fc.id
         WHERE r.tenant_id = ?
         ORDER BY r.residual_score DESC, r.created_at DESC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const tasks = db
      .prepare(
        `SELECT * FROM risk_mitigation_tasks
         WHERE tenant_id = ?
         ORDER BY CASE status WHEN 'in_progress' THEN 1 WHEN 'todo' THEN 2 WHEN 'blocked' THEN 3 ELSE 4 END, due_date ASC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const historyRows = db
      .prepare(
        `SELECT id, risk_id, avg_progress_pct, completed_tasks, total_tasks, recorded_at
         FROM risk_mitigation_progress_history
         WHERE tenant_id = ?
         ORDER BY recorded_at ASC, rowid ASC`
      )
      .all(tenantId) as Array<{
      id: string;
      risk_id: string;
      avg_progress_pct: number;
      completed_tasks: number;
      total_tasks: number;
      recorded_at: string;
    }>;

    const enrichedRisks = rows.map((r) => {
      const riskTasks = tasks.filter((t) => t.risk_id === r.id);
      let riskHistory = historyRows.filter((h) => h.risk_id === r.id);

      // Fallback synthesis if tasks exist on a pre-migration workspace with no snapshots yet
      if (riskHistory.length === 0 && riskTasks.length > 0) {
        const completedCount = riskTasks.filter((t) => t.status === 'completed').length;
        const avgPct = Math.round(
          riskTasks.reduce((sum, t) => sum + Number(t.progress_pct || 0), 0) / riskTasks.length
        );
        const earliest = riskTasks
          .map((t) => String(t.created_at || r.created_at))
          .sort()[0];
        const latest = riskTasks
          .map((t) => String(t.updated_at || r.updated_at))
          .sort()
          .slice(-1)[0];
        riskHistory = [
          {
            id: `synth-start-${String(r.id)}`,
            risk_id: String(r.id),
            avg_progress_pct: 0,
            completed_tasks: 0,
            total_tasks: riskTasks.length,
            recorded_at: earliest,
          },
          {
            id: `synth-end-${String(r.id)}`,
            risk_id: String(r.id),
            avg_progress_pct: avgPct,
            completed_tasks: completedCount,
            total_tasks: riskTasks.length,
            recorded_at: latest,
          },
        ];
      }

      return {
        ...r,
        mitigation_tasks: riskTasks,
        mitigation_progress_history: riskHistory,
      };
    });

    res.json({
      risks: enrichedRisks,
      scoring_policy: {
        formula: 'Likelihood (1-5) x Impact (1-5)',
        thresholds: [
          { band: 'Low', min: 1, max: 4 },
          { band: 'Moderate', min: 5, max: 9 },
          { band: 'High', min: 10, max: 16 },
          { band: 'Critical', min: 17, max: 25 },
        ],
      },
    });
  });

  router.post(
    '/risks',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'risk_manager', 'security_engineer', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const body = req.body as Record<string, unknown>;
      const title = String(body.title ?? '').trim();
      const statement = String(body.statement_cause_event_impact ?? '').trim();
      const asset = String(body.asset_process ?? '').trim();
      const inhL = Number(body.inherent_likelihood);
      const inhI = Number(body.inherent_impact);
      const mitPct = Math.min(80, Math.max(0, Number(body.mitigation_factor_pct ?? 0)));
      const resL = Number(body.residual_likelihood ?? Math.max(1, Math.round(inhL * (1 - mitPct / 200))));
      const resI = Number(body.residual_impact ?? Math.max(1, Math.round(inhI * (1 - mitPct / 200))));
      const treatment = String(body.treatment_choice ?? 'mitigate');
      const owner = String(body.action_owner ?? req.user!.full_name).trim();
      const targetDate = String(body.target_date ?? new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10));

      if (!title || !statement || !asset) {
        res.status(400).json({ error: 'title, statement_cause_event_impact, and asset_process are required.' });
        return;
      }
      if (![1, 2, 3, 4, 5].includes(inhL) || ![1, 2, 3, 4, 5].includes(inhI)) {
        res.status(400).json({ error: 'inherent_likelihood and inherent_impact must be integers from 1 to 5.' });
        return;
      }
      if (![1, 2, 3, 4, 5].includes(resL) || ![1, 2, 3, 4, 5].includes(resI)) {
        res.status(400).json({ error: 'residual_likelihood and residual_impact must be integers from 1 to 5.' });
        return;
      }

      const inhScore = inhL * inhI;
      const resScore = resL * resI;
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO risks (
          id, tenant_id, title, statement_cause_event_impact, asset_process, obligation_id, control_pk,
          inherent_likelihood, inherent_impact, inherent_score, inherent_band,
          existing_controls, mitigation_factor_pct, residual_likelihood, residual_impact, residual_score, residual_band,
          treatment_choice, action_owner, target_date, acceptance_authority, review_cadence, status,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        tenantId,
        title,
        statement,
        asset,
        body.obligation_id ? String(body.obligation_id) : null,
        body.control_pk ? String(body.control_pk) : null,
        inhL,
        inhI,
        inhScore,
        getRiskBand(inhScore),
        String(body.existing_controls ?? ''),
        mitPct,
        resL,
        resI,
        resScore,
        getRiskBand(resScore),
        ['mitigate', 'avoid', 'transfer', 'accept'].includes(treatment) ? treatment : 'mitigate',
        owner,
        targetDate,
        String(body.acceptance_authority ?? 'Chief Risk Officer'),
        String(body.review_cadence ?? 'Quarterly'),
        treatment === 'accept' ? 'accepted' : 'open',
        req.user!.id,
        now,
        now
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'risk.created',
        resourceType: 'risk',
        resourceId: id,
        afterState: { inherent_score: inhScore, residual_score: resScore, treatment },
      });

      res.status(201).json({ id, inherent_score: inhScore, residual_score: resScore });
    }
  );

  router.post(
    '/risks/:id/tasks',
    requireAuth,
    requireRoles(db, [
      'compliance_officer',
      'risk_manager',
      'security_engineer',
      'tprm_analyst',
      'privacy_counsel',
      'bcm_lead',
      'admin',
    ]),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const risk = db
        .prepare('SELECT id, status FROM risks WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as { id: string; status: string } | undefined;

      if (!risk) {
        res.status(404).json({ error: 'Risk item not found.' });
        return;
      }

      const { title, description, assignee, due_date, status, progress_pct } = req.body as {
        title?: string;
        description?: string;
        assignee?: string;
        due_date?: string;
        status?: string;
        progress_pct?: number;
      };

      if (!title || title.trim().length < 3 || !assignee || assignee.trim().length < 2) {
        res.status(400).json({ error: 'Task title (min 3 chars) and assignee are required.' });
        return;
      }

      const validStatuses = ['todo', 'in_progress', 'completed', 'blocked'];
      const nextStatus = validStatuses.includes(status || '') ? String(status) : 'todo';
      const nextProgress =
        nextStatus === 'completed'
          ? 100
          : Math.min(100, Math.max(0, Number.isFinite(Number(progress_pct)) ? Number(progress_pct) : 0));

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const completedAt = nextStatus === 'completed' ? now : null;

      db.prepare(`
        INSERT INTO risk_mitigation_tasks (
          id, tenant_id, risk_id, title, description, assignee, due_date,
          status, progress_pct, completion_notes, created_by, created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)
      `).run(
        id,
        tenantId,
        risk.id,
        title.trim(),
        (description || '').trim(),
        assignee.trim(),
        due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        nextStatus,
        nextProgress,
        req.user!.id,
        now,
        now,
        completedAt
      );

      if (risk.status === 'open') {
        db.prepare("UPDATE risks SET status = 'treating', updated_at = ? WHERE id = ? AND tenant_id = ?").run(
          now,
          risk.id,
          tenantId
        );
      }

      recordMitigationProgressSnapshot(tenantId, risk.id, now);

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'risk_mitigation_task.created',
        resourceType: 'risk_mitigation_task',
        resourceId: id,
        afterState: { risk_id: risk.id, title: title.trim(), assignee: assignee.trim(), status: nextStatus },
      });

      res.status(201).json({ id, risk_id: risk.id, status: nextStatus, progress_pct: nextProgress });
    }
  );

  router.patch(
    '/risks/:riskId/tasks/:taskId',
    requireAuth,
    requireRoles(db, [
      'compliance_officer',
      'risk_manager',
      'security_engineer',
      'tprm_analyst',
      'privacy_counsel',
      'bcm_lead',
      'admin',
    ]),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const existing = db
        .prepare('SELECT * FROM risk_mitigation_tasks WHERE id = ? AND risk_id = ? AND tenant_id = ?')
        .get(req.params.taskId, req.params.riskId, tenantId) as Record<string, unknown> | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Mitigation task not found.' });
        return;
      }

      const { status, progress_pct, completion_notes, assignee, due_date } = req.body as {
        status?: string;
        progress_pct?: number;
        completion_notes?: string;
        assignee?: string;
        due_date?: string;
      };

      const validStatuses = ['todo', 'in_progress', 'completed', 'blocked'];
      const nextStatus = status && validStatuses.includes(status) ? status : String(existing.status);

      let nextProgress = existing.progress_pct as number;
      if (nextStatus === 'completed') {
        nextProgress = 100;
      } else if (progress_pct !== undefined && Number.isFinite(Number(progress_pct))) {
        nextProgress = Math.min(100, Math.max(0, Math.round(Number(progress_pct))));
      } else if (nextStatus === 'todo' && existing.status === 'completed') {
        nextProgress = 0;
      } else if (nextStatus === 'in_progress' && nextProgress === 0) {
        nextProgress = 25;
      }

      const now = new Date().toISOString();
      const completedAt = nextStatus === 'completed' ? (existing.completed_at || now) : null;
      const nextNotes =
        completion_notes !== undefined ? completion_notes.trim() : String(existing.completion_notes || '');

      db.prepare(`
        UPDATE risk_mitigation_tasks
        SET status = ?, progress_pct = ?, completion_notes = ?, assignee = ?, due_date = ?, updated_at = ?, completed_at = ?
        WHERE id = ? AND risk_id = ? AND tenant_id = ?
      `).run(
        nextStatus,
        nextProgress,
        nextNotes,
        (assignee || String(existing.assignee)).trim(),
        due_date || String(existing.due_date),
        now,
        completedAt,
        req.params.taskId,
        req.params.riskId,
        tenantId
      );

      recordMitigationProgressSnapshot(tenantId, req.params.riskId, now);

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'risk_mitigation_task.updated',
        resourceType: 'risk_mitigation_task',
        resourceId: req.params.taskId,
        beforeState: { status: existing.status, progress_pct: existing.progress_pct },
        afterState: { status: nextStatus, progress_pct: nextProgress },
        payload: { risk_id: req.params.riskId, completion_notes: nextNotes },
      });

      res.json({ updated: true, status: nextStatus, progress_pct: nextProgress });
    }
  );

  router.delete(
    '/risks/:riskId/tasks/:taskId',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'risk_manager', 'security_engineer', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const existing = db
        .prepare('SELECT id, title FROM risk_mitigation_tasks WHERE id = ? AND risk_id = ? AND tenant_id = ?')
        .get(req.params.taskId, req.params.riskId, tenantId) as { id: string; title: string } | undefined;

      if (!existing) {
        res.status(404).json({ error: 'Mitigation task not found.' });
        return;
      }

      db.prepare('DELETE FROM risk_mitigation_tasks WHERE id = ? AND risk_id = ? AND tenant_id = ?').run(
        req.params.taskId,
        req.params.riskId,
        tenantId
      );

      recordMitigationProgressSnapshot(tenantId, req.params.riskId);

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'risk_mitigation_task.deleted',
        resourceType: 'risk_mitigation_task',
        resourceId: req.params.taskId,
        beforeState: { risk_id: req.params.riskId, title: existing.title },
      });

      res.json({ deleted: true });
    }
  );

  // =========================================================================
  // M06: Cryptographic Evidence Vault
  // =========================================================================
  router.get('/evidence', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const rows = db
      .prepare(
        `SELECT e.*, u.full_name as uploader_name
         FROM evidence_items e
         LEFT JOIN users u ON e.uploaded_by = u.id
         WHERE e.tenant_id = ?
         ORDER BY e.created_at DESC`
      )
      .all(tenantId);
    res.json({ evidence: rows });
  });

  router.post(
    '/evidence',
    requireAuth,
    requireRoles(db, [
      'admin',
      'compliance_officer',
      'lead_auditor',
      'security_engineer',
      'risk_manager',
      'tprm_analyst',
      'privacy_counsel',
      'bcm_lead',
    ]),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
      try {
        const tenantId = req.user!.tenant_id;
        if (!req.file) {
          res.status(400).json({ error: 'Evidence file upload is required.' });
          return;
        }
        validateUploadMetadata(req.file.originalname, req.file.mimetype, req.file.size);

        const { title, description, linked_type, linked_id, access_classification, legal_hold } =
          req.body as Record<string, string>;

        if (!title || title.trim().length < 3) {
          res.status(400).json({ error: 'Evidence title is required.' });
          return;
        }

        const stored = storePrivateObject('evidence', tenantId, req.file.buffer);
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        const classification = ['restricted', 'confidential', 'internal'].includes(access_classification || '')
          ? access_classification
          : 'restricted';

        db.prepare(`
          INSERT INTO evidence_items (
            id, tenant_id, title, description, filename, mime_type, size_bytes, sha256_hash,
            object_key, linked_type, linked_id, access_classification, integrity_status,
            last_verified_at, legal_hold, uploaded_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?, ?, ?)
        `).run(
          id,
          tenantId,
          title.trim(),
          (description || '').trim(),
          req.file.originalname,
          req.file.mimetype,
          req.file.size,
          stored.sha256Hash,
          stored.objectKey,
          linked_type || 'general',
          linked_id || '',
          classification,
          now,
          legal_hold === 'true' || legal_hold === '1' ? 1 : 0,
          req.user!.id,
          now
        );

        recordAuditEvent(db, {
          tenantId,
          actorId: req.user!.id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'evidence.uploaded',
          resourceType: 'evidence_item',
          resourceId: id,
          afterState: { sha256_hash: stored.sha256Hash, size_bytes: req.file.size, filename: req.file.originalname },
        });

        res.status(201).json({
          id,
          sha256_hash: stored.sha256Hash,
          integrity_status: 'verified',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to store evidence artifact';
        res.status(400).json({ error: msg });
      }
    }
  );

  router.post('/evidence/:id/verify', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const item = db
      .prepare('SELECT * FROM evidence_items WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId) as
      | { id: string; sha256_hash: string; object_key: string; integrity_status: string }
      | undefined;

    if (!item) {
      res.status(404).json({ error: 'Evidence item not found.' });
      return;
    }

    const result = verifyPrivateObjectHash('evidence', tenantId, item.object_key, item.sha256_hash);
    const now = new Date().toISOString();

    db.prepare('UPDATE evidence_items SET integrity_status = ?, last_verified_at = ? WHERE id = ? AND tenant_id = ?').run(
      result.status,
      now,
      item.id,
      tenantId
    );

    recordAuditEvent(db, {
      tenantId,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: result.status === 'verified' ? 'evidence.integrity_verified' : 'evidence.integrity_failed',
      resourceType: 'evidence_item',
      resourceId: item.id,
      afterState: {
        status: result.status,
        expected_sha256: item.sha256_hash,
        recomputed_sha256: result.recomputedHash,
      },
    });

    res.json({
      id: item.id,
      integrity_status: result.status,
      expected_sha256: item.sha256_hash,
      recomputed_sha256: result.recomputedHash,
      verified_at: now,
    });
  });

  router.get('/evidence/:id/download', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const item = db
      .prepare('SELECT * FROM evidence_items WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId) as
      | { id: string; filename: string; mime_type: string; object_key: string; sha256_hash: string }
      | undefined;

    if (!item) {
      res.status(404).json({ error: 'Evidence item not found.' });
      return;
    }

    try {
      const bytes = readPrivateObject('evidence', tenantId, item.object_key);
      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'evidence.downloaded',
        resourceType: 'evidence_item',
        resourceId: item.id,
        payload: { filename: item.filename, sha256_hash: item.sha256_hash },
      });

      const safeName = item.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', item.mime_type || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(bytes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to stream evidence object';
      res.status(404).json({ error: msg });
    }
  });

  // =========================================================================
  // M07: Audit & Remediation Lifecycle
  // =========================================================================
  router.get('/audits', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const audits = db
      .prepare(
        `SELECT a.*, u.full_name as lead_auditor_name
         FROM audits a
         LEFT JOIN users u ON a.lead_auditor_id = u.id
         WHERE a.tenant_id = ?
         ORDER BY a.created_at DESC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const findings = db
      .prepare(
        `SELECT f.*, a.title as audit_title, fc.control_id as control_code, e.title as evidence_title
         FROM audit_findings f
         JOIN audits a ON f.audit_id = a.id
         LEFT JOIN framework_controls fc ON f.control_pk = fc.id
         LEFT JOIN evidence_items e ON f.evidence_id = e.id
         WHERE f.tenant_id = ?
         ORDER BY f.created_at DESC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const enrichedAudits = audits.map((a) => {
      const linked = findings.filter((f) => f.audit_id === a.id);
      return {
        ...a,
        finding_count: linked.length,
        open_finding_count: linked.filter((f) => f.status !== 'closed').length,
      };
    });

    res.json({ audits: enrichedAudits, findings });
  });

  router.post(
    '/audits',
    requireAuth,
    requireRoles(db, ['lead_auditor', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { title, framework, scope, period_start, period_end, test_procedures, sampling_notes } =
        req.body as Record<string, string>;

      if (!title || !framework || !scope || !test_procedures) {
        res.status(400).json({ error: 'title, framework, scope, and test_procedures are required.' });
        return;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO audits (
          id, tenant_id, title, framework, scope, period_start, period_end,
          lead_auditor_id, test_procedures, sampling_notes, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_progress', ?)
      `).run(
        id,
        tenantId,
        title.trim(),
        framework.trim(),
        scope.trim(),
        period_start || now.slice(0, 10),
        period_end || new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10),
        req.user!.id,
        test_procedures.trim(),
        (sampling_notes || '').trim(),
        now
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'audit.created',
        resourceType: 'audit',
        resourceId: id,
        afterState: { title: title.trim(), framework },
      });

      res.status(201).json({ id });
    }
  );

  router.post(
    '/findings',
    requireAuth,
    requireRoles(db, ['lead_auditor', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { audit_id, control_pk, title, severity, observation, root_cause, corrective_action, action_owner, due_date } =
        req.body as Record<string, string>;

      if (!audit_id || !title || !observation || !action_owner) {
        res.status(400).json({ error: 'audit_id, title, observation, and action_owner are required.' });
        return;
      }

      const audit = db.prepare('SELECT id FROM audits WHERE id = ? AND tenant_id = ?').get(audit_id, tenantId);
      if (!audit) {
        res.status(404).json({ error: 'Audit plan not found.' });
        return;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO audit_findings (
          id, tenant_id, audit_id, control_pk, title, severity, observation,
          root_cause, corrective_action, action_owner, due_date, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
      `).run(
        id,
        tenantId,
        audit_id,
        control_pk || null,
        title.trim(),
        ['low', 'medium', 'high', 'critical'].includes(severity || '') ? severity : 'medium',
        observation.trim(),
        (root_cause || '').trim(),
        (corrective_action || '').trim(),
        action_owner.trim(),
        due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        now
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'finding.recorded',
        resourceType: 'audit_finding',
        resourceId: id,
        afterState: { audit_id, severity, status: 'open' },
      });

      res.status(201).json({ id });
    }
  );

  router.patch(
    '/findings/:id/remediate',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const finding = db
        .prepare('SELECT * FROM audit_findings WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as Record<string, unknown> | undefined;
      if (!finding) {
        res.status(404).json({ error: 'Audit finding not found.' });
        return;
      }

      const { root_cause, corrective_action, evidence_id } = req.body as Record<string, string>;
      if (!corrective_action || corrective_action.trim().length < 5) {
        res.status(400).json({ error: 'Corrective action summary is required.' });
        return;
      }

      db.prepare(`
        UPDATE audit_findings
        SET root_cause = ?, corrective_action = ?, evidence_id = ?, status = 'pending_verification'
        WHERE id = ? AND tenant_id = ?
      `).run(
        (root_cause || String(finding.root_cause || '')).trim(),
        corrective_action.trim(),
        evidence_id || null,
        req.params.id,
        tenantId
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'finding.remediation_submitted',
        resourceType: 'audit_finding',
        resourceId: req.params.id,
        beforeState: { status: finding.status },
        afterState: { status: 'pending_verification', evidence_id: evidence_id || null },
      });

      res.json({ updated: true, status: 'pending_verification' });
    }
  );

  // Separation of Duties: Only Lead Auditor may verify & close or reopen findings
  router.post(
    '/findings/:id/verify',
    requireAuth,
    requireRoles(db, ['lead_auditor']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const finding = db
        .prepare('SELECT * FROM audit_findings WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as Record<string, unknown> | undefined;
      if (!finding) {
        res.status(404).json({ error: 'Audit finding not found.' });
        return;
      }

      const { decision, verification_note } = req.body as {
        decision?: 'closed' | 'reopened';
        verification_note?: string;
      };
      if (!decision || !['closed', 'reopened'].includes(decision)) {
        res.status(400).json({ error: 'decision must be "closed" or "reopened".' });
        return;
      }
      if (!verification_note || verification_note.trim().length < 5) {
        res.status(400).json({ error: 'Independent verification note (min 5 chars) is required.' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(`
        UPDATE audit_findings
        SET status = ?, verified_by = ?, verification_note = ?, verified_at = ?
        WHERE id = ? AND tenant_id = ?
      `).run(decision, req.user!.id, verification_note.trim(), now, req.params.id, tenantId);

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: decision === 'closed' ? 'finding.closure_verified' : 'finding.reopened',
        resourceType: 'audit_finding',
        resourceId: req.params.id,
        beforeState: { status: finding.status },
        afterState: { status: decision },
        payload: { verification_note: verification_note.trim() },
      });

      res.json({ updated: true, status: decision });
    }
  );

  // =========================================================================
  // M08: Grounded AI Assistant
  // =========================================================================
  router.get('/ai/syntheses', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const rows = db
      .prepare(
        `SELECT a.*, s.title as source_title, v.version_label, u.full_name as reviewer_name
         FROM ai_syntheses a
         JOIN regulatory_sources s ON a.source_id = s.id
         JOIN regulatory_versions v ON a.source_version_id = v.id
         LEFT JOIN users u ON a.reviewer_id = u.id
         WHERE a.tenant_id = ?
         ORDER BY a.created_at DESC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const parsed = rows.map((r) => ({
      ...r,
      candidate_obligations: JSON.parse(String(r.candidate_obligations_json || '[]')),
      citations: JSON.parse(String(r.citations_json || '[]')),
      injection_flags: JSON.parse(String(r.injection_flags_json || '[]')),
    }));

    res.json({ syntheses: parsed });
  });

  router.post(
    '/ai/synthesize',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'lead_auditor', 'admin']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const tenantId = req.user!.tenant_id;
        const { source_id, source_version_id, query, force_deterministic } = req.body as {
          source_id?: string;
          source_version_id?: string;
          query?: string;
          force_deterministic?: boolean;
        };

        if (!source_id || !source_version_id || !query || query.trim().length < 3) {
          res.status(400).json({ error: 'source_id, source_version_id, and query are required.' });
          return;
        }

        const source = db
          .prepare('SELECT id, title FROM regulatory_sources WHERE id = ? AND tenant_id = ?')
          .get(source_id, tenantId) as { id: string; title: string } | undefined;
        const version = db
          .prepare('SELECT id, version_label FROM regulatory_versions WHERE id = ? AND source_id = ? AND tenant_id = ?')
          .get(source_version_id, source_id, tenantId) as { id: string; version_label: string } | undefined;

        if (!source || !version) {
          res.status(404).json({ error: 'Regulatory source or version not found.' });
          return;
        }

        const sections = db
          .prepare('SELECT * FROM regulatory_sections WHERE version_id = ? ORDER BY order_index ASC')
          .all(version.id) as Array<{
          id: string;
          section_ref: string;
          heading: string;
          content: string;
          line_start: number;
          line_end: number;
          order_index: number;
        }>;

        const output = await runGroundedSynthesis({
          sourceTitle: source.title,
          versionLabel: version.version_label,
          query: query.trim(),
          sections,
          forceDeterministic: Boolean(force_deterministic),
        });

        const id = crypto.randomUUID();
        const now = new Date().toISOString();

        db.prepare(`
          INSERT INTO ai_syntheses (
            id, tenant_id, source_id, source_version_id, query, model_provider, prompt_version,
            summary, candidate_obligations_json, citations_json, injection_flags_json, mode,
            approval_status, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)
        `).run(
          id,
          tenantId,
          source.id,
          version.id,
          query.trim(),
          output.model_provider,
          output.prompt_version,
          output.summary,
          JSON.stringify(output.candidate_obligations),
          JSON.stringify(output.citations),
          JSON.stringify(output.injection_flags),
          output.mode,
          req.user!.id,
          now
        );

        recordAuditEvent(db, {
          tenantId,
          actorId: req.user!.id,
          actorEmail: req.user!.email,
          actorRole: req.user!.role,
          action: 'ai_synthesis.generated',
          resourceType: 'ai_synthesis',
          resourceId: id,
          afterState: {
            mode: output.mode,
            model_provider: output.model_provider,
            candidate_count: output.candidate_obligations.length,
            injection_flags: output.injection_flags.length,
          },
        });

        res.status(201).json({ id, ...output, approval_status: 'pending_review' });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI synthesis failed';
        res.status(502).json({ error: msg });
      }
    }
  );

  // Mandatory human sign-off gate before AI candidate obligations become authoritative
  router.post(
    '/ai/syntheses/:id/review',
    requireAuth,
    requireRoles(db, ['compliance_officer', 'admin']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const synth = db
        .prepare('SELECT * FROM ai_syntheses WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as Record<string, unknown> | undefined;

      if (!synth) {
        res.status(404).json({ error: 'AI synthesis record not found.' });
        return;
      }

      const { decision, reviewer_note, promote_obligations } = req.body as {
        decision?: 'approved' | 'rejected';
        reviewer_note?: string;
        promote_obligations?: boolean;
      };

      if (!decision || !['approved', 'rejected'].includes(decision)) {
        res.status(400).json({ error: 'decision must be "approved" or "rejected".' });
        return;
      }

      const now = new Date().toISOString();
      db.prepare(`
        UPDATE ai_syntheses
        SET approval_status = ?, reviewer_id = ?, reviewer_note = ?, reviewed_at = ?
        WHERE id = ? AND tenant_id = ?
      `).run(decision, req.user!.id, (reviewer_note || '').trim(), now, req.params.id, tenantId);

      const promotedIds: string[] = [];
      if (decision === 'approved' && promote_obligations) {
        const candidates = JSON.parse(String(synth.candidate_obligations_json || '[]')) as AiCandidateObligation[];
        for (const cand of candidates) {
          const oblId = crypto.randomUUID();
          db.prepare(`
            INSERT INTO obligations (
              id, tenant_id, title, requirement_text, source_id, source_version_id, section_ref,
              applicability, owner, due_date, status, approved_by, approved_at, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'applicable', ?, ?, 'active', ?, ?, ?, ?)
          `).run(
            oblId,
            tenantId,
            cand.title.slice(0, 120),
            cand.requirement_text,
            synth.source_id,
            synth.source_version_id,
            cand.section_ref,
            req.user!.full_name,
            new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
            req.user!.id,
            now,
            req.user!.id,
            now
          );
          promotedIds.push(oblId);
        }
      }

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: `ai_synthesis.${decision}`,
        resourceType: 'ai_synthesis',
        resourceId: req.params.id,
        beforeState: { approval_status: synth.approval_status },
        afterState: { approval_status: decision, promoted_obligations: promotedIds.length },
      });

      res.json({ updated: true, approval_status: decision, promoted_obligation_ids: promotedIds });
    }
  );

  // =========================================================================
  // M09: Tamper-Evident Audit Ledger (Write-Once, Read-Only)
  // =========================================================================
  router.get('/audit-events', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const actionFilter = req.query.action as string | undefined;
    const events = actionFilter
      ? db
          .prepare('SELECT * FROM audit_events WHERE tenant_id = ? AND action LIKE ? ORDER BY seq DESC LIMIT 200')
          .all(tenantId, `%${actionFilter}%`)
      : db
          .prepare('SELECT * FROM audit_events WHERE tenant_id = ? ORDER BY seq DESC LIMIT 200')
          .all(tenantId);

    res.json({ events });
  });

  router.get('/audit-events/verify', requireAuth, (_req: AuthenticatedRequest, res) => {
    const verification = verifyAuditLedgerIntegrity(db);
    res.json(verification);
  });

  // =========================================================================
  // M10: Third-Party & Vendor Risk Management (TPRM)
  // =========================================================================
  router.get('/vendors', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const vendors = db
      .prepare('SELECT * FROM vendors WHERE tenant_id = ? ORDER BY residual_risk_score DESC, name ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    const assessments = db
      .prepare('SELECT * FROM vendor_assessments WHERE tenant_id = ? ORDER BY assessed_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;

    res.json({
      vendors: vendors.map((v) => ({
        ...v,
        assessments: assessments.filter((a) => a.vendor_id === v.id),
      })),
    });
  });

  router.post(
    '/vendors',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'tprm_analyst', 'risk_manager']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const body = req.body as Record<string, unknown>;
      const name = String(body.name ?? '').trim();
      const serviceCategory = String(body.service_category ?? '').trim();
      if (!name || !serviceCategory) {
        res.status(400).json({ error: 'Vendor name and service_category are required.' });
        return;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const tier = ['Critical', 'High', 'Moderate', 'Low'].includes(String(body.criticality_tier))
        ? String(body.criticality_tier)
        : 'High';
      const dataAccess = ['restricted', 'confidential', 'internal'].includes(String(body.data_access_level))
        ? String(body.data_access_level)
        : 'confidential';
      const socStatus = ['certified', 'pending_review', 'gap_identified'].includes(String(body.soc2_iso_status))
        ? String(body.soc2_iso_status)
        : 'pending_review';
      const exitScore = Math.min(100, Math.max(0, Number(body.exit_readiness_score ?? 50)));
      const riskScore = Math.min(25, Math.max(1, Number(body.residual_risk_score ?? 12)));

      db.prepare(`
        INSERT INTO vendors (
          id, tenant_id, name, service_category, criticality_tier, data_access_level,
          soc2_iso_status, exit_readiness_score, residual_risk_score, contract_renewal_date,
          owner, status, last_assessed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'under_review', ?, ?)
      `).run(
        id,
        tenantId,
        name,
        serviceCategory,
        tier,
        dataAccess,
        socStatus,
        exitScore,
        riskScore,
        String(body.contract_renewal_date || '2027-06-30'),
        String(body.owner || req.user!.full_name).trim(),
        now,
        now
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'vendor.onboarded',
        resourceType: 'vendor',
        resourceId: id,
        afterState: { name, criticality_tier: tier, residual_risk_score: riskScore },
      });

      res.status(201).json({ id });
    }
  );

  router.post(
    '/vendors/:id/assessments',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'tprm_analyst', 'risk_manager', 'security_engineer']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const vendor = db
        .prepare('SELECT id, name FROM vendors WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as { id: string; name: string } | undefined;
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found.' });
        return;
      }

      const { assessment_type, outcome, findings_summary, next_review_date, exit_readiness_score, residual_risk_score } =
        req.body as {
          assessment_type?: string;
          outcome?: 'passed' | 'conditional' | 'failed';
          findings_summary?: string;
          next_review_date?: string;
          exit_readiness_score?: number;
          residual_risk_score?: number;
        };

      if (!assessment_type || !findings_summary || !['passed', 'conditional', 'failed'].includes(outcome || '')) {
        res.status(400).json({ error: 'assessment_type, outcome, and findings_summary are required.' });
        return;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO vendor_assessments (
          id, tenant_id, vendor_id, assessment_type, outcome, findings_summary, assessor, assessed_at, next_review_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        tenantId,
        vendor.id,
        assessment_type.trim(),
        outcome,
        findings_summary.trim(),
        req.user!.full_name,
        now.slice(0, 10),
        next_review_date || '2027-06-30'
      );

      const nextStatus = outcome === 'passed' ? 'active' : 'under_review';
      const nextSocStatus = outcome === 'passed' ? 'certified' : outcome === 'failed' ? 'gap_identified' : 'pending_review';
      db.prepare(`
        UPDATE vendors
        SET status = ?, soc2_iso_status = ?, last_assessed_at = ?,
            exit_readiness_score = COALESCE(?, exit_readiness_score),
            residual_risk_score = COALESCE(?, residual_risk_score)
        WHERE id = ? AND tenant_id = ?
      `).run(
        nextStatus,
        nextSocStatus,
        now,
        exit_readiness_score !== undefined ? Math.min(100, Math.max(0, Number(exit_readiness_score))) : null,
        residual_risk_score !== undefined ? Math.min(25, Math.max(1, Number(residual_risk_score))) : null,
        vendor.id,
        tenantId
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'vendor.assessed',
        resourceType: 'vendor',
        resourceId: vendor.id,
        afterState: { assessment_id: id, outcome },
      });

      res.status(201).json({ id, outcome });
    }
  );

  // =========================================================================
  // M11: Policy Lifecycle, Workforce Attestations & Exceptions
  // =========================================================================
  router.get('/policies', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const policies = db
      .prepare('SELECT * FROM policies WHERE tenant_id = ? ORDER BY code ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    const attestations = db
      .prepare('SELECT policy_id, user_id FROM policy_attestations WHERE tenant_id = ?')
      .all(tenantId) as Array<{ policy_id: string; user_id: string }>;
    const exceptions = db
      .prepare(
        `SELECT e.*, p.title as policy_title
         FROM policy_exceptions e
         LEFT JOIN policies p ON e.policy_id = p.id
         WHERE e.tenant_id = ?
         ORDER BY e.created_at DESC`
      )
      .all(tenantId);

    res.json({
      policies: policies.map((p) => {
        const polAtt = attestations.filter((a) => a.policy_id === p.id);
        return {
          ...p,
          attestation_count: polAtt.length,
          user_attested: polAtt.some((a) => a.user_id === req.user!.id),
        };
      }),
      exceptions,
    });
  });

  router.post(
    '/policies',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'privacy_counsel']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const body = req.body as Record<string, unknown>;
      const code = String(body.code ?? '').trim();
      const title = String(body.title ?? '').trim();
      const summary = String(body.summary ?? '').trim();
      if (!code || !title || !summary) {
        res.status(400).json({ error: 'code, title, and summary are required.' });
        return;
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO policies (
          id, tenant_id, code, title, category, version, owner, status, effective_date, next_review_date, summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)
      `).run(
        id,
        tenantId,
        code,
        title,
        String(body.category || 'Security Governance').trim(),
        String(body.version || 'v1.0').trim(),
        String(body.owner || req.user!.full_name).trim(),
        now.slice(0, 10),
        String(body.next_review_date || '2027-12-01'),
        summary,
        now
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'policy.published',
        resourceType: 'policy',
        resourceId: id,
        afterState: { code, title },
      });

      res.status(201).json({ id });
    }
  );

  router.post('/policies/:id/attest', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const policy = db
      .prepare('SELECT id, code, title FROM policies WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId) as { id: string; code: string; title: string } | undefined;
    if (!policy) {
      res.status(404).json({ error: 'Policy not found.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO policy_attestations (id, tenant_id, policy_id, user_id, user_name, user_profession, attested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(policy_id, user_id) DO UPDATE SET attested_at = excluded.attested_at
    `).run(
      crypto.randomUUID(),
      tenantId,
      policy.id,
      req.user!.id,
      req.user!.full_name,
      req.user!.profession || req.user!.role,
      now
    );

    recordAuditEvent(db, {
      tenantId,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'policy.attested',
      resourceType: 'policy',
      resourceId: policy.id,
      payload: { code: policy.code, profession: req.user!.profession },
    });

    res.json({ attested: true, attested_at: now });
  });

  router.post('/policy-exceptions', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const { policy_id, business_justification, compensating_controls, expires_at } = req.body as {
      policy_id?: string;
      business_justification?: string;
      compensating_controls?: string;
      expires_at?: string;
    };
    if (!policy_id || !business_justification || !compensating_controls) {
      res.status(400).json({ error: 'policy_id, business_justification, and compensating_controls are required.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO policy_exceptions (
        id, tenant_id, policy_id, requester, business_justification, compensating_controls, expires_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      id,
      tenantId,
      policy_id,
      req.user!.full_name,
      business_justification.trim(),
      compensating_controls.trim(),
      expires_at || '2027-03-01',
      now
    );

    recordAuditEvent(db, {
      tenantId,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'policy_exception.requested',
      resourceType: 'policy_exception',
      resourceId: id,
      afterState: { policy_id, expires_at },
    });

    res.status(201).json({ id });
  });

  router.post(
    '/policy-exceptions/:id/review',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'privacy_counsel']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { decision } = req.body as { decision?: 'approved' | 'rejected' };
      if (!decision || !['approved', 'rejected'].includes(decision)) {
        res.status(400).json({ error: 'decision must be approved or rejected.' });
        return;
      }

      db.prepare(
        'UPDATE policy_exceptions SET status = ?, approver_name = ? WHERE id = ? AND tenant_id = ?'
      ).run(decision, req.user!.full_name, req.params.id, tenantId);

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: `policy_exception.${decision}`,
        resourceType: 'policy_exception',
        resourceId: req.params.id,
      });

      res.json({ updated: true, status: decision });
    }
  );

  // =========================================================================
  // M12: Continuous Control Monitoring (CCM), KRIs & Security Incidents
  // =========================================================================
  router.get('/kris', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const kris = db.prepare('SELECT * FROM kri_metrics WHERE tenant_id = ? ORDER BY status DESC, name ASC').all(tenantId);
    const controlTests = db
      .prepare(
        `SELECT ct.*, fc.control_id as control_code, fc.framework
         FROM control_tests ct
         LEFT JOIN framework_controls fc ON ct.control_pk = fc.id
         WHERE ct.tenant_id = ?
         ORDER BY ct.tested_at DESC`
      )
      .all(tenantId);
    res.json({ kris, control_tests: controlTests });
  });

  router.patch(
    '/kris/:id',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'risk_manager', 'security_engineer']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const kri = db
        .prepare('SELECT * FROM kri_metrics WHERE id = ? AND tenant_id = ?')
        .get(req.params.id, tenantId) as
        | {
            id: string;
            target_threshold: number;
            critical_threshold: number;
            direction: 'higher_is_better' | 'lower_is_better';
          }
        | undefined;
      if (!kri) {
        res.status(404).json({ error: 'KRI metric not found.' });
        return;
      }

      const nextVal = Number((req.body as { current_value?: number }).current_value);
      if (!Number.isFinite(nextVal)) {
        res.status(400).json({ error: 'Valid numeric current_value is required.' });
        return;
      }

      let status: 'healthy' | 'warning' | 'breached' = 'healthy';
      if (kri.direction === 'higher_is_better') {
        if (nextVal < kri.critical_threshold) status = 'breached';
        else if (nextVal < kri.target_threshold) status = 'warning';
      } else {
        if (nextVal > kri.critical_threshold) status = 'breached';
        else if (nextVal > kri.target_threshold) status = 'warning';
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE kri_metrics SET current_value = ?, status = ?, updated_at = ? WHERE id = ? AND tenant_id = ?').run(
        nextVal,
        status,
        now,
        kri.id,
        tenantId
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'kri.updated',
        resourceType: 'kri_metric',
        resourceId: kri.id,
        afterState: { current_value: nextVal, status },
      });

      res.json({ updated: true, current_value: nextVal, status });
    }
  );

  router.post(
    '/control-tests',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'security_engineer', 'lead_auditor']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { control_pk, test_method, sample_size, exceptions_found, notes } = req.body as {
        control_pk?: string;
        test_method?: 'automated_telemetry' | 'sampling_inspection' | 'tabletop_walkthrough';
        sample_size?: number;
        exceptions_found?: number;
        notes?: string;
      };
      if (!control_pk || !test_method) {
        res.status(400).json({ error: 'control_pk and test_method are required.' });
        return;
      }

      const sSize = Math.max(1, Number(sample_size || 1));
      const exc = Math.max(0, Number(exceptions_found || 0));
      const effectiveness = exc === 0 ? 'effective' : exc <= Math.ceil(sSize * 0.2) ? 'partially_effective' : 'ineffective';
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO control_tests (
          id, tenant_id, control_pk, test_method, sample_size, exceptions_found, effectiveness, tester_name, notes, tested_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, tenantId, control_pk, test_method, sSize, exc, effectiveness, req.user!.full_name, (notes || '').trim(), now);

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'control_test.recorded',
        resourceType: 'control_test',
        resourceId: id,
        afterState: { control_pk, effectiveness, exceptions_found: exc },
      });

      res.status(201).json({ id, effectiveness });
    }
  );

  router.get('/incidents', requireAuth, (req: AuthenticatedRequest, res) => {
    const incidents = db
      .prepare('SELECT * FROM security_incidents WHERE tenant_id = ? ORDER BY detected_at DESC')
      .all(req.user!.tenant_id);
    res.json({ incidents });
  });

  router.post(
    '/incidents',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'security_engineer', 'risk_manager', 'bcm_lead']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { title, severity, regulatory_sla_hours, root_cause_summary } = req.body as {
        title?: string;
        severity?: 'critical' | 'high' | 'medium' | 'low';
        regulatory_sla_hours?: number;
        root_cause_summary?: string;
      };
      if (!title || title.trim().length < 4) {
        res.status(400).json({ error: 'Incident title is required.' });
        return;
      }

      const slaHours = Math.max(1, Number(regulatory_sla_hours || 24));
      const nowMs = Date.now();
      const detectedAt = new Date(nowMs).toISOString();
      const slaDeadline = new Date(nowMs + slaHours * 3_600_000).toISOString();
      const id = crypto.randomUUID();

      db.prepare(`
        INSERT INTO security_incidents (
          id, tenant_id, title, severity, regulatory_sla_hours, detected_at, sla_deadline,
          notification_submitted, containment_status, lead_responder, root_cause_summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'investigating', ?, ?, ?)
      `).run(
        id,
        tenantId,
        title.trim(),
        ['critical', 'high', 'medium', 'low'].includes(severity || '') ? severity : 'high',
        slaHours,
        detectedAt,
        slaDeadline,
        req.user!.full_name,
        (root_cause_summary || '').trim(),
        detectedAt
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'incident.logged',
        resourceType: 'security_incident',
        resourceId: id,
        afterState: { severity, regulatory_sla_hours: slaHours },
      });

      res.status(201).json({ id, sla_deadline: slaDeadline });
    }
  );

  router.patch(
    '/incidents/:id',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'security_engineer', 'risk_manager', 'bcm_lead']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const { containment_status, notification_submitted } = req.body as {
        containment_status?: string;
        notification_submitted?: boolean;
      };

      db.prepare(`
        UPDATE security_incidents
        SET containment_status = COALESCE(?, containment_status),
            notification_submitted = COALESCE(?, notification_submitted)
        WHERE id = ? AND tenant_id = ?
      `).run(
        containment_status && ['investigating', 'contained', 'eradicated', 'closed'].includes(containment_status)
          ? containment_status
          : null,
        notification_submitted !== undefined ? (notification_submitted ? 1 : 0) : null,
        req.params.id,
        tenantId
      );

      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'incident.updated',
        resourceType: 'security_incident',
        resourceId: req.params.id,
        afterState: { containment_status, notification_submitted },
      });

      res.json({ updated: true });
    }
  );

  // =========================================================================
  // M13: Business Continuity (BCM / BIA) & Privacy Governance (RoPA / DPIA)
  // =========================================================================
  router.get('/resilience-privacy', requireAuth, (req: AuthenticatedRequest, res) => {
    const tenantId = req.user!.tenant_id;
    const bcmPlans = db.prepare('SELECT * FROM bcm_plans WHERE tenant_id = ? ORDER BY rto_hours ASC').all(tenantId);
    const privacyRecords = db.prepare('SELECT * FROM privacy_ropa WHERE tenant_id = ? ORDER BY updated_at DESC').all(tenantId);
    res.json({ bcm_plans: bcmPlans, privacy_records: privacyRecords });
  });

  router.post(
    '/bcm',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'bcm_lead', 'risk_manager']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const body = req.body as Record<string, unknown>;
      const processName = String(body.business_process ?? '').trim();
      const strategy = String(body.failover_strategy ?? '').trim();
      if (!processName || !strategy) {
        res.status(400).json({ error: 'business_process and failover_strategy are required.' });
        return;
      }
      const id = crypto.randomUUID();
      db.prepare(`
        INSERT INTO bcm_plans (
          id, tenant_id, business_process, criticality, rto_hours, rpo_hours,
          failover_strategy, last_drill_date, drill_outcome, next_drill_date, owner
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        tenantId,
        processName,
        ['tier_1_mission_critical', 'tier_2_essential', 'tier_3_support'].includes(String(body.criticality))
          ? String(body.criticality)
          : 'tier_1_mission_critical',
        Math.max(0.25, Number(body.rto_hours ?? 4)),
        Math.max(0.1, Number(body.rpo_hours ?? 1)),
        strategy,
        new Date().toISOString().slice(0, 10),
        ['passed', 'partial', 'overdue'].includes(String(body.drill_outcome)) ? String(body.drill_outcome) : 'passed',
        String(body.next_drill_date || '2027-06-01'),
        String(body.owner || req.user!.full_name).trim()
      );
      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'bcm_plan.recorded',
        resourceType: 'bcm_plan',
        resourceId: id,
      });
      res.status(201).json({ id });
    }
  );

  router.post(
    '/privacy',
    requireAuth,
    requireRoles(db, ['admin', 'compliance_officer', 'privacy_counsel']),
    (req: AuthenticatedRequest, res) => {
      const tenantId = req.user!.tenant_id;
      const body = req.body as Record<string, unknown>;
      const activity = String(body.processing_activity ?? '').trim();
      const lawfulBasis = String(body.lawful_basis ?? '').trim();
      if (!activity || !lawfulBasis) {
        res.status(400).json({ error: 'processing_activity and lawful_basis are required.' });
        return;
      }
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO privacy_ropa (
          id, tenant_id, processing_activity, lawful_basis, data_subjects, data_categories,
          cross_border_transfer, retention_period, dpia_status, dpo_owner, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        tenantId,
        activity,
        lawfulBasis,
        String(body.data_subjects || 'Customers').trim(),
        String(body.data_categories || 'Account & Transaction Metadata').trim(),
        String(body.cross_border_transfer || 'EU/EEA Only').trim(),
        String(body.retention_period || '5 Years').trim(),
        ['approved', 'in_progress', 'required'].includes(String(body.dpia_status)) ? String(body.dpia_status) : 'in_progress',
        String(body.dpo_owner || req.user!.full_name).trim(),
        now
      );
      recordAuditEvent(db, {
        tenantId,
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        actorRole: req.user!.role,
        action: 'privacy_ropa.recorded',
        resourceType: 'privacy_ropa',
        resourceId: id,
      });
      res.status(201).json({ id });
    }
  );

  return router;
}
