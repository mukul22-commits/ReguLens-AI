import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  UserPlus,
  KeyRound,
  Copy,
  Check,
  Lock,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { PasswordStrengthMeter } from './PasswordStrengthMeter.tsx';
import {
  PROFESSION_OPTIONS,
  type AdminClaimRequest,
  type AuditEventRecord,
  type AuthUser,
  type UserRole,
} from '../types/grc.ts';

interface LedgerVerification {
  valid: boolean;
  total_events: number;
  verified_events: number;
  broken_at_seq: number | null;
  reason: string;
  latest_hash: string | null;
  checked_at: string;
}

interface IssuedCredentialReceipt {
  full_name: string;
  email: string;
  profession: string;
  work_id: string;
  password: string;
}

interface Props {
  currentUser: AuthUser;
  onCurrentUserUpdated?: (user: AuthUser) => void;
}

export const AuditLedgerGovernanceView: React.FC<Props> = ({ currentUser, onCurrentUserUpdated }) => {
  const [events, setEvents] = useState<AuditEventRecord[]>([]);
  const [verification, setVerification] = useState<LedgerVerification | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [adminClaims, setAdminClaims] = useState<AdminClaimRequest[]>([]);
  const [claimNotes, setClaimNotes] = useState<Record<string, string>>({});
  const [reviewingClaimId, setReviewingClaimId] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Admin profession-based provisioning
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<Exclude<UserRole, 'admin'>>('risk_manager');
  const [customProfession, setCustomProfession] = useState('');
  const [customDepartment, setCustomDepartment] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [issuedReceipt, setIssuedReceipt] = useState<IssuedCredentialReceipt | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const isAdmin = currentUser.role === 'admin';
  const selectedProfessionMeta =
    PROFESSION_OPTIONS.find((p) => p.role === newRole) ?? PROFESSION_OPTIONS[0];

  async function loadAll() {
    try {
      setLoading(true);
      const [evRes, verRes] = await Promise.all([
        apiRequest<{ events: AuditEventRecord[] }>(
          actionFilter ? `/audit-events?action=${encodeURIComponent(actionFilter)}` : '/audit-events'
        ),
        apiRequest<LedgerVerification>('/audit-events/verify'),
      ]);
      setEvents(evRes.events);
      setVerification(verRes);

      if (isAdmin) {
        const [usrRes, claimRes] = await Promise.all([
          apiRequest<{ users: AuthUser[] }>('/users'),
          apiRequest<{ claims: AdminClaimRequest[] }>('/admin-claims'),
        ]);
        setUsers(usrRes.users);
        setAdminClaims(claimRes.claims);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit ledger');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [actionFilter]);

  async function handleVerifyLedger() {
    setError(null);
    try {
      const res = await apiRequest<LedgerVerification>('/audit-events/verify');
      setVerification(res);
      setNotice(res.reason);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCopiedReceipt(false);
    try {
      const res = await apiRequest<{
        user: AuthUser;
        generated_work_id: string;
        generated_password: string;
      }>('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newEmail,
          full_name: newName,
          role: newRole,
          profession: customProfession.trim() || selectedProfessionMeta.profession,
          department: customDepartment.trim() || selectedProfessionMeta.department,
          password: newPassword.trim() || undefined,
          require_password_change: true,
        }),
      });
      setIssuedReceipt({
        full_name: res.user.full_name,
        email: res.user.email,
        profession: res.user.profession,
        work_id: res.generated_work_id,
        password: res.generated_password,
      });
      setNewEmail('');
      setNewName('');
      setCustomProfession('');
      setCustomDepartment('');
      setNewPassword('');
      setNotice(`Provisioned ${res.user.full_name} with Work ID ${res.generated_work_id}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to provision practitioner account');
    }
  }

  async function handleRotateCredentials(user: AuthUser) {
    setError(null);
    setNotice(null);
    setCopiedReceipt(false);
    try {
      const res = await apiRequest<{
        id: string;
        work_id: string;
        email: string;
        generated_password: string;
      }>(`/users/${user.id}/rotate-credentials`, {
        method: 'POST',
      });
      setIssuedReceipt({
        full_name: user.full_name,
        email: res.email,
        profession: user.profession,
        work_id: res.work_id,
        password: res.generated_password,
      });
      setNotice(`Rotated password for ${user.full_name} (${res.work_id}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Credential rotation failed');
    }
  }

  async function handleToggleUserStatus(user: AuthUser) {
    setError(null);
    setNotice(null);
    try {
      const nextActive = user.active !== 1;
      await apiRequest(`/users/${user.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ active: nextActive }),
      });
      setNotice(`${user.full_name} (${user.work_id}) marked ${nextActive ? 'active' : 'deactivated'}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account status');
    }
  }

  async function copyIssuedCredentials() {
    if (!issuedReceipt) return;
    const text = `ReguLens AI Access Credentials\nName: ${issuedReceipt.full_name}\nProfession: ${issuedReceipt.profession}\nWork ID: ${issuedReceipt.work_id}\nEmail: ${issuedReceipt.email}\nTemporary Password: ${issuedReceipt.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReceipt(true);
    } catch {
      setCopiedReceipt(false);
    }
  }

  async function handleReviewAdminClaim(claim: AdminClaimRequest, decision: 'approved' | 'rejected') {
    setError(null);
    setNotice(null);
    setReviewingClaimId(claim.id);
    try {
      const res = await apiRequest<{
        claim: AdminClaimRequest;
        admin_transferred: boolean;
        updated_current_user: AuthUser;
      }>(`/admin-claims/${claim.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          review_note: claimNotes[claim.id] || '',
        }),
      });
      if (decision === 'approved') {
        if (res.admin_transferred && res.updated_current_user) {
          onCurrentUserUpdated?.(res.updated_current_user);
          setNotice(
            `Approved claim ${claim.claim_code}. Ownership of ADMIN-0001 transferred to ${claim.applicant_name}; your account transitioned to ${res.updated_current_user.profession} (${res.updated_current_user.work_id}).`
          );
          return;
        }
        setNotice(`Approved admin claim ${claim.claim_code} for ${claim.applicant_name}.`);
      } else {
        setNotice(`Rejected admin claim ${claim.claim_code} (${claim.applicant_email}).`);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review admin claim request');
    } finally {
      setReviewingClaimId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Tamper-Evident Audit Ledger &amp; Profession Identity Governance
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Single-Admin IAM governance with profession-based Work ID issuance, credential rotation, and SHA-256 hash-chained audit logging.
          </p>
        </div>

        <button
          onClick={handleVerifyLedger}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Verify Hash Chain</span>
        </button>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">{error}</div>}
      {notice && <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">{notice}</div>}

      {verification && (
        <div
          className={`p-4 rounded-lg border flex flex-wrap items-center justify-between gap-4 ${
            verification.valid ? 'bg-emerald-50/70 border-emerald-200' : 'bg-red-50 border-red-200'
          }`}
        >
          <div className="flex items-center gap-2.5 text-sm">
            {verification.valid ? (
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0" />
            )}
            <div>
              <p className="font-semibold text-slate-900">{verification.reason}</p>
              <p className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                Verified {verification.verified_events}/{verification.total_events} events · Head Digest: {verification.latest_hash?.slice(0, 24) ?? 'none'}…
              </p>
            </div>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            Checked {verification.checked_at.slice(0, 19)}Z
          </span>
        </div>
      )}

      {issuedReceipt && (
        <div className="bg-slate-900 text-white border border-slate-800 rounded-lg p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-[#2DD4BF] text-xs font-semibold uppercase tracking-wide">
                <KeyRound className="w-4 h-4" />
                <span>Issued Work ID &amp; One-Time Password</span>
              </div>
              <p className="text-xs text-slate-300 mt-1">
                Share these credentials directly with <span className="text-white font-medium">{issuedReceipt.full_name}</span> ({issuedReceipt.profession}). The plaintext password is not stored and cannot be retrieved again.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={copyIssuedCredentials}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md"
              >
                {copiedReceipt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedReceipt ? 'Copied' : 'Copy Credentials'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIssuedReceipt(null)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-md"
              >
                Dismiss
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mt-4 text-xs">
            <div className="bg-slate-800/80 border border-slate-700 rounded-md p-3">
              <p className="text-slate-400">Work ID</p>
              <p className="font-mono text-sm font-semibold text-[#2DD4BF] mt-1 tabular-nums">{issuedReceipt.work_id}</p>
            </div>
            <div className="bg-slate-800/80 border border-slate-700 rounded-md p-3">
              <p className="text-slate-400">Generated Password</p>
              <p className="font-mono text-sm font-semibold text-white mt-1 select-all">{issuedReceipt.password}</p>
            </div>
            <div className="bg-slate-800/80 border border-slate-700 rounded-md p-3">
              <p className="text-slate-400">Email</p>
              <p className="font-mono text-slate-200 mt-1 truncate">{issuedReceipt.email}</p>
            </div>
            <div className="bg-slate-800/80 border border-slate-700 rounded-md p-3">
              <p className="text-slate-400">Assigned Profession</p>
              <p className="text-slate-200 font-medium mt-1 truncate">{issuedReceipt.profession}</p>
            </div>
          </div>
        </div>
      )}

      {isAdmin && (
        <div
          className={`bg-white rounded-lg border overflow-hidden ${
            adminClaims.some((c) => c.status === 'pending_approval')
              ? 'border-amber-300'
              : 'border-slate-200'
          }`}
        >
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Admin Account Claim Approvals
              </h2>
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                {adminClaims.filter((c) => c.status === 'pending_approval').length} Pending
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Requests submitted via &ldquo;Claim Admin Account&rdquo; remain inactive until approved here.
            </p>
          </div>

          {adminClaims.length === 0 ? (
            <div className="px-5 py-4 text-xs text-slate-500">
              No Admin claim requests have been submitted.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {adminClaims.map((claim) => {
                const isPending = claim.status === 'pending_approval';
                const isBusy = reviewingClaimId === claim.id;
                return (
                  <div key={claim.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-semibold text-slate-900">{claim.claim_code}</span>
                        <span className="font-medium text-slate-900">{claim.applicant_name}</span>
                        <span className="font-mono text-slate-500">{claim.applicant_email}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium uppercase ${
                            claim.status === 'pending_approval'
                              ? 'bg-amber-100 text-amber-900'
                              : claim.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-red-100 text-red-900'
                          }`}
                        >
                          {claim.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        <span className="font-medium text-slate-700">Department:</span> {claim.department} ·{' '}
                        <span className="font-medium text-slate-700">Justification:</span> {claim.justification}
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono">
                        Requested {claim.created_at.replace('T', ' ').slice(0, 19)}Z
                        {claim.reviewed_at
                          ? ` · Reviewed by ${claim.reviewer_email || 'Admin'} at ${claim.reviewed_at.replace('T', ' ').slice(0, 19)}Z`
                          : ''}
                        {claim.review_note ? ` · Note: ${claim.review_note}` : ''}
                      </p>
                    </div>

                    {isPending ? (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                        <input
                          type="text"
                          placeholder="Optional approval / rejection note..."
                          value={claimNotes[claim.id] || ''}
                          onChange={(e) =>
                            setClaimNotes((prev) => ({ ...prev, [claim.id]: e.target.value }))
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-56"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewAdminClaim(claim, 'approved')}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D655E] text-white font-medium rounded-md disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Processing...' : 'Approve & Transfer Admin'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewAdminClaim(claim, 'rejected')}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 border border-red-200 text-red-700 hover:bg-red-50 font-medium rounded-md disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">
                        Decision finalized
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {isAdmin ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleCreateUser} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3.5">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Issue Work ID &amp; Password by Profession
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Single-Admin Policy enforced at DB level. Select the practitioner&apos;s profession to auto-generate a scoped Work ID ({selectedProfessionMeta.workIdPrefix}-XXXX) and high-entropy password.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Nadia Chen"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Work Email</label>
                <input
                  type="email"
                  required
                  placeholder="nadia@meridian.local"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Work Role &amp; Profession</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as Exclude<UserRole, 'admin'>)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {PROFESSION_OPTIONS.map((opt) => (
                  <option key={opt.role} value={opt.role}>
                    [{opt.workIdPrefix}] {opt.profession} — {opt.department}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1.5">
                <span className="font-medium text-slate-700">Granted Scope:</span> {selectedProfessionMeta.scopeSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Profession Title (optional override)
                </label>
                <input
                  type="text"
                  placeholder={selectedProfessionMeta.profession}
                  value={customProfession}
                  onChange={(e) => setCustomProfession(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department (optional override)
                </label>
                <input
                  type="text"
                  placeholder={selectedProfessionMeta.department}
                  value={customDepartment}
                  onChange={(e) => setCustomDepartment(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Password Override (leave blank to auto-generate 14-char password)
              </label>
              <input
                type="text"
                minLength={8}
                placeholder="Auto-generated cryptographically if left blank"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
              {newPassword.trim().length > 0 && <PasswordStrengthMeter password={newPassword} />}
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Generate Work ID &amp; Password</span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Tenant Directory &amp; Work IDs ({users.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  1 locked System Administrator · {users.filter((u) => u.role !== 'admin').length} Admin-provisioned practitioners
                </p>
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {users.map((u) => {
                const isSoleAdmin = u.role === 'admin';
                return (
                  <div key={u.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-semibold text-[#0F766E] tabular-nums">
                          {u.work_id || 'UNASSIGNED'}
                        </span>
                        <span className="font-medium text-slate-900">{u.full_name}</span>
                        {u.active !== 1 && (
                          <span className="text-[11px] font-medium text-red-700 uppercase">Deactivated</span>
                        )}
                        {u.must_change_password === 1 && (
                          <span className="text-[11px] font-medium text-amber-700">Temp Password</span>
                        )}
                        {u.mfa_enabled && (
                          <span className="text-[11px] font-medium text-emerald-700">2FA Enabled</span>
                        )}
                      </div>
                      <p className="text-slate-600 mt-0.5">
                        {u.profession} · <span className="text-slate-500">{u.department}</span>
                      </p>
                      <p className="text-slate-400 font-mono text-[11px] mt-0.5">{u.email}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isSoleAdmin ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded text-[11px] font-medium text-slate-700">
                          <Lock className="w-3 h-3" />
                          Sole Admin · Protected
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRotateCredentials(u)}
                            className="px-2.5 py-1 border border-slate-300 hover:bg-slate-50 rounded text-[11px] font-medium text-slate-700"
                          >
                            Rotate Password
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleUserStatus(u)}
                            className={`px-2.5 py-1 border rounded text-[11px] font-medium ${
                              u.active === 1
                                ? 'border-red-200 text-red-700 hover:bg-red-50'
                                : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {u.active === 1 ? 'Deactivate' : 'Activate'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-4 text-xs text-slate-600 flex items-center gap-2.5">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            User provisioning and Work ID credential issuance are restricted exclusively to the single System Administrator account.
          </span>
        </div>
      )}

      {/* Immutable Audit Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Immutable Event Ledger ({events.length})
          </h2>
          <input
            type="text"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action (e.g. user, vendor, policy, incident)..."
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-72"
          />
        </div>

        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading ledger events...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Seq</th>
                  <th className="py-2.5 px-4">Timestamp (UTC)</th>
                  <th className="py-2.5 px-4">Actor &amp; Role</th>
                  <th className="py-2.5 px-4">Action &amp; Resource</th>
                  <th className="py-2.5 px-4">Hash Chain (Prev → Event)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">#{ev.seq}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {ev.created_at.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="font-medium text-slate-900 block">{ev.actor_email}</span>
                      <span className="text-slate-500 uppercase">{ev.actor_role.replace(/_/g, ' ')}</span>
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="font-mono font-semibold text-slate-900 block">{ev.action}</span>
                      <span className="text-slate-500 font-mono">
                        {ev.resource_type}: {ev.resource_id.slice(0, 24)}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                      <span className="block">prev: {ev.prev_hash.slice(0, 14)}…</span>
                      <span className="block text-teal-800">curr: {ev.event_hash.slice(0, 14)}…</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
