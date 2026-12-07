import { useEffect, useState } from 'react';
import {
  Shield,
  Mail,
  KeyRound,
  X,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { UserProfile } from '../types/vibe';

interface AuthModalProps {
  open: boolean;
  initialTab?: 'otp' | 'password' | 'owner';
  onClose: () => void;
  onAuthenticated: (token: string, user: UserProfile) => void;
}

const COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'USA / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+81', label: 'Japan (+81)' },
];

export function AuthModal({ open, initialTab = 'password', onClose, onAuthenticated }: AuthModalProps) {
  const [tab, setTab] = useState<'otp' | 'password' | 'owner'>(initialTab);
  const [emailOtpConfigured, setEmailOtpConfigured] = useState<boolean | null>(null);
  const [resendSandboxOnly, setResendSandboxOnly] = useState(false);

  // Email OTP state
  const [emailAddress, setEmailAddress] = useState('');
  const [emailDisplayName, setEmailDisplayName] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');

  const [countryCode, setCountryCode] = useState('+91');

  const [resendTimer, setResendTimer] = useState(0);
  const [expiryTimer, setExpiryTimer] = useState(0);
  const [otpPurpose, setOtpPurpose] = useState<'login' | 'recovery'>('login');

  // Standalone VIBE TRIBE Account state
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('register');
  const [identifier, setIdentifier] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regOtpSent, setRegOtpSent] = useState(false);
  const [regOtpCode, setRegOtpCode] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available?: boolean;
    reason?: string;
    suggestion?: string;
  }>({ checking: false });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot password via Email OTP state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtpSent, setForgotOtpSent] = useState(false);
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  // Owner login/claim state
  const [ownerStatus, setOwnerStatus] = useState<{
    configuredViaEnv: boolean;
    claimed: boolean;
    ownerEmail: string;
  } | null>(null);
  const [ownerPasscode, setOwnerPasscode] = useState('');
  const [showOwnerPasscode, setShowOwnerPasscode] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    apiFetch<{ emailOtpConfigured: boolean; resendSandboxOnly?: boolean }>('/api/auth/providers')
      .then((d) => {
        setEmailOtpConfigured(d.emailOtpConfigured);
        setResendSandboxOnly(Boolean(d.resendSandboxOnly));
      })
      .catch(() => {
        setEmailOtpConfigured(false);
        setResendSandboxOnly(false);
      });
    apiFetch<{ configuredViaEnv: boolean; claimed: boolean; ownerEmail: string }>('/api/auth/owner/status')
      .then((d) => setOwnerStatus(d))
      .catch(() => setOwnerStatus(null));
  }, [open]);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = window.setInterval(() => setResendTimer((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [resendTimer]);

  useEffect(() => {
    if (expiryTimer <= 0) return;
    const t = window.setInterval(() => setExpiryTimer((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [expiryTimer]);

  useEffect(() => {
    if (!open || tab !== 'password' || authMode !== 'register') return;
    const raw = regUsername.trim().replace(/^@+/, '');
    if (raw.length < 3) {
      setUsernameStatus({ checking: false });
      return;
    }
    setUsernameStatus({ checking: true });
    const timer = window.setTimeout(() => {
      apiFetch<{ available: boolean; normalized: string; reason?: string; suggestion?: string }>(
        `/api/auth/check-username?username=${encodeURIComponent(raw)}`
      )
        .then((res) =>
          setUsernameStatus({
            checking: false,
            available: res.available,
            reason: res.reason,
            suggestion: res.suggestion,
          })
        )
        .catch(() => setUsernameStatus({ checking: false }));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, tab, authMode, regUsername]);

  if (!open) return null;

  async function handleSendEmailOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ expiresInSec: number; resendCooldownSec: number }>(
        '/api/auth/send-email-otp',
        {
          method: 'POST',
          body: JSON.stringify({ email: emailAddress, purpose: otpPurpose }),
        }
      );
      setEmailOtpSent(true);
      setResendTimer(res.resendCooldownSec || 60);
      setExpiryTimer(res.expiresInSec || 300);
      setNotice(`6-digit OTP sent to ${emailAddress}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send Email OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function submitEmailOtpVerification(codeOverride?: string) {
    const cleanOtp = (codeOverride ?? emailOtpCode).replace(/\D/g, '');
    if (cleanOtp.length !== 6 || loading) return;
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/verify-email-otp', {
        method: 'POST',
        body: JSON.stringify({
          email: emailAddress,
          otp: cleanOtp,
          displayName: emailDisplayName,
        }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email OTP verification failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmailOtp(e: React.FormEvent) {
    e.preventDefault();
    await submitEmailOtpVerification();
  }

  async function handleSendSignupOtp() {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ expiresInSec: number; resendCooldownSec: number }>(
        '/api/auth/send-email-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            email: regEmail,
            purpose: 'signup',
            username: regUsername,
            phoneNumber: regPhone,
            countryCode,
          }),
        }
      );
      setRegOtpSent(true);
      setResendTimer(res.resendCooldownSec || 60);
      setExpiryTimer(res.expiresInSec || 300);
      setNotice(`6-digit verification OTP sent to ${regEmail}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function submitDirectStandaloneRegister() {
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: regUsername,
          displayName: regDisplayName,
          email: regEmail,
          phoneNumber: regPhone,
          countryCode,
          password,
        }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  }

  async function submitRegisterWithOtp(otpOverride?: string) {
    if (loading) return;
    const cleanOtp = (otpOverride ?? regOtpCode).replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setError('Enter the 6-digit OTP sent to your email inbox to complete Sign Up.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: regUsername,
          displayName: regDisplayName,
          email: regEmail,
          phoneNumber: regPhone,
          countryCode,
          password,
          emailOtp: cleanOtp,
        }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordAuth(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (authMode === 'register') {
      if (emailOtpConfigured === true) {
        if (!regOtpSent) {
          await handleSendSignupOtp();
          return;
        }
        await submitRegisterWithOtp();
        return;
      }
      await submitDirectStandaloneRegister();
      return;
    }

    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSendForgotOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ expiresInSec: number; resendCooldownSec: number }>(
        '/api/auth/send-email-otp',
        {
          method: 'POST',
          body: JSON.stringify({ email: forgotEmail, purpose: 'recovery' }),
        }
      );
      setForgotOtpSent(true);
      setResendTimer(res.resendCooldownSec || 60);
      setExpiryTimer(res.expiresInSec || 300);
      setNotice('6-digit Password Reset OTP sent to your email inbox!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    const cleanOtp = forgotOtp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setError('Enter the 6-digit OTP sent to your registered email.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>(
        '/api/auth/reset-password-email-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            email: forgotEmail,
            otp: cleanOtp,
            newPassword: forgotNewPassword,
          }),
        }
      );
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  }

  async function handleOwnerAuth(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = ownerStatus?.claimed ? '/api/auth/owner/login' : '/api/auth/owner/claim';
      const data = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode: ownerPasscode }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Owner authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      style={{ paddingTop: 'calc(1rem + var(--vt-safe-top))' }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/10 shadow-2xl overflow-hidden text-white my-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <img
              src="/app-icon.png"
              alt="VIBE TRIBE Logo"
              className="w-10 h-10 rounded-xl object-cover shadow ring-1 ring-white/15 shrink-0"
            />
            <div>
              <h2 id="auth-modal-title" className="font-display text-lg font-semibold">
                VIBE TRIBE Access
              </h2>
              <p className="text-xs text-violet-200/70">Your World, Your People.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Method Tabs */}
        <div className="grid grid-cols-3 gap-1 p-2 mx-6 mt-4 rounded-2xl bg-[#0D0A1B] border border-white/5">
          <button
            type="button"
            onClick={() => { setTab('password'); setError(null); setNotice(null); }}
            className={`min-h-[40px] px-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'password'
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Account
          </button>
          <button
            type="button"
            onClick={() => { setTab('otp'); setError(null); setNotice(null); }}
            className={`min-h-[40px] px-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'otp'
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email OTP
          </button>
          <button
            type="button"
            onClick={() => { setTab('owner'); setError(null); setNotice(null); }}
            className={`min-h-[40px] px-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'owner'
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            Owner
          </button>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-400/30 text-rose-200 text-xs space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            </div>
          )}
          {notice && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-emerald-200 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {tab === 'otp' && (
            <div className="space-y-4">
              {emailOtpConfigured === false && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-100 leading-relaxed space-y-2">
                  <p>
                    <strong>
                      {resendSandboxOnly
                        ? 'Resend Sandbox Active (Owner email only):'
                        : 'Email OTP setup needed for external users:'}
                    </strong>{' '}
                    Owner can save a free <strong>Brevo HTTPS API Key</strong> or{' '}
                    <strong>Gmail HTTPS Relay</strong> inside Owner Dashboard → Email &amp; SMTP (no custom domain needed). Meanwhile, you can sign up directly right now in the{' '}
                    <strong>Account</strong> tab.
                  </p>
                  <button
                    type="button"
                    onClick={() => { setTab('password'); setAuthMode('register'); setError(null); setNotice(null); }}
                    className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-semibold"
                  >
                    Open Direct Account Signup →
                  </button>
                </div>
              )}

              {!emailOtpSent ? (
                <form onSubmit={handleSendEmailOtp} className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Verification Mode</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setOtpPurpose('login')}
                        className={`px-2.5 py-1 rounded-lg ${
                          otpPurpose === 'login' ? 'bg-white/15 text-white' : 'text-slate-400'
                        }`}
                      >
                        Login / Join
                      </button>
                      <button
                        type="button"
                        onClick={() => setOtpPurpose('recovery')}
                        className={`px-2.5 py-1 rounded-lg ${
                          otpPurpose === 'recovery' ? 'bg-white/15 text-white' : 'text-slate-400'
                        }`}
                      >
                        Recovery
                      </button>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="otp-email" className="block text-xs text-slate-300 mb-1">
                      Email Address (6-digit OTP will arrive here)
                    </label>
                    <input
                      id="otp-email"
                      type="email"
                      required
                      value={emailAddress}
                      onChange={(e) => setEmailAddress(e.target.value)}
                      placeholder="you@yourdomain.com"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="otp-email-name" className="block text-xs text-slate-300 mb-1">
                      Display Name (for new accounts)
                    </label>
                    <input
                      id="otp-email-name"
                      type="text"
                      value={emailDisplayName}
                      onChange={(e) => setEmailDisplayName(e.target.value)}
                      placeholder="Your name"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {loading ? 'Sending OTP...' : 'Send 6-Digit Email OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyEmailOtp} className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>
                      Sent to <strong className="text-white">{emailAddress}</strong>
                    </span>
                    <span className="font-mono tabular-nums text-violet-300">
                      {expiryTimer > 0
                        ? `Expires ${Math.floor(expiryTimer / 60)}:${String(expiryTimer % 60).padStart(2, '0')}`
                        : 'Expired'}
                    </span>
                  </div>

                  <div>
                    <label htmlFor="otp-email-code" className="block text-xs text-slate-300 mb-1">
                      6-Digit Verification OTP (auto-verifies on 6th digit)
                    </label>
                    <input
                      id="otp-email-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={emailOtpCode}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setEmailOtpCode(clean);
                        if (clean.length === 6 && expiryTimer > 0) {
                          void submitEmailOtpVerification(clean);
                        }
                      }}
                      placeholder="••••••"
                      className="w-full h-12 px-4 rounded-xl bg-[#0D0A1B] border border-white/15 text-center font-mono text-xl tracking-[0.45em] text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading || expiryTimer === 0}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {loading ? 'Verifying...' : 'Verify & Enter VIBE TRIBE'}
                  </button>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEmailOtpSent(false);
                        setEmailOtpCode('');
                      }}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Change Email
                    </button>
                    <button
                      type="button"
                      disabled={resendTimer > 0 || loading}
                      onClick={handleSendEmailOtp}
                      className="text-xs font-medium text-violet-300 hover:text-white disabled:text-slate-500 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {tab === 'password' && authMode === 'forgot' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-white">Reset Password via Email OTP</h3>
                  <p className="text-[11px] text-slate-400">
                    A 6-digit verification OTP will arrive at your registered email address.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-xs text-violet-300 hover:text-white underline whitespace-nowrap shrink-0"
                >
                  Back to Sign In
                </button>
              </div>

              {!forgotOtpSent ? (
                <form onSubmit={handleSendForgotOtp} className="space-y-3">
                  <div>
                    <label htmlFor="forgot-email" className="block text-xs text-slate-300 mb-1">
                      Registered Email Address
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="you@yourdomain.com"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {loading ? 'Sending OTP...' : 'Send Reset OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>
                      Sent to <strong className="text-white">{forgotEmail}</strong>
                    </span>
                    <span className="font-mono tabular-nums text-violet-300">
                      {expiryTimer > 0
                        ? `Expires ${Math.floor(expiryTimer / 60)}:${String(expiryTimer % 60).padStart(2, '0')}`
                        : 'Expired'}
                    </span>
                  </div>

                  <div>
                    <label htmlFor="forgot-otp" className="block text-xs text-slate-300 mb-1">
                      6-Digit Email OTP
                    </label>
                    <input
                      id="forgot-otp"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={forgotOtp}
                      onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••••"
                      className="w-full h-11 px-4 rounded-xl bg-[#0D0A1B] border border-white/15 text-center font-mono text-lg tracking-[0.4em] text-white"
                    />
                  </div>

                  <div>
                    <label htmlFor="forgot-new-pass" className="block text-xs text-slate-300 mb-1">
                      New Strong Password
                    </label>
                    <div className="relative">
                      <input
                        id="forgot-new-pass"
                        type={showForgotPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={forgotNewPassword}
                        onChange={(e) => setForgotNewPassword(e.target.value)}
                        placeholder="Min 8 chars, letters + numbers"
                        className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowForgotPassword((s) => !s)}
                        aria-label={showForgotPassword ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white"
                      >
                        {showForgotPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || expiryTimer === 0}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {loading ? 'Resetting...' : 'Reset Password & Sign In'}
                  </button>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotOtpSent(false);
                        setForgotOtp('');
                      }}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Change Email
                    </button>
                    <button
                      type="button"
                      disabled={resendTimer > 0 || loading}
                      onClick={handleSendForgotOtp}
                      className="text-xs font-medium text-violet-300 hover:text-white disabled:text-slate-500 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {tab === 'password' && authMode !== 'forgot' && (
            <form onSubmit={handlePasswordAuth} className="space-y-3">
              <div className="flex gap-2 mb-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setRegOtpSent(false);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`flex-1 h-9 rounded-xl text-xs font-medium ${
                    authMode === 'register'
                      ? 'bg-white/15 text-white'
                      : 'bg-[#0D0A1B] text-slate-400 hover:text-white'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setRegOtpSent(false);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`flex-1 h-9 rounded-xl text-xs font-medium ${
                    authMode === 'login'
                      ? 'bg-white/15 text-white'
                      : 'bg-[#0D0A1B] text-slate-400 hover:text-white'
                  }`}
                >
                  Sign In
                </button>
              </div>

              {authMode === 'register' ? (
                <>
                  {!regOtpSent ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label htmlFor="reg-display" className="block text-xs text-slate-300 mb-1">
                            Full Name
                          </label>
                          <input
                            id="reg-display"
                            type="text"
                            required
                            value={regDisplayName}
                            onChange={(e) => setRegDisplayName(e.target.value)}
                            placeholder="Priya Sharma"
                            className="w-full h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                          />
                        </div>
                        <div>
                          <label htmlFor="reg-username" className="block text-xs text-slate-300 mb-1">
                            Username
                          </label>
                          <input
                            id="reg-username"
                            type="text"
                            required
                            value={regUsername}
                            onChange={(e) =>
                              setRegUsername(e.target.value.replace(/^@+/, '').toLowerCase())
                            }
                            placeholder="priya.s"
                            className="w-full h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                          />
                        </div>
                      </div>

                      {regUsername.trim().length >= 3 && !usernameStatus.checking && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
                          {usernameStatus.available ? (
                            <span className="text-emerald-300 font-medium">
                              @{regUsername.trim().replace(/^@+/, '').toLowerCase()} is available
                            </span>
                          ) : usernameStatus.reason ? (
                            <>
                              <span className="text-amber-300">{usernameStatus.reason}</span>
                              {usernameStatus.suggestion && (
                                <button
                                  type="button"
                                  onClick={() => setRegUsername(usernameStatus.suggestion!)}
                                  className="px-2 py-0.5 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 text-violet-100 font-semibold"
                                >
                                  Use @{usernameStatus.suggestion}
                                </button>
                              )}
                            </>
                          ) : null}
                        </div>
                      )}

                      <div>
                        <label htmlFor="reg-email" className="block text-xs text-slate-300 mb-1">
                          Email Address {emailOtpConfigured === true ? '(6-digit OTP verification)' : ''}
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="you@yourdomain.com"
                          className="w-full h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-phone" className="block text-xs text-slate-300 mb-1">
                          Mobile Number (optional, protected &amp; hidden)
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={countryCode}
                            onChange={(e) => setCountryCode(e.target.value)}
                            className="h-11 px-2.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-xs text-white"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.code}
                              </option>
                            ))}
                          </select>
                          <input
                            id="reg-phone"
                            type="tel"
                            value={regPhone}
                            onChange={(e) => setRegPhone(e.target.value)}
                            placeholder="9876543210"
                            className="flex-1 h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-3 p-3.5 rounded-2xl bg-[#0D0A1B] border border-violet-400/25">
                      <div className="flex items-center justify-between text-xs text-slate-300">
                        <span className="truncate max-w-[210px]">
                          Verify <strong className="text-white">{regEmail}</strong>
                        </span>
                        <span className="font-mono tabular-nums text-violet-300">
                          {expiryTimer > 0
                            ? `Expires ${Math.floor(expiryTimer / 60)}:${String(expiryTimer % 60).padStart(2, '0')}`
                            : 'Expired'}
                        </span>
                      </div>
                      <div>
                        <label htmlFor="reg-otp-code" className="block text-xs text-slate-300 mb-1">
                          6-Digit Email Verification OTP (auto-submits on 6th digit)
                        </label>
                        <input
                          id="reg-otp-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                          value={regOtpCode}
                          onChange={(e) => {
                            const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                            setRegOtpCode(clean);
                            if (clean.length === 6 && expiryTimer > 0) {
                              void submitRegisterWithOtp(clean);
                            }
                          }}
                          placeholder="••••••"
                          className="w-full h-11 px-4 rounded-xl bg-[#141028] border border-white/15 text-center font-mono text-lg tracking-[0.4em] text-white"
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setRegOtpSent(false);
                            setRegOtpCode('');
                            setError(null);
                            setNotice(null);
                          }}
                          className="text-slate-400 hover:text-white"
                        >
                          Edit details
                        </button>
                        <button
                          type="button"
                          disabled={resendTimer > 0 || loading}
                          onClick={handleSendSignupOtp}
                          className="font-medium text-violet-300 hover:text-white disabled:text-slate-500 flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <label htmlFor="login-id" className="block text-xs text-slate-300 mb-1">
                    Username, Email, or Phone
                  </label>
                  <input
                    id="login-id"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="@priya.s or you@yourdomain.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                  />
                </div>
              )}

              {(authMode === 'login' || !regOtpSent) && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="auth-pass" className="block text-xs text-slate-300">
                      Password
                    </label>
                    {authMode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('forgot');
                          setForgotOtpSent(false);
                          setForgotOtp('');
                          setForgotNewPassword('');
                          setError(null);
                          setNotice(null);
                          if (identifier.includes('@')) setForgotEmail(identifier.trim());
                        }}
                        className="text-xs font-medium text-pink-300 hover:text-pink-200 underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-pass"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || (authMode === 'register' && regOtpSent && expiryTimer === 0)}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {loading
                  ? 'Please wait...'
                  : authMode === 'register'
                    ? regOtpSent
                      ? 'Verify Email OTP & Create Account'
                      : emailOtpConfigured === true
                        ? 'Send Verification OTP'
                        : 'Create VIBE TRIBE Account'
                    : 'Sign In'}
              </button>
            </form>
          )}

          {tab === 'owner' && (
            <form onSubmit={handleOwnerAuth} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-[#0D0A1B] border border-white/10 text-xs text-slate-300 leading-relaxed">
                {ownerStatus && !ownerStatus.claimed ? (
                  <>
                    <strong className="text-white block mb-1">First-Run Owner Setup</strong>
                    Set an Owner passcode (8+ characters) for{' '}
                    <span className="text-violet-300">{ownerStatus.ownerEmail}</span> to claim the
                    VIBE TRIBE Owner Admin Dashboard.
                  </>
                ) : (
                  <>
                    <strong className="text-white block mb-1">Authorized Owner Sign In</strong>
                    Enter your Owner passcode for{' '}
                    <span className="text-violet-300">
                      {ownerStatus?.ownerEmail || 'gtsudip937@gmail.com'}
                    </span>
                    .
                  </>
                )}
              </div>

              <div>
                <label htmlFor="owner-pass" className="block text-xs text-slate-300 mb-1">
                  {ownerStatus && !ownerStatus.claimed ? 'Create Owner Passcode' : 'Owner Passcode'}
                </label>
                <div className="relative">
                  <input
                    id="owner-pass"
                    type={showOwnerPasscode ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={ownerPasscode}
                    onChange={(e) => setOwnerPasscode(e.target.value)}
                    placeholder="••••••••"
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerPasscode((s) => !s)}
                    aria-label={showOwnerPasscode ? 'Hide owner passcode' : 'Show owner passcode'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white"
                  >
                    {showOwnerPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white"
              >
                {loading
                  ? 'Verifying...'
                  : ownerStatus && !ownerStatus.claimed
                    ? 'Claim Owner Access'
                    : 'Unlock Owner Dashboard'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
