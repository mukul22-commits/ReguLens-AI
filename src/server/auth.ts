import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import type { AuthUser, UserRole } from '../types/grc.js';
import { recordAuditEvent } from './auditLedger.js';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getSigningSecret(): string {
  return process.env.API_SECRET_KEY && process.env.API_SECRET_KEY.length >= 16
    ? process.env.API_SECRET_KEY
    : EPHEMERAL_FALLBACK_SECRET;
}

const TOKEN_TTL_SECONDS = 480 * 60; // 480 minutes
const MFA_CHALLENGE_TTL_SECONDS = 5 * 60; // 5 minutes

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_';
  const all = upper + lower + digits + symbols;
  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  for (let i = chars.length; i < length; i++) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function generateUniqueWorkId(db: Database.Database, tenantId: string, prefix: string): string {
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'USR';
  for (let attempt = 0; attempt < 25; attempt++) {
    const num = crypto.randomInt(1000, 9999);
    const candidate = `${cleanPrefix}-${num}`;
    const exists = db
      .prepare('SELECT id FROM users WHERE tenant_id = ? AND work_id = ?')
      .get(tenantId, candidate);
    if (!exists) return candidate;
  }
  return `${cleanPrefix}-${Date.now().toString().slice(-6)}`;
}

interface TokenPayload {
  sub: string;
  tenant_id: string;
  email: string;
  role: UserRole;
  purpose?: 'access';
  iat: number;
  exp: number;
}

interface MfaChallengePayload {
  sub: string;
  tenant_id: string;
  purpose: 'mfa_challenge';
  iat: number;
  exp: number;
}

function base64UrlEncode(data: string | Buffer): string {
  return Buffer.from(data).toString('base64url');
}

function base64UrlDecode(data: string): string {
  return Buffer.from(data, 'base64url').toString('utf8');
}

export function signAuthToken(user: AuthUser): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadObj: TokenPayload = {
    sub: user.id,
    tenant_id: user.tenant_id,
    email: user.email,
    role: user.role,
    purpose: 'access',
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string };
    // Enforce strict HS256 allow-list
    if (header.alg !== 'HS256') return null;

    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as TokenPayload & { purpose?: string };
    if (payload.purpose && payload.purpose !== 'access') return null;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.exp || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

export function signMfaChallengeToken(userId: string, tenantId: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadObj: MfaChallengePayload = {
    sub: userId,
    tenant_id: tenantId,
    purpose: 'mfa_challenge',
    iat: now,
    exp: now + MFA_CHALLENGE_TTL_SECONDS,
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyMfaChallengeToken(token: string): MfaChallengePayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as MfaChallengePayload;
    if (payload.purpose !== 'mfa_challenge') return null;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.tenant_id || !payload.exp || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export function createAuthMiddleware(db: Database.Database) {
  return function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Provide a valid Bearer token.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const decoded = verifyAuthToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return;
    }

    const row = db
      .prepare(
        'SELECT id, tenant_id, work_id, email, full_name, role, profession, department, must_change_password, active, mfa_enabled, created_at FROM users WHERE id = ? AND tenant_id = ?'
      )
      .get(decoded.sub, decoded.tenant_id) as (Omit<AuthUser, 'mfa_enabled'> & { mfa_enabled?: number | boolean }) | undefined;

    if (!row || row.active !== 1) {
      res.status(401).json({ error: 'Account is inactive or no longer exists.' });
      return;
    }

    req.user = {
      ...row,
      mfa_enabled: Boolean(row.mfa_enabled),
    };
    next();
  };
}

export function requireRoles(db: Database.Database, allowedRoles: UserRole[]) {
  return function roleGuard(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      recordAuditEvent(db, {
        tenantId: req.user.tenant_id,
        actorId: req.user.id,
        actorEmail: req.user.email,
        actorRole: req.user.role,
        action: 'rbac.access_denied',
        resourceType: 'route',
        resourceId: `${req.method} ${req.path}`,
        payload: { required_roles: allowedRoles, actual_role: req.user.role },
      });
      res.status(403).json({
        error: `Forbidden: requires role [${allowedRoles.join(', ')}], current role is '${req.user.role}'.`,
      });
      return;
    }
    next();
  };
}
