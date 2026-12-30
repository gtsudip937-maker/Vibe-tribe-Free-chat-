import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bookmark,
  Archive,
  Star,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  Film,
  Heart,
  LayoutGrid,
  Link2,
  Lock,
  Megaphone,
  Menu,
  MessageCircle,
  Music2,
  Play,
  Plus,
  RotateCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react';
import { vibeSongPlayer } from '../utils/audioPlayer';
import type { TranslationKeys } from '../lib/i18n';
import type { FeedPost, StoryItem, UserProfile } from '../types/vibe';
import { apiFetch, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';
import { Avatar } from './Avatar';
import { sanitizeBioLinks } from '../lib/bioLinks';
import { formatSocialBindingLabel, sanitizeSocialBindings } from '../lib/socialBindings';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { NICKNAME_DESIGNS } from '../lib/nicknames';
import { NicknameCreatorModal } from './NicknameCreatorModal';
import { InstagramHighlightsRow } from './InstagramHighlightsRow';
import {
  CloseFriendsModal,
  InstagramArchivedPanel,
  InstagramSavedPanel,
} from './InstagramSavedArchiveTabs';
import { VibeHubModal } from './VibeHubModal';
import { SuggestedFollowersStrip } from './SuggestedFollowersStrip';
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
import {
  canCreatePromotionReel,
  getPromoReelEligibility,
  sanitizePromoLabel,
  validatePromotionLink,
} from '../lib/promoReels';
import { PromotionReelControls } from './PromotionReelControls';
import { PromotionProductCta, PromotionReelBadge } from './PromotionProductCta';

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
  notifPermission?: string;
  onEnableAlerts?: () => void;
  onTestAlerts?: () => void;
  onNotify: (msg: string) => void;
}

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
  notifPermission,
  onEnableAlerts,
  onTestAlerts,
  onNotify,
}: ProfileAndSettingsProps) {
  const [activeGridTab, setActiveGridTab] = useState<ProfileGridTab>('posts');
  const [extraProfileView, setExtraProfileView] = useState<'none' | 'saved' | 'archived'>('none');
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [vibeHubOpen, setVibeHubOpen] = useState(false);
  const [activeMoodAura, setActiveMoodAura] = useState<{
    emoji: string;
    label: string;
    tagline: string;
    ringGradient: string;
  } | null>(null);

  useEffect(() => {
    if (!currentUser?.id) {
      setActiveMoodAura(null);
      return;
    }
    apiFetch<{ aura: { emoji: string; label: string; tagline: string; ringGradient: string } | null }>(
      `/api/vibe/aura/${currentUser.id}`
    )
      .then((r) => setActiveMoodAura(r.aura || null))
      .catch(() => {});
  }, [currentUser?.id]);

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
  const [promoEditorOpen, setPromoEditorOpen] = useState(false);
  const [promoDraftEnabled, setPromoDraftEnabled] = useState(false);
  const [promoDraftUrl, setPromoDraftUrl] = useState('');
  const [promoDraftLabel, setPromoDraftLabel] = useState('Shop Product');
  const [savingPromo, setSavingPromo] = useState(false);
  const [playingSongKey, setPlayingSongKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());

  useEffect(() => {
    return vibeSongPlayer.subscribe(setPlayingSongKey);
  }, []);

  useEffect(() => {
    if (!selectedPost && vibeSongPlayer.getPlayingKey()?.startsWith('profile-post-')) {
      vibeSongPlayer.stop();
    }
  }, [selectedPost?.id]);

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
  const [bindInstagram, setBindInstagram] = useState(currentUser?.socialBindings?.instagram || '');
  const [bindWhatsApp, setBindWhatsApp] = useState(currentUser?.socialBindings?.whatsapp || '');
  const [bindFacebook, setBindFacebook] = useState(currentUser?.socialBindings?.facebook || '');
  const [saving, setSaving] = useState(false);

  // DP Studio
  const [dpModalOpen, setDpModalOpen] = useState(false);
  const [dpPreviewSrc, setDpPreviewSrc] = useState<string>('');
  const [dpZoom, setDpZoom] = useState(1);
  const [dpRotate, setDpRotate] = useState(0);
  const [dpSaving, setDpSaving] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    setDisplayName(currentUser.displayName);
    setBio(currentUser.bio);
    setBioLink1Label(currentUser.bioLinks?.[0]?.label || '');
    setBioLink1Url(currentUser.bioLinks?.[0]?.url || '');
    setBioLink2Label(currentUser.bioLinks?.[1]?.label || '');
    setBioLink2Url(currentUser.bioLinks?.[1]?.url || '');
    setBindInstagram(currentUser.socialBindings?.instagram || '');
    setBindWhatsApp(currentUser.socialBindings?.whatsapp || '');
    setBindFacebook(currentUser.socialBindings?.facebook || '');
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
      if (e.key === 'Escape') {
        closeTopModal();
        return;
      }
      if (selectedPost && visiblePosts.length > 1) {
        const idx = visiblePosts.findIndex((p) => p.id === selectedPost.id);
        if (idx >= 0) {
          if (e.key === 'ArrowRight') {
            setSelectedPost(visiblePosts[(idx + 1) % visiblePosts.length]);
            setConfirmDeletePostId(null);
          } else if (e.key === 'ArrowLeft') {
            setSelectedPost(visiblePosts[(idx - 1 + visiblePosts.length) % visiblePosts.length]);
            setConfirmDeletePostId(null);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const unregisterBack = registerChildBackHandler(closeTopModal);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregisterBack();
    };
  }, [dpModalOpen, editProfileOpen, insightsModalOpen, selectedPost, nicknameModalOpen, userPosts, activeGridTab]);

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
  const selectedPostIndex = useMemo(
    () => (selectedPost ? visiblePosts.findIndex((p) => p.id === selectedPost.id) : -1),
    [selectedPost, visiblePosts]
  );

  const promoEligibility = useMemo(
    () => getPromoReelEligibility(currentUser),
    [currentUser]
  );

  useEffect(() => {
    setPromoEditorOpen(false);
    if (selectedPost) {
      setPromoDraftEnabled(Boolean(selectedPost.isPromotion && selectedPost.promoUrl));
      setPromoDraftUrl(selectedPost.promoUrl || '');
      setPromoDraftLabel(selectedPost.promoLabel || 'Shop Product');
    }
  }, [selectedPost?.id]);

  function openDirectStoryGallery() {
    onOpenCreateStory?.();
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
      origin: typeof window !== 'undefined' ? window.location.origin : 'https://vibetribeofficial.in',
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
      const checkedBindings = sanitizeSocialBindings({
        instagram: bindInstagram,
        whatsapp: bindWhatsApp,
        facebook: bindFacebook,
      });
      if (!checkedBindings.valid) {
        onNotify(checkedBindings.error || 'Please check your bound social accounts.');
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
          socialBindings: checkedBindings.bindings,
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

  async function handleSavePostPromotion(post: FeedPost) {
    if (!currentUser) return;
    const isReelItem = Boolean(post.isReel || post.mediaType === 'video');
    if (!isReelItem) {
      onNotify('Product links are supported on Reels only.');
      return;
    }

    if (promoDraftEnabled) {
      if (!canCreatePromotionReel(currentUser)) {
        onNotify('Promotion Reels unlock at 1,000 followers (always active for Admin).');
        return;
      }
      const linkCheck = validatePromotionLink(promoDraftUrl);
      if (!linkCheck.valid) {
        onNotify(linkCheck.error || 'Enter a valid product link.');
        return;
      }
    }

    setSavingPromo(true);
    try {
      const updated = await apiFetch<{
        id: string;
        isPromotion: boolean;
        promoUrl: string;
        promoLabel: string;
      }>(`/api/social/posts/${post.id}/promotion`, {
        method: 'PATCH',
        body: JSON.stringify({
          isPromotion: promoDraftEnabled,
          promoUrl: promoDraftEnabled ? promoDraftUrl.trim() : '',
          promoLabel: promoDraftEnabled ? sanitizePromoLabel(promoDraftLabel) : '',
        }),
      });
      setSelectedPost((prev) =>
        prev && prev.id === post.id
          ? {
              ...prev,
              isPromotion: updated.isPromotion,
              promoUrl: updated.promoUrl,
              promoLabel: updated.promoLabel,
            }
          : prev
      );
      setPromoEditorOpen(false);
      onNotify(
        updated.isPromotion
          ? 'Promotion product link saved to Reel!'
          : 'Promotion product link removed from Reel.'
      );
      onRefreshPosts?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update Promotion Reel');
    } finally {
      setSavingPromo(false);
    }
  }

  const cardBgClass =
    PROFILE_BG_CLASSES[currentUser?.profileBackground || 'none'] || PROFILE_BG_CLASSES.none;
  const nameFontClass =
    currentUser?.nameFont === 'playfair' ? 'font-serif italic' : 'font-display';

  return (
    <div className="w-full min-h-[calc(100dvh-5rem)]">
      {/* Guest State with Top-Right Three-Line Menu */}
      {!currentUser ? (
        <div className="w-full min-h-[calc(100dvh-5rem)] bg-[#0B0A1A] flex flex-col">
          <header
            style={{ paddingTop: 'var(--vt-safe-top)' }}
            className="px-4 sm:px-6 min-h-[56px] border-b border-white/10 flex items-center justify-between bg-[#0E0C20]/95 backdrop-blur-md"
          >
            <h2 className="font-display text-lg font-bold text-white">VIBE TRIBE Profile</h2>
            <button
              type="button"
              data-testid="profile-settings-hamburger"
              onClick={() => openSettingsMenu('menu')}
              aria-label="Open VIBE TRIBE settings"
              className="min-h-[42px] min-w-[42px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center"
            >
              <Menu className="w-6 h-6" />
            </button>
          </header>
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
            <p className="text-sm text-slate-300 max-w-md">
              Sign in or create an account to view your profile dashboard, 30-day reach, stories, posts, and reels.
            </p>
            <button
              type="button"
              onClick={() => onOpenAuth('otp')}
              className="min-h-[46px] px-7 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white"
            >
              {t.signIn}
            </button>
          </div>
        </div>
      ) : (
        <div className={`w-full min-h-[calc(100dvh-5rem)] ${cardBgClass}`}>
          {/* Full-Screen Native Top Bar: @username on left, + & ☰ three-line menu on right */}
          <header
            style={{ paddingTop: 'var(--vt-safe-top)' }}
            className="sticky top-0 z-20 px-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-3 border-b border-white/10 bg-[#0B0A1A]/95 backdrop-blur-md"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-lg sm:text-xl font-bold text-white truncate tracking-tight">
                @{currentUser.username}
              </span>
              {currentUser.isPremium && <VerifiedBlueBadge size="sm" />}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {onOpenCreateStory && (
                <button
                  type="button"
                  onClick={openDirectStoryGallery}
                  aria-label="Add story or highlight"
                  className="min-h-[42px] min-w-[42px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center transition-colors"
                >
                  <Plus className="w-6 h-6" />
                </button>
              )}
              <button
                type="button"
                data-testid="profile-settings-hamburger"
                onClick={() => openSettingsMenu('menu')}
                aria-label="Open VIBE TRIBE settings"
                className="min-h-[42px] min-w-[42px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center transition-colors"
              >
                <Menu className="w-6 h-6" />
              </button>
            </div>
          </header>

          {/* Clean Full-Width Profile Header (No Cover Clutter) */}
          <div className="px-4 sm:px-6 pt-5 pb-4 space-y-4">
            <div className="flex items-center gap-5 sm:gap-8">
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
                    className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-white text-[#0B0A1A] border-2 border-[#0B0A1A] flex items-center justify-center shadow-md hover:scale-105 transition-transform"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>

              {/* Right Side: Display Name + 3 Clean Stats (posts, followers, following) */}
              <div className="flex-1 min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2
                    className={`text-lg sm:text-xl font-bold text-white truncate ${nameFontClass}`}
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

                <div className="grid grid-cols-3 gap-3 text-left">
                  <div>
                    <p
                      data-testid="profile-stat-posts"
                      className="text-lg sm:text-xl font-bold text-white tabular-nums leading-tight"
                    >
                      {formatCompactStat(userPosts.length)}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-300">posts</p>
                  </div>
                  <button
                    type="button"
                    data-testid="profile-stat-followers-btn"
                    onClick={() => setConnectionsModalTab('followers')}
                    className="text-left rounded-lg px-1 py-0.5 -mx-1 hover:bg-white/10 transition-colors"
                  >
                    <p
                      data-testid="profile-stat-followers"
                      className="text-lg sm:text-xl font-bold text-white tabular-nums leading-tight"
                    >
                      {formatCompactStat(currentUser.followersCount)}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-300">followers</p>
                  </button>
                  <button
                    type="button"
                    data-testid="profile-stat-following-btn"
                    onClick={() => setConnectionsModalTab('following')}
                    className="text-left rounded-lg px-1 py-0.5 -mx-1 hover:bg-white/10 transition-colors"
                  >
                    <p
                      data-testid="profile-stat-following"
                      className="text-lg sm:text-xl font-bold text-white tabular-nums leading-tight"
                    >
                      {formatCompactStat(currentUser.followingCount)}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-300">following</p>
                  </button>
                </div>
              </div>
            </div>

            {/* Bio, Bio Links & Bound Social Accounts */}
            {(currentUser.bio ||
              (currentUser.bioLinks && currentUser.bioLinks.length > 0) ||
              currentUser.socialBindings?.instagram ||
              currentUser.socialBindings?.whatsappBound ||
              currentUser.socialBindings?.facebook) && (
              <div className="space-y-2">
                {currentUser.bio && (
                  <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">
                    {currentUser.bio}
                  </p>
                )}
                {(currentUser.socialBindings?.instagram ||
                  currentUser.socialBindings?.whatsappBound ||
                  currentUser.socialBindings?.facebook) && (
                  <div
                    data-testid="profile-social-bindings"
                    className="flex flex-wrap items-center gap-2 pt-0.5"
                  >
                    {currentUser.socialBindings?.instagram && (
                      <a
                        href={currentUser.socialBindings.instagram}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-pink-500/15 hover:bg-pink-500/25 border border-pink-400/35 text-[11px] font-semibold text-pink-200 transition-colors"
                      >
                        <span>Instagram</span>
                        <span className="text-pink-100/90 font-normal">
                          {formatSocialBindingLabel('instagram', currentUser.socialBindings.instagram)}
                        </span>
                      </a>
                    )}
                    {currentUser.socialBindings?.whatsappBound && (
                      <span
                        title="Encrypted — number visible only in Admin Panel"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-[11px] font-semibold text-emerald-200"
                      >
                        <span>WhatsApp</span>
                        <span className="text-emerald-100/80 font-normal">Bound · Private</span>
                      </span>
                    )}
                    {currentUser.socialBindings?.facebook && (
                      <a
                        href={currentUser.socialBindings.facebook}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[11px] font-semibold text-sky-200 transition-colors"
                      >
                        <span>Facebook</span>
                        <span className="text-sky-100/90 font-normal">
                          {formatSocialBindingLabel('facebook', currentUser.socialBindings.facebook)}
                        </span>
                      </a>
                    )}
                  </div>
                )}
                {currentUser.bioLinks && currentUser.bioLinks.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 pt-0.5">
                    {currentUser.bioLinks.map((lnk, idx) => (
                      <a
                        key={`${lnk.url}-${idx}`}
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-sky-300 hover:text-sky-200 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>{lnk.label}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Your Dashboard — 30-Day Reach & Views Highlight Card */}
            <button
              type="button"
              data-testid="profile-reach-dashboard"
              onClick={() => setInsightsModalOpen(true)}
              className="w-full text-left rounded-2xl bg-[#16132C] hover:bg-[#1C1838] border border-white/10 px-4 py-3.5 flex items-center justify-between gap-3 transition-colors"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-white">Your dashboard</p>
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

            {/* Side-by-Side Action Buttons: Edit Profile, Share, Close Friends & Vibe Hub */}
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                data-testid="profile-edit-btn"
                onClick={() => setEditProfileOpen(true)}
                className="min-h-[40px] px-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white whitespace-nowrap transition-colors"
              >
                Edit
              </button>
              <button
                type="button"
                data-testid="profile-share-btn"
                onClick={handleShareProfile}
                className="min-h-[40px] px-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white whitespace-nowrap flex items-center justify-center gap-1 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                Share
              </button>
              <button
                type="button"
                data-testid="profile-close-friends-btn"
                onClick={() => setCloseFriendsOpen(true)}
                className="min-h-[40px] px-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-xs font-semibold text-emerald-200 whitespace-nowrap flex items-center justify-center gap-1 transition-colors"
              >
                <Star className="w-3.5 h-3.5 shrink-0 fill-emerald-400 text-emerald-400" />
                Close
              </button>
              <button
                type="button"
                data-testid="profile-vibehub-btn"
                onClick={() => setVibeHubOpen(true)}
                className="min-h-[40px] px-2 rounded-xl bg-gradient-to-r from-[#8B5CF6]/30 to-[#EC4899]/30 hover:from-[#8B5CF6]/45 hover:to-[#EC4899]/45 border border-pink-400/35 text-xs font-semibold text-pink-100 whitespace-nowrap flex items-center justify-center gap-1 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-pink-300" />
                {activeMoodAura ? activeMoodAura.emoji : 'Vibe'}
              </button>
            </div>
            {activeMoodAura && (
              <button
                type="button"
                onClick={() => setVibeHubOpen(true)}
                className="w-full px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 flex items-center justify-between gap-2 text-left transition-colors"
              >
                <span className="text-xs text-white truncate">
                  {activeMoodAura.emoji} <strong>{activeMoodAura.label}</strong> ·{' '}
                  <span className="text-slate-300">{activeMoodAura.tagline}</span>
                </span>
                <span className="text-[10px] font-medium text-pink-300 shrink-0">Change</span>
              </button>
            )}
            <VibeHubModal
              open={vibeHubOpen}
              onClose={() => setVibeHubOpen(false)}
              onNotify={onNotify}
              onAuraChanged={(aura) => setActiveMoodAura(aura)}
            />

            {/* Permanent Story Highlights Row */}
            <InstagramHighlightsRow userId={currentUser.id} isOwner onNotify={onNotify} />

            {/* Suggested Followers Strip (Discover People on Profile) */}
            <SuggestedFollowersStrip
              compact
              title="Discover people"
              currentUserId={currentUser.id}
              onOpenUserProfile={onOpenUserProfile}
              onNotify={onNotify}
            />

            {/* Highlights / Stories Circular Row */}
            <div className="flex items-start gap-4 overflow-x-auto pb-1 pt-1">
              {onOpenCreateStory && (
                <button
                  type="button"
                  onClick={openDirectStoryGallery}
                  className="flex flex-col items-center gap-1.5 shrink-0 group"
                >
                  <span className="w-[68px] h-[68px] rounded-full border border-white/25 bg-[#15112B] group-hover:border-violet-400 flex items-center justify-center text-white transition-colors">
                    <Plus className="w-6 h-6" />
                  </span>
                  <span className="text-xs text-slate-300 font-medium">New</span>
                </button>
              )}

              {userStories.map((st, idx) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onOpenStory?.(st.id)}
                  className="flex flex-col items-center gap-1.5 shrink-0 max-w-[74px] group"
                >
                  <span className="w-[68px] h-[68px] rounded-full p-[2px] bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600">
                    <span className="block w-full h-full rounded-full overflow-hidden bg-[#0B0A1A] p-[2px]">
                      {st.mediaType === 'video' ? (
                        <video
                          src={`${st.mediaUrl}#t=0.1`}
                          muted
                          playsInline
                          preload="metadata"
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
                  <span className="text-xs text-slate-300 truncate w-full text-center">
                    {st.caption?.trim() || `Story ${idx + 1}`}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Full-Bleed 3-Tab Content Bar: Posts | Reels | Photos */}
          <div className="mt-1">
            <div
              role="tablist"
              aria-label="Profile content sections"
              className="grid grid-cols-5 border-t border-b border-white/10"
            >
              <button
                type="button"
                role="tab"
                aria-selected={extraProfileView === 'none' && activeGridTab === 'posts'}
                data-testid="profile-tab-posts"
                onClick={() => {
                  setExtraProfileView('none');
                  setActiveGridTab('posts');
                }}
                className={`min-h-[46px] flex items-center justify-center gap-1 text-[11px] sm:text-xs font-semibold border-b-2 transition-colors ${
                  extraProfileView === 'none' && activeGridTab === 'posts'
                    ? 'border-white text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Posts</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={extraProfileView === 'none' && activeGridTab === 'reels'}
                data-testid="profile-tab-reels"
                onClick={() => {
                  setExtraProfileView('none');
                  setActiveGridTab('reels');
                }}
                className={`min-h-[46px] flex items-center justify-center gap-1 text-[11px] sm:text-xs font-semibold border-b-2 transition-colors ${
                  extraProfileView === 'none' && activeGridTab === 'reels'
                    ? 'border-white text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Film className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Reels</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={extraProfileView === 'none' && activeGridTab === 'photos'}
                data-testid="profile-tab-photos"
                onClick={() => {
                  setExtraProfileView('none');
                  setActiveGridTab('photos');
                }}
                className={`min-h-[46px] flex items-center justify-center gap-1 text-[11px] sm:text-xs font-semibold border-b-2 transition-colors ${
                  extraProfileView === 'none' && activeGridTab === 'photos'
                    ? 'border-white text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Photos</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={extraProfileView === 'saved'}
                data-testid="profile-tab-saved"
                onClick={() => setExtraProfileView('saved')}
                className={`min-h-[46px] flex items-center justify-center gap-1 text-[11px] sm:text-xs font-semibold border-b-2 transition-colors ${
                  extraProfileView === 'saved'
                    ? 'border-pink-400 text-pink-200'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Bookmark className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Saved</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={extraProfileView === 'archived'}
                data-testid="profile-tab-archived"
                onClick={() => setExtraProfileView('archived')}
                className={`min-h-[46px] flex items-center justify-center gap-1 text-[11px] sm:text-xs font-semibold border-b-2 transition-colors ${
                  extraProfileView === 'archived'
                    ? 'border-violet-400 text-violet-200'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Archive className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Archive</span>
              </button>
            </div>

            {extraProfileView === 'saved' && (
              <div className="p-3">
                <InstagramSavedPanel onNotify={onNotify} />
              </div>
            )}
            {extraProfileView === 'archived' && (
              <div className="p-3">
                <InstagramArchivedPanel onNotify={onNotify} />
              </div>
            )}

            <CloseFriendsModal
              open={closeFriendsOpen}
              onClose={() => setCloseFriendsOpen(false)}
              onNotify={onNotify}
            />

            {/* Edge-to-Edge 3-Column Content Grid */}
            {extraProfileView !== 'none' ? null : visiblePosts.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-2">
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
              <div className="grid grid-cols-3 gap-0.5 bg-[#070612]">
                {visiblePosts.map((p) => {
                  const isReelOrVideo = Boolean(p.isReel || p.mediaType === 'video');
                  const isActualVideo = p.mediaType === 'video';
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
                        isActualVideo ? (
                          <video
                            src={`${p.mediaUrl}#t=0.1`}
                            muted
                            playsInline
                            preload="metadata"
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

                      {isReelOrVideo && (
                        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center">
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

      {/* Edit Profile Modal (Name, Bio, Links, DP, Nickname Styles — No Cover Photo Option) */}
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
              {/* DP Quick Editor */}
              <div className="rounded-2xl bg-[#0B0918] border border-white/10 p-4 flex items-center gap-4">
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

              <div
                data-testid="bind-social-accounts-card"
                className="p-3.5 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Share2 className="w-3.5 h-3.5 text-violet-300" />
                    Bind Social Accounts (Instagram, WhatsApp, Facebook)
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Links your verified profile handles and contact number on your Vibe Tribe profile (handle linking — does not replace login).
                </p>
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:items-center">
                    <label htmlFor="bind-instagram" className="text-[11px] font-semibold text-pink-200">
                      Instagram
                    </label>
                    <input
                      id="bind-instagram"
                      type="text"
                      value={bindInstagram}
                      onChange={(e) => setBindInstagram(e.target.value)}
                      placeholder="@username or instagram.com/..."
                      className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:items-center">
                    <label htmlFor="bind-whatsapp" className="text-[11px] font-semibold text-emerald-200">
                      WhatsApp (Private)
                    </label>
                    <input
                      id="bind-whatsapp"
                      type="text"
                      value={bindWhatsApp}
                      onChange={(e) => setBindWhatsApp(e.target.value)}
                      placeholder={
                        currentUser.socialBindings?.whatsappBound
                          ? 'Bound (Encrypted · Admin Only) — enter to update'
                          : 'Number (Encrypted · Admin Panel Only)'
                      }
                      className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:items-center">
                    <label htmlFor="bind-facebook" className="text-[11px] font-semibold text-sky-200">
                      Facebook
                    </label>
                    <input
                      id="bind-facebook"
                      type="text"
                      value={bindFacebook}
                      onChange={(e) => setBindFacebook(e.target.value)}
                      placeholder="username or facebook.com/..."
                      className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#131026] border border-white/10 text-xs text-white"
                    />
                  </div>
                </div>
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

            <div
              data-testid="dashboard-promo-eligibility"
              className="rounded-2xl bg-[#0B0918] border border-white/10 p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Megaphone className="w-3.5 h-3.5 text-amber-300" />
                  Promotion Reels (Product Link)
                </span>
                {promoEligibility.isAdmin ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-200">
                    <ShieldCheck className="w-3 h-3" />
                    Admin Always Active
                  </span>
                ) : promoEligibility.eligible ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-200">
                    Unlocked (1,000+ Followers)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-[10px] font-semibold text-amber-200 tabular-nums">
                    <Lock className="w-3 h-3" />
                    {promoEligibility.followersCount.toLocaleString()} / {promoEligibility.requiredFollowers.toLocaleString()}
                  </span>
                )}
              </div>
              {!promoEligibility.eligible && (
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-pink-500"
                    style={{ width: `${Math.max(4, promoEligibility.progressPct)}%` }}
                  />
                </div>
              )}
              <p className="text-[11px] text-slate-400 leading-snug">
                {promoEligibility.eligible
                  ? 'You can attach any product or store link directly on Reels from Reels Studio or any Reel viewer.'
                  : `${promoEligibility.remainingFollowers.toLocaleString()} more followers needed to unlock product links on Reels (Admin stays always active).`}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Selected Post / Reel / Photo Viewer */}
      {selectedPost && currentUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-screen post viewer"
          data-testid="profile-post-fullscreen"
          className="fixed inset-0 z-[70] w-screen h-[100dvh] bg-black text-white flex flex-col overflow-hidden"
        >
          {/* Top Sticky Full-Screen Header */}
          <div
            style={{ paddingTop: 'max(0.65rem, var(--vt-safe-top))' }}
            className="px-3 sm:px-6 pb-2.5 border-b border-white/10 bg-[#0A0817]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedPost(null);
                  setConfirmDeletePostId(null);
                }}
                aria-label="Back to profile"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <Avatar
                src={currentUser.avatarUrl}
                name={currentUser.displayName}
                size="sm"
                frame={currentUser.profileFrame}
              />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5 truncate">
                  <span className="truncate">@{currentUser.username}</span>
                  {selectedPost.isPromotion && selectedPost.promoUrl && <PromotionReelBadge />}
                </p>
                <p className="text-[11px] text-slate-400 truncate tabular-nums">
                  {selectedPost.isReel || selectedPost.mediaType === 'video' ? 'Reel' : 'Post'}
                  {selectedPostIndex >= 0 && visiblePosts.length > 1
                    ? ` · ${selectedPostIndex + 1} / ${visiblePosts.length}`
                    : ''}
                  {selectedPost.filterName ? ` · ${selectedPost.filterName}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {visiblePosts.length > 1 && selectedPostIndex >= 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const prev =
                        visiblePosts[(selectedPostIndex - 1 + visiblePosts.length) % visiblePosts.length];
                      setSelectedPost(prev);
                      setConfirmDeletePostId(null);
                    }}
                    aria-label="Previous post"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = visiblePosts[(selectedPostIndex + 1) % visiblePosts.length];
                      setSelectedPost(next);
                      setConfirmDeletePostId(null);
                    }}
                    aria-label="Next post"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}

              {confirmDeletePostId === selectedPost.id ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={deletingPostId === selectedPost.id}
                    onClick={() => handleDeleteOwnPost(selectedPost.id)}
                    className="min-h-[38px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                  >
                    {deletingPostId === selectedPost.id ? 'Deleting...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePostId(null)}
                    className="min-h-[38px] px-2.5 rounded-xl bg-white/10 text-xs text-slate-200"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeletePostId(selectedPost.id)}
                  aria-label="Delete post"
                  className="min-h-[40px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-200 flex items-center gap-1"
                >
                  <Trash2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectedPost(null);
                  setConfirmDeletePostId(null);
                }}
                aria-label="Close post details"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Center Full-Screen Media Canvas */}
          <div className="flex-1 min-h-0 bg-black flex items-center justify-center relative overflow-hidden">
            {selectedPost.mediaUrl ? (
              selectedPost.mediaType === 'video' ? (
                <video
                  key={selectedPost.id}
                  src={selectedPost.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  loop
                  className="w-full h-full object-contain"
                />
              ) : (
                <img
                  src={selectedPost.mediaUrl}
                  alt={selectedPost.caption || 'Post'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              )
            ) : (
              <div className="w-full h-full flex items-center justify-center p-6 sm:p-10 bg-gradient-to-br from-[#1C1438] via-[#0B0918] to-black">
                <p className="max-w-xl text-center text-base sm:text-xl font-medium text-white leading-relaxed whitespace-pre-wrap">
                  {selectedPost.caption}
                </p>
              </div>
            )}

            {selectedPost.songTitle && (
              <div className="absolute bottom-3 left-3 right-3 sm:left-5 sm:right-auto max-w-sm">
                <button
                  type="button"
                  onClick={() =>
                    vibeSongPlayer.toggle(`profile-post-${selectedPost.id}`, {
                      songTitle: selectedPost.songTitle,
                      songArtist: selectedPost.songArtist,
                      songUrl: selectedPost.songUrl,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 hover:bg-black/90 backdrop-blur-md border border-white/20 text-[11px] font-medium text-pink-200 max-w-full cursor-pointer"
                >
                  {playingSongKey === `profile-post-${selectedPost.id}` ? (
                    <Square className="w-3 h-3 text-pink-400 shrink-0" />
                  ) : (
                    <Play className="w-3 h-3 text-pink-400 shrink-0" />
                  )}
                  <Music2 className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                  <span className="truncate">
                    {selectedPost.songTitle}
                    {selectedPost.songArtist ? ` · ${selectedPost.songArtist}` : ''}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Bottom Full-Screen Details & Engagement Bar */}
          <div
            style={{ paddingBottom: 'max(0.85rem, var(--vt-safe-bottom))' }}
            className="px-4 sm:px-6 pt-3 border-t border-white/10 bg-[#0A0817]/95 space-y-2 shrink-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-5 text-xs sm:text-sm text-slate-200 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-emerald-300" />
                  {formatCompactStat(computePostViewEstimate(selectedPost))} views
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Heart className="w-4 h-4 text-pink-400" />
                  {selectedPost.likesCount} likes
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-violet-300" />
                  {selectedPost.commentsCount} comments
                </span>
              </div>

              {(selectedPost.isReel || selectedPost.mediaType === 'video') &&
                (currentUser.id === selectedPost.userId || currentUser.role === 'owner') && (
                  <button
                    type="button"
                    data-testid="profile-reel-promo-edit-btn"
                    onClick={() => setPromoEditorOpen((v) => !v)}
                    className="min-h-[34px] px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-[11px] font-semibold text-amber-200 inline-flex items-center gap-1.5"
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    {promoEditorOpen
                      ? 'Close Promo'
                      : selectedPost.isPromotion && selectedPost.promoUrl
                        ? 'Edit Promo Link'
                        : 'Add Product Link'}
                  </button>
                )}
            </div>

            {selectedPost.isPromotion && selectedPost.promoUrl && (
              <PromotionProductCta
                promoUrl={selectedPost.promoUrl}
                promoLabel={selectedPost.promoLabel}
                variant="compact"
              />
            )}

            {promoEditorOpen && (selectedPost.isReel || selectedPost.mediaType === 'video') && (
              <div className="pt-1 space-y-2 max-h-[38dvh] overflow-y-auto">
                <PromotionReelControls
                  currentUser={currentUser}
                  isPromotion={promoDraftEnabled}
                  promoUrl={promoDraftUrl}
                  promoLabel={promoDraftLabel}
                  onTogglePromotion={setPromoDraftEnabled}
                  onChangePromoUrl={setPromoDraftUrl}
                  onChangePromoLabel={setPromoDraftLabel}
                  idPrefix="profile-post-promo"
                />
                {promoEligibility.eligible && (
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPromoEditorOpen(false)}
                      className="min-h-[36px] px-3 rounded-xl bg-white/10 text-xs text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingPromo}
                      onClick={() => void handleSavePostPromotion(selectedPost)}
                      className="min-h-[36px] px-4 rounded-xl bg-gradient-to-r from-amber-500 to-pink-500 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {savingPromo ? 'Saving...' : 'Save Promo Link'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {selectedPost.caption && selectedPost.mediaUrl && (
              <p className="text-xs sm:text-sm text-slate-200 max-h-24 overflow-y-auto leading-relaxed">
                <span className="font-semibold text-white mr-1.5">@{currentUser.username}</span>
                {selectedPost.caption}
              </p>
            )}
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
        notifPermission={notifPermission}
        onEnableAlerts={onEnableAlerts}
        onTestAlerts={onTestAlerts}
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
