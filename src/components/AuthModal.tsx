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
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { auth } from '../firebase';
import { apiFetch } from '../utils/api';
import { googleDriveSignIn } from '../lib/googleDrive';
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

export function AuthModal({ open, initialTab = 'otp', onClose, onAuthenticated }: AuthModalProps) {
  const [tab, setTab] = useState<'otp' | 'password' | 'owner'>(initialTab);
  const [emailOtpConfigured, setEmailOtpConfigured] = useState<boolean | null>(null);

  // Gmail OTP state
  const [gmailAddress, setGmailAddress] = useState('');
  const [gmailDisplayName, setGmailDisplayName] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');

  const [countryCode, setCountryCode] = useState('+91');

  const [resendTimer, setResendTimer] = useState(0);
  const [expiryTimer, setExpiryTimer] = useState(0);
  const [otpPurpose, setOtpPurpose] = useState<'login' | 'recovery'>('login');

  // Password login/signup/forgot state
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'forgot'>('register');
  const [identifier, setIdentifier] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regOtpSent, setRegOtpSent] = useState(false);
  const [regOtpCode, setRegOtpCode] = useState('');
  const [firebaseVerifyPending, setFirebaseVerifyPending] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available?: boolean;
    reason?: string;
    suggestion?: string;
  }>({ checking: false });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot password via Gmail OTP state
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
    apiFetch<{ emailOtpConfigured: boolean }>('/api/auth/providers')
      .then((d) => {
        setEmailOtpConfigured(d.emailOtpConfigured);
      })
      .catch(() => {
        setEmailOtpConfigured(false);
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
          body: JSON.stringify({ email: gmailAddress, purpose: otpPurpose }),
        }
      );
      setEmailOtpSent(true);
      setResendTimer(res.resendCooldownSec || 60);
      setExpiryTimer(res.expiresInSec || 300);
      setNotice('6-digit OTP sent to your Gmail inbox!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send Gmail OTP.');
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
          email: gmailAddress,
          otp: cleanOtp,
          displayName: gmailDisplayName,
        }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gmail OTP verification failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmailOtp(e: React.FormEvent) {
    e.preventDefault();
    await submitEmailOtpVerification();
  }

  async function handleGoogleInstantSignIn() {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await googleDriveSignIn();
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/google-verify', {
        method: 'POST',
        body: JSON.stringify({ accessToken: res.accessToken }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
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
      setNotice(`6-digit verification OTP sent to ${regEmail}! Check your Gmail inbox.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send Gmail verification OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function submitRegisterWithOtp(otpOverride?: string) {
    if (loading) return;
    const cleanOtp = (otpOverride ?? regOtpCode).replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setError('Enter the 6-digit OTP sent to your Gmail inbox to complete Sign Up.');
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

  async function handleStartAutoFirebaseSignup() {
    setError(null);
    setNotice(null);
    const cleanEmail = regEmail.trim().toLowerCase();
    if (regDisplayName.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter a valid Gmail / email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      await apiFetch<{ ok: boolean }>('/api/auth/check-availability', {
        method: 'POST',
        body: JSON.stringify({
          username: regUsername,
          email: cleanEmail,
          phoneNumber: regPhone,
          countryCode,
        }),
      });

      let fbUser = auth.currentUser;
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        fbUser = cred.user;
      } catch (fbErr) {
        const code = (fbErr as { code?: string })?.code || '';
        if (code === 'auth/email-already-in-use') {
          try {
            const existingCred = await signInWithEmailAndPassword(auth, cleanEmail, password);
            fbUser = existingCred.user;
          } catch {
            setError(
              'This Gmail is already registered. Tap "Continue with Google" above or switch to Sign In.'
            );
            setLoading(false);
            return;
          }
        } else {
          throw fbErr;
        }
      }

      if (fbUser.emailVerified) {
        const idToken = await fbUser.getIdToken(true);
        const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/firebase-verify', {
          method: 'POST',
          body: JSON.stringify({
            idToken,
            username: regUsername,
            displayName: regDisplayName,
            phoneNumber: regPhone,
            countryCode,
          }),
        });
        onAuthenticated(data.token, data.user);
        onClose();
        return;
      }

      await sendEmailVerification(fbUser);
      setFirebaseVerifyPending(true);
      setResendTimer(60);
      setNotice(
        `Verification link sent automatically to ${cleanEmail}! Check your Gmail inbox (and Spam folder), click the link, then tap "I Verified My Gmail — Continue".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start automatic Gmail verification.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCompleteAutoFirebaseSignup() {
    setError(null);
    setLoading(true);
    try {
      const fbUser = auth.currentUser;
      if (!fbUser) {
        throw new Error('Verification session expired. Submit details again or tap Continue with Google.');
      }
      await fbUser.reload();
      if (!fbUser.emailVerified) {
        throw new Error(
          'Your Gmail is not verified yet. Open the verification email in your Gmail inbox and click the link first.'
        );
      }
      const idToken = await fbUser.getIdToken(true);
      const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/firebase-verify', {
        method: 'POST',
        body: JSON.stringify({
          idToken,
          username: regUsername,
          displayName: regDisplayName,
          phoneNumber: regPhone,
          countryCode,
        }),
      });
      onAuthenticated(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify Gmail link right now.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResendAutoFirebaseEmail() {
    if (!auth.currentUser || resendTimer > 0 || loading) return;
    setError(null);
    setLoading(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setResendTimer(60);
      setNotice(`Verification link re-sent to ${regEmail}! Check your Gmail inbox.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email right now.');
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
      if (!firebaseVerifyPending) {
        await handleStartAutoFirebaseSignup();
        return;
      }
      await handleCompleteAutoFirebaseSignup();
      return;
    }
    setLoading(true);
    try {
      try {
        const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
        onAuthenticated(data.token, data.user);
        onClose();
        return;
      } catch (localErr) {
        const cleanId = identifier.trim().toLowerCase();
        if (cleanId.includes('@')) {
          try {
            const fbCred = await signInWithEmailAndPassword(auth, cleanId, password);
            if (!fbCred.user.emailVerified) {
              await sendEmailVerification(fbCred.user);
              setNotice(
                `Your Gmail (${cleanId}) still needs verification. A fresh link was sent to your Gmail inbox.`
              );
              return;
            }
            const idToken = await fbCred.user.getIdToken(true);
            const data = await apiFetch<{ token: string; user: UserProfile }>(
              '/api/auth/firebase-verify',
              {
                method: 'POST',
                body: JSON.stringify({ idToken }),
              }
            );
            onAuthenticated(data.token, data.user);
            onClose();
            return;
          } catch {
            throw localErr;
          }
        }
        throw localErr;
      }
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
      if (emailOtpConfigured === false) {
        const cleanForgot = forgotEmail.trim().toLowerCase();
        await sendPasswordResetEmail(auth, cleanForgot);
        setNotice(
          `Automatic password reset email sent to ${cleanForgot}! Open your Gmail inbox, set your new password, then tap "Back to Sign In".`
        );
        setLoading(false);
        return;
      }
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
      setNotice('6-digit Password Reset OTP sent to your Gmail inbox!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    const cleanOtp = forgotOtp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setError('Enter the 6-digit OTP sent to your registered Gmail inbox.');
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
            onClick={() => { setTab('otp'); setError(null); setNotice(null); }}
            className={`min-h-[40px] px-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === 'otp'
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Gmail OTP
          </button>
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
              {tab !== 'owner' && /Gmail rejected|not configured|App Password/i.test(error) && (
                <button
                  type="button"
                  onClick={() => { setTab('owner'); setError(null); setNotice(null); }}
                  className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 font-semibold text-[11px]"
                >
                  Owner Login → Save Google App Password
                </button>
              )}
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
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleInstantSignIn}
                className="gsi-material-button w-full h-11 rounded-xl bg-white text-[#1f1f1f] hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-2.5 shadow transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>Continue with Google (Automatic · Instant Verify)</span>
              </button>

              {emailOtpConfigured === false && (
                <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-400/25 text-[11px] text-violet-100 leading-relaxed space-y-2">
                  <p>
                    <strong>Zero App Password Mode:</strong> Tap <strong>Continue with Google</strong> above for instant verified sign-in, or open <strong>Account</strong> to verify via automatic Gmail verification email.
                  </p>
                  <button
                    type="button"
                    onClick={() => { setTab('password'); setAuthMode('register'); setError(null); setNotice(null); }}
                    className="px-2.5 py-1 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 text-violet-100 font-semibold"
                  >
                    Create Account (Auto Gmail Verify) →
                  </button>
                </div>
              )}

              {!emailOtpSent ? (
                <form onSubmit={handleSendEmailOtp} className="space-y-3">
                  <div className="relative flex items-center py-0.5">
                    <div className="flex-1 border-t border-white/10" />
                    <span className="px-2.5 text-[10px] text-slate-400 uppercase tracking-wider">OR 6-DIGIT GMAIL OTP</span>
                    <div className="flex-1 border-t border-white/10" />
                  </div>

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
                    <label htmlFor="otp-gmail" className="block text-xs text-slate-300 mb-1">
                      Gmail Address (real 6-digit OTP will arrive here)
                    </label>
                    <input
                      id="otp-gmail"
                      type="email"
                      required
                      value={gmailAddress}
                      onChange={(e) => setGmailAddress(e.target.value)}
                      placeholder="yourname@gmail.com"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="otp-gmail-name" className="block text-xs text-slate-300 mb-1">
                      Display Name (for new accounts)
                    </label>
                    <input
                      id="otp-gmail-name"
                      type="text"
                      value={gmailDisplayName}
                      onChange={(e) => setGmailDisplayName(e.target.value)}
                      placeholder="Your name"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white placeholder:text-slate-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {loading ? 'Sending to Gmail...' : 'Send 6-Digit Gmail OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyEmailOtp} className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span className="truncate max-w-[210px]">
                      Sent to <strong className="text-white">{gmailAddress}</strong>
                    </span>
                    <span className="font-mono tabular-nums text-violet-300">
                      {expiryTimer > 0
                        ? `Expires ${Math.floor(expiryTimer / 60)}:${String(expiryTimer % 60).padStart(2, '0')}`
                        : 'Expired'}
                    </span>
                  </div>

                  <div>
                    <label htmlFor="gmail-otp-code" className="block text-xs text-slate-300 mb-1">
                      6-Digit Gmail Code (auto-verifies on 6th digit)
                    </label>
                    <input
                      id="gmail-otp-code"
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
                      className="w-full h-12 px-4 rounded-xl bg-[#0D0A1B] border border-white/15 text-center font-mono text-lg tracking-[0.4em] text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading || expiryTimer === 0}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {loading ? 'Verifying...' : 'Verify Gmail OTP & Sign In'}
                  </button>

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => { setEmailOtpSent(false); setEmailOtpCode(''); }}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Change Gmail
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
                  <h3 className="text-sm font-semibold text-white">
                    {emailOtpConfigured === false
                      ? 'Reset Password via Automatic Gmail Link'
                      : 'Reset Password via Gmail OTP'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {emailOtpConfigured === false
                      ? 'A real password reset email will arrive automatically in your Gmail inbox.'
                      : 'A real 6-digit verification OTP will arrive on your registered Gmail.'}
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
                      Registered Gmail Address
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {loading
                      ? 'Sending to Gmail...'
                      : emailOtpConfigured === false
                        ? 'Send Automatic Password Reset Email'
                        : 'Send Reset OTP to Gmail'}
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
                      6-Digit Gmail OTP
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
                      Change Gmail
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
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleInstantSignIn}
                className="gsi-material-button w-full h-10 rounded-xl bg-white text-[#1f1f1f] hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-2 shadow transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>Continue with Google (Instant Verify)</span>
              </button>

              <div className="flex gap-2 mb-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setFirebaseVerifyPending(false);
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
                    setFirebaseVerifyPending(false);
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
                  {!regOtpSent && !firebaseVerifyPending ? (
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
                          Gmail Address (6-digit OTP verification)
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="you@gmail.com"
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
                  ) : firebaseVerifyPending ? (
                    <div className="space-y-3 p-4 rounded-2xl bg-[#0D0A1B] border border-emerald-400/30 text-xs">
                      <p className="font-semibold text-emerald-200">
                        Automatic Gmail Verification Sent to {regEmail}
                      </p>
                      <p className="text-slate-300 leading-relaxed">
                        Open your Gmail inbox, click the verification link from Google/Firebase, and then tap the button below to enter VIBE TRIBE.
                      </p>
                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setFirebaseVerifyPending(false);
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
                          onClick={handleResendAutoFirebaseEmail}
                          className="font-medium text-violet-300 hover:text-white disabled:text-slate-500 flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend Link'}
                        </button>
                      </div>
                    </div>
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
                          6-Digit Gmail Verification OTP (auto-submits on 6th digit)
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
                    Username, Gmail, or Phone
                  </label>
                  <input
                    id="login-id"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="@priya.s or you@gmail.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
                  />
                </div>
              )}

              {(authMode === 'login' || (!regOtpSent && !firebaseVerifyPending)) && (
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
                      ? 'Verify Gmail OTP & Create Account'
                      : firebaseVerifyPending
                        ? 'I Verified My Gmail — Continue'
                        : emailOtpConfigured === true
                          ? 'Send Verification OTP to Gmail'
                          : 'Create Account & Verify Gmail'
                    : 'Sign In'}
              </button>
            </form>
          )}

          {tab === 'owner' && (
            <form onSubmit={handleOwnerAuth} className="space-y-4">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleInstantSignIn}
                className="gsi-material-button w-full h-11 rounded-xl bg-white text-[#1f1f1f] hover:bg-slate-100 text-xs font-semibold flex items-center justify-center gap-2 shadow transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>Owner Google Sign-In ({ownerStatus?.ownerEmail || 'gtsudip937@gmail.com'})</span>
              </button>

              <div className="relative flex items-center">
                <div className="flex-1 border-t border-white/10" />
                <span className="px-2.5 text-[10px] text-slate-400 uppercase tracking-wider">OR OWNER PASSCODE</span>
                <div className="flex-1 border-t border-white/10" />
              </div>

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
