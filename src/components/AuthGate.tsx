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
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { PROFESSION_OPTIONS, type AuthUser, type UserRole } from '../types/grc.ts';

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

  // Bootstrap fields (Sole System Administrator claim)
  const [adminName, setAdminName] = useState('Marcus Vance');
  const [adminEmail, setAdminEmail] = useState('admin@meridian.local');
  const [adminPassword, setAdminPassword] = useState('');
  const [createTeamAccounts, setCreateTeamAccounts] = useState(false);
  const [complianceEmail, setComplianceEmail] = useState('compliance@meridian.local');
  const [auditorEmail, setAuditorEmail] = useState('auditor@meridian.local');
  const [initializeSampleCorpus, setInitializeSampleCorpus] = useState(true);

  // Role-based Login fields (Role selection + Admin-issued Work ID or Email + Password)
  const [selectedRole, setSelectedRole] = useState<UserRole>('admin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const activePortal = ROLE_PORTALS.find((r) => r.role === selectedRole) ?? ROLE_PORTALS[0];
  const ActiveRoleIcon = activePortal.icon;

  async function handleBootstrap(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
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
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          password,
          role: selectedRole,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  function handleSelectRole(role: UserRole) {
    setSelectedRole(role);
    setError(null);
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
          {needsBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">First-Run Sole Administrator Setup</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Claim the single System Administrator account (<span className="font-mono text-slate-800">ADMIN-0001</span>). Once signed in, you will provision role-specific Work IDs and passwords for your team inside Audit Ledger &amp; IAM.
                </p>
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

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Administrator Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Enter a strong password to claim sole Admin access"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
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
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Initializing Workspace...' : 'Claim Sole Admin Account & Enter Platform'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h2 className="text-xl font-semibold text-slate-900">Role-Based Workspace Sign In</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Select your assigned GRC role below and authenticate with the Work ID (or Email) and password provided by the System Administrator.
                </p>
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

              {/* Step 2: Role-Tailored Credentials Form */}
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
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      selectedRole === 'admin'
                        ? 'Enter sole Administrator password'
                        : 'Enter the password issued by your System Administrator'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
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
