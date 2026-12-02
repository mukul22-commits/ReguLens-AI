import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import type { AuditEventRecord } from '../types/grc.js';

export interface AuditEventInput {
  tenantId: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  beforeState?: unknown;
  afterState?: unknown;
  payload?: Record<string, unknown>;
  correlationId?: string;
}

export function sha256Text(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function computeEventHash(params: {
  prevHash: string;
  tenantId: string;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  beforeDigest: string;
  afterDigest: string;
  payloadJson: string;
  createdAt: string;
}): string {
  const canonical = [
    params.prevHash,
    params.tenantId,
    params.actorId,
    params.action,
    params.resourceType,
    params.resourceId,
    params.beforeDigest,
    params.afterDigest,
    params.payloadJson,
    params.createdAt,
  ].join('|');
  return sha256Text(canonical);
}

export function recordAuditEvent(db: Database.Database, input: AuditEventInput): AuditEventRecord {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const beforeDigest = input.beforeState !== undefined ? sha256Text(JSON.stringify(input.beforeState)) : 'none';
  const afterDigest = input.afterState !== undefined ? sha256Text(JSON.stringify(input.afterState)) : 'none';
  const payloadJson = JSON.stringify(input.payload ?? {});
  const correlationId = input.correlationId || crypto.randomUUID();

  const lastRow = db
    .prepare('SELECT event_hash FROM audit_events ORDER BY seq DESC LIMIT 1')
    .get() as { event_hash: string } | undefined;

  const prevHash = lastRow?.event_hash ?? 'GENESIS_00000000000000000000000000000000000000000000000000000000';
  const eventHash = computeEventHash({
    prevHash,
    tenantId: input.tenantId,
    actorId: input.actorId,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    beforeDigest,
    afterDigest,
    payloadJson,
    createdAt,
  });

  const info = db
    .prepare(
      `INSERT INTO audit_events (
        id, tenant_id, actor_id, actor_email, actor_role, action,
        resource_type, resource_id, before_digest, after_digest,
        payload_json, correlation_id, prev_hash, event_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      input.tenantId,
      input.actorId,
      input.actorEmail,
      input.actorRole,
      input.action,
      input.resourceType,
      input.resourceId,
      beforeDigest,
      afterDigest,
      payloadJson,
      correlationId,
      prevHash,
      eventHash,
      createdAt
    );

  return {
    seq: Number(info.lastInsertRowid),
    id,
    tenant_id: input.tenantId,
    actor_id: input.actorId,
    actor_email: input.actorEmail,
    actor_role: input.actorRole,
    action: input.action,
    resource_type: input.resourceType,
    resource_id: input.resourceId,
    before_digest: beforeDigest,
    after_digest: afterDigest,
    payload_json: payloadJson,
    correlation_id: correlationId,
    prev_hash: prevHash,
    event_hash: eventHash,
    created_at: createdAt,
  };
}

export interface LedgerVerificationResult {
  valid: boolean;
  total_events: number;
  verified_events: number;
  broken_at_seq: number | null;
  reason: string;
  latest_hash: string | null;
  checked_at: string;
}

export function verifyAuditLedgerIntegrity(db: Database.Database): LedgerVerificationResult {
  const rows = db
    .prepare('SELECT * FROM audit_events ORDER BY seq ASC')
    .all() as AuditEventRecord[];

  let expectedPrevHash = 'GENESIS_00000000000000000000000000000000000000000000000000000000';
  let verifiedCount = 0;

  for (const row of rows) {
    if (row.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        total_events: rows.length,
        verified_events: verifiedCount,
        broken_at_seq: row.seq,
        reason: `Chain link mismatch at seq ${row.seq}: prev_hash does not match preceding event_hash`,
        latest_hash: row.event_hash,
        checked_at: new Date().toISOString(),
      };
    }

    const recomputed = computeEventHash({
      prevHash: row.prev_hash,
      tenantId: row.tenant_id,
      actorId: row.actor_id,
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      beforeDigest: row.before_digest,
      afterDigest: row.after_digest,
      payloadJson: row.payload_json,
      createdAt: row.created_at,
    });

    if (recomputed !== row.event_hash) {
      return {
        valid: false,
        total_events: rows.length,
        verified_events: verifiedCount,
        broken_at_seq: row.seq,
        reason: `Digest mismatch at seq ${row.seq}: record payload or metadata was altered`,
        latest_hash: row.event_hash,
        checked_at: new Date().toISOString(),
      };
    }

    expectedPrevHash = row.event_hash;
    verifiedCount += 1;
  }

  return {
    valid: true,
    total_events: rows.length,
    verified_events: verifiedCount,
    broken_at_seq: null,
    reason: rows.length === 0 ? 'Ledger is empty' : 'All hash-chain links and event digests verified',
    latest_hash: rows.length > 0 ? rows[rows.length - 1].event_hash : null,
    checked_at: new Date().toISOString(),
  };
}
