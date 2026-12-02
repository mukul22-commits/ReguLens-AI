import React, { useState } from 'react';
import { ShieldCheck, Lock, ArrowRight, KeyRound } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { AuthUser } from '../types/grc.ts';

interface AuthGateProps {
  needsBootstrap: boolean;
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ needsBootstrap, onAuthenticated }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Bootstrap fields (Sole System Administrator claim)
  const [adminName, setAdminName] = useState('Marcus Vance');
  const [adminEmail, setAdminEmail] = useState('admin@meridian.local');
  const [adminPassword, setAdminPassword] = useState('');
  const [createTeamAccounts, setCreateTeamAccounts] = useState(true);
  const [complianceEmail, setComplianceEmail] = useState('compliance@meridian.local');
  const [auditorEmail, setAuditorEmail] = useState('auditor@meridian.local');
  const [initializeSampleCorpus, setInitializeSampleCorpus] = useState(true);

  // Login fields (Work ID or Email + Admin-issued Password)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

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
        body: JSON.stringify({ identifier, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-center px-6 py-12">
      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-5 bg-[#0F172A] text-white p-8 rounded-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 text-[#2DD4BF] text-sm font-medium mb-6">
              <ShieldCheck className="w-5 h-5" />
              <span>Enterprise GRC Platform</span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-white mb-4">
              ReguLens AI
            </h1>
            <p className="text-slate-300 text-sm leading-relaxed mb-8">
              Unified regulatory intelligence, 5×5 risk quantification, third-party vendor risk (TPRM), policy attestation, continuous control monitoring (CCM), incident SLAs, business continuity (BCM), and GDPR privacy governance.
            </p>
            <div className="border-t border-slate-800 pt-6 space-y-4 text-xs text-slate-300">
              <div>
                <p className="font-medium text-white mb-1">Single-Admin Access Architecture</p>
                <p className="text-slate-400">
                  Strictly one System Administrator account exists. Public self-registration is locked; all practitioner Work IDs and credentials are issued by the Admin based on profession.
                </p>
              </div>
              <div>
                <p className="font-medium text-white mb-1">Control & Assurance Standards</p>
                <p className="text-slate-400">ISO/IEC 27001:2022 · AICPA SOC 2 · NIST SP 800-53 · DORA · GDPR</p>
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-500 mt-8">
            Write-once SHA-256 hash-chained audit ledger · Scrypt credential verification · Separation of Duties
          </p>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-8">
          {needsBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">First-Run Sole Administrator Setup</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Claim the single System Administrator account (<span className="font-mono text-slate-800">ADMIN-0001</span>). Additional practitioner accounts will be provisioned with profession-based Work IDs from inside the Admin console.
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
                      Issue starter Compliance Officer (COMP-1001) &amp; Lead Auditor (AUD-1002) accounts
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Optional starter accounts to validate Separation of Duties immediately. You can issue Risk, TPRM, Security, Privacy, and BCM accounts after login.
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
            <div className="flex flex-col justify-between h-full">
              <div>
                <div className="border-b border-slate-200 pb-4 mb-6">
                  <h2 className="text-xl font-semibold text-slate-900">Sign In with Work ID or Email</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Enter your Admin-issued Work ID (for example, <span className="font-mono text-slate-700">COMP-1001</span> or <span className="font-mono text-slate-700">ADMIN-0001</span>) or your work email and password.
                  </p>
                </div>

                {error && (
                  <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                    {error}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Work ID or Work Email
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="e.g. COMP-1001 or elena@meridian.local"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Password</label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your issued password"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>{loading ? 'Authenticating...' : 'Sign In to Workspace'}</span>
                  </button>
                </form>
              </div>

              <div className="mt-8 p-4 bg-slate-50 border border-slate-200 rounded-md flex items-start gap-3">
                <KeyRound className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-600 leading-relaxed">
                  <p className="font-medium text-slate-800">Account Provisioning Policy</p>
                  <p className="mt-0.5">
                    Self-registration is permanently disabled. Only the single System Administrator can create practitioner accounts and issue role-based Work IDs and passwords.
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
