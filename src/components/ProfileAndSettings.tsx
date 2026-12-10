import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Trash2,
  Globe,
  Shield,
  LogOut,
  RotateCw,
  ZoomIn,
  X,
  Crown,
  ImagePlus,
  Lock,
  KeyRound,
  Smartphone,
  ShieldCheck,
  Plus,
  Eye,
  EyeOff,
  Headphones,
  Link2,
  ExternalLink,
  Share2,
  Copy,
  Wand2,
  Heart,
  MessageCircle,
  Film,
  RefreshCw,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, type TranslationKeys } from '../lib/i18n';
import type { FeedPost, MediaAsset, StoryItem, UserProfile } from '../types/vibe';
import { apiFetch, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';
import { Avatar } from './Avatar';
import { clearAppPin, hasAppPinConfigured, setAppPin } from './AppLockOverlay';
import { PWAInstallButton } from './PWAInstallButton';
import {
  formatCooldownRemaining,
  getUsernameCooldownRemainingMs,
  validateUsernameFormat,
} from '../lib/username';
import { sanitizeBioLinks } from '../lib/bioLinks';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { formatSubscriptionDate, getRemainingDays } from '../lib/subscriptions';
import { NICKNAME_DESIGNS } from '../lib/nicknames';
import { buildAppSharePayload } from '../lib/apkDistribution';
import {
  LATEST_ANDROID_APK_VERSION_CODE,
  LATEST_ANDROID_APK_VERSION_NAME,
  resolveClientApkVersionCode,
} from '../lib/appVersion';
import { NicknameCreatorModal } from './NicknameCreatorModal';

interface ProfileAndSettingsProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  userStories?: StoryItem[];
  userPosts?: FeedPost[];
  language: string;
  apkDownloadReady?: boolean;
  isInsideApkOrApp?: boolean;
  onChangeLanguage: (langCode: string) => void;
  onUserUpdated: (user: UserProfile) => void;
  onRefreshPosts?: () => void;
  onLogout: () => void;
  onOpenAuth: (tab?: 'otp' | 'password' | 'owner') => void;
  onOpenOwnerDashboard: () => void;
  onOpenStore: () => void;
  onOpenStory?: (storyId: string) => void;
  onOpenCreateStory?: (preselectedFiles?: File[]) => void;
  onOpenSupport?: () => void;
  onOpenPromoVideo?: () => void;
  onCheckForUpdates?: () => void;
  onNotify: (msg: string) => void;
}

const THEME_GRADIENTS: Record<string, string> = {
  'midnight-violet': 'from-[#2E1065] via-[#1B133A] to-[#0C0B1A]',
  'deep-navy': 'from-[#0F172A] via-[#1E1B4B] to-[#0C0B1A]',
  'royal-indigo': 'from-[#312E81] via-[#581C87] to-[#130D24]',
  'velvet-rose': 'from-[#701A75] via-[#4C1D95] to-[#130D24]',
};

const PROFILE_BG_CLASSES: Record<string, string> = {
  none: 'bg-[#131026]',
  'aurora-nebula': 'bg-gradient-to-br from-[#191038] via-[#131026] to-[#0D2136]',
  'gold-shimmer': 'bg-gradient-to-br from-[#271C08] via-[#151026] to-[#1A1308]',
  'cyber-grid': 'bg-gradient-to-br from-[#0B1E38] via-[#131026] to-[#260D3B]',
  'rose-petal': 'bg-gradient-to-br from-[#351029] via-[#151026] to-[#1B1035]',
};

export function ProfileAndSettings({
  t,
  currentUser,
  userStories = [],
  userPosts = [],
  language,
  apkDownloadReady = false,
  isInsideApkOrApp = false,
  onChangeLanguage,
  onUserUpdated,
  onRefreshPosts,
  onLogout,
  onOpenAuth,
  onOpenOwnerDashboard,
  onOpenStore,
  onOpenStory,
  onOpenCreateStory,
  onOpenSupport,
  onOpenPromoVideo,
  onCheckForUpdates,
  onNotify,
}: ProfileAndSettingsProps) {
  const [displayName, setDisplayName] = useState(currentUser?.displayName || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [interestsInput, setInterestsInput] = useState(
    (currentUser?.interests || []).join(', ')
  );
  const [profileFrame, setProfileFrame] = useState(currentUser?.profileFrame || 'none');
  const [profileTheme, setProfileTheme] = useState(
    currentUser?.profileTheme || 'midnight-violet'
  );
  const [profileBackground, setProfileBackground] = useState(
    currentUser?.profileBackground || 'none'
  );
  const [nameFont, setNameFont] = useState(currentUser?.nameFont || 'outfit');
  const [onlineVisible, setOnlineVisible] = useState(currentUser?.onlineVisible ?? true);
  const [profilePrivacy, setProfilePrivacy] = useState<'public' | 'friends' | 'private'>(
    currentUser?.profilePrivacy || 'public'
  );
  const [allowMediaSave, setAllowMediaSave] = useState(currentUser?.allowMediaSave ?? true);
  const [saving, setSaving] = useState(false);
  const [nicknameModalOpen, setNicknameModalOpen] = useState(false);

  // Cloud Media Library
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);

  // Change DP Modal & Cover Upload State
  const [dpModalOpen, setDpModalOpen] = useState(false);
  const [dpPreviewSrc, setDpPreviewSrc] = useState<string>('');
  const [dpZoom, setDpZoom] = useState(1);
  const [dpRotate, setDpRotate] = useState(0);
  const [dpSaving, setDpSaving] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const storyFileInputRef = useRef<HTMLInputElement | null>(null);

  function openDirectStoryGallery() {
    if (storyFileInputRef.current) {
      storyFileInputRef.current.value = '';
      storyFileInputRef.current.click();
    } else {
      onOpenCreateStory?.();
    }
  }

  // Account Security Center state
  const [activeSessions, setActiveSessions] = useState<number>(1);
  const [currentPassInput, setCurrentPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [pinEnabled, setPinEnabled] = useState(() => hasAppPinConfigured());
  const [newPinInput, setNewPinInput] = useState('');
  const [usernameInput, setUsernameInput] = useState(currentUser?.username || '');
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameCheck, setUsernameCheck] = useState<{
    available?: boolean;
    reason?: string;
    suggestion?: string;
  }>({});
  const [bioLink1Label, setBioLink1Label] = useState(currentUser?.bioLinks?.[0]?.label || '');
  const [bioLink1Url, setBioLink1Url] = useState(currentUser?.bioLinks?.[0]?.url || '');
  const [bioLink2Label, setBioLink2Label] = useState(currentUser?.bioLinks?.[1]?.label || '');
  const [bioLink2Url, setBioLink2Url] = useState(currentUser?.bioLinks?.[1]?.url || '');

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
  }, [usernameInput, currentUser?.id, currentUser?.username]);

  useEffect(() => {
    if (!currentUser) return;
    setDisplayName(currentUser.displayName);
    setUsernameInput(currentUser.username);
    setBio(currentUser.bio);
    setBioLink1Label(currentUser.bioLinks?.[0]?.label || '');
    setBioLink1Url(currentUser.bioLinks?.[0]?.url || '');
    setBioLink2Label(currentUser.bioLinks?.[1]?.label || '');
    setBioLink2Url(currentUser.bioLinks?.[1]?.url || '');
    setInterestsInput(currentUser.interests.join(', '));
    setProfileFrame(currentUser.profileFrame);
    setProfileTheme(currentUser.profileTheme);
    setProfileBackground(currentUser.profileBackground || 'none');
    setNameFont(currentUser.nameFont);
    setOnlineVisible(currentUser.onlineVisible);
    setProfilePrivacy(currentUser.profilePrivacy);
    setAllowMediaSave(currentUser.allowMediaSave);

    apiFetch<{ items: MediaAsset[] }>('/api/media/my')
      .then((d) => setMediaAssets(d.items))
      .catch(() => {});

    apiFetch<{ activeSessions: number }>('/api/auth/sessions')
      .then((d) => setActiveSessions(d.activeSessions))
      .catch(() => {});
  }, [currentUser?.id, currentUser?.avatarUrl, currentUser?.coverUrl, currentUser?.username, currentUser?.profileBackground]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) return;
    setSaving(true);
    try {
      const checkedLinks = sanitizeBioLinks([
        { label: bioLink1Label, url: bioLink1Url },
        { label: bioLink2Label, url: bioLink2Url },
      ]);
      if (!checkedLinks.valid) {
        onNotify(checkedLinks.error || 'Please check your bio social links.');
        setSaving(false);
        return;
      }
      const interests = interestsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const data = await apiFetch<{ user: UserProfile }>('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          bio,
          bioLinks: checkedLinks.links,
          interests,
          profileFrame,
          profileTheme,
          profileBackground,
          nameFont,
          onlineVisible,
          profilePrivacy,
          allowMediaSave,
          language,
        }),
      });
      onUserUpdated(data.user);
      onNotify('Profile and privacy settings saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
    }
  }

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

  function handleSelectDpFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setDpPreviewSrc(URL.createObjectURL(file));
    setDpZoom(1);
    setDpRotate(0);
  }

  async function handleSaveCroppedDp() {
    if (!dpPreviewSrc || !currentUser) return;
    setDpSaving(true);
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Failed to load selected image'));
        img.src = dpPreviewSrc;
      });

      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d')!;
      ctx.save();
      ctx.translate(256, 256);
      ctx.rotate((dpRotate * Math.PI) / 180);
      ctx.scale(dpZoom, dpZoom);

      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, -256, -256, 512, 512);
      ctx.restore();

      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.92)
      );
      const file = new File([blob], `dp-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const uploaded = await uploadFilesToCloud([file], 'dp', 'public');
      const updated = await apiFetch<{ user: UserProfile }>('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: uploaded.items[0].url }),
      });
      onUserUpdated(updated.user);
      setDpModalOpen(false);
      setDpPreviewSrc('');
      onNotify('New profile photo saved!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update DP');
    } finally {
      setDpSaving(false);
    }
  }

  async function handleRemoveDp() {
    if (!currentUser) return;
    try {
      const updated = await apiFetch<{ user: UserProfile }>('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: '' }),
      });
      onUserUpdated(updated.user);
      setDpModalOpen(false);
      onNotify('Profile photo removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to remove DP');
    }
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentUser) return;
    setCoverUploading(true);
    try {
      const up = await uploadFilesToCloud([file], 'cover', 'public');
      const updated = await apiFetch<{ user: UserProfile }>('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({ coverUrl: up.items[0].url }),
      });
      onUserUpdated(updated.user);
      onNotify('Cover photo updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cover upload failed');
    } finally {
      setCoverUploading(false);
    }
  }

  async function handleRemoveCover() {
    if (!currentUser) return;
    try {
      const updated = await apiFetch<{ user: UserProfile }>('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({ coverUrl: '' }),
      });
      onUserUpdated(updated.user);
      onNotify('Cover photo removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to remove cover');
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
      onNotify('Account password updated & other device sessions signed out.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Password update failed');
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
    onNotify('4-digit App Security PIN enabled!');
  }

  function handleDisableAppPin() {
    clearAppPin();
    setPinEnabled(false);
    onNotify('App Security PIN disabled.');
  }

  async function handleUploadCloudMedia(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length || !currentUser) return;
    try {
      await uploadFilesToCloud(files, 'gallery', 'public');
      const d = await apiFetch<{ items: MediaAsset[] }>('/api/media/my');
      setMediaAssets(d.items);
      onNotify(`${files.length} file(s) saved to your Cloud Library.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed');
    }
  }

  async function handleDeleteMedia(id: string) {
    try {
      await apiFetch(`/api/media/${id}`, { method: 'DELETE' });
      setMediaAssets((prev) => prev.filter((m) => m.id !== id));
      onNotify('Media deleted from Cloud storage.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  async function handleDeleteOwnPost(postId: string) {
    setDeletingPostId(postId);
    try {
      await apiFetch(`/api/social/posts/${postId}`, { method: 'DELETE' });
      setConfirmDeletePostId(null);
      onNotify('Post / Reel deleted.');
      onRefreshPosts?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete');
    } finally {
      setDeletingPostId(null);
    }
  }

  async function handleDeleteAccount() {
    if (!currentUser) return;
    try {
      await apiFetch('/api/auth/account', { method: 'DELETE' });
      onLogout();
      onNotify('Account deleted permanently.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Account deletion failed');
    }
  }

  const isPrem = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');
  const bannerGrad = THEME_GRADIENTS[profileTheme] || THEME_GRADIENTS['midnight-violet'];
  const cardBgClass = PROFILE_BG_CLASSES[profileBackground] || PROFILE_BG_CLASSES.none;

  return (
    <div className="space-y-6">
      {/* Guest Sign-In + Language Quick Access */}
      {!currentUser ? (
        <div className="rounded-3xl bg-[#131026] border border-white/10 p-8 text-center space-y-4">
          <h2 className="font-display text-2xl font-bold text-white">Your Profile & Settings</h2>
          <p className="text-sm text-slate-300 max-w-md mx-auto">
            Sign in with Mobile OTP or create an account to customize your profile, manage your Gallery & Cloud Media, and set privacy preferences.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onOpenAuth('otp')}
              className="min-h-[44px] px-6 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white"
            >
              {t.signIn}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Profile Banner & Avatar */}
          <section className={`rounded-3xl ${cardBgClass} border border-white/10 overflow-hidden`}>
            <div className={`relative h-44 bg-gradient-to-r ${bannerGrad}`}>
              {currentUser.coverUrl && (
                <img
                  src={currentUser.coverUrl}
                  alt="Cover"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-85"
                />
              )}
              <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
                {currentUser.coverUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveCover}
                    className="min-h-[38px] px-3 rounded-xl bg-black/65 backdrop-blur-md text-xs font-medium text-rose-200 hover:bg-black/85"
                  >
                    Remove Cover
                  </button>
                )}
                <label className="min-h-[38px] px-3.5 rounded-xl bg-black/70 backdrop-blur-md text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer hover:bg-black/90 border border-white/15">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {coverUploading ? 'Uploading...' : 'Change Cover'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleCoverUpload}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <div className="px-6 pb-6 -mt-12 relative z-10">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="flex items-end gap-4">
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (userStories.length > 0 && onOpenStory) {
                          onOpenStory(userStories[0].id);
                        } else if (onOpenCreateStory) {
                          openDirectStoryGallery();
                        }
                      }}
                      aria-label={userStories.length > 0 ? 'View your story' : 'Add story to account'}
                      className={`block rounded-full transition-transform hover:scale-[1.02] ${
                        userStories.length > 0
                          ? 'p-[3px] bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600'
                          : 'p-[2px] bg-white/15'
                      }`}
                    >
                      <div className="rounded-full bg-[#131026] p-[2px]">
                        <Avatar
                          src={currentUser.avatarUrl}
                          name={currentUser.displayName}
                          size="xl"
                          frame={profileFrame}
                          online={onlineVisible}
                        />
                      </div>
                    </button>
                    {onOpenCreateStory && (
                      <button
                        type="button"
                        onClick={openDirectStoryGallery}
                        aria-label="Add Story"
                        title="Add Story"
                        className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] border-2 border-[#131026] text-white flex items-center justify-center shadow-lg hover:scale-105 transition-transform"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="pb-1">
                    <h2
                      className={`text-2xl font-bold text-white flex flex-wrap items-center gap-2 ${
                        nameFont === 'playfair' ? 'font-serif italic' : 'font-display'
                      }`}
                    >
                      <span>{currentUser.displayName}</span>
                      {currentUser.isPremium && <VerifiedBlueBadge size="md" />}
                      {currentUser.customNickname && (
                        <span className="px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/35 text-xs font-sans not-italic font-semibold text-violet-100">
                          {currentUser.customNickname}
                        </span>
                      )}
                      {currentUser.isPremium && (
                        <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-sky-500/20 to-violet-500/20 border border-sky-400/35 text-[11px] font-sans not-italic font-semibold text-sky-200">
                          Premium Member
                        </span>
                      )}
                      {currentUser.vipBadge && !currentUser.isPremium && (
                        <span className="text-xs font-sans not-italic font-semibold text-violet-300">
                          · {currentUser.vipBadge}
                        </span>
                      )}
                    </h2>
                    <p className="text-xs text-slate-300">
                      @{currentUser.username} · {currentUser.followersCount} followers ·{' '}
                      {currentUser.followingCount} following
                    </p>
                    {currentUser.bioLinks && currentUser.bioLinks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {currentUser.bioLinks.map((lnk, idx) => (
                          <a
                            key={`${lnk.url}-${idx}`}
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-medium text-violet-200 hover:text-white transition-colors"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>{lnk.label}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNicknameModalOpen(true)}
                    className="min-h-[40px] px-4 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-xs font-semibold text-violet-100 flex items-center gap-1.5"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-pink-300" />
                    {NICKNAME_DESIGNS.length}+ Nickname Styles
                  </button>
                  {onOpenCreateStory && (
                    <button
                      type="button"
                      onClick={openDirectStoryGallery}
                      className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      Add Story
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDpModalOpen(true)}
                    className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4" />
                    {t.changeDp}
                  </button>
                  {currentUser.avatarUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        triggerDeviceDownload(
                          currentUser.avatarUrl,
                          `vibetribe-dp-${currentUser.username}.jpg`
                        )
                          .then(() => onNotify(t.savedNotice))
                          .catch((e) => onNotify(e.message))
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Save DP
                    </button>
                  )}
                  {currentUser.role === 'owner' && (
                    <button
                      type="button"
                      onClick={onOpenOwnerDashboard}
                      className="min-h-[40px] px-4 rounded-xl bg-white/15 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Shield className="w-4 h-4" />
                      {t.ownerDashboard}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          <input
            ref={storyFileInputRef}
            type="file"
            accept="image/*,video/*"
            multiple
            aria-label="Choose photo or video from gallery for Story"
            onChange={(e) => {
              const selected = Array.from(e.target.files || []);
              e.target.value = '';
              if (selected.length > 0) {
                onOpenCreateStory?.(selected);
              }
            }}
            className="hidden"
          />

          {/* VIBE TRIBE Premium Membership Card */}
          <section className="rounded-3xl bg-gradient-to-r from-[#1D123B] via-[#15102B] to-[#131026] border border-violet-400/25 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Crown className="w-4 h-4 text-amber-300" />
                <h3 className="font-display text-base font-bold text-white">
                  VIBE TRIBE Premium Membership
                </h3>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    currentUser.isPremium
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {currentUser.isPremium ? 'Active' : 'Free Tier'}
                </span>
                {currentUser.isPremium && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-300">
                    <VerifiedBlueBadge size="xs" /> Blue Badge Live
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300">
                {currentUser.isPremium ? (
                  <>
                    Plan: <strong className="text-white">{currentUser.premiumPlanName || (currentUser.role === 'owner' ? 'Owner VIP' : 'Active Plan')}</strong>
                    {currentUser.premiumStartedAt ? ` · Started ${formatSubscriptionDate(currentUser.premiumStartedAt)}` : ''}
                    {currentUser.premiumExpiresAt
                      ? ` · Expires ${formatSubscriptionDate(currentUser.premiumExpiresAt)} (${getRemainingDays(currentUser.premiumExpiresAt)} days left)`
                      : ' · Active'}
                  </>
                ) : (
                  'Get your VIBE TRIBE Premium Blue Badge, profile visitor insights, custom themes & 100+ filters starting at ₹19.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenStore}
              className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white shrink-0 flex items-center justify-center gap-1.5"
            >
              <Crown className="w-3.5 h-3.5" />
              {currentUser.isPremium ? 'Premium Dashboard & Renew' : 'Get Premium · From ₹19'}
            </button>
          </section>

          {/* Account Stories Strip (Instagram-style Profile Stories) */}
          <section className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-white">Your Account Stories</h3>
                <p className="text-[11px] text-slate-400">
                  Tap Add Story to pick photos or videos straight from your phone gallery.
                </p>
              </div>
              {onOpenCreateStory && (
                <button
                  type="button"
                  onClick={openDirectStoryGallery}
                  className="min-h-[36px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> New Story
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              {onOpenCreateStory && (
                <button
                  type="button"
                  onClick={openDirectStoryGallery}
                  className="w-20 h-28 shrink-0 rounded-2xl bg-[#0B0918] border border-dashed border-violet-400/40 hover:border-pink-400 flex flex-col items-center justify-center gap-1.5 text-violet-200 transition-colors"
                >
                  <span className="w-8 h-8 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center">
                    <Plus className="w-4 h-4" />
                  </span>
                  <span className="text-[11px] font-medium">Add Story</span>
                </button>
              )}

              {userStories.length === 0 ? (
                <p className="text-xs text-slate-400 pl-2">
                  No active stories right now. Tap &quot;Add Story&quot; to share a photo or video!
                </p>
              ) : (
                userStories.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onOpenStory?.(st.id)}
                    className="relative w-20 h-28 shrink-0 rounded-2xl overflow-hidden border border-pink-400/50 bg-[#0B0918] group"
                  >
                    {st.mediaType === 'video' ? (
                      <video src={st.mediaUrl} muted className="w-full h-full object-cover" />
                    ) : (
                      <img src={st.mediaUrl} alt={st.caption || 'Story'} className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-1.5 flex items-center justify-between text-[10px] text-white">
                      <span className="flex items-center gap-0.5">
                        <Eye className="w-3 h-3" /> {st.viewersCount}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          {/* User's Own Published Posts & Reels (with Creator Delete) */}
          <section className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Film className="w-4 h-4 text-pink-400" />
                  Your Posts &amp; Reels ({userPosts.length})
                </h3>
                <p className="text-[11px] text-slate-400">
                  Only photos and reels you publish show here · DP &amp; Cover updates stay on your profile only.
                </p>
              </div>
            </div>

            {userPosts.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                You have not posted any Feed post or Reel yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {userPosts.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-2xl overflow-hidden bg-[#0B0918] border border-white/10 flex flex-col justify-between"
                  >
                    {p.mediaUrl ? (
                      <div className="aspect-video bg-black relative">
                        {p.mediaType === 'video' ? (
                          <video src={p.mediaUrl} controls className="w-full h-full object-cover" />
                        ) : (
                          <img
                            src={p.mediaUrl}
                            alt={p.caption || 'Post'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )}
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-semibold text-white">
                          {p.isReel || p.mediaType === 'video' ? 'Reel' : 'Post'}
                        </span>
                      </div>
                    ) : (
                      <div className="p-3 text-xs text-slate-200 line-clamp-3">{p.caption}</div>
                    )}
                    <div className="p-3 space-y-2">
                      {p.mediaUrl && p.caption && (
                        <p className="text-xs text-slate-200 line-clamp-2">{p.caption}</p>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-3 text-[11px] text-slate-400 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Heart className="w-3 h-3 text-pink-400" /> {p.likesCount}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageCircle className="w-3 h-3 text-violet-300" /> {p.commentsCount}
                          </span>
                        </div>
                        {confirmDeletePostId === p.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingPostId === p.id}
                              onClick={() => handleDeleteOwnPost(p.id)}
                              className="min-h-[28px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-[11px] font-semibold text-white"
                            >
                              {deletingPostId === p.id ? 'Deleting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePostId(null)}
                              className="min-h-[28px] px-2 rounded-lg bg-white/10 text-[11px] text-slate-200"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(p.id)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[11px] font-medium text-rose-200 flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Edit Profile & Customization Form */}
          <form
            onSubmit={handleSaveProfile}
            className="grid grid-cols-1 lg:grid-cols-2 gap-6 rounded-3xl bg-[#131026] border border-white/10 p-6"
          >
            <div className="space-y-4">
              <h3 className="font-display text-lg font-bold text-white">Profile Customization</h3>

              <div>
                <label htmlFor="prof-name" className="block text-xs text-slate-300 mb-1">
                  Display Name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                />
              </div>

              {(() => {
                const cooldownRemaining = getUsernameCooldownRemainingMs(currentUser.usernameChangedAt);
                const cooldownActive = cooldownRemaining > 0;
                return (
                  <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="prof-username" className="block text-xs font-medium text-slate-200">
                        Public Username (@handle)
                      </label>
                      <span
                        className={`text-[11px] font-medium ${
                          cooldownActive ? 'text-amber-300' : 'text-emerald-300'
                        }`}
                      >
                        {cooldownActive
                          ? `Locked for ${formatCooldownRemaining(cooldownRemaining)}`
                          : '15-day rule: Ready'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">@</span>
                        <input
                          id="prof-username"
                          type="text"
                          disabled={cooldownActive || savingUsername}
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value.replace(/^@+/, '').toLowerCase())}
                          placeholder="your.username"
                          className="w-full h-10 pl-7 pr-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white disabled:opacity-60"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={cooldownActive || savingUsername || usernameInput.trim() === currentUser.username}
                        onClick={handleChangeUsername}
                        className="min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {savingUsername ? 'Updating...' : 'Update'}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      People search you using <strong className="text-slate-200">@{currentUser.username}</strong>. Phone numbers stay completely private. Once changed, wait 15 days before changing again.
                    </p>
                    {usernameCheck.available === true && (
                      <p className="text-[11px] font-medium text-emerald-300">
                        @{usernameInput.trim()} is available!
                      </p>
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

              <div>
                <label htmlFor="prof-bio" className="block text-xs text-slate-300 mb-1">
                  Bio
                </label>
                <textarea
                  id="prof-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full p-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-pink-300" />
                    Social Media Links in Bio (Up to 2)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={bioLink1Label}
                    onChange={(e) => setBioLink1Label(e.target.value)}
                    placeholder="Label (e.g. Instagram)"
                    aria-label="Bio social link 1 label"
                    maxLength={24}
                    className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={bioLink1Url}
                    onChange={(e) => setBioLink1Url(e.target.value)}
                    placeholder="https://instagram.com/you"
                    aria-label="Bio social link 1 URL"
                    className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={bioLink2Label}
                    onChange={(e) => setBioLink2Label(e.target.value)}
                    placeholder="Label (e.g. YouTube)"
                    aria-label="Bio social link 2 label"
                    maxLength={24}
                    className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={bioLink2Url}
                    onChange={(e) => setBioLink2Url(e.target.value)}
                    placeholder="https://youtube.com/@you"
                    aria-label="Bio social link 2 URL"
                    className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prof-interests" className="block text-xs text-slate-300 mb-1">
                  Interests (comma-separated)
                </label>
                <input
                  id="prof-interests"
                  type="text"
                  value={interestsInput}
                  onChange={(e) => setInterestsInput(e.target.value)}
                  placeholder="Photography, Design, Music"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prof-frame" className="block text-xs text-slate-300 mb-1">
                    DP Frame {!isPrem && '(Premium)'}
                  </label>
                  <select
                    id="prof-frame"
                    value={profileFrame}
                    disabled={!isPrem}
                    onChange={(e) => setProfileFrame(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white disabled:opacity-50"
                  >
                    <option value="none">None</option>
                    <option value="violet-aura">Violet Aura</option>
                    <option value="diamond-ring">Diamond Ring</option>
                    <option value="chrome-edge">Chrome Edge</option>
                    <option value="gold-luxe">Gold Luxe</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="prof-theme" className="block text-xs text-slate-300 mb-1">
                    Profile Theme
                  </label>
                  <select
                    id="prof-theme"
                    value={profileTheme}
                    onChange={(e) => setProfileTheme(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                  >
                    <option value="midnight-violet">Midnight Violet</option>
                    <option value="deep-navy">Deep Navy</option>
                    {isPrem && <option value="royal-indigo">Royal Indigo (Premium)</option>}
                    {isPrem && <option value="velvet-rose">Velvet Rose (Premium)</option>}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="prof-bg" className="block text-xs text-slate-300 mb-1">
                  Profile Card Backdrop
                </label>
                <select
                  id="prof-bg"
                  value={profileBackground}
                  onChange={(e) => setProfileBackground(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                >
                  <option value="none">Classic Midnight</option>
                  <option value="aurora-nebula">Aurora Nebula</option>
                  <option value="gold-shimmer">Gold Shimmer</option>
                  <option value="cyber-grid">Cyber Violet</option>
                  <option value="rose-petal">Rose Petal</option>
                </select>
              </div>

              {!isPrem && (
                <button
                  type="button"
                  onClick={onOpenStore}
                  className="text-xs font-medium text-pink-300 hover:text-white flex items-center gap-1.5"
                >
                  <Crown className="w-3.5 h-3.5" /> Unlock Blue Badge, DP Frames &amp; Themes (From ₹19)
                </button>
              )}
            </div>

            <div className="space-y-4">
              <h3 className="font-display text-lg font-bold text-white">Privacy & Account</h3>

              <div>
                <label htmlFor="prof-privacy" className="block text-xs text-slate-300 mb-1">
                  Profile Visibility
                </label>
                <select
                  id="prof-privacy"
                  value={profilePrivacy}
                  onChange={(e) =>
                    setProfilePrivacy(e.target.value as 'public' | 'friends' | 'private')
                  }
                  className="w-full h-11 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                >
                  <option value="public">Public (Visible in Explore)</option>
                  <option value="friends">Followers Only</option>
                  <option value="private">Private</option>
                </select>
              </div>

              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-[#0B0918] border border-white/5 cursor-pointer">
                <span className="text-xs text-slate-200">Show Online Status</span>
                <input
                  type="checkbox"
                  checked={onlineVisible}
                  onChange={(e) => setOnlineVisible(e.target.checked)}
                  className="w-4 h-4 accent-violet-500"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-[#0B0918] border border-white/5 cursor-pointer">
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
                disabled={saving}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white"
              >
                {saving ? 'Saving...' : 'Save Profile Changes'}
              </button>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex-1 min-h-[42px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center justify-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" /> {t.signOut}
                </button>
                {currentUser.role !== 'owner' && (
                  <button
                    type="button"
                    onClick={handleDeleteAccount}
                    className="flex-1 min-h-[42px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-200"
                  >
                    Delete Account
                  </button>
                )}
              </div>
            </div>
          </form>

          {/* Cloud Media Library (Multi-device access + Delete + Device Download) */}
          <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  Cloud Media & Gallery Uploads
                </h3>
                <p className="text-xs text-slate-400">
                  Synced across devices · Manage, download to phone, or delete your uploaded photos & videos
                </p>
              </div>
              <label className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer">
                <ImagePlus className="w-4 h-4 text-violet-300" />
                Upload Multiple Photos/Videos
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  onChange={handleUploadCloudMedia}
                  className="sr-only"
                />
              </label>
            </div>

            {mediaAssets.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                No uploaded photos or videos in your cloud library yet.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {mediaAssets.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl overflow-hidden bg-[#0B0918] border border-white/10 flex flex-col"
                  >
                    <div className="aspect-square bg-black">
                      {item.mediaType === 'video' ? (
                        <video src={item.url} className="w-full h-full object-cover" />
                      ) : (
                        <img
                          src={item.url}
                          alt={item.originalName}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-2 flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          triggerDeviceDownload(item.url, item.originalName)
                            .then(() => onNotify(t.savedNotice))
                            .catch((e) => onNotify(e.message))
                        }
                        aria-label={`Download ${item.originalName}`}
                        className="min-h-[34px] px-2 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] text-white flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" /> Save
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMedia(item.id)}
                        aria-label={`Delete ${item.originalName}`}
                        className="min-h-[34px] px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[11px] text-rose-200 flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* App Security Center */}
          <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  Account &amp; App Security Center
                </h3>
                <p className="text-xs text-slate-400">
                  Rate-limited OTP, encrypted sessions ({activeSessions} active), and 4-digit App Lock PIN
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogoutOtherDevices}
                className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
              >
                Sign Out Other Devices ({activeSessions})
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <form onSubmit={handleUpdatePassword} className="p-4 rounded-2xl bg-[#0B0918] border border-white/5 space-y-3">
                <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-violet-400" /> Password Protection
                </h4>
                <div className="relative">
                  <input
                    type={showCurrentPass ? 'text' : 'password'}
                    value={currentPassInput}
                    onChange={(e) => setCurrentPassInput(e.target.value)}
                    placeholder="Current password (blank if OTP-only user)"
                    className="w-full h-10 pl-3 pr-10 rounded-xl bg-[#141028] border border-white/10 text-xs text-white"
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
                    placeholder="New strong password (8+ chars, letters + digits)"
                    className="w-full h-10 pl-3 pr-10 rounded-xl bg-[#141028] border border-white/10 text-xs text-white"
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
                  className="h-10 px-4 rounded-xl bg-white/15 hover:bg-white/20 text-xs font-semibold text-white"
                >
                  Update Password
                </button>
              </form>

              <form onSubmit={handleSaveAppPin} className="p-4 rounded-2xl bg-[#0B0918] border border-white/5 space-y-3">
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
                  className="w-full h-10 px-3 rounded-xl bg-[#141028] border border-white/10 text-xs font-mono text-white"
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
          </section>
        </>
      )}

      {/* Customer Support (WhatsApp, Instagram, Telegram) */}
      {onOpenSupport && (
        <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Headphones className="w-5 h-5 text-violet-400" />
              Help &amp; Support (WhatsApp · Instagram · Telegram)
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Need help with your account, stories, or payment approval? Connect with our official support channels.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSupport}
            className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white shrink-0"
          >
            Open Support
          </button>
        </section>
      )}

      {/* Share VIBE TRIBE App Link & Install Mobile App / APK Guide */}
      <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Share2 className="w-5 h-5 text-violet-400" />
              Share VIBE TRIBE App
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Copy or share the app link directly on WhatsApp, Instagram, or Telegram so people can join VIBE TRIBE.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                  onNotify('VIBE TRIBE app & APK link copied! Share it on WhatsApp or Instagram.');
                } catch {
                  onNotify(`Share link: ${payload.url}`);
                }
              }}
              className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share App
            </button>
            <button
              type="button"
              onClick={async () => {
                const shareUrl = window.location.origin;
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  onNotify('Website link copied to clipboard!');
                } catch {
                  onNotify(`Share link: ${shareUrl}`);
                }
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Web Link
            </button>
            {!isInsideApkOrApp && (
              <button
                type="button"
                onClick={async () => {
                  const apkUrl = `${window.location.origin}/download-apk`;
                  try {
                    await navigator.clipboard.writeText(apkUrl);
                    onNotify('Direct APK download link copied! Send it on WhatsApp or Telegram.');
                  } catch {
                    onNotify(`APK link: ${apkUrl}`);
                  }
                }}
                className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-xs font-semibold text-emerald-200 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Copy APK Link
              </button>
            )}
            {onOpenPromoVideo && (
              <button
                type="button"
                onClick={onOpenPromoVideo}
                className="min-h-[42px] px-3.5 rounded-xl bg-pink-500/15 hover:bg-pink-500/25 border border-pink-400/35 text-xs font-semibold text-pink-200 flex items-center gap-1.5"
              >
                <Film className="w-3.5 h-3.5" />
                Promo Video
              </button>
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="font-display text-base font-bold text-white flex flex-wrap items-center gap-2">
              <Smartphone className="w-4 h-4 text-pink-400" />
              <span>
                {isInsideApkOrApp ? 'VIBE TRIBE App Updates' : 'Install VIBE TRIBE Mobile App / APK'}
              </span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
                v{LATEST_ANDROID_APK_VERSION_NAME}
              </span>
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              {(() => {
                if (isInsideApkOrApp) {
                  return `Running VIBE TRIBE App. Tap Check for Updates anytime for instant updates without clearing cache.`;
                }
                const bridge =
                  typeof window !== 'undefined'
                    ? (window as { VibeTribeAndroid?: { getApkVersionCode?: () => number; getApkVersionName?: () => string } }).VibeTribeAndroid
                    : undefined;
                const installedCode =
                  typeof navigator !== 'undefined'
                    ? resolveClientApkVersionCode(navigator.userAgent || '', bridge?.getApkVersionCode?.())
                    : null;
                if (installedCode && installedCode < LATEST_ANDROID_APK_VERSION_CODE) {
                  return `Installed APK build is older than v${LATEST_ANDROID_APK_VERSION_NAME}. Tap Download APK v${LATEST_ANDROID_APK_VERSION_NAME} to upgrade without losing chats or login.`;
                }
                if (installedCode && installedCode >= LATEST_ANDROID_APK_VERSION_CODE) {
                  return `Running latest VIBE TRIBE Android APK v${LATEST_ANDROID_APK_VERSION_NAME}. Live updates install automatically without clearing cache.`;
                }
                return `Download Android .APK v${LATEST_ANDROID_APK_VERSION_NAME} directly or check for live app updates anytime without clearing cache.`;
              })()}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onCheckForUpdates && (
              <button
                type="button"
                onClick={onCheckForUpdates}
                className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5 text-violet-300" />
                Check for Updates
              </button>
            )}
            {!isInsideApkOrApp && (
              <PWAInstallButton apkDownloadReady={apkDownloadReady} allowInInstalledMode />
            )}
          </div>
        </div>
      </section>

      {/* 22-Language Selector (Always Accessible) */}
      <section className="rounded-3xl bg-[#131026] border border-white/10 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Globe className="w-5 h-5 text-violet-400" />
              {t.languageLabel} (22 Languages)
            </h3>
            <p className="text-xs text-slate-400">
              Change language anytime · Saved automatically to your preferences
            </p>
          </div>
          <span className="text-xs font-mono text-violet-300 uppercase">{language}</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          {SUPPORTED_LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() => {
                onChangeLanguage(lang.code);
                onNotify(`Language switched to ${lang.name}`);
              }}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-left border transition-colors ${
                language === lang.code
                  ? 'bg-gradient-to-r from-[#8B5CF6]/30 to-[#EC4899]/30 border-violet-400 text-white'
                  : 'bg-[#0B0918] border-white/5 text-slate-300 hover:border-white/20'
              }`}
            >
              <p className="text-xs font-semibold truncate">{lang.nativeName}</p>
              <p className="text-[11px] text-slate-400 truncate">{lang.name}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Change DP Modal (Gallery + Crop + Zoom + Rotate + Preview + Remove) */}
      {dpModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Change Profile Photo"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/10 p-6 text-white space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold">Profile Photo Studio</h3>
                <p className="text-[11px] text-slate-400">Updates only your DP — never posts to Feed or Reels</p>
              </div>
              <button
                type="button"
                onClick={() => setDpModalOpen(false)}
                aria-label="Close profile photo modal"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block cursor-pointer rounded-2xl border border-dashed border-violet-400/40 bg-[#0B0918] p-4 text-center">
              <input
                type="file"
                accept="image/*"
                onChange={handleSelectDpFile}
                className="sr-only"
              />
              <span className="text-xs font-medium text-violet-200">
                Choose Photo from Phone Gallery or Files
              </span>
            </label>

            {dpPreviewSrc && (
              <div className="space-y-4">
                <div className="w-48 h-48 mx-auto rounded-full overflow-hidden border-2 border-violet-400 bg-black flex items-center justify-center">
                  <img
                    src={dpPreviewSrc}
                    alt="Cropped DP Preview"
                    style={{ transform: `rotate(${dpRotate}deg) scale(${dpZoom})` }}
                    className="w-full h-full object-cover transition-transform"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span className="flex items-center gap-1">
                      <ZoomIn className="w-3.5 h-3.5" /> Zoom
                    </span>
                    <span className="font-mono tabular-nums">{dpZoom.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={2.4}
                    step={0.1}
                    value={dpZoom}
                    onChange={(e) => setDpZoom(Number(e.target.value))}
                    aria-label="Zoom profile photo"
                    className="w-full accent-violet-500"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDpRotate((r) => (r + 90) % 360)}
                    className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-medium flex items-center gap-1.5"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Rotate 90°
                  </button>
                  <button
                    type="button"
                    disabled={dpSaving}
                    onClick={handleSaveCroppedDp}
                    className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                  >
                    {dpSaving ? 'Saving DP...' : 'Save New DP'}
                  </button>
                </div>
              </div>
            )}

            {currentUser?.avatarUrl && (
              <button
                type="button"
                onClick={handleRemoveDp}
                className="w-full min-h-[40px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-200"
              >
                Remove Current DP
              </button>
            )}
          </div>
        </div>
      )}

      <NicknameCreatorModal
        open={nicknameModalOpen}
        currentUser={currentUser}
        onClose={() => setNicknameModalOpen(false)}
        onUserUpdated={onUserUpdated}
        onNotify={onNotify}
        onOpenStore={onOpenStore}
      />
    </div>
  );
}
