import { useEffect, useState } from 'react';
import {
  Mail,
  KeyRound,
  X,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Download,
  Smartphone,
} from 'lucide-react';
import { apiFetch } from '../utils/api';
import { LATEST_ANDROID_APK_VERSION_NAME } from '../lib/appVersion';
import type { UserProfile } from '../types/vibe';

interface AuthModalProps {
  open: boolean;
  initialTab?: 'otp' | 'password';
  initialMode?: 'login' | 'register';
  apkDownloadReady?: boolean;
  hideApkPrompt?: boolean;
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

export function AuthModal({
  open,
  initialTab = 'password',
  initialMode = 'register',
  apkDownloadReady = false,
  hideApkPrompt = false,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [tab, setTab] = useState<'otp' | 'password'>(initialTab);
  const [emailOtpConfigured, setEmailOtpConfigured] = useState<boolean | null>(null);
  const [smsOtpConfigured, setSmsOtpConfigured] = useState<boolean | null>(null);
  const [resendSandboxOnly, setResendSandboxOnly] = useState(false);

  // OTP Login channel toggle (Email or Phone SMS)
  const [otpChannel, setOtpChannel] = useState<'email' | 'phone'>('email');

  // Email OTP state
  const [emailAddress, setEmailAddress] = useState('');
  const [emailDisplayName, setEmailDisplayName] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');

  // Phone SMS OTP login state
  const [loginPhone, setLoginPhone] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [maskedPhoneSent, setMaskedPhoneSent] = useState('');

  const [countryCode, setCountryCode] = useState('+91');

  const [resendTimer, setResendTimer] = useState(0);
  const [expiryTimer, setExpiryTimer] = useState(0);
  const [otpPurpose, setOtpPurpose] = useState<'login' | 'recovery'>('login');

  // Standalone VIBE TRIBE Account state
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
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

  // Forgot password via Email or Phone SMS OTP state
  const [forgotChannel, setForgotChannel] = useState<'email' | 'phone'>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotOtpSent, setForgotOtpSent] = useState(false);
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // First-run Owner password claim state (hidden forever once claimed or set via env)
  const [ownerStatus, setOwnerStatus] = useState<{
    claimed: boolean;
    configuredViaEnv: boolean;
    ownerEmail: string;
  } | null>(null);
  const [showOwnerSetup, setShowOwnerSetup] = useState(false);
  const [ownerNewPass, setOwnerNewPass] = useState('');
  const [ownerConfirmPass, setOwnerConfirmPass] = useState('');

  function resetAuthFormState() {
    setEmailAddress('');
    setEmailDisplayName('');
    setEmailOtpSent(false);
    setEmailOtpCode('');
    setLoginPhone('');
    setPhoneOtpSent(false);
    setPhoneOtpCode('');
    setMaskedPhoneSent('');
    setOtpChannel('email');
    setOtpPurpose('login');
    setIdentifier('');
    setRegUsername('');
    setRegDisplayName('');
    setRegEmail('');
    setRegPhone('');
    setCountryCode('+91');
    setRegOtpSent(false);
    setRegOtpCode('');
    setUsernameStatus({ checking: false });
    setPassword('');
    setShowPassword(false);
    setForgotChannel('email');
    setForgotEmail('');
    setForgotPhone('');
    setForgotOtpSent(false);
    setForgotOtp('');
    setForgotNewPassword('');
    setShowForgotPassword(false);
    setResendTimer(0);
    setExpiryTimer(0);
    setShowOwnerSetup(false);
    setOwnerNewPass('');
    setOwnerConfirmPass('');
    setError(null);
    setNotice(null);
  }

  useEffect(() => {
    resetAuthFormState();
    if (!open) return;
    setTab(initialTab);
    setAuthMode(initialMode);
    apiFetch<{ emailOtpConfigured: boolean; smsOtpConfigured?: boolean; resendSandboxOnly?: boolean }>('/api/auth/providers')
      .then((d) => {
        setEmailOtpConfigured(d.emailOtpConfigured);
        setSmsOtpConfigured(Boolean(d.smsOtpConfigured));
        setResendSandboxOnly(Boolean(d.resendSandboxOnly));
      })
      .catch(() => {
        setEmailOtpConfigured(false);
        setSmsOtpConfigured(false);
        setResendSandboxOnly(false);
      });
    apiFetch<{ claimed: boolean; configuredViaEnv: boolean; ownerEmail: string }>('/api/auth/owner/status')
      .then((s) => setOwnerStatus(s))
      .catch(() => setOwnerStatus(null));
  }, [open, initialTab, initialMode]);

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
      resetAuthFormState();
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

  async function handleSendPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ maskedPhone: string; expiresInSec: number; resendCooldownSec: number }>(
        '/api/auth/send-phone-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            phoneNumber: loginPhone,
            countryCode,
            purpose: otpPurpose,
          }),
        }
      );
      setPhoneOtpSent(true);
      setMaskedPhoneSent(res.maskedPhone);
      setResendTimer(res.resendCooldownSec || 60);
      setExpiryTimer(res.expiresInSec || 300);
      setNotice(`6-digit SMS OTP sent to ${res.maskedPhone}!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send SMS OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function submitPhoneOtpVerification(codeOverride?: string) {
    const cleanOtp = (codeOverride ?? phoneOtpCode).replace(/\D/g, '');
    if (cleanOtp.length !== 6 || loading) return;
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/verify-phone-otp', {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: loginPhone,
          countryCode,
          otp: cleanOtp,
        }),
      });
      onAuthenticated(data.token, data.user);
      resetAuthFormState();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SMS OTP verification failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    await submitPhoneOtpVerification();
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
      resetAuthFormState();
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
      resetAuthFormState();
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
      resetAuthFormState();
      onClose();
    } catch (err) {
      const apiErr = err as Error & { code?: string };
      if (apiErr.code === 'OWNER_SETUP_REQUIRED') {
        setShowOwnerSetup(true);
      }
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimOwner(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (ownerNewPass.length < 8) {
      setError('Owner password must be at least 8 characters.');
      return;
    }
    if (ownerNewPass !== ownerConfirmPass) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/owner/claim', {
        method: 'POST',
        body: JSON.stringify({ passcode: ownerNewPass }),
      });
      setOwnerStatus((prev) => (prev ? { ...prev, claimed: true } : { claimed: true, configuredViaEnv: false, ownerEmail: '' }));
      onAuthenticated(data.token, data.user);
      resetAuthFormState();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to set Owner password.');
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
      if (forgotChannel === 'phone') {
        const res = await apiFetch<{ maskedPhone: string; expiresInSec: number; resendCooldownSec: number }>(
          '/api/auth/send-phone-otp',
          {
            method: 'POST',
            body: JSON.stringify({ phoneNumber: forgotPhone, countryCode, purpose: 'recovery' }),
          }
        );
        setForgotOtpSent(true);
        setMaskedPhoneSent(res.maskedPhone);
        setResendTimer(res.resendCooldownSec || 60);
        setExpiryTimer(res.expiresInSec || 300);
        setNotice(`6-digit Password Reset SMS OTP sent to ${res.maskedPhone}!`);
      } else {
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
      }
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
      setError(
        forgotChannel === 'phone'
          ? 'Enter the 6-digit SMS OTP sent to your registered phone.'
          : 'Enter the 6-digit OTP sent to your registered email.'
      );
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const endpoint =
        forgotChannel === 'phone'
          ? '/api/auth/reset-password-phone-otp'
          : '/api/auth/reset-password-email-otp';
      const payload =
        forgotChannel === 'phone'
          ? { phoneNumber: forgotPhone, countryCode, otp: cleanOtp, newPassword: forgotNewPassword }
          : { email: forgotEmail, otp: cleanOtp, newPassword: forgotNewPassword };
      const data = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onAuthenticated(data.token, data.user);
      resetAuthFormState();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  }

  const heroTitle =
    tab === 'otp'
      ? 'Sign in with OTP'
      : authMode === 'forgot'
        ? 'Reset password'
        : authMode === 'login'
          ? 'Welcome back'
          : 'Create your account';

  const heroSubtitle =
    tab === 'otp'
      ? 'Instant 6-digit verification via email or mobile.'
      : authMode === 'forgot'
        ? 'Recover access securely in seconds.'
        : authMode === 'login'
          ? 'Sign in to continue to VIBE TRIBE.'
          : 'Join VIBE TRIBE — your world, your people.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      style={{ paddingTop: 'calc(0.75rem + var(--vt-safe-top))', paddingBottom: 'calc(0.75rem + var(--vt-safe-bottom))' }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4 overflow-y-auto"
    >
      <div className="relative w-full max-w-[420px] max-h-[96vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[#0E0B1A] border border-white/[0.1] shadow-2xl text-white sm:my-auto">
        {/* Subtle ambient top brand wash */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-36 rounded-t-[28px] bg-gradient-to-b from-violet-500/15 via-fuchsia-500/5 to-transparent"
        />

        {/* Mobile drag handle */}
        <div className="sm:hidden relative flex justify-center pt-2.5">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Close trigger pinned cleanly top-right */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-3 top-3 z-10 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-white/[0.06] text-slate-300 hover:text-white hover:bg-white/[0.12] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Centered Native App Brand Hero */}
        <div className="relative px-6 pt-7 pb-5 text-center flex flex-col items-center">
          <img
            src="/app-icon.png"
            alt="VIBE TRIBE Logo"
            className="w-14 h-14 rounded-2xl object-cover shadow-xl shadow-violet-950/60 ring-1 ring-white/20"
          />
          <h2 id="auth-modal-title" className="font-display text-2xl font-bold tracking-tight text-white mt-3.5">
            {heroTitle}
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-[260px]">
            {heroSubtitle}
          </p>
        </div>

        {/* Clean 60-30-10 Segmented Switcher */}
        <div className="relative grid grid-cols-2 gap-1 p-1 mx-6 rounded-2xl bg-white/[0.05] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => { setTab('password'); setError(null); setNotice(null); }}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
              tab === 'password'
                ? 'bg-white text-[#0E0B1A] shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Account
          </button>
          <button
            type="button"
            onClick={() => { setTab('otp'); setError(null); setNotice(null); }}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all ${
              tab === 'otp'
                ? 'bg-white text-[#0E0B1A] shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            OTP Login
          </button>
        </div>

        <div className="relative px-6 pt-5 pb-6">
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
              {/* Channel Toggle: Email OTP vs Phone SMS OTP */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0D0A1B] border border-white/10">
                <button
                  type="button"
                  data-testid="otp-channel-email"
                  onClick={() => {
                    setOtpChannel('email');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    otpChannel === 'email'
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email OTP
                </button>
                <button
                  type="button"
                  data-testid="otp-channel-phone"
                  onClick={() => {
                    setOtpChannel('phone');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    otpChannel === 'phone'
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Phone SMS OTP
                </button>
              </div>

              {otpChannel === 'phone' ? (
                <>
                  {smsOtpConfigured === false && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-100 leading-relaxed space-y-1.5">
                      <p>
                        <strong>SMS OTP setup pending:</strong> Owner can add Fast2SMS, Twilio, MSG91, 2Factor, or an HTTPS Webhook in <strong>Owner Admin → Email &amp; SMS</strong>.
                      </p>
                    </div>
                  )}

                  {!phoneOtpSent ? (
                    <form onSubmit={handleSendPhoneOtp} autoComplete="off" className="space-y-3">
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
                            Login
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
                        <label htmlFor="otp-phone-num" className="block text-xs text-slate-300 mb-1">
                          Registered Mobile Number (6-digit SMS OTP)
                        </label>
                        <div className="flex gap-2">
                          <select
                            aria-label="Country code"
                            value={countryCode}
                            onChange={(e) => setCountryCode(e.target.value)}
                            className="h-11 px-2.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-xs text-white shrink-0"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.code}
                              </option>
                            ))}
                          </select>
                          <input
                            id="otp-phone-num"
                            name="vt_otp_phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel-national"
                            required
                            value={loginPhone}
                            onChange={(e) => setLoginPhone(e.target.value)}
                            placeholder="10-digit mobile number"
                            className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                      >
                        {loading ? 'Sending SMS OTP...' : 'Send 6-Digit SMS OTP'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyPhoneOtp} autoComplete="off" className="space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-300">
                        <span>
                          Sent to <strong className="text-white">{maskedPhoneSent || loginPhone}</strong>
                        </span>
                        <span className="font-mono tabular-nums text-violet-300">
                          {expiryTimer > 0
                            ? `Expires ${Math.floor(expiryTimer / 60)}:${String(expiryTimer % 60).padStart(2, '0')}`
                            : 'Expired'}
                        </span>
                      </div>

                      <div>
                        <label htmlFor="otp-phone-code" className="block text-xs text-slate-300 mb-1">
                          6-Digit SMS OTP (auto-verifies on 6th digit)
                        </label>
                        <input
                          id="otp-phone-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                          value={phoneOtpCode}
                          onChange={(e) => {
                            const clean = e.target.value.replace(/\D/g, '').slice(0, 6);
                            setPhoneOtpCode(clean);
                            if (clean.length === 6 && expiryTimer > 0) {
                              void submitPhoneOtpVerification(clean);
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
                        {loading ? 'Verifying...' : 'Verify SMS OTP & Sign In'}
                      </button>

                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPhoneOtpSent(false);
                            setPhoneOtpCode('');
                          }}
                          className="text-xs text-slate-400 hover:text-white"
                        >
                          Change Number
                        </button>
                        <button
                          type="button"
                          disabled={resendTimer > 0 || loading}
                          onClick={handleSendPhoneOtp}
                          className="text-xs font-medium text-violet-300 hover:text-white disabled:text-slate-500 flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
                        </button>
                      </div>
                    </form>
                  )}
                </>
              ) : (
                <>
              {emailOtpConfigured === false && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-100 leading-relaxed space-y-2">
                  <p>
                    <strong>Email OTP temporarily unavailable:</strong> Sign up or log in directly
                    right now using the <strong>Account</strong> tab.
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
                <form onSubmit={handleSendEmailOtp} autoComplete="off" className="space-y-3">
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
                      name="vt_otp_email"
                      type="email"
                      autoComplete="off"
                      required
                      value={emailAddress}
                      onChange={(e) => setEmailAddress(e.target.value)}
                      placeholder="Enter your email address"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="otp-email-name" className="block text-xs text-slate-300 mb-1">
                      Display Name (for new accounts)
                    </label>
                    <input
                      id="otp-email-name"
                      name="vt_otp_display_name"
                      type="text"
                      autoComplete="off"
                      value={emailDisplayName}
                      onChange={(e) => setEmailDisplayName(e.target.value)}
                      placeholder="Enter your full name"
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
                <form onSubmit={handleVerifyEmailOtp} autoComplete="off" className="space-y-3">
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
                </>
              )}
            </div>
          )}

          {tab === 'password' && authMode === 'forgot' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    {forgotChannel === 'phone' ? 'Reset Password via Phone SMS OTP' : 'Reset Password via Email OTP'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {forgotChannel === 'phone'
                      ? 'A 6-digit SMS OTP will arrive on your registered mobile number.'
                      : 'A 6-digit verification OTP will arrive at your registered email address.'}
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

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0D0A1B] border border-white/10">
                <button
                  type="button"
                  data-testid="forgot-channel-email"
                  onClick={() => {
                    setForgotChannel('email');
                    setForgotOtpSent(false);
                    setForgotOtp('');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`min-h-[34px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                    forgotChannel === 'email' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email OTP
                </button>
                <button
                  type="button"
                  data-testid="forgot-channel-phone"
                  onClick={() => {
                    setForgotChannel('phone');
                    setForgotOtpSent(false);
                    setForgotOtp('');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`min-h-[34px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                    forgotChannel === 'phone' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Phone SMS OTP
                </button>
              </div>

              {!forgotOtpSent ? (
                <form onSubmit={handleSendForgotOtp} autoComplete="off" className="space-y-3">
                  {forgotChannel === 'phone' ? (
                    <div>
                      <label htmlFor="forgot-phone" className="block text-xs text-slate-300 mb-1">
                        Registered Mobile Number
                      </label>
                      <div className="flex gap-2">
                        <select
                          aria-label="Country code"
                          value={countryCode}
                          onChange={(e) => setCountryCode(e.target.value)}
                          className="h-11 px-2.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-xs text-white shrink-0"
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code}
                            </option>
                          ))}
                        </select>
                        <input
                          id="forgot-phone"
                          name="vt_forgot_phone"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel-national"
                          required
                          value={forgotPhone}
                          onChange={(e) => setForgotPhone(e.target.value)}
                          placeholder="10-digit mobile number"
                          className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="forgot-email" className="block text-xs text-slate-300 mb-1">
                        Registered Email Address
                      </label>
                      <input
                        id="forgot-email"
                        name="vt_forgot_email"
                        type="email"
                        autoComplete="off"
                        required
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="Enter registered email address"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                      />
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {loading
                      ? 'Sending OTP...'
                      : forgotChannel === 'phone'
                        ? 'Send Reset SMS OTP'
                        : 'Send Reset OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} autoComplete="off" className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>
                      Sent to{' '}
                      <strong className="text-white">
                        {forgotChannel === 'phone' ? maskedPhoneSent || forgotPhone : forgotEmail}
                      </strong>
                    </span>
                    <span className="font-mono tabular-nums text-violet-300">
                      {expiryTimer > 0
                        ? `Expires ${Math.floor(expiryTimer / 60)}:${String(expiryTimer % 60).padStart(2, '0')}`
                        : 'Expired'}
                    </span>
                  </div>

                  <div>
                    <label htmlFor="forgot-otp" className="block text-xs text-slate-300 mb-1">
                      {forgotChannel === 'phone' ? '6-Digit SMS OTP' : '6-Digit Email OTP'}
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
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        id="forgot-new-pass"
                        name="vt_forgot_new_password"
                        type={showForgotPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={6}
                        value={forgotNewPassword}
                        onChange={(e) => setForgotNewPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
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
                      {forgotChannel === 'phone' ? 'Change Number' : 'Change Email'}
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
            <form onSubmit={handlePasswordAuth} autoComplete="off" className="space-y-3">
              <div className="grid grid-cols-2 border-b border-white/[0.08] mb-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setRegOtpSent(false);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`h-10 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    authMode === 'register'
                      ? 'border-pink-400 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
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
                  className={`h-10 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    authMode === 'login'
                      ? 'border-pink-400 text-white'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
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
                            name="vt_reg_display"
                            type="text"
                            autoComplete="off"
                            required
                            value={regDisplayName}
                            onChange={(e) => setRegDisplayName(e.target.value)}
                            placeholder="Enter full name"
                            className="w-full min-w-0 h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                          />
                        </div>
                        <div>
                          <label htmlFor="reg-username" className="block text-xs text-slate-300 mb-1">
                            Username
                          </label>
                          <input
                            id="reg-username"
                            name="vt_reg_username"
                            type="text"
                            autoComplete="off"
                            required
                            value={regUsername}
                            onChange={(e) =>
                              setRegUsername(e.target.value.replace(/^@+/, '').toLowerCase())
                            }
                            placeholder="Choose username"
                            className="w-full min-w-0 h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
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
                          name="vt_reg_email"
                          type="email"
                          autoComplete="off"
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="Enter email address"
                          className="w-full h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-phone" className="block text-xs text-slate-300 mb-1">
                          Mobile Number (optional, protected &amp; hidden)
                        </label>
                        <div className="flex gap-2 min-w-0">
                          <select
                            value={countryCode}
                            onChange={(e) => setCountryCode(e.target.value)}
                            className="h-11 px-2.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-xs text-white shrink-0"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.code}
                              </option>
                            ))}
                          </select>
                          <input
                            id="reg-phone"
                            name="vt_reg_phone"
                            type="tel"
                            autoComplete="off"
                            value={regPhone}
                            onChange={(e) => setRegPhone(e.target.value)}
                            placeholder="Enter mobile number"
                            className="flex-1 min-w-0 w-full h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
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
                    name="vt_login_identifier"
                    type="text"
                    autoComplete="off"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Enter username, email, or phone"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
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
                          if (identifier.includes('@')) {
                            setForgotChannel('email');
                            setForgotEmail(identifier.trim());
                          } else if (/^\+?\d{10,15}$/.test(identifier.replace(/[\s-]/g, ''))) {
                            setForgotChannel('phone');
                            setForgotPhone(identifier.trim());
                          }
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
                      name="vt_auth_password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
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
                className="w-full h-12 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white shadow-lg shadow-violet-950/50 hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-50"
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

          {/* First-Run Owner Password Setup (shown ONLY while unclaimed and OWNER_ADMIN_PASSCODE is unset) */}
          {ownerStatus && !ownerStatus.claimed && !ownerStatus.configuredViaEnv && (
            <div className="mt-4 p-4 rounded-2xl bg-violet-500/10 border border-violet-400/30 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-white">First-Time Owner Setup</p>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                    Owner account ({ownerStatus.ownerEmail}) ka password abhi set nahi hai. Ek baar password set karke seedha login &amp; Admin Panel kholein.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="toggle-owner-setup-btn"
                  onClick={() => {
                    setShowOwnerSetup((s) => !s);
                    setError(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 text-[11px] font-semibold text-violet-100 whitespace-nowrap shrink-0"
                >
                  {showOwnerSetup ? 'Hide' : 'Set Password'}
                </button>
              </div>
              {showOwnerSetup && (
                <form onSubmit={handleClaimOwner} autoComplete="off" className="space-y-2.5 pt-1">
                  <input
                    type="password"
                    data-testid="owner-setup-password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={ownerNewPass}
                    onChange={(e) => setOwnerNewPass(e.target.value)}
                    placeholder="New Owner password (min 8 chars)"
                    className="w-full h-10 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-xs text-white placeholder:text-slate-500"
                  />
                  <input
                    type="password"
                    data-testid="owner-setup-confirm"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={ownerConfirmPass}
                    onChange={(e) => setOwnerConfirmPass(e.target.value)}
                    placeholder="Confirm Owner password"
                    className="w-full h-10 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    data-testid="owner-setup-submit"
                    disabled={loading}
                    className="w-full h-10 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {loading ? 'Saving...' : 'Set Owner Password & Sign In'}
                  </button>
                </form>
              )}
            </div>
          )}

          {!hideApkPrompt && (
            <div className="mt-5 pt-4 border-t border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  Android App · v{LATEST_ANDROID_APK_VERSION_NAME}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {apkDownloadReady
                    ? 'Direct APK installer for full-screen access.'
                    : 'Install directly on your phone.'}
                </p>
              </div>
              <a
                href="/download-apk"
                className="min-h-[38px] px-3.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {apkDownloadReady ? 'Download APK' : 'Get App'}
              </a>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
