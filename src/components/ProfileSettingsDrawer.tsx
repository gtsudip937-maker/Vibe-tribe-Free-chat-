import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  Film,
  Globe,
  Headphones,
  Heart,
  History,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Share2,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  UserCog,
  Wand2,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, type TranslationKeys } from '../lib/i18n';
import type { UserProfile } from '../types/vibe';
import { apiFetch } from '../utils/api';
import { clearAppPin, hasAppPinConfigured, setAppPin } from './AppLockOverlay';
import { PWAInstallButton } from './PWAInstallButton';
import {
  formatCooldownRemaining,
  getUsernameCooldownRemainingMs,
  validateUsernameFormat,
} from '../lib/username';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { formatSubscriptionDate, getRemainingDays } from '../lib/subscriptions';
import { NICKNAME_DESIGNS } from '../lib/nicknames';
import { buildAppSharePayload } from '../lib/apkDistribution';
import {
  LATEST_ANDROID_APK_VERSION_CODE,
  LATEST_ANDROID_APK_VERSION_NAME,
  resolveClientApkVersionCode,
} from '../lib/appVersion';
import { registerChildBackHandler } from '../lib/backNavigation';
import {
  computeActivitySummary,
  filterActivityHistory,
  formatActivityDateTime,
  type ActivityFilterTab,
  type UserActivityHistoryItem,
} from '../lib/activityHistory';

type SettingsSectionId =
  | 'menu'
  | 'activity'
  | 'personal'
  | 'security'
  | 'language'
  | 'privacy'
  | 'appearance'
  | 'app';

interface ProfileSettingsDrawerProps {
  open: boolean;
  initialSection?: SettingsSectionId;
  t: TranslationKeys;
  currentUser: UserProfile | null;
  language: string;
  apkDownloadReady?: boolean;
  isInsideApkOrApp?: boolean;
  onClose: () => void;
  onChangeLanguage: (langCode: string) => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  onOpenAuth: (tab?: 'otp' | 'password' | 'owner') => void;
  onOpenOwnerDashboard: () => void;
  onOpenStore: () => void;
  onOpenNicknameModal: () => void;
  onOpenSupport?: () => void;
  onOpenPrivacyPolicy?: () => void;
  onOpenPromoVideo?: () => void;
  onCheckForUpdates?: () => void;
  notifPermission?: string;
  onEnableAlerts?: () => void;
  onTestAlerts?: () => void;
  onNotify: (msg: string) => void;
}

export function ProfileSettingsDrawer({
  open,
  initialSection = 'menu',
  t,
  currentUser,
  language,
  apkDownloadReady = false,
  isInsideApkOrApp = false,
  onClose,
  onChangeLanguage,
  onUserUpdated,
  onLogout,
  onOpenAuth,
  onOpenOwnerDashboard,
  onOpenStore,
  onOpenNicknameModal,
  onOpenSupport,
  onOpenPrivacyPolicy,
  onOpenPromoVideo,
  onCheckForUpdates,
  notifPermission = 'default',
  onEnableAlerts,
  onTestAlerts,
  onNotify,
}: ProfileSettingsDrawerProps) {
  const [section, setSection] = useState<SettingsSectionId>(initialSection);

  // Personal Info / Username
  const [usernameInput, setUsernameInput] = useState(currentUser?.username || '');
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameCheck, setUsernameCheck] = useState<{
    available?: boolean;
    reason?: string;
    suggestion?: string;
  }>({});

  // Privacy & Appearance
  const [profilePrivacy, setProfilePrivacy] = useState<'public' | 'friends' | 'private'>(
    currentUser?.profilePrivacy || 'public'
  );
  const [onlineVisible, setOnlineVisible] = useState(currentUser?.onlineVisible ?? true);
  const [allowMediaSave, setAllowMediaSave] = useState(currentUser?.allowMediaSave ?? true);
  const [profileFrame, setProfileFrame] = useState(currentUser?.profileFrame || 'none');
  const [profileTheme, setProfileTheme] = useState(currentUser?.profileTheme || 'midnight-violet');
  const [profileBackground, setProfileBackground] = useState(currentUser?.profileBackground || 'none');
  const [nameFont, setNameFont] = useState(currentUser?.nameFont || 'outfit');
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Security & Forgot Password
  const [activeSessions, setActiveSessions] = useState<number>(1);
  const [currentPassInput, setCurrentPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [forgotEmail, setForgotEmail] = useState(currentUser?.email || '');
  const [forgotOtpSent, setForgotOtpSent] = useState(false);
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPass, setForgotNewPass] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [pinEnabled, setPinEnabled] = useState(() => hasAppPinConfigured());
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);

  // Activity & History State
  const [activityItems, setActivityItems] = useState<UserActivityHistoryItem[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityFilterTab>('all');
  const [activityQuery, setActivityQuery] = useState('');
  const [pushDevicesCount, setPushDevicesCount] = useState<number>(0);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
      setConfirmDeleteAccount(false);
    }
  }, [open, initialSection]);

  useEffect(() => {
    if (!open) return;
    return registerChildBackHandler(() => {
      if (section !== 'menu') {
        setSection('menu');
        return true;
      }
      onClose();
      return true;
    });
  }, [open, section, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!currentUser) return;
    setUsernameInput(currentUser.username);
    setProfilePrivacy(currentUser.profilePrivacy);
    setOnlineVisible(currentUser.onlineVisible);
    setAllowMediaSave(currentUser.allowMediaSave);
    setProfileFrame(currentUser.profileFrame);
    setProfileTheme(currentUser.profileTheme);
    setProfileBackground(currentUser.profileBackground || 'none');
    setNameFont(currentUser.nameFont);
    setForgotEmail(currentUser.email || '');

    if (open) {
      apiFetch<{ activeSessions: number }>('/api/auth/sessions')
        .then((d) => setActiveSessions(d.activeSessions))
        .catch(() => {});
      apiFetch<{ subscribedDevices: number }>('/api/push/status')
        .then((d) => setPushDevicesCount(Number(d.subscribedDevices || 0)))
        .catch(() => {});
    }
  }, [open, currentUser, notifPermission]);

  async function loadActivityHistory() {
    if (!currentUser) {
      setActivityItems([]);
      return;
    }
    setActivityLoading(true);
    try {
      const res = await apiFetch<{ items: UserActivityHistoryItem[] }>('/api/social/activity-history');
      setActivityItems(res.items || []);
    } catch {
      setActivityItems([]);
    } finally {
      setActivityLoading(false);
    }
  }

  useEffect(() => {
    if (open && section === 'activity' && currentUser) {
      void loadActivityHistory();
    }
  }, [open, section, currentUser?.id]);

  useEffect(() => {
    if (!currentUser) return;
    const clean = usernameInput.trim().replace(/^@+/, '').toLowerCase();
    if (!clean || clean === currentUser.username.toLowerCase() || clean.length < 3) {
      setUsernameCheck({});
      return;
    }
    const timer = window.setTimeout(() => {
      apiFetch<{ available: boolean; reason?: string; suggestion?: string }>(
        `/api/auth/check-username?username=${encodeURIComponent(clean)}&excludeUserId=${encodeURIComponent(currentUser.id)}`
      )
        .then((res) => setUsernameCheck(res))
        .catch(() => setUsernameCheck({}));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [usernameInput, currentUser]);

  if (!open) return null;

  const isPrem = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');
  const activeLanguageObj =
    SUPPORTED_LANGUAGES.find((l) => l.code === language) || SUPPORTED_LANGUAGES[0];

  async function handleChangeUsername() {
    if (!currentUser) return;
    const check = validateUsernameFormat(usernameInput);
    if (!check.valid) {
      onNotify(check.reason || 'Invalid username format.');
      return;
    }
    if (check.username === currentUser.username.toLowerCase()) {
      onNotify('Enter a new @username different from your current one.');
      return;
    }
    setSavingUsername(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/social/username', {
        method: 'PATCH',
        body: JSON.stringify({ username: check.username }),
      });
      onUserUpdated(res.user);
      setUsernameInput(res.user.username);
      onNotify(`Username updated to @${res.user.username}. Next change in 15 days.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update username');
    } finally {
      setSavingUsername(false);
    }
  }

  async function handleSavePreferences(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    setSavingPrefs(true);
    try {
      const data = await apiFetch<{ user: UserProfile }>('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          profilePrivacy,
          onlineVisible,
          allowMediaSave,
          profileFrame,
          profileTheme,
          profileBackground,
          nameFont,
          language,
        }),
      });
      onUserUpdated(data.user);
      onNotify('Settings saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: currentPassInput,
          newPassword: newPassInput,
        }),
      });
      setCurrentPassInput('');
      setNewPassInput('');
      onNotify('Password updated & other device sessions signed out.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Password update failed');
    }
  }

  async function handleSendForgotOtp(e: React.FormEvent) {
    e.preventDefault();
    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail) {
      onNotify('Enter your registered email address.');
      return;
    }
    setForgotBusy(true);
    try {
      await apiFetch('/api/auth/send-email-otp', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, purpose: 'recovery' }),
      });
      setForgotOtpSent(true);
      onNotify(`Recovery OTP sent to ${cleanEmail}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send recovery OTP.');
    } finally {
      setForgotBusy(false);
    }
  }

  async function handleConfirmForgotReset(e: React.FormEvent) {
    e.preventDefault();
    const cleanOtp = forgotOtp.replace(/\D/g, '');
    if (cleanOtp.length < 4 || forgotNewPass.length < 8) {
      onNotify('Enter the 6-digit OTP and a strong 8+ character password.');
      return;
    }
    setForgotBusy(true);
    try {
      await apiFetch('/api/auth/reset-password-email-otp', {
        method: 'POST',
        body: JSON.stringify({
          email: forgotEmail.trim(),
          otp: cleanOtp,
          newPassword: forgotNewPass,
        }),
      });
      setForgotOtp('');
      setForgotNewPass('');
      setForgotOtpSent(false);
      onNotify('Password reset successfully!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setForgotBusy(false);
    }
  }

  async function handleLogoutOtherDevices() {
    try {
      const res = await apiFetch<{ activeSessions: number }>('/api/auth/logout-all', {
        method: 'POST',
        body: JSON.stringify({ keepCurrent: true }),
      });
      setActiveSessions(res.activeSessions);
      onNotify('All other logged-in devices signed out.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to revoke sessions');
    }
  }

  async function handleSaveAppPin(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{4}$/.test(newPinInput)) {
      onNotify('Enter a 4-digit numeric PIN.');
      return;
    }
    await setAppPin(newPinInput);
    setPinEnabled(true);
    setNewPinInput('');
    onNotify('4-digit App Screen Lock PIN enabled!');
  }

  function handleDisableAppPin() {
    clearAppPin();
    setPinEnabled(false);
    onNotify('App Security PIN disabled.');
  }

  async function handleDeleteAccount() {
    if (!currentUser) return;
    try {
      await apiFetch('/api/auth/account', { method: 'DELETE' });
      onClose();
      onLogout();
      onNotify('Account deleted permanently.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Account deletion failed');
    }
  }

  const SECTION_TITLES: Record<SettingsSectionId, string> = {
    menu: 'Settings & Activity',
    activity: 'Your Activity & History',
    personal: 'Personal Information',
    security: 'Password, Forgot & Security',
    language: 'Language (22 Languages)',
    privacy: 'Privacy & Visibility',
    appearance: 'Premium & Appearance',
    app: 'Share App, Updates & Support',
  };

  const activitySummary = computeActivitySummary(activityItems);
  const filteredActivity = filterActivityHistory(activityItems, activityFilter, activityQuery);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VIBE TRIBE Settings"
      data-testid="profile-settings-drawer"
      className="fixed inset-0 z-[70] flex items-end sm:items-stretch sm:justify-end bg-black/75 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md h-[90dvh] sm:h-full rounded-t-3xl sm:rounded-none sm:rounded-l-3xl bg-[#0F0C1F] border-t sm:border-l border-white/15 text-white flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-[#131026]">
          <div className="flex items-center gap-2 min-w-0">
            {section !== 'menu' && (
              <button
                type="button"
                onClick={() => setSection('menu')}
                aria-label="Back to settings menu"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-white truncate">
                {SECTION_TITLES[section]}
              </h3>
              {currentUser && section === 'menu' && (
                <p className="text-[11px] text-slate-400 truncate">
                  @{currentUser.username} · VIBE TRIBE Settings
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings menu"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {section === 'menu' && (
            <>
              {currentUser && (
                <section className="space-y-2">
                  <p className="text-[11px] font-semibold text-slate-400 px-1">
                    Your Account
                  </p>
                  <div className="rounded-2xl bg-[#15112B] border border-white/10 divide-y divide-white/10 overflow-hidden">
                    <button
                      type="button"
                      data-testid="settings-open-activity"
                      onClick={() => setSection('activity')}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <History className="w-4 h-4 text-pink-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Your Activity &amp; History</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            Saved history · Posts, likes, comments, follows &amp; logins
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setSection('personal')}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserCog className="w-4 h-4 text-violet-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Personal Information</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            @{currentUser.username} · Email · Phone · Account Center
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setSection('appearance')}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Crown className="w-4 h-4 text-amber-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">
                            Premium, Frames &amp; Nickname Styles
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {currentUser.isPremium ? 'Blue Badge Active' : 'Get Premium · From ₹19'} · Themes
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>

                    {currentUser.role === 'owner' && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenOwnerDashboard();
                        }}
                        className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Shield className="w-4 h-4 text-pink-300 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white">{t.ownerDashboard}</p>
                            <p className="text-[11px] text-slate-400 truncate">
                              Admin panel · Payments · Users · APK
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      </button>
                    )}
                  </div>
                </section>
              )}

              <section className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-400 px-1">
                  Password, Security &amp; Privacy
                </p>
                <div className="rounded-2xl bg-[#15112B] border border-white/10 divide-y divide-white/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        onClose();
                        onOpenAuth('password');
                        return;
                      }
                      setSection('security');
                    }}
                    className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <KeyRound className="w-4 h-4 text-emerald-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          Password, Forgot Password &amp; App PIN
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          Reset via Email OTP · 4-digit Lock · Devices
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>

                  {currentUser && (
                    <button
                      type="button"
                      onClick={() => setSection('privacy')}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Lock className="w-4 h-4 text-violet-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Account Privacy</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {profilePrivacy === 'public'
                              ? 'Public Profile'
                              : profilePrivacy === 'friends'
                                ? 'Followers Only'
                                : 'Private'}{' '}
                            · Online Status · Media Save
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>
                  )}
                </div>
              </section>

              <section className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-400 px-1">
                  Calls, Messages &amp; Outside-App Alerts
                </p>
                <div className="rounded-2xl bg-[#15112B] border border-white/10 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <Bell className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          Background &amp; Lock-Screen Notifications
                        </p>
                        <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                          {notifPermission === 'granted'
                            ? `Active when data is ON · Calls, Messages, Likes, Follows & Comments${
                                pushDevicesCount > 0 ? ` (${pushDevicesCount} device synced)` : ''
                              }`
                            : notifPermission === 'denied'
                              ? 'Blocked by browser settings — allow notifications in site permissions.'
                              : 'Enable to get incoming call rings, messages & likes outside the app.'}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {notifPermission !== 'granted' && notifPermission !== 'unsupported' && onEnableAlerts && (
                      <button
                        type="button"
                        data-testid="settings-enable-alerts-btn"
                        onClick={onEnableAlerts}
                        className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                      >
                        {notifPermission === 'denied' ? 'Retry Permission' : 'Enable Alerts'}
                      </button>
                    )}
                    {notifPermission === 'granted' && onTestAlerts && (
                      <button
                        type="button"
                        data-testid="settings-test-alerts-btn"
                        onClick={onTestAlerts}
                        className="h-9 px-3.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-xs font-semibold text-emerald-200"
                      >
                        Send Test Notification
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <section className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-400 px-1">
                  Language &amp; App
                </p>
                <div className="rounded-2xl bg-[#15112B] border border-white/10 divide-y divide-white/10 overflow-hidden">
                  <button
                    type="button"
                    data-testid="settings-open-languages"
                    onClick={() => setSection('language')}
                    className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Globe className="w-4 h-4 text-sky-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          {t.languageLabel} (All 22 Languages)
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          Current: {activeLanguageObj.nativeName} ({activeLanguageObj.name})
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSection('app')}
                    className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Smartphone className="w-4 h-4 text-pink-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          Share App, Updates &amp; APK
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          v{LATEST_ANDROID_APK_VERSION_NAME} · Copy Links · Promo Video
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>

                  {onOpenSupport && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSupport();
                      }}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Headphones className="w-4 h-4 text-violet-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Help &amp; Support</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            WhatsApp · Instagram · Telegram
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>
                  )}

                  {onOpenPrivacyPolicy && (
                    <button
                      type="button"
                      data-testid="settings-open-privacy-policy"
                      onClick={() => {
                        onClose();
                        onOpenPrivacyPolicy();
                      }}
                      className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/5 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Privacy Policy</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            Data security · Permissions · Account rights
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>
                  )}
                </div>
              </section>

              {currentUser ? (
                <section className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLogout();
                    }}
                    className="w-full min-h-[46px] px-4 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    {t.signOut}
                  </button>

                  {currentUser.role !== 'owner' && (
                    <div className="pt-1">
                      {!confirmDeleteAccount ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAccount(true)}
                          className="w-full min-h-[42px] px-4 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-200 flex items-center justify-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Account
                        </button>
                      ) : (
                        <div className="rounded-2xl bg-rose-950/50 border border-rose-500/35 p-3.5 space-y-2.5">
                          <p className="text-xs text-rose-100">
                            Permanently delete @{currentUser.username} and all posts? This cannot be undone.
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={handleDeleteAccount}
                              className="flex-1 min-h-[38px] rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAccount(false)}
                              className="flex-1 min-h-[38px] rounded-xl bg-white/10 text-xs font-medium text-white"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth('password');
                  }}
                  className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white"
                >
                  {t.signIn}
                </button>
              )}
            </>
          )}

          {section === 'personal' && currentUser && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#15112B] border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-400 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-violet-300" />
                    Display Name
                  </span>
                  <span className="text-xs font-semibold text-white flex items-center gap-1">
                    {currentUser.displayName}
                    {currentUser.isPremium && <VerifiedBlueBadge size="xs" />}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <span className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-pink-300" />
                    Email Address
                  </span>
                  <span className="text-xs text-slate-200 truncate max-w-[200px]">
                    {currentUser.email || 'Not linked'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <span className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-emerald-300" />
                    Phone (Encrypted)
                  </span>
                  <span className="text-xs text-emerald-200/90">
                    {currentUser.hasPhone || currentUser.phoneMasked
                      ? 'Hidden · Admin Only'
                      : 'Not added'}
                  </span>
                </div>
              </div>

              {(() => {
                const cooldownRemaining = getUsernameCooldownRemainingMs(currentUser.usernameChangedAt);
                const cooldownActive = cooldownRemaining > 0;
                return (
                  <div className="p-4 rounded-2xl bg-[#15112B] border border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="settings-username" className="text-xs font-semibold text-white">
                        Public Username (@handle)
                      </label>
                      <span className={`text-[11px] font-medium ${cooldownActive ? 'text-amber-300' : 'text-emerald-300'}`}>
                        {cooldownActive ? `Locked ${formatCooldownRemaining(cooldownRemaining)}` : '15-day rule: Ready'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">@</span>
                        <input
                          id="settings-username"
                          type="text"
                          disabled={cooldownActive || savingUsername}
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value.replace(/^@+/, '').toLowerCase())}
                          className="w-full h-10 pl-7 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white disabled:opacity-60"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={cooldownActive || savingUsername || usernameInput.trim() === currentUser.username}
                        onClick={handleChangeUsername}
                        className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {savingUsername ? 'Saving...' : 'Update'}
                      </button>
                    </div>
                    {usernameCheck.available === true && (
                      <p className="text-[11px] text-emerald-300">@{usernameInput.trim()} is available!</p>
                    )}
                    {usernameCheck.available === false && usernameCheck.reason && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="text-amber-300">{usernameCheck.reason}</span>
                        {usernameCheck.suggestion && (
                          <button
                            type="button"
                            onClick={() => setUsernameInput(usernameCheck.suggestion!)}
                            className="px-2 py-0.5 rounded-lg bg-violet-500/25 text-violet-100 font-semibold"
                          >
                            Use @{usernameCheck.suggestion}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {section === 'security' && currentUser && (
            <div className="space-y-4">
              {/* Active Sessions */}
              <div className="rounded-2xl bg-[#15112B] border border-white/10 p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    Active Device Sessions ({activeSessions})
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Keep only this device signed in
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLogoutOtherDevices}
                  className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white shrink-0"
                >
                  Sign Out Others
                </button>
              </div>

              {/* Change Password */}
              <form onSubmit={handleUpdatePassword} className="p-4 rounded-2xl bg-[#15112B] border border-white/10 space-y-3">
                <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-violet-400" /> Change Password
                </h4>
                <div className="relative">
                  <input
                    type={showCurrentPass ? 'text' : 'password'}
                    value={currentPassInput}
                    onChange={(e) => setCurrentPassInput(e.target.value)}
                    placeholder="Current password (blank if OTP-only)"
                    className="w-full h-10 pl-3 pr-10 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPass((s) => !s)}
                    aria-label={showCurrentPass ? 'Hide current password' : 'Show current password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white"
                  >
                    {showCurrentPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassInput}
                    onChange={(e) => setNewPassInput(e.target.value)}
                    placeholder="New password (8+ chars, letters + digits)"
                    className="w-full h-10 pl-3 pr-10 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass((s) => !s)}
                    aria-label={showNewPass ? 'Hide new password' : 'Show new password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white"
                  >
                    {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  className="w-full h-10 rounded-xl bg-white/15 hover:bg-white/20 text-xs font-semibold text-white"
                >
                  Update Password
                </button>
              </form>

              {/* Forgot / Reset Password via Email OTP */}
              <div className="p-4 rounded-2xl bg-[#15112B] border border-white/10 space-y-3">
                <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Mail className="w-4 h-4 text-pink-400" /> Forgot Password · Reset via Email OTP
                </h4>
                {!forgotOtpSent ? (
                  <form onSubmit={handleSendForgotOtp} className="space-y-2.5">
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="Registered email address"
                      aria-label="Recovery email address"
                      className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={forgotBusy}
                      className="w-full h-10 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {forgotBusy ? 'Sending OTP...' : 'Send Password Reset OTP'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleConfirmForgotReset} className="space-y-2.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={forgotOtp}
                      onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="Enter 6-digit Email OTP"
                      className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs font-mono text-white"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={forgotNewPass}
                      onChange={(e) => setForgotNewPass(e.target.value)}
                      placeholder="New strong password (8+ chars)"
                      className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={forgotBusy}
                        className="flex-1 h-10 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                      >
                        {forgotBusy ? 'Resetting...' : 'Reset Password'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setForgotOtpSent(false)}
                        className="h-10 px-3 rounded-xl bg-white/10 text-xs text-slate-200"
                      >
                        Back
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* 4-Digit App Screen Lock PIN */}
              <form onSubmit={handleSaveAppPin} className="p-4 rounded-2xl bg-[#15112B] border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Lock className="w-4 h-4 text-pink-400" /> 4-Digit App Screen Lock PIN
                  </h4>
                  <span className={`text-[11px] font-medium ${pinEnabled ? 'text-emerald-300' : 'text-slate-400'}`}>
                    {pinEnabled ? 'Active' : 'Off'}
                  </span>
                </div>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="Set 4-digit PIN (e.g. 2580)"
                  className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs font-mono text-white"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                  >
                    {pinEnabled ? 'Change PIN' : 'Enable App Lock'}
                  </button>
                  {pinEnabled && (
                    <button
                      type="button"
                      onClick={handleDisableAppPin}
                      className="h-10 px-3 rounded-xl bg-white/10 text-xs text-rose-200"
                    >
                      Disable PIN
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}

          {section === 'language' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                Choose from all {SUPPORTED_LANGUAGES.length} VIBE TRIBE languages. Saved automatically.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      onChangeLanguage(lang.code);
                      onNotify(`Language switched to ${lang.name}`);
                    }}
                    className={`min-h-[48px] px-3 py-2 rounded-xl text-left border transition-colors ${
                      language === lang.code
                        ? 'bg-gradient-to-r from-[#8B5CF6]/30 to-[#EC4899]/30 border-violet-400 text-white'
                        : 'bg-[#15112B] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{lang.nativeName}</p>
                    <p className="text-[11px] text-slate-400 truncate">{lang.name}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {section === 'privacy' && currentUser && (
            <form onSubmit={handleSavePreferences} className="space-y-4">
              <div>
                <label htmlFor="settings-privacy" className="block text-xs text-slate-300 mb-1.5">
                  Profile Visibility
                </label>
                <select
                  id="settings-privacy"
                  value={profilePrivacy}
                  onChange={(e) =>
                    setProfilePrivacy(e.target.value as 'public' | 'friends' | 'private')
                  }
                  className="w-full h-11 px-3 rounded-xl bg-[#15112B] border border-white/10 text-sm text-white"
                >
                  <option value="public">Public (Visible in Explore)</option>
                  <option value="friends">Followers Only</option>
                  <option value="private">Private</option>
                </select>
              </div>

              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-[#15112B] border border-white/10 cursor-pointer">
                <span className="text-xs text-slate-200">Show Online Status</span>
                <input
                  type="checkbox"
                  checked={onlineVisible}
                  onChange={(e) => setOnlineVisible(e.target.checked)}
                  className="w-4 h-4 accent-violet-500"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-[#15112B] border border-white/10 cursor-pointer">
                <span className="text-xs text-slate-200">Allow Followers to Download My Media</span>
                <input
                  type="checkbox"
                  checked={allowMediaSave}
                  onChange={(e) => setAllowMediaSave(e.target.checked)}
                  className="w-4 h-4 accent-violet-500"
                />
              </label>

              <button
                type="submit"
                disabled={savingPrefs}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white"
              >
                {savingPrefs ? 'Saving...' : 'Save Privacy Settings'}
              </button>

              {onOpenPrivacyPolicy && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacyPolicy();
                  }}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-emerald-300 flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Read VIBE TRIBE Privacy Policy
                </button>
              )}
            </form>
          )}

          {section === 'appearance' && currentUser && (
            <div className="space-y-4">
              {/* Membership Status Card */}
              <div className="rounded-2xl bg-gradient-to-r from-[#1D123B] to-[#15102B] border border-violet-400/30 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Crown className="w-4 h-4 text-amber-300" />
                    VIBE TRIBE Premium
                  </span>
                  <span className={`text-[11px] font-semibold ${currentUser.isPremium ? 'text-emerald-300' : 'text-slate-400'}`}>
                    {currentUser.isPremium ? 'Active' : 'Free Tier'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">
                  {currentUser.isPremium ? (
                    <>
                      {currentUser.premiumPlanName || 'Active Plan'}
                      {currentUser.premiumStartedAt ? ` · Started ${formatSubscriptionDate(currentUser.premiumStartedAt)}` : ''}
                      {currentUser.premiumExpiresAt
                        ? ` · ${getRemainingDays(currentUser.premiumExpiresAt)} days left`
                        : ''}
                    </>
                  ) : (
                    'Unlock Blue Badge, DP Frames, Themes & 200+ Filters starting at ₹19.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStore();
                  }}
                  className="w-full min-h-[40px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                >
                  {currentUser.isPremium ? 'Open Premium Store' : 'Get Premium · From ₹19'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenNicknameModal();
                }}
                className="w-full min-h-[44px] px-4 rounded-2xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-xs font-semibold text-violet-100 flex items-center justify-center gap-2"
              >
                <Wand2 className="w-4 h-4 text-pink-300" />
                {NICKNAME_DESIGNS.length}+ Nickname Styles
              </button>

              <form onSubmit={handleSavePreferences} className="space-y-3">
                <div>
                  <label htmlFor="settings-frame" className="block text-xs text-slate-300 mb-1">
                    DP Frame {!isPrem && '(Premium)'}
                  </label>
                  <select
                    id="settings-frame"
                    value={profileFrame}
                    disabled={!isPrem}
                    onChange={(e) => setProfileFrame(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#15112B] border border-white/10 text-xs text-white disabled:opacity-50"
                  >
                    <option value="none">None</option>
                    <option value="violet-aura">Violet Aura</option>
                    <option value="diamond-ring">Diamond Ring</option>
                    <option value="chrome-edge">Chrome Edge</option>
                    <option value="gold-luxe">Gold Luxe</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="settings-backdrop" className="block text-xs text-slate-300 mb-1">
                    Profile Card Backdrop
                  </label>
                  <select
                    id="settings-backdrop"
                    value={profileBackground}
                    onChange={(e) => setProfileBackground(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#15112B] border border-white/10 text-xs text-white"
                  >
                    <option value="none">Classic Midnight</option>
                    <option value="aurora-nebula">Aurora Nebula</option>
                    <option value="gold-shimmer">Gold Shimmer</option>
                    <option value="cyber-grid">Cyber Violet</option>
                    <option value="rose-petal">Rose Petal</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="settings-font" className="block text-xs text-slate-300 mb-1">
                    Display Name Font
                  </label>
                  <select
                    id="settings-font"
                    value={nameFont}
                    onChange={(e) => setNameFont(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#15112B] border border-white/10 text-xs text-white"
                  >
                    <option value="outfit">Modern Sans (Outfit)</option>
                    <option value="playfair">Editorial Italic (Playfair)</option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={savingPrefs}
                  className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white"
                >
                  {savingPrefs ? 'Saving...' : 'Save Appearance'}
                </button>
              </form>
            </div>
          )}

          {section === 'app' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#15112B] border border-white/10 p-4 space-y-3">
                <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Share2 className="w-4 h-4 text-pink-300" />
                  Share VIBE TRIBE App
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const payload = buildAppSharePayload({
                        origin: window.location.origin,
                        hasApkDownload: apkDownloadReady,
                      });
                      try {
                        if (navigator.share) {
                          await navigator.share({
                            title: payload.title,
                            text: payload.text,
                            url: payload.url,
                          });
                          return;
                        }
                      } catch {
                        // Fallback to clipboard
                      }
                      try {
                        await navigator.clipboard.writeText(
                          apkDownloadReady ? `${payload.url} | APK: ${payload.apkShareUrl}` : payload.url
                        );
                        onNotify('VIBE TRIBE app link copied!');
                      } catch {
                        onNotify(`Share link: ${payload.url}`);
                      }
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" /> Share App
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(window.location.origin);
                        onNotify('Website link copied!');
                      } catch {
                        onNotify(window.location.origin);
                      }
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Link
                  </button>
                  {!isInsideApkOrApp && (
                    <button
                      type="button"
                      onClick={async () => {
                        const apkUrl = `${window.location.origin}/download-apk`;
                        try {
                          await navigator.clipboard.writeText(apkUrl);
                          onNotify('APK download link copied!');
                        } catch {
                          onNotify(apkUrl);
                        }
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs font-semibold text-emerald-200 flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Copy APK
                    </button>
                  )}
                  {onOpenPromoVideo && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPromoVideo();
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-pink-500/15 border border-pink-400/35 text-xs font-semibold text-pink-200 flex items-center justify-center gap-1.5"
                    >
                      <Film className="w-3.5 h-3.5" /> Promo Video
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-[#15112B] border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-violet-300" />
                    App Version &amp; Updates
                  </span>
                  <span className="text-[11px] font-mono text-emerald-300">
                    v{LATEST_ANDROID_APK_VERSION_NAME}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {(() => {
                    const bridge =
                      typeof window !== 'undefined'
                        ? (window as { VibeTribeAndroid?: { getApkVersionCode?: () => number } }).VibeTribeAndroid
                        : undefined;
                    const installedCode =
                      typeof navigator !== 'undefined'
                        ? resolveClientApkVersionCode(navigator.userAgent || '', bridge?.getApkVersionCode?.())
                        : null;
                    if (installedCode && installedCode < LATEST_ANDROID_APK_VERSION_CODE) {
                      return `Update available: v${LATEST_ANDROID_APK_VERSION_NAME}. Install live updates without losing chats or login.`;
                    }
                    return `VIBE TRIBE v${LATEST_ANDROID_APK_VERSION_NAME} · Live updates download automatically without clearing cache.`;
                  })()}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {onCheckForUpdates && (
                    <button
                      type="button"
                      onClick={onCheckForUpdates}
                      className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-violet-300" />
                      Check Updates
                    </button>
                  )}
                  {!isInsideApkOrApp && (
                    <PWAInstallButton apkDownloadReady={apkDownloadReady} allowInInstalledMode />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Section: Your Activity & History */}
          {section === 'activity' && (
            <div data-testid="settings-activity-panel" className="space-y-4">
              {!currentUser ? (
                <div className="rounded-2xl bg-[#15112B] border border-white/10 p-6 text-center space-y-3">
                  <History className="w-8 h-8 text-pink-300 mx-auto" />
                  <p className="text-xs text-slate-300">
                    Sign in to view all your saved account activity and history.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuth('password');
                    }}
                    className="min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                  >
                    Sign In
                  </button>
                </div>
              ) : (
                <>
                  {/* Summary Cards */}
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-xl bg-[#15112B] border border-white/10 p-2">
                      <p className="text-sm font-bold text-white tabular-nums">{activitySummary.total}</p>
                      <p className="text-[10px] text-slate-400">Saved</p>
                    </div>
                    <div className="rounded-xl bg-[#15112B] border border-white/10 p-2">
                      <p className="text-sm font-bold text-violet-200 tabular-nums">{activitySummary.posts}</p>
                      <p className="text-[10px] text-slate-400">Posts</p>
                    </div>
                    <div className="rounded-xl bg-[#15112B] border border-white/10 p-2">
                      <p className="text-sm font-bold text-pink-200 tabular-nums">{activitySummary.interactions}</p>
                      <p className="text-[10px] text-slate-400">Likes</p>
                    </div>
                    <div className="rounded-xl bg-[#15112B] border border-white/10 p-2">
                      <p className="text-sm font-bold text-emerald-200 tabular-nums">
                        {activitySummary.connections + activitySummary.account}
                      </p>
                      <p className="text-[10px] text-slate-400">Account</p>
                    </div>
                  </div>

                  {/* Search & Refresh */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        data-testid="activity-search-input"
                        value={activityQuery}
                        onChange={(e) => setActivityQuery(e.target.value)}
                        placeholder="Search your history (likes, posts, logins)..."
                        className="w-full h-10 pl-8 pr-3 rounded-xl bg-[#15112B] border border-white/10 text-xs text-white placeholder:text-slate-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadActivityHistory()}
                      aria-label="Refresh activity history"
                      className="h-10 w-10 rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center shrink-0"
                    >
                      <RefreshCw className={`w-4 h-4 ${activityLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {/* Category Tabs */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {(
                      [
                        ['all', 'All'],
                        ['posts', 'Posts & Stories'],
                        ['interactions', 'Likes & Comments'],
                        ['connections', 'Follows'],
                        ['account', 'Account & Calls'],
                      ] as const
                    ).map(([catId, catLabel]) => (
                      <button
                        key={catId}
                        type="button"
                        data-testid={`activity-filter-${catId}`}
                        onClick={() => setActivityFilter(catId)}
                        className={`h-8 px-3 rounded-xl text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          activityFilter === catId
                            ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                            : 'bg-[#15112B] border border-white/10 text-slate-300 hover:text-white'
                        }`}
                      >
                        {catLabel}
                      </button>
                    ))}
                  </div>

                  {/* Saved Activity List */}
                  {activityLoading && activityItems.length === 0 ? (
                    <div className="space-y-2">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-16 rounded-2xl bg-[#15112B] animate-pulse border border-white/5" />
                      ))}
                    </div>
                  ) : filteredActivity.length === 0 ? (
                    <div className="rounded-2xl bg-[#15112B] border border-white/10 p-6 text-center space-y-1">
                      <p className="text-xs font-medium text-slate-300">
                        No activity history found for this filter yet.
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Posts, reels, stories, likes, comments, follows, and logins are automatically saved here.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredActivity.map((item) => (
                        <div
                          key={item.id}
                          data-testid="activity-history-item"
                          className="rounded-2xl bg-[#15112B] border border-white/10 p-3 flex items-start gap-3"
                        >
                          <div className="w-8 h-8 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                            {item.category === 'posts' ? (
                              <Film className="w-4 h-4 text-violet-300" />
                            ) : item.category === 'interactions' ? (
                              item.action.includes('comment') ? (
                                <MessageCircle className="w-4 h-4 text-sky-300" />
                              ) : (
                                <Heart className="w-4 h-4 text-pink-400" />
                              )
                            ) : item.category === 'connections' ? (
                              <UserCheck className="w-4 h-4 text-emerald-300" />
                            ) : (
                              <ShieldCheck className="w-4 h-4 text-amber-300" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-white truncate">
                                {item.title}
                              </p>
                              <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                                {formatActivityDateTime(item.createdAt)}
                              </span>
                            </div>
                            {item.details && (
                              <p className="text-[11px] text-slate-300 break-words leading-snug">
                                {item.details}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
