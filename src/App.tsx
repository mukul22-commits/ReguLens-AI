import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  Scale,
  Grid2x2,
  Building2,
  BookOpen,
  Activity,
  ServerCrash,
  Lock,
  ClipboardCheck,
  Sparkles,
  ScrollText,
  LogOut,
  ShieldCheck,
  KeyRound,
  UserCheck,
  X,
  Eye,
  EyeOff,
  Wand2,
  Copy,
  Check,
  Smartphone,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate.tsx';
import { MfaSetupModal } from './components/MfaSetupModal.tsx';
import { PasswordStrengthMeter } from './components/PasswordStrengthMeter.tsx';
import { OverviewView, type NavSection } from './components/OverviewView.tsx';
import { evaluatePasswordStrength, generateClientSecurePassword } from './lib/passwordPolicy.ts';
import { RoleLandingView } from './components/RoleLandingView.tsx';
import { RegulatorySourcesView } from './components/RegulatorySourcesView.tsx';
import { ObligationsControlsView } from './components/ObligationsControlsView.tsx';
import { RiskRegisterView } from './components/RiskRegisterView.tsx';
import { VendorRiskView } from './components/VendorRiskView.tsx';
import { PoliciesGovernanceView } from './components/PoliciesGovernanceView.tsx';
import { CcmIncidentsView } from './components/CcmIncidentsView.tsx';
import { ResiliencePrivacyView } from './components/ResiliencePrivacyView.tsx';
import { EvidenceVaultView } from './components/EvidenceVaultView.tsx';
import { AuditsRemediationView } from './components/AuditsRemediationView.tsx';
import { AiAssistantView } from './components/AiAssistantView.tsx';
import { AuditLedgerGovernanceView } from './components/AuditLedgerGovernanceView.tsx';
import { apiRequest, setAuthToken } from './lib/api.ts';
import type { AuthUser, UserRole } from './types/grc.ts';

function getDefaultSectionForRole(_role: UserRole): NavSection {
  return 'role-landing-view';
}

function getRoleLandingLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'Admin Command Home';
    case 'compliance_officer':
      return 'Compliance Home';
    case 'lead_auditor':
      return 'Auditor Home';
    case 'risk_manager':
      return 'Risk Manager Home';
    case 'tprm_analyst':
      return 'TPRM Analyst Home';
    case 'security_engineer':
      return 'Security CCM Home';
    case 'privacy_counsel':
      return 'Privacy & DPO Home';
    case 'bcm_lead':
      return 'BCM Resilience Home';
  }
}

interface NavItem {
  id: NavSection;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'role-landing-view', label: 'Role Home', breadcrumb: 'Workspace / Role Landing View', icon: UserCheck },
  { id: 'overview', label: 'Executive Overview', breadcrumb: 'Workspace / Executive Overview', icon: LayoutDashboard },
  { id: 'sources', label: 'Regulatory Intelligence', breadcrumb: 'Workspace / Regulatory Ingestion & Diffs', icon: FileText },
  { id: 'obligations', label: 'Obligations & Controls', breadcrumb: 'Workspace / Traceability & Frameworks', icon: Scale },
  { id: 'risks', label: '5×5 Risk Register', breadcrumb: 'Workspace / Quantitative Risk Register', icon: Grid2x2 },
  { id: 'vendors', label: 'Third-Party Risk (TPRM)', breadcrumb: 'Workspace / ICT Vendor Risk & Exit Readiness', icon: Building2 },
  { id: 'policies', label: 'Policies & Attestations', breadcrumb: 'Workspace / Policy Lifecycle & Exceptions', icon: BookOpen },
  { id: 'ccm', label: 'CCM, KRIs & Incidents', breadcrumb: 'Workspace / Continuous Control Monitoring & SLAs', icon: Activity },
  { id: 'resilience', label: 'BCM & Privacy (RoPA)', breadcrumb: 'Workspace / Operational Resilience & GDPR Privacy', icon: ServerCrash },
  { id: 'evidence', label: 'Evidence Vault', breadcrumb: 'Workspace / Cryptographic Evidence Vault', icon: Lock },
  { id: 'audits', label: 'Audits & Remediation', breadcrumb: 'Workspace / Audit & Closure Verification', icon: ClipboardCheck },
  { id: 'ai', label: 'Grounded AI Assistant', breadcrumb: 'Workspace / Sandboxed Regulatory Synthesis', icon: Sparkles },
  { id: 'ledger', label: 'Audit Ledger & IAM', breadcrumb: 'Workspace / Single-Admin IAM & Hash Ledger', icon: ScrollText },
];

export default function App() {
  const [checkingHealth, setCheckingHealth] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('role-landing-view');

  // Self-service password & MFA modals
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showMfaModal, setShowMfaModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [copiedGeneratedPw, setCopiedGeneratedPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwNotice, setPwNotice] = useState<string | null>(null);

  const newPwEval = evaluatePasswordStrength(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmNewPassword;

  function handleGenerateNewPassword() {
    const generated = generateClientSecurePassword(16);
    setNewPassword(generated);
    setConfirmNewPassword('');
    setShowNewPw(true);
    setCopiedGeneratedPw(false);
    setPwError(null);
  }

  async function handleCopyGeneratedPassword() {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopiedGeneratedPw(true);
      setTimeout(() => setCopiedGeneratedPw(false), 2000);
    } catch {
      setCopiedGeneratedPw(false);
    }
  }

  async function checkBootstrapStatus() {
    try {
      setCheckingHealth(true);
      const res = await apiRequest<{ needs_bootstrap: boolean }>('/health');
      setNeedsBootstrap(res.needs_bootstrap);
    } catch {
      setNeedsBootstrap(false);
    } finally {
      setCheckingHealth(false);
    }
  }

  useEffect(() => {
    checkBootstrapStatus();
  }, []);

  function handleSignOut() {
    setAuthToken(null);
    setCurrentUser(null);
    setActiveSection('role-landing-view');
    setShowPasswordModal(false);
    setShowMfaModal(false);
    checkBootstrapStatus();
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwNotice(null);

    if (!newPwEval.valid) {
      setPwError(newPwEval.error || 'New password does not meet strength requirements.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }

    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwNotice('Password updated successfully.');
      setCurrentUser((prev) => (prev ? { ...prev, must_change_password: 0 } : prev));
      setShowPasswordModal(false);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Password update failed');
    }
  }

  if (checkingHealth) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-slate-600">
        Connecting to ReguLens AI governance workspace...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthGate
        needsBootstrap={needsBootstrap}
        onAuthenticated={(user) => {
          setNeedsBootstrap(false);
          setCurrentUser(user);
          setActiveSection(getDefaultSectionForRole(user.role));
        }}
      />
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Left Sidebar (256px) */}
      <aside className="w-64 bg-[#0F172A] text-slate-200 flex flex-col shrink-0">
        <div className="px-5 py-5 border-b border-slate-800 flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#2DD4BF] shrink-0" />
          <span className="text-base font-semibold tracking-tight text-white whitespace-nowrap">
            ReguLens AI
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            const label = item.id === 'role-landing-view' ? getRoleLandingLabel(currentUser.role) : item.label;
            return (
              <button
                key={item.id}
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors text-left ${
                  isActive
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs space-y-2.5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium text-white truncate">{currentUser.full_name}</p>
              <span className="font-mono text-[11px] text-[#2DD4BF] shrink-0">{currentUser.work_id}</span>
            </div>
            <p className="text-slate-300 truncate text-[11px] mt-0.5">{currentUser.profession}</p>
            <p className="text-slate-400 truncate font-mono text-[11px]">{currentUser.email}</p>
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setShowMfaModal(true)}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors text-[11px]"
            >
              <span className="flex items-center gap-1.5">
                <Smartphone className="w-3 h-3 text-[#2DD4BF]" />
                <span>MFA (TOTP)</span>
              </span>
              <span
                className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                  currentUser.mfa_enabled
                    ? 'bg-emerald-900/80 text-emerald-300'
                    : 'bg-slate-700 text-slate-300'
                }`}
              >
                {currentUser.mfa_enabled ? 'ON' : 'OFF'}
              </span>
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPwError(null);
                  setPwNotice(null);
                  setShowPasswordModal((v) => !v);
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors text-[11px]"
              >
                <KeyRound className="w-3 h-3" />
                <span>Password</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center justify-center gap-1 px-2 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors text-[11px]"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
          <div className="text-xs font-medium text-slate-600 truncate">
            {currentNav.id === 'role-landing-view'
              ? `Workspace / ${currentUser.profession} Landing View`
              : currentNav.breadcrumb}
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0 whitespace-nowrap">
            <span>Meridian Financial Holdings</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[#0F766E] font-medium">{currentUser.work_id}</span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-800 font-medium">{currentUser.profession}</span>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {currentUser.must_change_password === 1 && !showPasswordModal && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
              <span>
                Your Work ID (<span className="font-mono font-semibold">{currentUser.work_id}</span>) is currently using an Admin-issued temporary password. Please rotate it to a personal password.
              </span>
              <button
                type="button"
                onClick={() => setShowPasswordModal(true)}
                className="px-3 py-1 bg-amber-800 hover:bg-amber-900 text-white rounded font-medium"
              >
                Update Password
              </button>
            </div>
          )}

          {pwNotice && (
            <div className="p-3 bg-teal-50 border border-teal-200 rounded-md text-xs text-teal-900">
              {pwNotice}
            </div>
          )}

          {showPasswordModal && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="update-password-modal-title"
            >
              <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-md w-full overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
                  <div>
                    <h2 id="update-password-modal-title" className="text-base font-semibold text-slate-900">
                      Update Password
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">
                      {currentUser.work_id} · {currentUser.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPasswordModal(false);
                      setPwError(null);
                    }}
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                    aria-label="Close update password modal"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleChangePassword} className="p-6 space-y-4">
                  {pwError && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
                      {pwError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Current Password
                    </label>
                    <div className="relative">
                      <input
                        type={showCurrentPw ? 'text' : 'password'}
                        required
                        placeholder="Enter current password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPw((v) => !v)}
                        aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
                      >
                        {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-medium text-slate-700">
                        New Password
                      </label>
                      <div className="flex items-center gap-1.5">
                        {newPassword.length > 0 && (
                          <button
                            type="button"
                            onClick={handleCopyGeneratedPassword}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                          >
                            {copiedGeneratedPw ? (
                              <Check className="w-3 h-3 text-emerald-700" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedGeneratedPw ? 'Copied' : 'Copy'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleGenerateNewPassword}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#0F766E] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Generate Secure Password</span>
                        </button>
                      </div>
                    </div>
                    <div className="relative">
                      <input
                        type={showNewPw ? 'text' : 'password'}
                        required
                        minLength={8}
                        placeholder="Create a strong new password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPw((v) => !v)}
                        aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
                      >
                        {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <PasswordStrengthMeter password={newPassword} />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Confirm New Password
                    </label>
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      required
                      placeholder="Re-enter new password to confirm"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className={`w-full px-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700 ${
                        confirmNewPassword.length > 0 && !passwordsMatch
                          ? 'border-red-300 bg-red-50/30'
                          : 'border-slate-300'
                      }`}
                    />
                    {confirmNewPassword.length > 0 && !passwordsMatch && (
                      <p className="text-[11px] text-red-700 mt-1">Passwords do not match.</p>
                    )}
                    {newPassword.length > 0 && confirmNewPassword.length === 0 && (
                      <p className="text-[11px] text-slate-500 mt-1">
                        Re-enter the password above to confirm before saving.
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowPasswordModal(false);
                        setPwError(null);
                      }}
                      className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-md"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!currentPassword || !newPwEval.valid || !passwordsMatch}
                      className="px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md disabled:opacity-50"
                    >
                      Save New Password
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {showMfaModal && (
            <MfaSetupModal
              isOpen={showMfaModal}
              onClose={() => setShowMfaModal(false)}
              currentUser={currentUser}
              onUserUpdated={setCurrentUser}
            />
          )}

          {activeSection === 'role-landing-view' && (
            <RoleLandingView
              currentUser={currentUser}
              onNavigate={setActiveSection}
              onCurrentUserUpdated={setCurrentUser}
            />
          )}
          {activeSection === 'overview' && <OverviewView onNavigate={setActiveSection} />}
          {activeSection === 'sources' && <RegulatorySourcesView currentUser={currentUser} />}
          {activeSection === 'obligations' && <ObligationsControlsView currentUser={currentUser} />}
          {activeSection === 'risks' && <RiskRegisterView currentUser={currentUser} />}
          {activeSection === 'vendors' && <VendorRiskView currentUser={currentUser} />}
          {activeSection === 'policies' && <PoliciesGovernanceView currentUser={currentUser} />}
          {activeSection === 'ccm' && <CcmIncidentsView currentUser={currentUser} />}
          {activeSection === 'resilience' && <ResiliencePrivacyView currentUser={currentUser} />}
          {activeSection === 'evidence' && <EvidenceVaultView />}
          {activeSection === 'audits' && <AuditsRemediationView currentUser={currentUser} />}
          {activeSection === 'ai' && <AiAssistantView currentUser={currentUser} />}
          {activeSection === 'ledger' && (
            <AuditLedgerGovernanceView
              currentUser={currentUser}
              onCurrentUserUpdated={setCurrentUser}
            />
          )}
        </main>
      </div>
    </div>
  );
}
