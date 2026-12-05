import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  ArrowRight,
  KeyRound,
  UserCog,
  Scale,
  ClipboardCheck,
  Grid2x2,
  Building2,
  Activity,
  FileCheck2,
  ServerCrash,
  Eye,
  EyeOff,
  Clock,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  Wand2,
  Smartphone,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { evaluatePasswordStrength, generateClientSecurePassword } from '../lib/passwordPolicy.ts';
import { PasswordStrengthMeter } from './PasswordStrengthMeter.tsx';
import {
  PROFESSION_OPTIONS,
  type AdminClaimRequest,
  type AuthUser,
  type UserRole,
} from '../types/grc.ts';

interface AuthGateProps {
  needsBootstrap: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

interface RolePortalMeta {
  role: UserRole;
  label: string;
  shortLabel: string;
  department: string;
  workIdPrefix: string;
  sampleWorkId: string;
  sampleEmail: string;
  scopeSummary: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_ICON_MAP: Record<Exclude<UserRole, 'admin'>, React.ComponentType<{ className?: string }>> = {
  compliance_officer: Scale,
  lead_auditor: ClipboardCheck,
  risk_manager: Grid2x2,
  tprm_analyst: Building2,
  security_engineer: Activity,
  privacy_counsel: FileCheck2,
  bcm_lead: ServerCrash,
};

const ROLE_PORTALS: RolePortalMeta[] = [
  {
    role: 'admin',
    label: 'System Administrator',
    shortLabel: 'System Admin',
    department: 'Platform Security & Governance',
    workIdPrefix: 'ADMIN',
    sampleWorkId: 'ADMIN-0001',
    sampleEmail: 'admin@meridian.local',
    scopeSummary: 'Sole IAM authority: provision practitioner roles, issue Work IDs & passwords, rotate credentials, and verify the hash-chained audit ledger.',
    icon: UserCog,
  },
  ...PROFESSION_OPTIONS.map((opt) => ({
    role: opt.role,
    label: opt.profession,
    shortLabel: opt.profession.split(' (')[0].replace(' / Internal Auditor', ' Auditor').replace(' / DPO', ''),
    department: opt.department,
    workIdPrefix: opt.workIdPrefix,
    sampleWorkId: `${opt.workIdPrefix}-1001`,
    sampleEmail: `${opt.workIdPrefix.toLowerCase()}@meridian.local`,
    scopeSummary: opt.scopeSummary,
    icon: ROLE_ICON_MAP[opt.role],
  })),
];

export const AuthGate: React.FC<AuthGateProps> = ({ needsBootstrap, onAuthenticated }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authTab, setAuthTab] = useState<'login' | 'setup'>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Bootstrap fields (Sole System Administrator claim)
  const [adminName, setAdminName] = useState('Marcus Vance');
  const [adminEmail, setAdminEmail] = useState('admin@meridian.local');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [copiedAdminPw, setCopiedAdminPw] = useState(false);
  const [createTeamAccounts, setCreateTeamAccounts] = useState(false);
  const [complianceEmail, setComplianceEmail] = useState('compliance@meridian.local');
  const [auditorEmail, setAuditorEmail] = useState('auditor@meridian.local');
  const [initializeSampleCorpus, setInitializeSampleCorpus] = useState(true);

  // Role-based Login fields (Role selection + Admin-issued Work ID or Email + Password)
  const [selectedRole, setSelectedRole] = useState<UserRole>('admin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfaChallenge, setMfaChallenge] = useState<{
    mfa_token: string;
    user_preview: { work_id: string; email: string; full_name: string; profession: string };
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  // Approval-gated Admin Claim fields (when workspace already has an active Admin)
  const [claimSubTab, setClaimSubTab] = useState<'request' | 'status'>('request');
  const [claimName, setClaimName] = useState('');
  const [claimEmail, setClaimEmail] = useState('');
  const [claimDepartment, setClaimDepartment] = useState('Platform Security & Governance');
  const [claimJustification, setClaimJustification] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirmPassword, setClaimConfirmPassword] = useState('');
  const [showClaimPassword, setShowClaimPassword] = useState(false);
  const [submittedClaim, setSubmittedClaim] = useState<AdminClaimRequest | null>(null);
  const [copiedClaimCode, setCopiedClaimCode] = useState(false);
  const [copiedClaimPw, setCopiedClaimPw] = useState(false);

  // Claim Status Lookup fields
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupCode, setLookupCode] = useState('');
  const [lookupResult, setLookupResult] = useState<AdminClaimRequest | null>(null);

  const activePortal = ROLE_PORTALS.find((r) => r.role === selectedRole) ?? ROLE_PORTALS[0];
  const ActiveRoleIcon = activePortal.icon;

  const adminPwEval = evaluatePasswordStrength(adminPassword);
  const adminPasswordsMatch = adminPassword.length > 0 && adminPassword === adminConfirmPassword;
  const claimPwEval = evaluatePasswordStrength(claimPassword);
  const claimPasswordsMatch = claimPassword.length > 0 && claimPassword === claimConfirmPassword;

  function handleGenerateAdminPassword() {
    const generated = generateClientSecurePassword(16);
    setAdminPassword(generated);
    setAdminConfirmPassword('');
    setShowAdminPassword(true);
    setCopiedAdminPw(false);
    setError(null);
  }

  function handleGenerateClaimPassword() {
    const generated = generateClientSecurePassword(16);
    setClaimPassword(generated);
    setClaimConfirmPassword('');
    setShowClaimPassword(true);
    setCopiedClaimPw(false);
    setError(null);
  }

  async function handleCopyValue(value: string, setFlag: (v: boolean) => void) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setFlag(true);
      setTimeout(() => setFlag(false), 2000);
    } catch {
      setFlag(false);
    }
  }

  async function handleBootstrap(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!adminPwEval.valid) {
      setError(adminPwEval.error || 'Administrator password does not meet complexity requirements.');
      return;
    }
    if (!adminPasswordsMatch) {
      setError('Administrator password and confirmation do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          adminName,
          adminEmail,
          adminPassword,
          createTeamAccounts,
          complianceEmail,
          auditorEmail,
          teamPassword: adminPassword,
          initializeSampleCorpus,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workspace initialization failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (needsBootstrap) {
      setError('No accounts exist yet. Switch to "First-Run Admin Setup" to claim ADMIN-0001 first.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        token?: string;
        user?: AuthUser;
        mfa_required?: boolean;
        mfa_token?: string;
        user_preview?: { work_id: string; email: string; full_name: string; profession: string };
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          password,
          role: selectedRole,
        }),
      });
      if (res.mfa_required && res.mfa_token && res.user_preview) {
        setMfaChallenge({
          mfa_token: res.mfa_token,
          user_preview: res.user_preview,
        });
        setMfaCode('');
        return;
      }
      if (res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyMfaLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!mfaChallenge) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/auth/login/mfa', {
        method: 'POST',
        body: JSON.stringify({
          mfa_token: mfaChallenge.mfa_token,
          code: mfaCode,
        }),
      });
      setAuthToken(res.token);
      setMfaChallenge(null);
      setMfaCode('');
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed');
    } finally {
      setLoading(false);
    }
  }

  function handleSelectRole(role: UserRole) {
    setSelectedRole(role);
    setMfaChallenge(null);
    setMfaCode('');
    setError(null);
  }

  async function handleSubmitAdminClaim(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!claimPwEval.valid) {
      setError(claimPwEval.error || 'Proposed password does not meet complexity requirements.');
      return;
    }
    if (!claimPasswordsMatch) {
      setError('Proposed password and confirmation do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ claim: AdminClaimRequest }>('/auth/admin-claims', {
        method: 'POST',
        body: JSON.stringify({
          applicant_name: claimName,
          applicant_email: claimEmail,
          department: claimDepartment,
          justification: claimJustification,
          password: claimPassword,
        }),
      });
      setSubmittedClaim(res.claim);
      setLookupEmail(res.claim.applicant_email);
      setLookupCode(res.claim.claim_code);
      setClaimPassword('');
      setClaimConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit admin claim request');
    } finally {
      setLoading(false);
    }
  }

  async function handleCheckClaimStatus(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLookupResult(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ claim: AdminClaimRequest }>('/auth/admin-claims/status', {
        method: 'POST',
        body: JSON.stringify({
          email: lookupEmail,
          claim_code: lookupCode,
        }),
      });
      setLookupResult(res.claim);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to locate claim request');
    } finally {
      setLoading(false);
    }
  }

  async function copyClaimCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedClaimCode(true);
      setTimeout(() => setCopiedClaimCode(false), 2000);
    } catch {
      setCopiedClaimCode(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center px-4 sm:px-6 py-10">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Context Rail */}
        <div className="lg:col-span-4 bg-[#0F172A] text-white p-7 rounded-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 text-[#2DD4BF] text-sm font-medium mb-5">
              <ShieldCheck className="w-5 h-5" />
              <span>Enterprise GRC Platform</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-white mb-3">
              ReguLens AI
            </h1>
            <p className="text-slate-300 text-sm leading-relaxed mb-7">
              Role-isolated governance across regulatory intelligence, 5×5 risk quantification, third-party vendor risk (TPRM), policy attestation, CCM, incident SLAs, BCM, and GDPR privacy.
            </p>

            <div className="border-t border-slate-800 pt-5 space-y-4 text-xs text-slate-300">
              <div>
                <p className="font-medium text-white mb-1">Admin-Provisioned Role Access</p>
                <p className="text-slate-400 leading-relaxed">
                  Only the System Administrator (<span className="font-mono text-[#2DD4BF]">ADMIN-0001</span>) creates practitioner accounts and provides each user&apos;s Work ID and password.
                </p>
              </div>
              <div>
                <p className="font-medium text-white mb-1">How Sign-In Works</p>
                <ol className="text-slate-400 space-y-1 list-decimal list-inside">
                  <li>Select your Admin-assigned work role.</li>
                  <li>Enter your issued Work ID (e.g., <span className="font-mono text-slate-200">{activePortal.sampleWorkId}</span>) or email.</li>
                  <li>Authenticate with your provided password.</li>
                </ol>
              </div>
              <div>
                <p className="font-medium text-white mb-1">Assurance Standards</p>
                <p className="text-slate-400">ISO/IEC 27001:2022 · SOC 2 · NIST 800-53 · DORA · GDPR</p>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 mt-8">
            Write-once SHA-256 hash-chained audit ledger · Scrypt credential verification · Separation of Duties
          </p>
        </div>

        {/* Right Workspace Auth / Role Login Panel */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-7 sm:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="inline-flex rounded-md bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAuthTab('login');
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors ${
                  authTab === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Role Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAuthTab('setup');
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors ${
                  authTab === 'setup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {needsBootstrap ? 'Claim Admin Account (Setup)' : 'Claim Admin Account'}
              </button>
            </div>
            <span
              className={`text-[11px] font-medium ${
                needsBootstrap ? 'text-amber-700' : 'text-teal-800'
              }`}
            >
              {needsBootstrap ? 'Workspace uninitialized' : 'Approval required for Admin claims'}
            </span>
          </div>

          {authTab === 'setup' && needsBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">First-Run Sole Administrator Setup</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Claim the single System Administrator account (<span className="font-mono text-slate-800">ADMIN-0001</span>). Once signed in, you will provision role-specific Work IDs and approve any subsequent Admin claim requests inside Audit Ledger &amp; IAM.
                </p>
              </div>

              <div className="p-3 bg-teal-50/70 border border-teal-200 rounded-md flex items-start gap-2.5 text-xs text-teal-950">
                <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Admin Claim Approval Gate Enforced</p>
                  <p className="text-teal-900/90 mt-0.5 leading-relaxed">
                    Initializing <span className="font-mono font-semibold">ADMIN-0001</span> designates the workspace Approving Authority. After setup, any request to claim the Admin account requires explicit approval from <span className="font-mono">ADMIN-0001</span> before taking effect.
                  </p>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Administrator Name</label>
                  <input
                    type="text"
                    required
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Administrator Email</label>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Administrator Password
                  </label>
                  <div className="flex items-center gap-1.5">
                    {adminPassword.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleCopyValue(adminPassword, setCopiedAdminPw)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                      >
                        {copiedAdminPw ? (
                          <Check className="w-3 h-3 text-emerald-700" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedAdminPw ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleGenerateAdminPassword}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#0F766E] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors"
                    >
                      <Wand2 className="w-3 h-3" />
                      <span>Generate Secure Password</span>
                    </button>
                  </div>
                </div>
                <div className="relative">
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    placeholder="Enter a strong password to claim sole Admin access"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((v) => !v)}
                    aria-label={showAdminPassword ? 'Hide administrator password' : 'Show administrator password'}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
                  >
                    {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <PasswordStrengthMeter password={adminPassword} />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Confirm Administrator Password
                </label>
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  placeholder="Re-enter administrator password to confirm"
                  value={adminConfirmPassword}
                  onChange={(e) => setAdminConfirmPassword(e.target.value)}
                  className={`w-full px-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700 ${
                    adminConfirmPassword.length > 0 && !adminPasswordsMatch
                      ? 'border-red-300 bg-red-50/30'
                      : 'border-slate-300'
                  }`}
                />
                {adminConfirmPassword.length > 0 && !adminPasswordsMatch && (
                  <p className="text-[11px] text-red-700 mt-1">Passwords do not match.</p>
                )}
                {adminPassword.length > 0 && adminConfirmPassword.length === 0 && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Re-enter the password above to confirm before claiming Admin access.
                  </p>
                )}
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createTeamAccounts}
                    onChange={(e) => setCreateTeamAccounts(e.target.checked)}
                    className="mt-1 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span>
                    <span className="font-medium text-slate-900">
                      Optional: pre-issue starter Compliance Officer (COMP-1001) &amp; Lead Auditor (AUD-1002)
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Leave unchecked to provision every practitioner account manually from the Admin IAM console after sign-in.
                    </span>
                  </span>
                </label>

                {createTeamAccounts && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6">
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Compliance Officer Email</label>
                      <input
                        type="email"
                        value={complianceEmail}
                        onChange={(e) => setComplianceEmail(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Lead Auditor Email</label>
                      <input
                        type="email"
                        value={auditorEmail}
                        onChange={(e) => setAuditorEmail(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>
                )}

                <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={initializeSampleCorpus}
                    onChange={(e) => setInitializeSampleCorpus(e.target.checked)}
                    className="mt-1 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  <span>
                    <span className="font-medium text-slate-900">Load enterprise GRC baseline across all 13 modules</span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Populates DORA, SEC, ISO 27001, SOC 2, NIST 800-53, Vendors, Policies, KRIs, Incidents, BCM &amp; Privacy RoPA records.
                    </span>
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={loading || !adminPwEval.valid || !adminPasswordsMatch}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Initializing Workspace...' : 'Claim Sole Admin Account & Enter Platform'}</span>
              </button>
            </form>
          ) : authTab === 'setup' && !needsBootstrap ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">
                    Claim System Administrator Account
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Submitting a claim places your request in <span className="font-semibold text-amber-800">Pending Approval</span> until explicitly reviewed and approved by the active System Administrator (<span className="font-mono">ADMIN-0001</span>).
                  </p>
                </div>
                <div className="inline-flex rounded-md bg-slate-100 p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setClaimSubTab('request');
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded ${
                      claimSubTab === 'request'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Request Claim
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setClaimSubTab('status');
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded ${
                      claimSubTab === 'status'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Check Claim Status
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                  {error}
                </div>
              )}

              {claimSubTab === 'request' ? (
                submittedClaim ? (
                  <div className="p-5 bg-amber-50/70 border border-amber-200 rounded-lg space-y-4">
                    <div className="flex items-start gap-3">
                      <Clock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            Admin Claim Submitted — Awaiting Approval
                          </h3>
                          <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[11px] font-medium text-amber-900">
                            Pending Admin Approval
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                          Your claim request for <span className="font-mono font-medium">{submittedClaim.applicant_email}</span> has been recorded in the tamper-evident audit ledger. Your credentials remain inactive until approved by the current System Administrator.
                        </p>
                      </div>
                    </div>

                    <div className="bg-white border border-amber-200 rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-[11px] text-slate-500">Claim Reference Code</p>
                        <p className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-0.5">
                          {submittedClaim.claim_code}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyClaimCode(submittedClaim.claim_code)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md"
                      >
                        {copiedClaimCode ? <Check className="w-3.5 h-3.5 text-[#2DD4BF]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedClaimCode ? 'Copied' : 'Copy Code'}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setClaimSubTab('status')}
                        className="px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md"
                      >
                        Check Approval Status →
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSubmittedClaim(null);
                          setClaimName('');
                          setClaimEmail('');
                          setClaimJustification('');
                        }}
                        className="text-xs text-slate-600 hover:text-slate-900 font-medium"
                      >
                        Submit another claim request
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitAdminClaim} className="space-y-4">
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2.5 text-xs text-amber-900">
                      <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        Approval Workflow Active: Claims do not grant immediate access. The current System Administrator reviews pending requests inside <strong>Audit Ledger &amp; IAM</strong> and can Approve (transferring <span className="font-mono">ADMIN-0001</span>) or Reject.
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name</label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          placeholder="e.g. Priya Nair"
                          value={claimName}
                          onChange={(e) => setClaimName(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">Work Email</label>
                        <input
                          type="email"
                          required
                          placeholder="priya.nair@meridian.local"
                          value={claimEmail}
                          onChange={(e) => setClaimEmail(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Department</label>
                      <input
                        type="text"
                        required
                        value={claimDepartment}
                        onChange={(e) => setClaimDepartment(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Reason / Justification for Admin Claim
                      </label>
                      <textarea
                        required
                        minLength={8}
                        rows={2}
                        placeholder="e.g. Scheduled IAM administrator handoff approved by CISO..."
                        value={claimJustification}
                        onChange={(e) => setClaimJustification(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                      />
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-700">
                          Proposed Administrator Password
                        </label>
                        <div className="flex items-center gap-1.5">
                          {claimPassword.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleCopyValue(claimPassword, setCopiedClaimPw)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                            >
                              {copiedClaimPw ? (
                                <Check className="w-3 h-3 text-emerald-700" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedClaimPw ? 'Copied' : 'Copy'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleGenerateClaimPassword}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#0F766E] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors"
                          >
                            <Wand2 className="w-3 h-3" />
                            <span>Generate Secure Password</span>
                          </button>
                        </div>
                      </div>
                      <div className="relative">
                        <input
                          type={showClaimPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          placeholder="Create a strong password (activated upon approval)"
                          value={claimPassword}
                          onChange={(e) => setClaimPassword(e.target.value)}
                          className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                        <button
                          type="button"
                          onClick={() => setShowClaimPassword((v) => !v)}
                          aria-label={showClaimPassword ? 'Hide proposed password' : 'Show proposed password'}
                          className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
                        >
                          {showClaimPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <PasswordStrengthMeter password={claimPassword} />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Confirm Proposed Password
                      </label>
                      <input
                        type={showClaimPassword ? 'text' : 'password'}
                        required
                        placeholder="Re-enter proposed password to confirm"
                        value={claimConfirmPassword}
                        onChange={(e) => setClaimConfirmPassword(e.target.value)}
                        className={`w-full px-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700 ${
                          claimConfirmPassword.length > 0 && !claimPasswordsMatch
                            ? 'border-red-300 bg-red-50/30'
                            : 'border-slate-300'
                        }`}
                      />
                      {claimConfirmPassword.length > 0 && !claimPasswordsMatch && (
                        <p className="text-[11px] text-red-700 mt-1">Passwords do not match.</p>
                      )}
                      {claimPassword.length > 0 && claimConfirmPassword.length === 0 && (
                        <p className="text-[11px] text-slate-500 mt-1">
                          Re-enter the password above to confirm before submitting your claim.
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={loading || !claimPwEval.valid || !claimPasswordsMatch}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                    >
                      <Lock className="w-4 h-4" />
                      <span>{loading ? 'Submitting Claim for Approval...' : 'Submit Admin Claim for Approval'}</span>
                    </button>
                  </form>
                )
              ) : (
                <div className="space-y-4">
                  <form onSubmit={handleCheckClaimStatus} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">Work Email</label>
                        <input
                          type="email"
                          required
                          placeholder="priya.nair@meridian.local"
                          value={lookupEmail}
                          onChange={(e) => setLookupEmail(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Claim Reference Code
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. CLM-A1B2C3D4"
                          value={lookupCode}
                          onChange={(e) => setLookupCode(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md disabled:opacity-50"
                    >
                      {loading ? 'Checking Status...' : 'Verify Approval Status'}
                    </button>
                  </form>

                  {lookupResult && (
                    <div
                      className={`p-4 rounded-lg border space-y-2.5 text-xs ${
                        lookupResult.status === 'approved'
                          ? 'bg-emerald-50 border-emerald-200'
                          : lookupResult.status === 'rejected'
                            ? 'bg-red-50 border-red-200'
                            : 'bg-amber-50 border-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                          {lookupResult.status === 'approved' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                          ) : lookupResult.status === 'rejected' ? (
                            <XCircle className="w-4 h-4 text-red-700" />
                          ) : (
                            <Clock className="w-4 h-4 text-amber-700" />
                          )}
                          <span>
                            {lookupResult.applicant_name} ({lookupResult.claim_code})
                          </span>
                        </div>
                        <span className="font-mono uppercase font-semibold">
                          {lookupResult.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-slate-700">
                        Justification: <span className="text-slate-900">{lookupResult.justification}</span>
                      </p>
                      {lookupResult.review_note && (
                        <p className="text-slate-700">
                          Admin Review Note: <span className="font-medium text-slate-900">{lookupResult.review_note}</span>
                        </p>
                      )}
                      {lookupResult.status === 'approved' && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setAuthTab('login');
                              setSelectedRole('admin');
                              setIdentifier(lookupResult.applicant_email);
                              setPassword('');
                              setError(null);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md"
                          >
                            <span>Sign In as System Administrator (ADMIN-0001)</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-slate-900">Sign In to ReguLens AI</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Select your assigned GRC role below and authenticate with the Work ID (or Email) and password provided by the System Administrator.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthTab('setup');
                  }}
                  className="px-3 py-1.5 bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-900 text-xs font-medium rounded-md whitespace-nowrap"
                >
                  Claim Admin Account →
                </button>
              </div>

              {/* Step 1: Role Selector Grid */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    1. Select Your Role Portal
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Selected: {activePortal.workIdPrefix}-*
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ROLE_PORTALS.map((portal) => {
                    const Icon = portal.icon;
                    const isSelected = portal.role === selectedRole;
                    return (
                      <button
                        key={portal.role}
                        type="button"
                        onClick={() => handleSelectRole(portal.role)}
                        className={`p-2.5 rounded-md border text-left transition-all flex flex-col justify-between gap-1.5 ${
                          isSelected
                            ? 'border-[#0F766E] bg-teal-50/70 ring-1 ring-[#0F766E]'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isSelected ? 'text-[#0F766E]' : 'text-slate-500'
                            }`}
                          />
                          <span
                            className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              isSelected
                                ? 'bg-[#0F766E] text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {portal.workIdPrefix}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-medium leading-tight ${
                            isSelected ? 'text-slate-900' : 'text-slate-700'
                          }`}
                        >
                          {portal.shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Role Context Banner */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex items-start gap-3">
                <div className="p-2 bg-white border border-slate-200 rounded-md shrink-0">
                  <ActiveRoleIcon className="w-4 h-4 text-[#0F766E]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">{activePortal.label}</p>
                    <span className="text-[11px] font-mono text-slate-600">{activePortal.department}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {activePortal.scopeSummary}
                  </p>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                  {error}
                </div>
              )}

              {/* Step 2: Role-Tailored Credentials Form or TOTP MFA Challenge */}
              {mfaChallenge ? (
                <form onSubmit={handleVerifyMfaLogin} className="space-y-4">
                  <div className="p-4 bg-teal-50/70 border border-teal-200 rounded-md flex items-start gap-3">
                    <Smartphone className="w-5 h-5 text-[#0F766E] shrink-0 mt-0.5" />
                    <div className="text-xs text-slate-700 space-y-1">
                      <p className="font-semibold text-slate-900">
                        Two-Factor Authentication Required
                      </p>
                      <p>
                        Enter the 6-digit code from your authenticator app for{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {mfaChallenge.user_preview.work_id}
                        </span>{' '}
                        ({mfaChallenge.user_preview.email}).
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      6-Digit Authenticator Code (TOTP)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      autoFocus
                      placeholder="000000"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="w-full px-3 py-2.5 text-base font-mono tracking-[0.4em] text-center border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMfaChallenge(null);
                        setMfaCode('');
                        setError(null);
                      }}
                      className="px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-md"
                    >
                      ← Back to Password Sign In
                    </button>
                    <button
                      type="submit"
                      disabled={loading || mfaCode.length !== 6}
                      className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{loading ? 'Verifying Code...' : 'Verify Code & Sign In'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      {selectedRole === 'admin'
                        ? 'Administrator Work ID or Email'
                        : `Admin-Provided ${activePortal.shortLabel} Work ID or Email`}
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={`e.g. ${activePortal.sampleWorkId} or ${activePortal.sampleEmail}`}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      {selectedRole === 'admin' ? 'Administrator Password' : 'Admin-Provided Password'}
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          selectedRole === 'admin'
                            ? 'Enter sole Administrator password'
                            : 'Enter the password issued by your System Administrator'
                        }
                        className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>
                      {loading ? 'Verifying Role & Credentials...' : `Sign In as ${activePortal.label}`}
                    </span>
                  </button>
                </form>
              )}

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex items-start gap-3">
                <KeyRound className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-600 leading-relaxed">
                  <p className="font-medium text-slate-800">Admin-Issued Credentials Only</p>
                  <p className="mt-0.5">
                    Public self-registration is permanently locked. Need access or a password reset? Request a Work ID and temporary password from your System Administrator inside Audit Ledger &amp; IAM.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
