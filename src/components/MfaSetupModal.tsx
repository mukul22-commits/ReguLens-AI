import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ShieldCheck,
  Smartphone,
  Copy,
  Check,
  X,
  Eye,
  EyeOff,
  Lock,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuthUser } from '../types/grc.ts';

interface MfaSetupPayload {
  secret: string;
  otpauth_uri: string;
  issuer: string;
  account_name: string;
  period_seconds: number;
  digits: number;
}

interface MfaSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
}

export const MfaSetupModal: React.FC<MfaSetupModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUserUpdated,
}) => {
  const [setupData, setSetupData] = useState<MfaSetupPayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [disableMode, setDisableMode] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [showDisablePw, setShowDisablePw] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setSetupData(null);
      setQrDataUrl(null);
      setVerificationCode('');
      setDisableMode(false);
      setDisablePassword('');
      setDisableCode('');
      setError(null);
      setNotice(null);
    }
  }, [isOpen]);

  useEffect(() => {
    let active = true;
    async function renderQr() {
      if (!setupData?.otpauth_uri) {
        setQrDataUrl(null);
        return;
      }
      try {
        const url = await QRCode.toDataURL(setupData.otpauth_uri, {
          width: 176,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        if (active) setQrDataUrl(url);
      } catch {
        if (active) setQrDataUrl(null);
      }
    }
    renderQr();
    return () => {
      active = false;
    };
  }, [setupData?.otpauth_uri]);

  if (!isOpen) return null;

  async function handleStartSetup() {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiRequest<MfaSetupPayload>('/auth/mfa/setup', {
        method: 'POST',
      });
      setSetupData(res);
      setVerificationCode('');
      setCopiedSecret(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initiate MFA setup');
    } finally {
      setLoading(false);
    }
  }

  async function handleEnableMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ mfa_enabled: boolean; user: AuthUser }>('/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: verificationCode }),
      });
      onUserUpdated(res.user);
      setSetupData(null);
      setVerificationCode('');
      setNotice('Two-Factor Authentication (TOTP) is now enabled for your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleDisableMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ mfa_enabled: boolean; user: AuthUser }>('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({
          current_password: disablePassword,
          code: disableCode,
        }),
      });
      onUserUpdated(res.user);
      setDisableMode(false);
      setDisablePassword('');
      setDisableCode('');
      setNotice('Two-Factor Authentication (TOTP) has been disabled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to disable MFA');
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleSwitch() {
    if (loading) return;
    setError(null);
    setNotice(null);
    if (currentUser.mfa_enabled) {
      setDisableMode((prev) => !prev);
      setSetupData(null);
    } else if (setupData) {
      setSetupData(null);
      setVerificationCode('');
    } else {
      await handleStartSetup();
    }
  }

  async function handleCopySecret() {
    if (!setupData?.secret) return;
    try {
      await navigator.clipboard.writeText(setupData.secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      setCopiedSecret(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mfa-setup-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#0F172A] text-[#2DD4BF] rounded-md">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 id="mfa-setup-modal-title" className="text-base font-semibold text-slate-900">
                Multi-Factor Authentication (TOTP)
              </h2>
              <p className="text-xs text-slate-500 font-mono">
                {currentUser.work_id} · {currentUser.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MFA setup modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Toggle Bar */}
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  Authenticator App (TOTP)
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    currentUser.mfa_enabled
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {currentUser.mfa_enabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <p className="text-xs text-slate-600">
                {currentUser.mfa_enabled
                  ? 'A 6-digit authenticator code is required alongside your password when signing in.'
                  : 'Protect your Work ID with a 30-second time-based verification code from Google Authenticator, Authy, or 1Password.'}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={currentUser.mfa_enabled}
              aria-label="Toggle TOTP Multi-Factor Authentication"
              disabled={loading}
              onClick={handleToggleSwitch}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-700 disabled:opacity-50 ${
                currentUser.mfa_enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  currentUser.mfa_enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* Enrollment Step (when disabled and setup initiated) */}
          {!currentUser.mfa_enabled && setupData && (
            <form onSubmit={handleEnableMfa} className="space-y-4 border-t border-slate-200 pt-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Step 1 · Scan QR Code or Enter Setup Key
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Scan this QR code with your authenticator app, or copy the manual key below.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-4 p-4 bg-white border border-slate-200 rounded-lg">
                <div className="w-44 h-44 flex items-center justify-center bg-white border border-slate-200 rounded-md shrink-0 p-1">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="TOTP Authenticator QR Code"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">Generating QR…</span>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2.5 w-full">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Manual Setup Key (Base32)</p>
                    <div className="mt-1 flex items-center gap-1.5">
                      <code className="flex-1 px-2.5 py-1.5 bg-slate-100 border border-slate-200 rounded font-mono text-xs text-slate-900 break-all select-all">
                        {setupData.secret}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopySecret}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-medium rounded shrink-0"
                      >
                        {copiedSecret ? (
                          <Check className="w-3.5 h-3.5 text-[#2DD4BF]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-500 space-y-0.5">
                    <p>
                      Issuer: <span className="font-medium text-slate-700">{setupData.issuer}</span>
                    </p>
                    <p>
                      Account: <span className="font-mono text-slate-700">{setupData.account_name}</span>
                    </p>
                    <p>
                      Parameters: <span className="font-mono">SHA1 · {setupData.digits} digits · {setupData.period_seconds}s</span>
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                  Step 2 · Enter 6-Digit Verification Code
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    placeholder="000000"
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="flex-1 px-3 py-2 text-sm font-mono tracking-[0.35em] text-center border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                  <button
                    type="submit"
                    disabled={loading || verificationCode.length !== 6}
                    className="px-4 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md disabled:opacity-50 whitespace-nowrap"
                  >
                    {loading ? 'Verifying...' : 'Verify & Enable 2FA'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Idle state when disabled */}
          {!currentUser.mfa_enabled && !setupData && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500">
                Click the toggle above or start setup to generate your authenticator QR code.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleStartSetup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-medium rounded-md shrink-0 disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{loading ? 'Preparing...' : 'Set Up Authenticator'}</span>
              </button>
            </div>
          )}

          {/* Active state when enabled */}
          {currentUser.mfa_enabled && !disableMode && (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 text-emerald-900">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Your account is protected by TOTP Two-Factor Authentication.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setDisableMode(true);
                }}
                className="px-3 py-1.5 border border-red-200 bg-white hover:bg-red-50 text-red-700 font-medium rounded-md"
              >
                Disable 2FA
              </button>
            </div>
          )}

          {/* Disable confirmation form */}
          {currentUser.mfa_enabled && disableMode && (
            <form onSubmit={handleDisableMfa} className="space-y-3.5 border-t border-slate-200 pt-4">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-md flex items-start gap-2 text-xs text-amber-900">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  Confirm both your account password and a current 6-digit code from your authenticator app to disable 2FA.
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Current Password
                </label>
                <div className="relative">
                  <input
                    type={showDisablePw ? 'text' : 'password'}
                    required
                    placeholder="Enter current password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDisablePw((v) => !v)}
                    aria-label={showDisablePw ? 'Hide current password' : 'Show current password'}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
                  >
                    {showDisablePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Current 6-Digit Authenticator Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  placeholder="000000"
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full px-3 py-2 text-sm font-mono tracking-[0.35em] text-center border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setDisableMode(false);
                    setDisablePassword('');
                    setDisableCode('');
                    setError(null);
                  }}
                  className="px-3.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || !disablePassword || disableCode.length !== 6}
                  className="px-3.5 py-1.5 bg-red-700 hover:bg-red-800 text-white text-xs font-medium rounded-md disabled:opacity-50"
                >
                  {loading ? 'Disabling...' : 'Confirm & Disable 2FA'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
