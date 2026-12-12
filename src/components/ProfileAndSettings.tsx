import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  Film,
  Heart,
  ImagePlus,
  LayoutGrid,
  Link2,
  Menu,
  MessageCircle,
  Play,
  Plus,
  RotateCw,
  Share2,
  Trash2,
  TrendingUp,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import type { TranslationKeys } from '../lib/i18n';
import type { FeedPost, StoryItem, UserProfile } from '../types/vibe';
import { apiFetch, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';
import { Avatar } from './Avatar';
import { sanitizeBioLinks } from '../lib/bioLinks';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { NICKNAME_DESIGNS } from '../lib/nicknames';
import { NicknameCreatorModal } from './NicknameCreatorModal';
import {
  buildProfileSharePayload,
  computePostViewEstimate,
  computeProfileReachSummary,
  formatCompactStat,
  splitProfilePostsByTab,
  type ProfileGridTab,
} from '../lib/profileDashboard';
import { ProfileSettingsDrawer } from './ProfileSettingsDrawer';
import { FollowConnectionsModal } from './FollowConnectionsModal';
import { registerChildBackHandler } from '../lib/backNavigation';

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
  onOpenPrivacyPolicy?: () => void;
  onOpenUserProfile?: (userId: string) => void;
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
  none: 'bg-[#0B0A1A]',
  'aurora-nebula': 'bg-gradient-to-b from-[#191038] via-[#0B0A1A] to-[#0B0A1A]',
  'gold-shimmer': 'bg-gradient-to-b from-[#271C08] via-[#0B0A1A] to-[#0B0A1A]',
  'cyber-grid': 'bg-gradient-to-b from-[#0B1E38] via-[#0B0A1A] to-[#0B0A1A]',
  'rose-petal': 'bg-gradient-to-b from-[#351029] via-[#0B0A1A] to-[#0B0A1A]',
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
  onOpenPrivacyPolicy,
  onOpenUserProfile,
  onOpenPromoVideo,
  onCheckForUpdates,
  onNotify,
}: ProfileAndSettingsProps) {
  // Active tab in the 3-section content grid: Posts | Reels | Photos
  const [activeGridTab, setActiveGridTab] = useState<ProfileGridTab>('posts');

  // Modals & Settings Drawer
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<
    'menu' | 'personal' | 'security' | 'language' | 'privacy' | 'appearance' | 'app'
  >('menu');
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [insightsModalOpen, setInsightsModalOpen] = useState(false);
  const [connectionsModalTab, setConnectionsModalTab] = useState<'followers' | 'following' | null>(
    null
  );
  const [nicknameModalOpen, setNicknameModalOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState<FeedPost | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  // Edit Profile fields
  const [displayName, setDisplayName] = useState(currentUser?.displayName || '');
  const [bio, setBio] = useState(currentUser?.bio || '');
  const [interestsInput, setInterestsInput] = useState(
    (currentUser?.interests || []).join(', ')
  );
  const [bioLink1Label, setBioLink1Label] = useState(currentUser?.bioLinks?.[0]?.label || '');
  const [bioLink1Url, setBioLink1Url] = useState(currentUser?.bioLinks?.[0]?.url || '');
  const [bioLink2Label, setBioLink2Label] = useState(currentUser?.bioLinks?.[1]?.label || '');
  const [bioLink2Url, setBioLink2Url] = useState(currentUser?.bioLinks?.[1]?.url || '');
  const [saving, setSaving] = useState(false);

  // DP Studio & Cover upload
  const [dpModalOpen, setDpModalOpen] = useState(false);
  const [dpPreviewSrc, setDpPreviewSrc] = useState<string>('');
  const [dpZoom, setDpZoom] = useState(1);
  const [dpRotate, setDpRotate] = useState(0);
  const [dpSaving, setDpSaving] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);

  const storyFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!currentUser) return;
    setDisplayName(currentUser.displayName);
    setBio(currentUser.bio);
    setBioLink1Label(currentUser.bioLinks?.[0]?.label || '');
    setBioLink1Url(currentUser.bioLinks?.[0]?.url || '');
    setBioLink2Label(currentUser.bioLinks?.[1]?.label || '');
    setBioLink2Url(currentUser.bioLinks?.[1]?.url || '');
    setInterestsInput(currentUser.interests.join(', '));
  }, [currentUser]);

  // Register Android/browser back handlers & Escape key for profile modals
  useEffect(() => {
    if (
      !dpModalOpen &&
      !editProfileOpen &&
      !insightsModalOpen &&
      !selectedPost &&
      !nicknameModalOpen
    ) {
      return;
    }
    const closeTopModal = () => {
      if (dpModalOpen) {
        setDpModalOpen(false);
        return true;
      }
      if (nicknameModalOpen) {
        setNicknameModalOpen(false);
        return true;
      }
      if (selectedPost) {
        setSelectedPost(null);
        setConfirmDeletePostId(null);
        return true;
      }
      if (insightsModalOpen) {
        setInsightsModalOpen(false);
        return true;
      }
      if (editProfileOpen) {
        setEditProfileOpen(false);
        return true;
      }
      return false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTopModal();
    };
    window.addEventListener('keydown', onKeyDown);
    const unregisterBack = registerChildBackHandler(closeTopModal);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregisterBack();
    };
  }, [dpModalOpen, editProfileOpen, insightsModalOpen, selectedPost, nicknameModalOpen]);

  const reachSummary = useMemo(
    () =>
      computeProfileReachSummary({
        posts: userPosts,
        stories: userStories,
        followersCount: currentUser?.followersCount || 0,
      }),
    [userPosts, userStories, currentUser?.followersCount]
  );

  const reelsCount = useMemo(
    () => splitProfilePostsByTab(userPosts, 'reels').length,
    [userPosts]
  );
  const photosCount = useMemo(
    () => splitProfilePostsByTab(userPosts, 'photos').length,
    [userPosts]
  );
  const visiblePosts = useMemo(
    () => splitProfilePostsByTab(userPosts, activeGridTab),
    [userPosts, activeGridTab]
  );

  function openDirectStoryGallery() {
    if (storyFileInputRef.current) {
      storyFileInputRef.current.value = '';
      storyFileInputRef.current.click();
    } else {
      onOpenCreateStory?.();
    }
  }

  function openSettingsMenu(
    section: 'menu' | 'personal' | 'security' | 'language' | 'privacy' | 'appearance' | 'app' = 'menu'
  ) {
    setSettingsInitialSection(section);
    setSettingsDrawerOpen(true);
  }

  async function handleShareProfile() {
    if (!currentUser) return;
    const payload = buildProfileSharePayload({
      origin: typeof window !== 'undefined' ? window.location.origin : 'https://vibetribe.app',
      username: currentUser.username,
      displayName: currentUser.displayName,
    });
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: payload.title,
          text: payload.text,
          url: payload.url,
        });
        return;
      }
    } catch {
      // Fall back to clipboard
    }
    try {
      await navigator.clipboard.writeText(`${payload.text} — ${payload.url}`);
      onNotify(`Profile link for @${currentUser.username} copied!`);
    } catch {
      onNotify(`@${currentUser.username} · ${payload.url}`);
    }
  }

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
          language,
        }),
      });
      onUserUpdated(data.user);
      setEditProfileOpen(false);
      onNotify('Profile updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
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

  async function handleDeleteOwnPost(postId: string) {
    setDeletingPostId(postId);
    try {
      await apiFetch(`/api/social/posts/${postId}`, { method: 'DELETE' });
      setConfirmDeletePostId(null);
      setSelectedPost(null);
      onNotify('Post / Reel deleted.');
      onRefreshPosts?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete');
    } finally {
      setDeletingPostId(null);
    }
  }

  const bannerGrad =
    THEME_GRADIENTS[currentUser?.profileTheme || 'midnight-violet'] ||
    THEME_GRADIENTS['midnight-violet'];
  const cardBgClass =
    PROFILE_BG_CLASSES[currentUser?.profileBackground || 'none'] || PROFILE_BG_CLASSES.none;
  const nameFontClass =
    currentUser?.nameFont === 'playfair' ? 'font-serif italic' : 'font-display';

  return (
    <div className="max-w-2xl mx-auto pb-8">
      {/* Guest State with Top-Right Three-Line Menu */}
      {!currentUser ? (
        <div className="rounded-3xl bg-[#131026] border border-white/10 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">VIBE TRIBE Profile</h2>
            <button
              type="button"
              data-testid="profile-settings-hamburger"
              onClick={() => openSettingsMenu('menu')}
              aria-label="Open VIBE TRIBE settings"
              className="min-h-[42px] min-w-[42px] rounded-xl bg-white/5 hover:bg-white/10 text-white flex items-center justify-center"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
          <div className="p-8 text-center space-y-4">
            <p className="text-sm text-slate-300 max-w-md mx-auto">
              Sign in or create an account to view your profile dashboard, 30-day reach, stories, posts, and reels.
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
        </div>
      ) : (
        <div className={`rounded-3xl ${cardBgClass} border border-white/10 overflow-hidden`}>
          {/* Top Bar: @username on left, + & ☰ three-line menu on right */}
          <header className="px-4 sm:px-5 h-14 flex items-center justify-between gap-3 border-b border-white/10 bg-[#110E22]/90 backdrop-blur-md">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-display text-base sm:text-lg font-bold text-white truncate">
                @{currentUser.username}
              </span>
              {currentUser.isPremium && <VerifiedBlueBadge size="sm" />}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenCreateStory && (
                <button
                  type="button"
                  onClick={openDirectStoryGallery}
                  aria-label="Add story or highlight"
                  className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center transition-colors"
                >
                  <Plus className="w-5 h-5" />
                </button>
              )}
              <button
                type="button"
                data-testid="profile-settings-hamburger"
                onClick={() => openSettingsMenu('menu')}
                aria-label="Open VIBE TRIBE settings"
                className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center transition-colors"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Cover Backdrop */}
          <div className={`relative h-28 sm:h-36 bg-gradient-to-r ${bannerGrad}`}>
            {currentUser.coverUrl && (
              <img
                src={currentUser.coverUrl}
                alt="Profile cover"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-90"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0A1A] via-transparent to-black/25 pointer-events-none" />
          </div>

          {/* Front Profile Identity: DP + Display Name + Posts / Followers / Following */}
          <div className="px-4 sm:px-6 -mt-11 relative z-10 space-y-4">
            <div className="flex items-end gap-4 sm:gap-6">
              {/* Circular DP with Story Ring & + */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (userStories.length > 0 && onOpenStory) {
                      onOpenStory(userStories[0].id);
                    } else if (onOpenCreateStory) {
                      openDirectStoryGallery();
                    } else {
                      setDpModalOpen(true);
                    }
                  }}
                  aria-label={userStories.length > 0 ? 'View your story' : 'View or add story'}
                  className={`block rounded-full transition-transform hover:scale-[1.02] ${
                    userStories.length > 0
                      ? 'p-[3px] bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600'
                      : 'p-[2px] bg-[#0B0A1A] ring-2 ring-white/20'
                  }`}
                >
                  <div className="rounded-full bg-[#0B0A1A] p-[2px]">
                    <Avatar
                      src={currentUser.avatarUrl}
                      name={currentUser.displayName}
                      size="xl"
                      frame={currentUser.profileFrame}
                      online={currentUser.onlineVisible}
                    />
                  </div>
                </button>
                {onOpenCreateStory && (
                  <button
                    type="button"
                    onClick={openDirectStoryGallery}
                    aria-label="Add Story"
                    className="absolute bottom-0.5 right-0.5 w-7 h-7 rounded-full bg-white text-[#0B0A1A] border-2 border-[#0B0A1A] flex items-center justify-center shadow-md hover:scale-105 transition-transform"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>

              {/* Right Side: Display Name + 3 Stats (posts, followers, following) */}
              <div className="flex-1 min-w-0 pb-1 space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2
                    className={`text-base sm:text-lg font-bold text-white truncate ${nameFontClass}`}
                  >
                    {currentUser.displayName}
                  </h2>
                  {currentUser.isPremium && <VerifiedBlueBadge size="sm" />}
                  {currentUser.customNickname && (
                    <span className="text-xs font-medium text-violet-300 truncate">
                      · {currentUser.customNickname}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-left">
                  <div>
                    <p
                      data-testid="profile-stat-posts"
                      className="text-base sm:text-lg font-bold text-white tabular-nums leading-tight"
                    >
                      {formatCompactStat(userPosts.length)}
                    </p>
                    <p className="text-xs text-slate-400">posts</p>
                  </div>
                  <button
                    type="button"
                    data-testid="profile-stat-followers-btn"
                    onClick={() => setConnectionsModalTab('followers')}
                    className="text-left rounded-lg px-1 py-0.5 -mx-1 hover:bg-white/10 transition-colors"
                  >
                    <p
                      data-testid="profile-stat-followers"
                      className="text-base sm:text-lg font-bold text-white tabular-nums leading-tight"
                    >
                      {formatCompactStat(currentUser.followersCount)}
                    </p>
                    <p className="text-xs text-slate-400">followers</p>
                  </button>
                  <button
                    type="button"
                    data-testid="profile-stat-following-btn"
                    onClick={() => setConnectionsModalTab('following')}
                    className="text-left rounded-lg px-1 py-0.5 -mx-1 hover:bg-white/10 transition-colors"
                  >
                    <p
                      data-testid="profile-stat-following"
                      className="text-base sm:text-lg font-bold text-white tabular-nums leading-tight"
                    >
                      {formatCompactStat(currentUser.followingCount)}
                    </p>
                    <p className="text-xs text-slate-400">following</p>
                  </button>
                </div>
              </div>
            </div>

            {/* Bio & Bio Social Links */}
            {(currentUser.bio || (currentUser.bioLinks && currentUser.bioLinks.length > 0)) && (
              <div className="space-y-1.5">
                {currentUser.bio && (
                  <p className="text-xs sm:text-sm text-slate-200 whitespace-pre-line leading-relaxed">
                    {currentUser.bio}
                  </p>
                )}
                {currentUser.bioLinks && currentUser.bioLinks.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 pt-0.5">
                    {currentUser.bioLinks.map((lnk, idx) => (
                      <a
                        key={`${lnk.url}-${idx}`}
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span>{lnk.label}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Your Dashboard — Reach & Views Highlight Card */}
            <button
              type="button"
              data-testid="profile-reach-dashboard"
              onClick={() => setInsightsModalOpen(true)}
              className="w-full text-left rounded-2xl bg-[#16132C] hover:bg-[#1C1838] border border-white/10 px-4 py-3 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs sm:text-sm font-semibold text-white">Your dashboard</p>
                <p className="text-xs text-slate-300 flex items-center gap-1.5 truncate">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    <strong className="text-white tabular-nums">{reachSummary.formattedViews}</strong> views in the last 30 days ·{' '}
                    <span className="tabular-nums">{reachSummary.formattedReached}</span> reached
                  </span>
                </p>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>

            {/* Side-by-Side Action Buttons: Edit Profile & Share Profile */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="profile-edit-btn"
                onClick={() => setEditProfileOpen(true)}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs sm:text-sm font-semibold text-white whitespace-nowrap transition-colors"
              >
                Edit profile
              </button>
              <button
                type="button"
                data-testid="profile-share-btn"
                onClick={handleShareProfile}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs sm:text-sm font-semibold text-white whitespace-nowrap flex items-center justify-center gap-1.5 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                Share profile
              </button>
            </div>

            {/* Highlights / Stories Circular Row */}
            <div className="flex items-start gap-4 overflow-x-auto pb-1 pt-1">
              {onOpenCreateStory && (
                <button
                  type="button"
                  onClick={openDirectStoryGallery}
                  className="flex flex-col items-center gap-1.5 shrink-0 group"
                >
                  <span className="w-16 h-16 rounded-full border border-white/25 bg-[#15112B] group-hover:border-violet-400 flex items-center justify-center text-white transition-colors">
                    <Plus className="w-6 h-6" />
                  </span>
                  <span className="text-[11px] text-slate-300 font-medium">New</span>
                </button>
              )}

              {userStories.map((st, idx) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onOpenStory?.(st.id)}
                  className="flex flex-col items-center gap-1.5 shrink-0 max-w-[70px] group"
                >
                  <span className="w-16 h-16 rounded-full p-[2px] bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600">
                    <span className="block w-full h-full rounded-full overflow-hidden bg-[#0B0A1A] p-[2px]">
                      {st.mediaType === 'video' ? (
                        <video
                          src={st.mediaUrl}
                          muted
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <img
                          src={st.mediaUrl}
                          alt={st.caption || `Highlight ${idx + 1}`}
                          className="w-full h-full rounded-full object-cover"
                        />
                      )}
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-300 truncate w-full text-center">
                    {st.caption?.trim() || `Story ${idx + 1}`}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Hidden File Input for Adding Story Highlight Straight from Gallery */}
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

          {/* 3-Tab Content Bar: Posts | Reels | Photos */}
          <div className="mt-4">
            <div
              role="tablist"
              aria-label="Profile content sections"
              className="grid grid-cols-3 border-t border-b border-white/10"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeGridTab === 'posts'}
                data-testid="profile-tab-posts"
                onClick={() => setActiveGridTab('posts')}
                className={`min-h-[46px] flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
                  activeGridTab === 'posts'
                    ? 'border-white text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
                <span>Posts</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeGridTab === 'reels'}
                data-testid="profile-tab-reels"
                onClick={() => setActiveGridTab('reels')}
                className={`min-h-[46px] flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
                  activeGridTab === 'reels'
                    ? 'border-white text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Film className="w-4 h-4" />
                <span>Reels</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeGridTab === 'photos'}
                data-testid="profile-tab-photos"
                onClick={() => setActiveGridTab('photos')}
                className={`min-h-[46px] flex items-center justify-center gap-1.5 text-xs font-semibold border-b-2 transition-colors ${
                  activeGridTab === 'photos'
                    ? 'border-white text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>Photos</span>
              </button>
            </div>

            {/* Clean 3-Column Content Grid */}
            {visiblePosts.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <p className="text-sm font-medium text-slate-300">
                  {activeGridTab === 'reels'
                    ? 'No reels posted yet'
                    : activeGridTab === 'photos'
                      ? 'No photo posts yet'
                      : 'No posts yet'}
                </p>
                <p className="text-xs text-slate-500">
                  Photos and reels you publish will appear right here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-0.5 sm:gap-1 bg-[#070612] p-0.5 sm:p-1">
                {visiblePosts.map((p) => {
                  const isVideo = Boolean(p.isReel || p.mediaType === 'video');
                  const viewsEstimate = computePostViewEstimate(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPost(p);
                        setConfirmDeletePostId(null);
                      }}
                      className="relative aspect-[4/5] bg-[#131026] overflow-hidden group focus:outline-none focus:ring-2 focus:ring-violet-400"
                    >
                      {p.mediaUrl ? (
                        isVideo ? (
                          <video
                            src={p.mediaUrl}
                            muted
                            playsInline
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <img
                            src={p.mediaUrl}
                            alt={p.caption || 'Post'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        )
                      ) : (
                        <div className="w-full h-full p-2.5 flex items-center justify-center bg-gradient-to-br from-[#1D153B] to-[#0E0B1F]">
                          <p className="text-[11px] text-slate-200 line-clamp-4 text-center">
                            {p.caption}
                          </p>
                        </div>
                      )}

                      {isVideo && (
                        <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/55 text-white flex items-center justify-center">
                          <Play className="w-3 h-3 fill-white" />
                        </span>
                      )}

                      <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/75 to-transparent pointer-events-none" />
                      <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-white tabular-nums drop-shadow">
                        <Eye className="w-3 h-3" />
                        {formatCompactStat(viewsEstimate)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Profile Modal (Name, Bio, Links, DP, Cover, Nickname Styles) */}
      {editProfileOpen && currentUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit profile"
          data-testid="edit-profile-dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditProfileOpen(false);
          }}
        >
          <div className="w-full max-w-lg max-h-[90dvh] rounded-3xl bg-[#131026] border border-white/15 text-white flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Edit Profile</h3>
              <button
                type="button"
                onClick={() => setEditProfileOpen(false)}
                aria-label="Close edit profile"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* DP & Cover quick editor */}
              <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-4 space-y-3">
                <div className="flex items-center gap-4">
                  <Avatar
                    src={currentUser.avatarUrl}
                    name={currentUser.displayName}
                    size="lg"
                    frame={currentUser.profileFrame}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDpModalOpen(true)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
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
                            .catch((err) => onNotify(err.message))
                        }
                        className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Save DP
                      </button>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">Cover Photo</span>
                  <div className="flex items-center gap-2">
                    <label className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5" />
                      {coverUploading ? 'Uploading...' : 'Change Cover'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleCoverUpload}
                        className="sr-only"
                      />
                    </label>
                    {currentUser.coverUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveCover}
                        className="min-h-[36px] px-3 rounded-xl bg-rose-500/15 text-xs font-medium text-rose-200"
                      >
                        Remove Cover
                      </button>
                    )}
                  </div>
                </div>
              </div>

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
                <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-pink-300" />
                  Bio Links (Up to 2)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={bioLink1Label}
                    onChange={(e) => setBioLink1Label(e.target.value)}
                    placeholder="Label (Instagram)"
                    maxLength={24}
                    className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={bioLink1Url}
                    onChange={(e) => setBioLink1Url(e.target.value)}
                    placeholder="https://instagram.com/you"
                    className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={bioLink2Label}
                    onChange={(e) => setBioLink2Label(e.target.value)}
                    placeholder="Label (YouTube)"
                    maxLength={24}
                    className="h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={bioLink2Url}
                    onChange={(e) => setBioLink2Url(e.target.value)}
                    placeholder="https://youtube.com/@you"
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
                  placeholder="Music, Travel, Photography"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNicknameModalOpen(true)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/35 text-xs font-semibold text-violet-100 flex items-center gap-1.5"
                >
                  <Wand2 className="w-3.5 h-3.5 text-pink-300" />
                  {NICKNAME_DESIGNS.length}+ Nickname Styles
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditProfileOpen(false);
                    openSettingsMenu('personal');
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200"
                >
                  Change @username &amp; Personal Info
                </button>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditProfileOpen(false)}
                  className="flex-1 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Your Dashboard / Reach Insights Modal */}
      {insightsModalOpen && currentUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Profile reach dashboard"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInsightsModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-3xl bg-[#131026] border border-white/15 p-5 text-white space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="font-display text-base font-bold">Your Dashboard</h3>
                  <p className="text-[11px] text-slate-400">Last 30 days reach &amp; engagement</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInsightsModalOpen(false)}
                aria-label="Close insights"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">Total Views (30d)</p>
                <p className="text-xl font-bold text-white tabular-nums mt-1">
                  {reachSummary.formattedViews}
                </p>
              </div>
              <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">Accounts Reached</p>
                <p className="text-xl font-bold text-emerald-300 tabular-nums mt-1">
                  {reachSummary.formattedReached}
                </p>
              </div>
              <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">Interactions</p>
                <p className="text-xl font-bold text-pink-300 tabular-nums mt-1">
                  {formatCompactStat(reachSummary.interactionsCount)}
                </p>
              </div>
              <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-3.5">
                <p className="text-[11px] text-slate-400">Story Views</p>
                <p className="text-xl font-bold text-violet-300 tabular-nums mt-1">
                  {formatCompactStat(reachSummary.storyViewsCount)}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-3.5 flex items-center justify-between text-xs text-slate-300">
              <span>Published Content</span>
              <span className="tabular-nums text-white font-semibold">
                {userPosts.length} Posts · {reelsCount} Reels · {photosCount} Photos
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Selected Post / Reel Viewer & Delete Modal */}
      {selectedPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Post details"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedPost(null);
              setConfirmDeletePostId(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-3xl bg-[#131026] border border-white/15 text-white overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                {selectedPost.isReel || selectedPost.mediaType === 'video' ? 'Reel' : 'Post'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedPost(null);
                  setConfirmDeletePostId(null);
                }}
                aria-label="Close post details"
                className="min-h-[38px] min-w-[38px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedPost.mediaUrl && (
              <div className="bg-black max-h-[55dvh] flex items-center justify-center overflow-hidden">
                {selectedPost.isReel || selectedPost.mediaType === 'video' ? (
                  <video
                    src={selectedPost.mediaUrl}
                    controls
                    autoPlay
                    className="w-full max-h-[55dvh] object-contain"
                  />
                ) : (
                  <img
                    src={selectedPost.mediaUrl}
                    alt={selectedPost.caption || 'Post'}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[55dvh] object-contain"
                  />
                )}
              </div>
            )}

            <div className="p-4 space-y-3">
              {selectedPost.caption && (
                <p className="text-xs sm:text-sm text-slate-200">{selectedPost.caption}</p>
              )}
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-4 text-xs text-slate-300 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5 text-emerald-300" />
                    {formatCompactStat(computePostViewEstimate(selectedPost))}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="w-3.5 h-3.5 text-pink-400" />
                    {selectedPost.likesCount}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageCircle className="w-3.5 h-3.5 text-violet-300" />
                    {selectedPost.commentsCount}
                  </span>
                </div>

                {confirmDeletePostId === selectedPost.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={deletingPostId === selectedPost.id}
                      onClick={() => handleDeleteOwnPost(selectedPost.id)}
                      className="min-h-[34px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                    >
                      {deletingPostId === selectedPost.id ? 'Deleting...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePostId(null)}
                      className="min-h-[34px] px-2.5 rounded-xl bg-white/10 text-xs text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePostId(selectedPost.id)}
                    className="min-h-[36px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-200 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Change DP Studio Modal */}
      {dpModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Change Profile Photo"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/10 p-6 text-white space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold">Profile Photo Studio</h3>
                <p className="text-[11px] text-slate-400">
                  Updates only your DP — never posts to Feed or Reels
                </p>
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

      {/* All Settings & Activity Drawer (Top-Right Three-Line Menu ☰) */}
      <ProfileSettingsDrawer
        open={settingsDrawerOpen}
        initialSection={settingsInitialSection}
        t={t}
        currentUser={currentUser}
        language={language}
        apkDownloadReady={apkDownloadReady}
        isInsideApkOrApp={isInsideApkOrApp}
        onClose={() => setSettingsDrawerOpen(false)}
        onChangeLanguage={onChangeLanguage}
        onUserUpdated={onUserUpdated}
        onLogout={onLogout}
        onOpenAuth={onOpenAuth}
        onOpenOwnerDashboard={onOpenOwnerDashboard}
        onOpenStore={onOpenStore}
        onOpenNicknameModal={() => setNicknameModalOpen(true)}
        onOpenSupport={onOpenSupport}
        onOpenPrivacyPolicy={onOpenPrivacyPolicy}
        onOpenPromoVideo={onOpenPromoVideo}
        onCheckForUpdates={onCheckForUpdates}
        onNotify={onNotify}
      />

      {currentUser && (
        <FollowConnectionsModal
          open={Boolean(connectionsModalTab)}
          userId={currentUser.id}
          username={currentUser.username}
          displayName={currentUser.displayName}
          initialTab={connectionsModalTab || 'followers'}
          currentUser={currentUser}
          onClose={() => setConnectionsModalTab(null)}
          onOpenProfile={(uid) => {
            setConnectionsModalTab(null);
            onOpenUserProfile?.(uid);
          }}
          onFollowChanged={(_targetId, isNowFollowing) => {
            onUserUpdated({
              ...currentUser,
              followingCount: Math.max(
                0,
                currentUser.followingCount + (isNowFollowing ? 1 : -1)
              ),
            });
            onRefreshPosts?.();
          }}
          onRequireAuth={() => onOpenAuth('otp')}
          onNotify={onNotify}
        />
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
