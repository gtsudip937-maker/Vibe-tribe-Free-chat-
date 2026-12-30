import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Home,
  Film,
  Plus,
  Camera,
  MessageCircle,
  User,
  Heart,
  Crown,
  Shield,
  Lock,
  X,
  Search,
  UserPlus,
  Headphones,
  Share2,
  Compass,
  Download,
} from 'lucide-react';
import { getTranslations, isRtlLanguage } from './lib/i18n';
import type {
  AppNotification,
  CommunityItem,
  FeedPost,
  StoryItem,
  UserProfile,
} from './types/vibe';
import { apiFetch, setAuthToken } from './utils/api';
import { shouldClearAuthSessionOnError } from './lib/session';
import { canMessageBetweenUsers } from './lib/chatHelpers';
import { computeMobileSafeAreaFallbacks } from './lib/safeArea';
import {
  buildAppSharePayload,
  isRunningInsideVibeTribeApk,
} from './lib/apkDistribution';
import {
  getClientBuildId,
  LATEST_ANDROID_APK_VERSION_NAME,
  persistAppliedBuildId,
  persistDismissedBuildId,
  readAppliedBuildId,
  readDismissedBuildId,
  shouldPromptAppUpdate,
  type AppVersionManifest,
} from './lib/appVersion';
import {
  isSocialActivityNotification,
  summarizeUnreadActivityCounts,
} from './lib/notifications';
import {
  resolveBackNavigationAction,
  runRegisteredChildBackHandlers,
  shouldAllowRootBackExit,
} from './lib/backNavigation';
import {
  clearPendingIceCandidates,
  enqueuePendingIceCandidate,
  type IncomingCallOffer,
} from './lib/callSignaling';
import {
  parseNotificationDeepLinkUrl,
  resolveNotificationChannel,
} from './lib/pushNotifications';
import {
  ensureNotificationServiceWorker,
  playCallRingtoneBurst,
  playMessageAlertSound,
  requestBrowserNotificationPermission,
  sendTestSystemNotification,
  syncWebPushSubscription,
  triggerBrowserNotification,
} from './utils/soundAlerts';
import { useGlobalCall } from './hooks/useGlobalCall';
import { GlobalCallOverlay } from './components/GlobalCallOverlay';
import { IntroSplash } from './components/IntroSplash';
import { AuthModal } from './components/AuthModal';
import { HomeFeed } from './components/HomeFeed';
import { ReelsFeed } from './components/ReelsFeed';
import { ExploreDirectory } from './components/ExploreDirectory';
import { SnapStudio } from './components/SnapStudio';
import { ChatAndCalls } from './components/ChatAndCalls';
import { PremiumStore } from './components/PremiumStore';
import { ProfileAndSettings } from './components/ProfileAndSettings';
import { OwnerDashboard } from './components/OwnerDashboard';
import { CreateStoryModal, StoriesModal } from './components/StoriesModal';
import { Avatar } from './components/Avatar';
import { AppLockOverlay, hasAppPinConfigured } from './components/AppLockOverlay';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SupportModal } from './components/SupportModal';
import { ShareSheetModal } from './components/ShareSheetModal';
import { VerifiedBlueBadge } from './components/VerifiedBlueBadge';
import { NotificationsPanel } from './components/NotificationsPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { UpdateAvailableModal } from './components/UpdateAvailableModal';
import { PromoVideoModal } from './components/PromoVideoModal';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';
import { CreateMediaGalleryModal } from './components/CreateMediaGalleryModal';
import type { CreateFormat, SelectedGalleryMedia } from './lib/createGallery';

type ActiveView = 'home' | 'reels' | 'explore' | 'camera' | 'chats' | 'profile' | 'store' | 'owner';

export default function App() {
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return false;
    try {
      if (sessionStorage.getItem('vibetribe_intro_played') === '1') return false;
    } catch {
      // Ignore storage errors
    }
    return true;
  });

  const [activeView, setActiveView] = useState<ActiveView>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      const view = p.get('view');
      if (p.get('groupInvite')) return 'chats';
      if (view === 'chats' || view === 'reels' || view === 'explore' || view === 'camera' || view === 'profile' || view === 'store' || view === 'home') {
        return view;
      }
    } catch {
      // Ignore URL parse error
    }
    return 'home';
  });
  const [language, setLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('vibetribe_lang') || 'en';
    } catch {
      return 'en';
    }
  });

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authRestoring, setAuthRestoring] = useState<boolean>(true);
  const [appLocked, setAppLocked] = useState<boolean>(() => hasAppPinConfigured());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'otp' | 'password'>('password');
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('register');

  // Feed & Stories state
  const [onlineCount, setOnlineCount] = useState(0);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [feedLoading, setFeedLoading] = useState<boolean>(true);
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [newFriends, setNewFriends] = useState<UserProfile[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [storyPreselectedFiles, setStoryPreselectedFiles] = useState<File[] | undefined>(undefined);
  const [storyPreselectedMedia, setStoryPreselectedMedia] = useState<{
    url: string;
    mediaType: 'image' | 'video';
  } | null>(null);
  const [storyPreselectedReel, setStoryPreselectedReel] = useState<FeedPost | null>(null);
  const [proGalleryOpen, setProGalleryOpen] = useState(false);
  const [proGalleryFormat, setProGalleryFormat] = useState<CreateFormat>('post');
  const [studioInitialMode, setStudioInitialMode] = useState<'camera' | 'editor'>('camera');
  const [studioInitialMedia, setStudioInitialMedia] = useState<SelectedGalleryMedia | null>(null);
  const [focusedReelId, setFocusedReelId] = useState<string | null>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.get('view') === 'reels' ? p.get('post') : null;
    } catch {
      return null;
    }
  });
  const [exploreTargetUserId, setExploreTargetUserId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('user');
    } catch {
      return null;
    }
  });
  const [focusedHomePostId, setFocusedHomePostId] = useState<string | null>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.get('view') === 'home' ? p.get('post') : null;
    } catch {
      return null;
    }
  });
  const [shareSheetPost, setShareSheetPost] = useState<FeedPost | null>(null);
  const [sharedPostId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('post');
    } catch {
      return null;
    }
  });

  // Notifications & Chat/Call Realtime state
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [ownerInitialSection, setOwnerInitialSection] = useState<'users' | 'reports' | undefined>(undefined);
  const [notifOpen, setNotifOpen] = useState(false);
  const [chatPeerId, setChatPeerId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('peer');
    } catch {
      return null;
    }
  });
  const [chatGroupId, setChatGroupId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('group');
    } catch {
      return null;
    }
  });
  const [chatGroupInviteCode, setChatGroupInviteCode] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('groupInvite');
    } catch {
      return null;
    }
  });
  const [chatInitialTab, setChatInitialTab] = useState<'direct' | 'groups'>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.get('group') || p.get('groupInvite') ? 'groups' : 'direct';
    } catch {
      return 'direct';
    }
  });
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [alertBanner, setAlertBanner] = useState<{
    title: string;
    body: string;
    peerId?: string;
    groupId?: string;
    chatTab?: 'direct' | 'groups';
  } | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [notifBannerDismissed, setNotifBannerDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('vibetribe_notif_prompt_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [openCreateGroupShortcut, setOpenCreateGroupShortcut] = useState(false);
  const [cameraFullscreen, setCameraFullscreen] = useState(false);
  const [reelsFullscreen, setReelsFullscreen] = useState(true);
  const [incomingCall, setIncomingCall] = useState<IncomingCallOffer | null>(null);
  const [callHistoryRefreshKey, setCallHistoryRefreshKey] = useState(0);

  const [toast, setToast] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [wsState, setWsState] = useState<WebSocket | null>(null);
  const activeViewRef = useRef<ActiveView>(activeView);
  activeViewRef.current = activeView;

  // Top Global User Search State
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<UserProfile[]>([]);
  const [userSearchOpen, setUserSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [userSearchLoading, setUserSearchLoading] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [privacyPolicyOpen, setPrivacyPolicyOpen] = useState(false);
  const [emailOtpConfigured, setEmailOtpConfigured] = useState<boolean | null>(null);
  const [apkDownloadReady, setApkDownloadReady] = useState<boolean>(false);
  const [apkBannerDismissed, setApkBannerDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('vibetribe_apk_banner_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [autoOpenInstallGuide] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('install') === '1';
    } catch {
      return false;
    }
  });
  const [isInsideApkOrApp, setIsInsideApkOrApp] = useState<boolean>(true);
  const [manualInstallGuideOpen, setManualInstallGuideOpen] = useState<boolean>(false);
  const [pendingUpdate, setPendingUpdate] = useState<{ buildId: string; builtAt: number } | null>(null);
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(() => readDismissedBuildId());
  const [wsReconnectTick, setWsReconnectTick] = useState(0);
  const [promoVideoOpen, setPromoVideoOpen] = useState(false);
  const [authResetCounter, setAuthResetCounter] = useState(0);
  const [activityBubbleOpen, setActivityBubbleOpen] = useState(false);
  const [chatBubbleOpen, setChatBubbleOpen] = useState(false);
  const lastActivityTotalRef = useRef<number>(0);
  const lastChatCountRef = useRef<number>(0);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifBaselineInitializedRef = useRef<boolean>(false);

  const t = getTranslations(language);
  const rtl = isRtlLanguage(language);
  const currentUserIdRef = useRef<string | null>(null);
  currentUserIdRef.current = currentUser?.id || null;
  const serverDetectedApkRef = useRef<boolean>(false);

  // Measure OS safe-area insets and apply Android edge-to-edge fallback so the status bar never overlaps header icons
  useEffect(() => {
    const updateSafeArea = () => {
      const probe = document.createElement('div');
      probe.style.position = 'fixed';
      probe.style.top = '0';
      probe.style.left = '-9999px';
      probe.style.visibility = 'hidden';
      probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
      probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
      document.body.appendChild(probe);
      const computed = window.getComputedStyle(probe);
      const measuredTop = parseFloat(computed.paddingTop) || 0;
      const measuredBottom = parseFloat(computed.paddingBottom) || 0;
      probe.remove();

      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

      let isAutostartApp = false;
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          sessionStorage.setItem('vibetribe_apk_launch', '1');
          isAutostartApp = true;
        } else if (sessionStorage.getItem('vibetribe_apk_launch') === '1') {
          isAutostartApp = true;
        }
      } catch {
        // Ignore storage access errors
      }

      setIsInsideApkOrApp(
        serverDetectedApkRef.current ||
          isRunningInsideVibeTribeApk({
            isStandalone,
            userAgent: navigator.userAgent || '',
            referrer: document.referrer || '',
            hasAndroidBridge: Boolean(
              (window as { VibeTribeAndroid?: unknown }).VibeTribeAndroid
            ),
            isAutostartApp,
          })
      );

      const safe = computeMobileSafeAreaFallbacks({
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        screenHeight: window.screen?.height || 0,
        measuredInsetTopPx: measuredTop,
        measuredInsetBottomPx: measuredBottom,
        isStandalone,
        userAgent: navigator.userAgent || '',
        referrer: document.referrer || '',
      });

      document.documentElement.style.setProperty(
        '--vt-safe-top',
        safe.topPx > 0 ? `${safe.topPx}px` : 'env(safe-area-inset-top, 0px)'
      );
      document.documentElement.style.setProperty(
        '--vt-safe-bottom',
        safe.bottomPx > 0 ? `${safe.bottomPx}px` : 'env(safe-area-inset-bottom, 0px)'
      );
    };

    updateSafeArea();
    window.addEventListener('resize', updateSafeArea);
    window.addEventListener('orientationchange', updateSafeArea);
    return () => {
      window.removeEventListener('resize', updateSafeArea);
      window.removeEventListener('orientationchange', updateSafeArea);
    };
  }, []);

  // Automatically restore persistent session via HttpOnly cookie on load/reload (never logs out on transient 5xx/offline)
  useEffect(() => {
    let cancelled = false;
    async function restoreSession(attempt = 0) {
      try {
        const res = await apiFetch<{ user: UserProfile }>('/api/auth/me');
        if (cancelled) return;
        setCurrentUser(res.user);
        if (res.user.language) {
          setLanguage(res.user.language);
        }
        setAuthRestoring(false);
      } catch (err) {
        if (cancelled) return;
        if (shouldClearAuthSessionOnError(err)) {
          setAuthToken(null);
          setToken(null);
          setCurrentUser(null);
          setAuthRestoring(false);
          return;
        }
        if (attempt < 2) {
          window.setTimeout(() => {
            if (!cancelled) void restoreSession(attempt + 1);
          }, (attempt + 1) * 1400);
          return;
        }
        setAuthRestoring(false);
      }
    }
    void restoreSession(0);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const q = userSearchQuery.trim();
    if (!q) {
      setUserSearchResults([]);
      setUserSearchLoading(false);
      return;
    }
    setUserSearchLoading(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ users: UserProfile[] }>(`/api/social/users?q=${encodeURIComponent(q)}`)
        .then((res) => setUserSearchResults(res.users.slice(0, 8)))
        .catch(() => setUserSearchResults([]))
        .finally(() => setUserSearchLoading(false));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [userSearchQuery]);

  async function handleQuickFollow(targetId: string) {
    if (!currentUser) {
      setAuthModalTab('password');
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/social/users/${targetId}/follow`, {
        method: 'POST',
      });
      setUserSearchResults((prev) =>
        prev.map((u) =>
          u.id === targetId
            ? { ...u, isFollowing: res.following, canMessage: res.following || Boolean(u.followsMe) }
            : u
        )
      );
      notify(res.following ? 'Followed user!' : 'Unfollowed user');
      refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update follow status');
    }
  }

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const openProGallery = useCallback((fmt: CreateFormat = 'post') => {
    setProGalleryFormat(fmt);
    setProGalleryOpen(true);
  }, []);

  const handleProGalleryContinue = useCallback((selection: SelectedGalleryMedia) => {
    setProGalleryOpen(false);
    if (selection.format === 'story') {
      setStoryPreselectedReel(null);
      if (selection.file) {
        setStoryPreselectedMedia(null);
        setStoryPreselectedFiles([selection.file]);
      } else {
        setStoryPreselectedFiles(undefined);
        setStoryPreselectedMedia({ url: selection.url, mediaType: selection.mediaType });
      }
      setCreateStoryOpen(true);
      return;
    }
    setStudioInitialMode('editor');
    setStudioInitialMedia(selection);
    setCameraFullscreen(false);
    setActiveView('camera');
  }, []);

  const handleProGalleryOpenCamera = useCallback(() => {
    setProGalleryOpen(false);
    setStudioInitialMedia(null);
    setStudioInitialMode('camera');
    setActiveView('camera');
  }, []);

  const handleClearIncomingCall = useCallback(() => {
    setIncomingCall(null);
  }, []);

  const handleRequireAuthForCall = useCallback(() => {
    setAuthModalTab('password');
    setAuthModalOpen(true);
  }, []);

  const handleUnlockForCall = useCallback(() => {
    setActiveView('store');
  }, []);

  const handleWsReconnectRequest = useCallback(() => {
    setWsReconnectTick((t) => t + 1);
  }, []);

  const handleCallEndedRefresh = useCallback(() => {
    setCallHistoryRefreshKey((k) => k + 1);
  }, []);

  const globalCall = useGlobalCall({
    currentUser,
    ws: wsState,
    incomingCall,
    onClearIncomingCall: handleClearIncomingCall,
    onRequireAuth: handleRequireAuthForCall,
    onUnlockClick: handleUnlockForCall,
    onNotify: notify,
    onRequestWsReconnect: handleWsReconnectRequest,
    onCallEnded: handleCallEndedRefresh,
  });

  useEffect(() => {
    if (globalCall.activeCall && !globalCall.callMinimized) {
      globalCall.setCallMinimized(true);
    }
  }, [activeView]);

  async function checkForLiveAppUpdate(manual = false) {
    try {
      const resp = await fetch(`/api/app-version?_ts=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!resp.ok) return;
      const manifest = (await resp.json()) as AppVersionManifest;

      if (manual) {
        persistAppliedBuildId(null);
        persistDismissedBuildId(null);
        setDismissedBuildId(null);
      }

      const clientBuildId = getClientBuildId();
      const appliedBuildId = manual ? null : readAppliedBuildId();
      const hasWebUpdate = shouldPromptAppUpdate({
        clientBuildId,
        serverBuildId: manifest.buildId,
        dismissedBuildId: manual ? null : dismissedBuildId,
        appliedBuildId,
      });

      if (hasWebUpdate) {
        setPendingUpdate({
          buildId: manifest.buildId,
          builtAt: manifest.builtAt || Date.now(),
        });
      } else {
        setPendingUpdate(null);
      }

      if (!hasWebUpdate && manual) {
        notify('VIBE TRIBE is already up to date — all latest features are active!');
      }
    } catch {
      if (manual) notify('Unable to check updates right now.');
    }
  }

  useEffect(() => {
    void checkForLiveAppUpdate(false);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkForLiveAppUpdate(false);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForLiveAppUpdate(false);
      }
    }, 300_000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(interval);
    };
  }, [dismissedBuildId]);

  async function handleShareApp() {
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
      // Fallback to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(
        apkDownloadReady ? `${payload.url} | APK: ${payload.apkShareUrl}` : payload.url
      );
      notify(
        apkDownloadReady
          ? 'Website + APK link copied! Share it anywhere.'
          : 'VIBE TRIBE link copied! Share it anywhere.'
      );
    } catch {
      notify(`Share link: ${payload.url}`);
    }
  }

  async function handleRepostToStory(post: FeedPost) {
    if (!post.mediaUrl) {
      throw new Error('Only photo or video posts can be added to your Story.');
    }
    await apiFetch('/api/stories', {
      method: 'POST',
      body: JSON.stringify({
        mediaUrl: post.mediaUrl,
        mediaType: post.mediaType === 'video' ? 'video' : 'image',
        sharedReelId: post.id,
        caption: post.caption
          ? `Shared @${post.author.username}: ${post.caption.slice(0, 110)}`
          : `Shared @${post.author.username}'s vibe`,
        privacy: 'everyone',
        allowSave: true,
        songTitle: post.songTitle || '',
        songArtist: post.songArtist || '',
        songUrl: post.songUrl || '',
      }),
    });
    notify('Added to your 24h Story!');
    refreshAll();
  }

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  const lastBackPressRef = useRef<number>(0);
  const latestBackActionRef = useRef<() => boolean>(() => false);
  latestBackActionRef.current = () => {
    if (appLocked) return false;

    const action = resolveBackNavigationAction({
      activeView: activeViewRef.current,
      hasPendingUpdate: Boolean(pendingUpdate),
      hasPromoVideoOpen: promoVideoOpen,
      hasSupportOpen: supportOpen,
      hasShareSheet: Boolean(shareSheetPost),
      hasCreateStory: createStoryOpen,
      hasActiveStory: Boolean(activeStoryId),
      hasAuthModal: authModalOpen,
      hasNotifOpen: notifOpen,
      hasUserSearch: userSearchOpen || mobileSearchOpen,
      hasChildOverlayOpen: false,
    });

    switch (action) {
      case 'close_update_modal':
        if (pendingUpdate) {
          persistDismissedBuildId(pendingUpdate.buildId);
          setDismissedBuildId(pendingUpdate.buildId);
        }
        setPendingUpdate(null);
        return true;
      case 'close_promo_video':
        setPromoVideoOpen(false);
        return true;
      case 'close_support':
        setSupportOpen(false);
        return true;
      case 'close_share_sheet':
        setShareSheetPost(null);
        return true;
      case 'close_create_story':
        setCreateStoryOpen(false);
        setStoryPreselectedFiles(undefined);
        setStoryPreselectedReel(null);
        return true;
      case 'close_active_story':
        setActiveStoryId(null);
        return true;
      case 'close_auth_modal':
        setAuthModalOpen(false);
        return true;
      case 'close_notif_panel':
        setNotifOpen(false);
        return true;
      case 'close_user_search':
        setUserSearchOpen(false);
        setMobileSearchOpen(false);
        return true;
      default:
        break;
    }

    if (runRegisteredChildBackHandlers()) {
      return true;
    }

    if (action === 'navigate_home') {
      setCameraFullscreen(false);
      setReelsFullscreen(false);
      if (activeViewRef.current === 'explore') {
        setExploreTargetUserId(null);
      }
      setActiveView('home');
      return true;
    }

    return false;
  };

  useEffect(() => {
    const win = window as unknown as {
      __vibeTribeHandleBack?: () => boolean;
      VibeTribeAndroid?: unknown;
    };
    win.__vibeTribeHandleBack = () => latestBackActionRef.current();

    const isNativeAndroidWebView =
      /VibeTribeAPK/i.test(navigator.userAgent || '') ||
      Boolean(win.VibeTribeAndroid);

    if (isNativeAndroidWebView) {
      return () => {
        delete win.__vibeTribeHandleBack;
      };
    }

    try {
      const currentState = (window.history.state || {}) as Record<string, unknown>;
      if (!currentState.vtGuard) {
        if (!currentState.vtBase) {
          window.history.replaceState({ ...currentState, vtBase: true }, '');
        }
        window.history.pushState({ vtGuard: true }, '');
      }
    } catch {
      // Ignore history API restrictions
    }

    const handlePopState = () => {
      if (latestBackActionRef.current()) {
        lastBackPressRef.current = 0;
        try {
          window.history.pushState({ vtGuard: true }, '');
        } catch {
          // Ignore
        }
        return;
      }

      const exitDecision = shouldAllowRootBackExit(lastBackPressRef.current, Date.now());
      lastBackPressRef.current = exitDecision.nextLastPressMs;
      if (!exitDecision.allowExit) {
        setToast('Press back again to exit VIBE TRIBE');
        try {
          window.history.pushState({ vtGuard: true }, '');
        } catch {
          // Ignore
        }
        return;
      }

      try {
        window.history.back();
      } catch {
        // Ignore
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      delete win.__vibeTribeHandleBack;
    };
  }, []);

  useEffect(() => {
    if (!alertBanner) return;
    const id = window.setTimeout(() => setAlertBanner(null), 6500);
    return () => window.clearTimeout(id);
  }, [alertBanner]);

  useEffect(() => {
    if (!incomingCall) return;
    playCallRingtoneBurst();
    const timer = window.setInterval(() => playCallRingtoneBurst(), 2600);
    return () => window.clearInterval(timer);
  }, [incomingCall?.callId]);

  useEffect(() => {
    if (activeView !== 'camera' && cameraFullscreen) {
      setCameraFullscreen(false);
    }
    if (activeView === 'reels') {
      setReelsFullscreen(true);
    }
    if (activeView === 'chats') {
      setAlertBanner(null);
    }
  }, [activeView, cameraFullscreen]);

  async function refreshAll(retryOnColdStart = false) {
    try {
      const feed = await apiFetch<{
        onlineCount: number;
        posts: FeedPost[];
        communities: CommunityItem[];
        newFriends: UserProfile[];
      }>('/api/social/feed');
      let mergedPosts = feed.posts;
      if (sharedPostId && !mergedPosts.some((p) => p.id === sharedPostId)) {
        try {
          const single = await apiFetch<{ post: FeedPost }>(
            `/api/social/posts/${encodeURIComponent(sharedPostId)}`
          );
          if (single.post) {
            mergedPosts = [single.post, ...mergedPosts];
          }
        } catch {
          // Shared post unavailable or deleted
        }
      }
      setOnlineCount(feed.onlineCount);
      setPosts(mergedPosts);
      setCommunities(feed.communities);
      setNewFriends(feed.newFriends);
      setFeedLoading(false);
    } catch {
      if (retryOnColdStart) {
        window.setTimeout(() => {
          void refreshAll(false);
        }, 1200);
      } else {
        setFeedLoading(false);
      }
    }

    try {
      const st = await apiFetch<{ stories: StoryItem[] }>('/api/stories');
      setStories(st.stories);
    } catch {
      // Ignore
    }

    if (token || currentUserIdRef.current) {
      try {
        const [nf, convRes] = await Promise.all([
          apiFetch<{ notifications: AppNotification[] }>('/api/chat/notifications'),
          apiFetch<{ conversations: Array<{ unreadCount: number }> }>('/api/chat/conversations'),
        ]);
        const allNotifs = nf.notifications || [];
        if (!notifBaselineInitializedRef.current) {
          for (const n of allNotifs) seenNotifIdsRef.current.add(n.id);
          notifBaselineInitializedRef.current = true;
        } else {
          for (const n of allNotifs) {
            if (!n.isRead && !seenNotifIdsRef.current.has(n.id)) {
              seenNotifIdsRef.current.add(n.id);
              const category = resolveNotificationChannel(n.type);
              triggerBrowserNotification(
                n.title,
                n.body,
                () => openNotificationTarget(n),
                {
                  tag: n.id,
                  callId: n.meta?.callId ? String(n.meta.callId) : undefined,
                  messageId: n.meta?.messageId ? String(n.meta.messageId) : undefined,
                  category,
                  url: getNotifUrl(n),
                  requireInteraction: category === 'call',
                }
              );
            } else {
              seenNotifIdsRef.current.add(n.id);
            }
          }
        }

        const socialOnly = allNotifs.filter(isSocialActivityNotification);
        setNotifications(socialOnly);
        const activitySummary = summarizeUnreadActivityCounts(socialOnly);
        if (activitySummary.total > lastActivityTotalRef.current) {
          setActivityBubbleOpen(true);
        }
        lastActivityTotalRef.current = activitySummary.total;

        const totalUnread = (convRes.conversations || []).reduce(
          (sum, c) => sum + Number(c.unreadCount || 0),
          0
        );
        setUnreadChatCount(totalUnread);
        if (totalUnread > lastChatCountRef.current && activeViewRef.current !== 'chats') {
          setChatBubbleOpen(true);
        }
        lastChatCountRef.current = totalUnread;
      } catch {
        // Ignore
      }
    }
  }

  function getNotifUrl(n: { type?: string; meta?: Record<string, string | number | boolean> }): string {
    const meta = n.meta || {};
    if (meta.groupId) return `/?view=chats&group=${encodeURIComponent(String(meta.groupId))}`;
    if (meta.peerId || n.type === 'message' || n.type === 'call' || n.type === 'group') {
      const peer = meta.peerId ? `&peer=${encodeURIComponent(String(meta.peerId))}` : '';
      return `/?view=chats${peer}`;
    }
    if (meta.postId) {
      return `/?view=${meta.isReel ? 'reels' : 'home'}&post=${encodeURIComponent(String(meta.postId))}`;
    }
    if (meta.userId) return `/?view=explore&user=${encodeURIComponent(String(meta.userId))}`;
    return '/';
  }

  function openNotificationTarget(n: {
    type?: string;
    actorId?: string | null;
    actor?: { id: string } | null;
    meta?: Record<string, string | number | boolean>;
  }) {
    const meta = n.meta || {};
    if (meta.section === 'reports' || n.type === 'admin_report') {
      if (currentUser?.role === 'owner') {
        setOwnerInitialSection('reports');
        setActiveView('owner');
        setNotifOpen(false);
        setAlertBanner(null);
        return;
      }
    }
    if (meta.storyId) {
      setActiveStoryId(String(meta.storyId));
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (meta.postId) {
      const targetPostId = String(meta.postId);
      if (meta.isReel) {
        setFocusedReelId(targetPostId);
        setActiveView('reels');
      } else {
        setFocusedHomePostId(targetPostId);
        setActiveView('home');
      }
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (meta.groupId) {
      setChatInitialTab('groups');
      setChatGroupId(String(meta.groupId));
      setActiveView('chats');
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (meta.peerId) {
      setChatInitialTab('direct');
      setChatPeerId(String(meta.peerId));
      setActiveView('chats');
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    const profileTargetId = meta.userId
      ? String(meta.userId)
      : n.actor?.id || n.actorId || '';
    if (profileTargetId) {
      setExploreTargetUserId(profileTargetId);
      setActiveView('explore');
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (n.type === 'message' || n.type === 'call' || n.type === 'group') {
      setActiveView('chats');
      setNotifOpen(false);
      setAlertBanner(null);
    }
  }

  const authSessionKey = currentUser?.id || token || '';

  useEffect(() => {
    void refreshAll(true);
    apiFetch<{ emailOtpConfigured: boolean; apkDownloadReady?: boolean; isApkWebView?: boolean }>(
      '/api/auth/providers'
    )
      .then((d) => {
        setEmailOtpConfigured(d.emailOtpConfigured);
        setApkDownloadReady(Boolean(d.apkDownloadReady));
        if (d.isApkWebView) {
          serverDetectedApkRef.current = true;
          setIsInsideApkOrApp(true);
        }
      })
      .catch(() => setEmailOtpConfigured(null));
  }, [authSessionKey]);

  const refreshAllRef = useRef(refreshAll);
  refreshAllRef.current = refreshAll;

  const openDeepLinkUrl = useCallback((rawUrl: string) => {
    const parsed = parseNotificationDeepLinkUrl(rawUrl);
    if (parsed.storyId) {
      setActiveStoryId(parsed.storyId);
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (parsed.postId) {
      if (parsed.view === 'reels') {
        setFocusedReelId(parsed.postId);
        setActiveView('reels');
      } else {
        setFocusedHomePostId(parsed.postId);
        setActiveView('home');
      }
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (parsed.groupId) {
      setChatInitialTab('groups');
      setChatGroupId(parsed.groupId);
      setActiveView('chats');
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (parsed.peerId) {
      setChatInitialTab('direct');
      setChatPeerId(parsed.peerId);
      setActiveView('chats');
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (parsed.userId) {
      setExploreTargetUserId(parsed.userId);
      setActiveView('explore');
      setNotifOpen(false);
      setAlertBanner(null);
      return;
    }
    if (parsed.view) {
      setActiveView(parsed.view);
      setNotifOpen(false);
      setAlertBanner(null);
    }
  }, []);

  useEffect(() => {
    if (!authSessionKey) {
      notifBaselineInitializedRef.current = false;
      seenNotifIdsRef.current.clear();
      return;
    }
    void ensureNotificationServiceWorker().then(() => {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        void syncWebPushSubscription();
      }
    });
  }, [authSessionKey]);

  // Recover notifications & WebSocket immediately when mobile data / Wi-Fi turns back ON or app resumes
  useEffect(() => {
    const syncPermissionAndPush = () => {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setNotifPermission(Notification.permission);
      }
      void ensureNotificationServiceWorker().then(() => {
        if (
          currentUserIdRef.current &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          void syncWebPushSubscription();
        }
      });
    };

    const handleOnlineReconnect = () => {
      syncPermissionAndPush();
      if (currentUserIdRef.current) {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          setWsReconnectTick((t) => t + 1);
        }
        void refreshAllRef.current();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleOnlineReconnect();
      }
    };

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | undefined;
      if (!data) return;
      if (data.type === 'VT_NOTIFICATION_OPEN' && data.url) {
        openDeepLinkUrl(data.url);
      } else if (data.type === 'VT_PUSH_RESUBSCRIBE') {
        void syncWebPushSubscription();
      }
    };

    window.addEventListener('online', handleOnlineReconnect);
    document.addEventListener('visibilitychange', handleVisibility);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }
    return () => {
      window.removeEventListener('online', handleOnlineReconnect);
      document.removeEventListener('visibilitychange', handleVisibility);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [openDeepLinkUrl]);

  // Real-time WebSocket Lifecycle with automatic reconnect + keepalive heartbeat
  useEffect(() => {
    if (!authSessionKey) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
        setWsState(null);
      }
      return;
    }

    let intentionallyClosed = false;
    let reconnectTimer: number | null = null;
    let pingInterval: number | null = null;

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = token
      ? `${proto}://${window.location.host}/ws?token=${encodeURIComponent(token)}`
      : `${proto}://${window.location.host}/ws`;
    const socket = new WebSocket(wsUrl);
    wsRef.current = socket;
    setWsState(socket);

    socket.onopen = () => {
      pingInterval = window.setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.send(JSON.stringify({ event: 'ws:ping', payload: {} }));
          } catch {
            // Ignore transient send error
          }
        }
      }, 25_000);
    };

    socket.onclose = () => {
      if (pingInterval !== null) {
        window.clearInterval(pingInterval);
        pingInterval = null;
      }
      if (!intentionallyClosed) {
        reconnectTimer = window.setTimeout(() => {
          setWsReconnectTick((t) => t + 1);
        }, 2000);
      }
    };

    socket.onmessage = (ev) => {
      try {
        const { event, payload } = JSON.parse(ev.data) as {
          event: string;
          payload: Record<string, unknown>;
        };
        if (event === 'ws:pong') {
          return;
        }
        if (event === 'notification:new') {
          const item = payload as unknown as AppNotification;
          seenNotifIdsRef.current.add(item.id);
          const notifCallId = item.meta?.callId ? String(item.meta.callId) : undefined;
          const notifMsgId = item.meta?.messageId ? String(item.meta.messageId) : undefined;
          if (item.type === 'message' || item.type === 'group') {
            playMessageAlertSound();
            triggerBrowserNotification(item.title, item.body, () => openNotificationTarget(item), {
              tag: item.id,
              messageId: notifMsgId,
              category: 'message',
              url: getNotifUrl(item),
            });
            if (activeViewRef.current !== 'chats') {
              setUnreadChatCount((c) => {
                const next = c + 1;
                lastChatCountRef.current = next;
                return next;
              });
              setChatBubbleOpen(true);
              setAlertBanner({
                title: item.title,
                body: item.body,
                peerId: item.meta?.peerId ? String(item.meta.peerId) : undefined,
                groupId: item.meta?.groupId ? String(item.meta.groupId) : undefined,
                chatTab: item.meta?.chatTab === 'groups' ? 'groups' : 'direct',
              });
            }
          } else if (item.type === 'call') {
            playMessageAlertSound();
            triggerBrowserNotification(item.title, item.body, () => openNotificationTarget(item), {
              tag: item.id,
              callId: notifCallId,
              category: 'call',
              url: getNotifUrl(item),
              requireInteraction: true,
            });
            if (activeViewRef.current !== 'chats') {
              setChatBubbleOpen(true);
            }
            notify(`${item.title}: ${item.body}`);
          } else {
            playMessageAlertSound();
            triggerBrowserNotification(item.title, item.body, () => openNotificationTarget(item), {
              tag: item.id,
              category: 'social',
              url: getNotifUrl(item),
            });
            setNotifications((prev) => {
              if (prev.some((x) => x.id === item.id)) return prev;
              const next = [item, ...prev];
              lastActivityTotalRef.current = summarizeUnreadActivityCounts(next).total;
              return next;
            });
            setActivityBubbleOpen(true);
          }
        } else if (event === 'call:offer') {
          const callerName = String(payload.fromName || 'Caller');
          const callType = payload.callType === 'video' ? 'video' : 'voice';
          const callId = String(payload.callId);
          clearPendingIceCandidates(callId);
          setIncomingCall({
            callId,
            callType,
            fromUserId: String(payload.fromUserId),
            fromName: callerName,
            fromAvatar: String(payload.fromAvatar || ''),
            sdp: payload.sdp as RTCSessionDescriptionInit,
          });
          playCallRingtoneBurst();
          triggerBrowserNotification(
            `Incoming ${callType} call`,
            `${callerName} is calling you on VIBE TRIBE`,
            () => setActiveView('chats'),
            {
              callId,
              category: 'call',
              url: `/?view=chats&peer=${encodeURIComponent(String(payload.fromUserId || ''))}`,
              requireInteraction: true,
            }
          );
        } else if (event === 'call:ice' && payload.candidate) {
          const cid = String(payload.callId || '');
          if (cid) {
            enqueuePendingIceCandidate(cid, payload.candidate as RTCIceCandidateInit);
          }
        } else if (event === 'call:reject' || event === 'call:end') {
          const cid = String(payload.callId || '');
          if (cid) clearPendingIceCandidates(cid);
          setIncomingCall((prev) => (prev && (!cid || prev.callId === cid) ? null : prev));
        } else if (event === 'call:error') {
          notify(String(payload.error || 'Call could not be connected.'));
        } else if (event === 'chat:message' && activeViewRef.current === 'chats') {
          playMessageAlertSound();
        } else if (event === 'chat:read') {
          refreshAll();
        } else if (event === 'presence:update') {
          refreshAll();
        } else if (event === 'user:entitlements_updated' && payload.user) {
          setCurrentUser(payload.user as unknown as UserProfile);
          notify('Payment verified & approved! Your VIBE TRIBE Premium is active now.');
          refreshAll();
          window.dispatchEvent(new CustomEvent('vibe:payment-sync'));
          window.dispatchEvent(new CustomEvent('vibe:payment-verified', { detail: payload }));
        } else if (event === 'user:payment_rejected') {
          notify(String(payload.note || 'Payment verification was rejected.'));
          refreshAll();
          window.dispatchEvent(new CustomEvent('vibe:payment-sync'));
        } else if (event === 'owner:payment_request') {
          const msg = payload.type === 'bank_credit_logged'
            ? `Bank credit logged: ₹${String(payload.amountInr || '')} (UTR ${String(payload.utr || '')})`
            : `New Paytm request: @${String(payload.username || 'user')} · ₹${String(payload.amountInr || '')} (UTR ${String(payload.utr || '')})`;
          notify(msg);
          window.dispatchEvent(new CustomEvent('vibe:payment-sync'));
        }
      } catch {
        // Ignore
      }
    };

    return () => {
      intentionallyClosed = true;
      if (pingInterval !== null) window.clearInterval(pingInterval);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      socket.close();
      wsRef.current = null;
      setWsState(null);
    };
  }, [authSessionKey, wsReconnectTick]);

  function handleIntroDone() {
    try {
      sessionStorage.setItem('vibetribe_intro_played', '1');
    } catch {
      // Ignore
    }
    setShowIntro(false);
  }

  function handleAuthenticated(newToken: string, user: UserProfile) {
    setAuthToken(newToken);
    setToken(newToken);
    setCurrentUser(user);
    if (user.language) {
      setLanguage(user.language);
    }
    notify(`Signed in as ${user.displayName}`);
    if (user.role === 'owner') {
      setActiveView('owner');
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore
    }
    setAuthToken(null);
    setToken(null);
    setCurrentUser(null);
    setNotifications([]);
    setAuthResetCounter((c) => c + 1);
    setActiveView('home');
    notify('Logged out safely.');
  }

  async function handleEnableAlerts() {
    const perm = await requestBrowserNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      await syncWebPushSubscription();
      playMessageAlertSound();
      notify('Outside-app alerts enabled for Calls, Messages & Social!');
    } else if (perm === 'denied') {
      notify('Notifications are blocked in browser settings. Allow notifications for this site to receive alerts.');
    }
  }

  async function handleTestAlerts() {
    const res = await sendTestSystemNotification();
    if (res.pushedDevices > 0 || res.localShown) {
      playMessageAlertSound();
      notify(
        res.pushedDevices > 0
          ? `Test alert pushed to ${res.pushedDevices} synced device(s)!`
          : 'Test system notification sent!'
      );
    } else {
      notify('Enable notifications first to receive outside-app alerts.');
    }
  }

  function handleChangeLanguage(code: string) {
    setLanguage(code);
    try {
      localStorage.setItem('vibetribe_lang', code);
    } catch {
      // Ignore
    }
    if (currentUser) {
      apiFetch('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({ language: code }),
      }).catch(() => {});
    }
  }

  const socialNotifications = notifications.filter(isSocialActivityNotification);
  const unreadNotifs = socialNotifications.filter((n) => !n.isRead).length;
  const unreadActivitySummary = summarizeUnreadActivityCounts(socialNotifications);

  useEffect(() => {
    if (!activityBubbleOpen) return;
    const timer = window.setTimeout(() => setActivityBubbleOpen(false), 11000);
    return () => window.clearTimeout(timer);
  }, [activityBubbleOpen, unreadActivitySummary.total]);

  useEffect(() => {
    if (!chatBubbleOpen) return;
    const timer = window.setTimeout(() => setChatBubbleOpen(false), 11000);
    return () => window.clearTimeout(timer);
  }, [chatBubbleOpen, unreadChatCount]);

  const isProfileView = activeView === 'profile';
  const hideOuterChrome =
    activeView === 'chats' ||
    (activeView === 'camera' && cameraFullscreen) ||
    (activeView === 'reels' && reelsFullscreen);

  return (
    <div
      dir={rtl ? 'rtl' : 'ltr'}
      className={`min-h-screen bg-[#0B0A1A] text-white flex flex-col ${
        hideOuterChrome ? '' : 'pb-20 md:pb-8'
      }`}
    >
      {showIntro && <IntroSplash onComplete={handleIntroDone} />}
      <AppLockOverlay locked={appLocked} onUnlock={() => setAppLocked(false)} />
      <OfflineIndicator />

      {/* Top Navigation Bar (with safe-area top padding; hidden on mobile Profile view for true full-screen native profile) */}
      {!hideOuterChrome && (
      <header
        style={{ paddingTop: 'var(--vt-safe-top)' }}
        className={`sticky top-0 z-30 bg-[#0E0C20]/95 backdrop-blur-md border-b border-white/10 ${
          isProfileView ? 'hidden md:block' : ''
        }`}
      >
        <div className="max-w-7xl mx-auto min-h-[56px] md:h-16 pt-1.5 pb-1 md:py-0 px-2.5 sm:px-6 flex items-center justify-between gap-1.5 sm:gap-3 lg:gap-4">
          <div className="flex items-center gap-1 sm:gap-2 shrink-0 min-w-0">
            <button
              type="button"
              data-testid="header-create-btn"
              onClick={() => openProGallery('post')}
              aria-label="Create Reel, Story, or Post"
              title="Create Post / Story / Reel"
              className="h-8 w-8 sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveView('home')}
              className="flex items-center gap-1.5 sm:gap-2 text-left whitespace-nowrap shrink-0"
            >
              <img
                src="/app-icon.png"
                alt="VIBE TRIBE App Icon"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl object-cover shadow ring-1 ring-white/15 shrink-0"
              />
              <span className="flex flex-col leading-none">
                <span className="font-display text-[15px] sm:text-lg font-bold tracking-tight bg-gradient-to-r from-white via-violet-100 to-pink-200 bg-clip-text text-transparent">
                  VIBE TRIBE
                </span>
                <span className="hidden sm:inline text-[9px] font-medium tracking-wider uppercase text-violet-300/80">
                  by Sudip Dutta
                </span>
              </span>
            </button>
          </div>

          <nav aria-label="Primary Desktop Navigation" className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium">
            {(
              [
                ['home', t.navHome],
                ['reels', t.navReels],
                ['camera', t.navCamera],
                ['chats', t.navChats],
                ['store', 'Premium'],
              ] as const
            ).map(([id, label]) => (
              <div key={id} className="relative flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    if (id === 'chats') setChatBubbleOpen(false);
                    setActiveView(id);
                  }}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeView === id
                      ? 'border-pink-400 text-white'
                      : id === 'store'
                        ? 'border-transparent text-amber-200 hover:text-white'
                        : 'border-transparent text-slate-300 hover:text-white'
                  }`}
                >
                  {id === 'store' && <Crown className="w-3.5 h-3.5 text-amber-300" />}
                  {label}
                  {id === 'chats' && unreadChatCount > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[10px] font-bold text-white flex items-center justify-center tabular-nums shadow">
                      {unreadChatCount > 99 ? '99+' : unreadChatCount}
                    </span>
                  )}
                </button>
                {id === 'chats' && chatBubbleOpen && unreadChatCount > 0 && (
                  <button
                    type="button"
                    data-testid="desktop-chat-popup"
                    onClick={() => {
                      setChatBubbleOpen(false);
                      if (alertBanner?.peerId || alertBanner?.groupId) {
                        openNotificationTarget({
                          type: 'message',
                          meta: {
                            ...(alertBanner.peerId ? { peerId: alertBanner.peerId } : {}),
                            ...(alertBanner.groupId ? { groupId: alertBanner.groupId } : {}),
                            chatTab: alertBanner.chatTab || 'direct',
                          },
                        });
                      } else {
                        setActiveView('chats');
                      }
                    }}
                    aria-label={`${unreadChatCount} new chat messages`}
                    className="absolute left-1/2 -translate-x-1/2 top-full mt-2.5 z-40 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-bold flex items-center gap-1.5 shadow-[0_10px_28px_rgba(139,92,246,0.45)] whitespace-nowrap hover:brightness-110 transition-transform active:scale-95"
                  >
                    <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 bg-[#8B5CF6]" />
                    <MessageCircle className="w-3.5 h-3.5 fill-white relative z-10" />
                    <span className="tabular-nums relative z-10">{unreadChatCount}</span>
                  </button>
                )}
              </div>
            ))}
          </nav>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Desktop Inline User Search */}
            <div className="relative hidden lg:block w-36 xl:w-52">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={userSearchQuery}
                onFocus={() => setUserSearchOpen(true)}
                onChange={(e) => {
                  setUserSearchQuery(e.target.value);
                  setUserSearchOpen(true);
                }}
                placeholder="Search @username or people..."
                aria-label="Search users"
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-white/5 border border-white/10 focus:border-violet-400 text-xs text-white placeholder:text-slate-400 outline-none"
              />
            </div>

            {/* Mobile User Search Trigger */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen((s) => !s)}
              aria-label="Search users"
              className="lg:hidden h-8 w-8 sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleShareApp}
              aria-label="Share VIBE TRIBE App"
              title="Share VIBE TRIBE App Link"
              className="hidden sm:flex min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-pink-300 items-center justify-center"
            >
              <Share2 className="w-4 h-4" />
            </button>

            {hasAppPinConfigured() && (
              <button
                type="button"
                onClick={() => setAppLocked(true)}
                aria-label="Lock App"
                className="h-8 w-8 sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-violet-300 flex items-center justify-center"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
            {!isInsideApkOrApp &&
              (apkDownloadReady ? (
                <a
                  href="/download-apk"
                  download={`VIBE-TRIBE-v${LATEST_ANDROID_APK_VERSION_NAME}.apk`}
                  data-testid="header-download-apk"
                  aria-label={`Download VIBE TRIBE APK v${LATEST_ANDROID_APK_VERSION_NAME}`}
                  title={`Download Android APK v${LATEST_ANDROID_APK_VERSION_NAME}`}
                  className="h-8 w-8 sm:w-auto sm:min-h-[38px] sm:px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-bold text-white flex items-center justify-center gap-1 whitespace-nowrap shrink-0 shadow"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">APK</span>
                </a>
              ) : (
                <button
                  type="button"
                  data-testid="header-download-apk"
                  onClick={() => setManualInstallGuideOpen(true)}
                  aria-label="Download VIBE TRIBE App"
                  title="Install VIBE TRIBE App / APK"
                  className="h-8 w-8 sm:w-auto sm:min-h-[38px] sm:px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-bold text-white flex items-center justify-center gap-1 whitespace-nowrap shrink-0 shadow"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">App</span>
                </button>
              ))}
            <button
              type="button"
              onClick={() => setActiveView('store')}
              aria-label="VIBE TRIBE Premium"
              title="VIBE TRIBE Premium"
              className="md:hidden h-8 w-8 sm:w-auto sm:px-2.5 rounded-xl bg-gradient-to-r from-amber-500/20 to-pink-500/20 border border-amber-400/30 text-amber-200 flex items-center justify-center gap-1 text-[11px] font-semibold"
            >
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              <span className="hidden sm:inline">Pro</span>
            </button>

            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              aria-label="Customer Support"
              title="Support (WhatsApp, Instagram, Telegram)"
              className="hidden sm:flex min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-violet-300 items-center justify-center"
            >
              <Headphones className="w-4 h-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !notifOpen;
                  setNotifOpen(nextOpen);
                  setActivityBubbleOpen(false);
                  if (nextOpen && currentUser && unreadNotifs > 0) {
                    apiFetch('/api/chat/notifications/read', { method: 'POST' }).then(() => {
                      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
                      lastActivityTotalRef.current = 0;
                    });
                  }
                }}
                aria-label={t.notifications}
                title="Notifications (Follows, Likes, Comments & @Tags)"
                className={`relative h-8 w-8 sm:min-h-[40px] sm:min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
                  notifOpen
                    ? 'bg-pink-500/20 text-pink-200 border border-pink-400/35'
                    : 'bg-white/5 hover:bg-white/10 text-slate-200'
                }`}
              >
                <Heart className={`w-4 h-4 ${unreadNotifs > 0 || notifOpen ? 'fill-pink-500 text-pink-400' : ''}`} />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[10px] font-bold text-white flex items-center justify-center tabular-nums shadow">
                    {unreadNotifs > 99 ? '99+' : unreadNotifs}
                  </span>
                )}
              </button>

              {/* Violet-Pink Social Activity Bubble Popup (Follows · Likes · Comments) */}
              {activityBubbleOpen && !notifOpen && unreadActivitySummary.total > 0 && (
                <button
                  type="button"
                  data-testid="heart-activity-popup"
                  onClick={() => {
                    setActivityBubbleOpen(false);
                    setNotifOpen(true);
                    if (currentUser && unreadNotifs > 0) {
                      apiFetch('/api/chat/notifications/read', { method: 'POST' }).then(() => {
                        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
                        lastActivityTotalRef.current = 0;
                      });
                    }
                  }}
                  aria-label="Open follow, like, and comment activity"
                  className="absolute right-0 top-full mt-2.5 z-40 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-bold flex items-center gap-3 shadow-[0_10px_28px_rgba(236,72,153,0.4)] whitespace-nowrap hover:brightness-110 transition-transform active:scale-95"
                >
                  <span className="absolute -top-1 right-3.5 w-3 h-3 rotate-45 bg-[#EC4899]" />
                  {unreadActivitySummary.follows > 0 && (
                    <span className="inline-flex items-center gap-1 relative z-10 tabular-nums">
                      <User className="w-3.5 h-3.5 fill-white" />
                      <span>{unreadActivitySummary.follows}</span>
                    </span>
                  )}
                  {unreadActivitySummary.likes > 0 && (
                    <span className="inline-flex items-center gap-1 relative z-10 tabular-nums">
                      <Heart className="w-3.5 h-3.5 fill-white" />
                      <span>{unreadActivitySummary.likes}</span>
                    </span>
                  )}
                  {unreadActivitySummary.comments > 0 && (
                    <span className="inline-flex items-center gap-1 relative z-10 tabular-nums">
                      <MessageCircle className="w-3.5 h-3.5 fill-white" />
                      <span>{unreadActivitySummary.comments}</span>
                    </span>
                  )}
                </button>
              )}
            </div>

            {currentUser?.role === 'owner' && (
              <button
                type="button"
                onClick={() => setActiveView('owner')}
                aria-label="Owner Admin"
                title="Owner Admin Dashboard"
                className="relative h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Owner Admin</span>
              </button>
            )}

            {currentUser ? (
              <button
                type="button"
                onClick={() => setActiveView('profile')}
                aria-label="Open profile"
                className="flex items-center gap-2 p-0.5 sm:pl-1 sm:pr-2 sm:py-1 rounded-xl hover:bg-white/5 transition-colors"
              >
                <Avatar
                  src={currentUser.avatarUrl}
                  name={currentUser.displayName}
                  size="xs"
                  frame={currentUser.profileFrame}
                />
                <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-white whitespace-nowrap max-w-[130px]">
                  <span className="truncate">{currentUser.displayName}</span>
                  {currentUser.isPremium && <VerifiedBlueBadge size="xs" />}
                </span>
              </button>
            ) : authRestoring ? (
              <span
                aria-label="Connecting profile"
                className="h-9 w-20 rounded-xl bg-white/10 border border-white/10 animate-pulse shrink-0"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthModalTab('password');
                  setAuthModalOpen(true);
                }}
                className="h-9 sm:min-h-[40px] px-3 sm:px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                {t.signIn}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Expandable User Search Bar */}
        {mobileSearchOpen && (
          <div className="lg:hidden px-4 pb-3 pt-1 bg-[#0E0C20] border-b border-white/10">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                autoFocus
                value={userSearchQuery}
                onFocus={() => setUserSearchOpen(true)}
                onChange={(e) => {
                  setUserSearchQuery(e.target.value);
                  setUserSearchOpen(true);
                }}
                placeholder="Search by @username or name..."
                aria-label="Search users mobile"
                className="w-full h-10 pl-9 pr-9 rounded-xl bg-[#16122E] border border-white/15 text-xs text-white placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => {
                  setMobileSearchOpen(false);
                  setUserSearchOpen(false);
                  setUserSearchQuery('');
                }}
                aria-label="Close user search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </header>
      )}

      {/* Top User Search Results Dropdown */}
      {userSearchOpen && userSearchQuery.trim().length > 0 && (
        <div
          role="listbox"
          aria-label="User search results"
          style={{
            top: mobileSearchOpen
              ? 'calc(7.25rem + var(--vt-safe-top))'
              : 'calc(4rem + var(--vt-safe-top))',
          }}
          className="fixed right-4 left-4 sm:left-auto sm:w-96 z-40 rounded-2xl bg-[#15112B] border border-white/15 shadow-2xl p-3 space-y-2"
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold text-violet-300">
              {userSearchLoading ? 'Searching users...' : `People matching "${userSearchQuery.trim()}"`}
            </span>
            <button
              type="button"
              onClick={() => setUserSearchOpen(false)}
              className="text-[11px] text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>

          {!userSearchLoading && userSearchResults.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No matching users found.</p>
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {userSearchResults.map((u) => (
                <div
                  key={u.id}
                  className="p-2.5 rounded-xl bg-[#0B0918] border border-white/5 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setUserSearchOpen(false);
                      setMobileSearchOpen(false);
                      setExploreTargetUserId(u.id);
                      setActiveView('explore');
                    }}
                    className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 transition-opacity"
                  >
                    <Avatar
                      src={u.avatarUrl}
                      name={u.displayName}
                      size="sm"
                      frame={u.profileFrame}
                      online={u.online}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate flex items-center gap-1">
                        <span className="truncate">{u.displayName}</span>
                        {u.isPremium && <VerifiedBlueBadge size="xs" />}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">@{u.username}</p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {u.id !== currentUser?.id && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleQuickFollow(u.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 ${
                            u.isFollowing
                              ? 'bg-white/10 text-slate-200'
                              : 'bg-violet-500/20 text-violet-200 hover:bg-violet-500/30'
                          }`}
                        >
                          <UserPlus className="w-3 h-3" />
                          {u.isFollowing ? 'Following' : 'Follow'}
                        </button>
                        {currentUser && canMessageBetweenUsers(u) && (
                          <button
                            type="button"
                            onClick={() => {
                              setUserSearchOpen(false);
                              setMobileSearchOpen(false);
                              setChatPeerId(u.id);
                              setActiveView('chats');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-semibold text-white"
                          >
                            Chat
                          </button>
                        )}
                      </>
                    )}
                    {u.id === currentUser?.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserSearchOpen(false);
                          setActiveView('profile');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 text-[11px] text-white"
                      >
                        You
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setUserSearchOpen(false);
                setMobileSearchOpen(false);
                setActiveView('explore');
              }}
              className="w-full h-9 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-violet-200 flex items-center justify-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5" />
              Browse People Directory
            </button>
          </div>
        </div>
      )}

      <NotificationsPanel
        open={notifOpen}
        title={t.notifications}
        notifications={socialNotifications}
        notifPermission={notifPermission}
        onEnableAlerts={handleEnableAlerts}
        onTestAlerts={handleTestAlerts}
        onClose={() => setNotifOpen(false)}
        onOpenNotification={(n) => openNotificationTarget(n)}
        onOpenUserProfile={(uid) => {
          setExploreTargetUserId(uid);
          setActiveView('explore');
          setNotifOpen(false);
        }}
      />

      {/* Main Content Workspace */}
      {activeView === 'chats' ? (
        <ChatAndCalls
          t={t}
          currentUser={currentUser}
          ws={wsState}
          initialPeerId={chatPeerId}
          initialGroupId={chatGroupId}
          initialGroupInviteCode={chatGroupInviteCode}
          onConsumeGroupInviteCode={() => {
            setChatGroupInviteCode(null);
            try {
              const url = new URL(window.location.href);
              url.searchParams.delete('groupInvite');
              window.history.replaceState({}, '', url.pathname + url.search + url.hash);
            } catch {
              // Ignore
            }
          }}
          initialTab={chatInitialTab}
          openCreateGroupOnMount={openCreateGroupShortcut}
          onConsumeGroupShortcut={() => setOpenCreateGroupShortcut(false)}
          onStartCall={globalCall.startWebRtcCall}
          callHistoryRefreshKey={callHistoryRefreshKey}
          onUnlockClick={() => setActiveView('store')}
          onNotify={notify}
          onRequireAuth={() => {
            setAuthModalTab('password');
            setAuthModalOpen(true);
          }}
          onOpenUserProfile={(uid) => {
            setExploreTargetUserId(uid);
            setActiveView('explore');
          }}
          onBack={() => {
            setActiveView('home');
            refreshAll();
          }}
        />
      ) : (
      <main
        className={
          isProfileView
            ? 'flex-1 w-full md:max-w-4xl md:mx-auto md:px-6 pt-0 md:pt-6 pb-4'
            : 'flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-6'
        }
      >
        {!isProfileView && currentUser && notifPermission === 'default' && !notifBannerDismissed && !isInsideApkOrApp && (
          <div className="mb-4 rounded-2xl bg-[#171230] border border-violet-400/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-white">Turn on Call, Message &amp; Activity Alerts</p>
              <p className="text-[11px] text-slate-300">
                Receive instant notifications outside VIBE TRIBE for incoming calls, messages, likes, follows &amp; comments.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleEnableAlerts}
                className="min-h-[36px] px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
              >
                Enable Alerts
              </button>
              <button
                type="button"
                aria-label="Dismiss alert opt-in"
                onClick={() => {
                  setNotifBannerDismissed(true);
                  try {
                    sessionStorage.setItem('vibetribe_notif_prompt_dismissed', '1');
                  } catch {
                    // Ignore
                  }
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {!isProfileView && !isInsideApkOrApp && !apkBannerDismissed && activeView !== 'camera' && (
          <div
            data-testid="front-apk-banner"
            className="mb-4 rounded-2xl bg-gradient-to-r from-[#1A1336] via-[#21133A] to-[#2B1233] border border-pink-400/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/app-icon.png"
                alt="VIBE TRIBE App"
                className="w-9 h-9 rounded-xl object-cover ring-1 ring-white/15 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">Get the VIBE TRIBE Android App</p>
                <p className="text-[11px] text-slate-300 truncate">
                  {apkDownloadReady
                    ? `Download Android .APK v${LATEST_ANDROID_APK_VERSION_NAME} directly from here — no digging in settings.`
                    : 'Install VIBE TRIBE App directly on your phone for full-screen feed, Reels & calls.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton
                compact
                apkDownloadReady={apkDownloadReady}
                autoOpenInstall={autoOpenInstallGuide || manualInstallGuideOpen}
                onGuideClose={() => setManualInstallGuideOpen(false)}
              />
              <button
                type="button"
                aria-label="Dismiss app download banner"
                onClick={() => {
                  setApkBannerDismissed(true);
                  try {
                    sessionStorage.setItem('vibetribe_apk_banner_dismissed', '1');
                  } catch {
                    // Ignore
                  }
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {activeView === 'home' && (
          <HomeFeed
            t={t}
            currentUser={currentUser}
            onlineCount={onlineCount}
            stories={stories}
            posts={posts}
            communities={communities}
            newFriends={newFriends}
            notifications={notifications}
            onOpenStory={(id) => setActiveStoryId(id)}
            onOpenCreateStory={(preselected) => {
              if (preselected && preselected.length > 0) {
                setStoryPreselectedReel(null);
                setStoryPreselectedMedia(null);
                setStoryPreselectedFiles(preselected);
                setCreateStoryOpen(true);
              } else {
                openProGallery('story');
              }
            }}
            onAddReelToStory={(post) => {
              setStoryPreselectedFiles(undefined);
              setStoryPreselectedMedia(null);
              setStoryPreselectedReel(post);
              setCreateStoryOpen(true);
            }}
            onOpenUserProfile={(uid) => {
              setExploreTargetUserId(uid);
              setActiveView('explore');
            }}
            onNavigate={(tab) => setActiveView(tab)}
            onSharePost={(post) => setShareSheetPost(post)}
            onRefresh={refreshAll}
            onNotify={notify}
            highlightedPostId={focusedHomePostId || sharedPostId}
            isLoading={feedLoading}
            onRequireAuth={() => {
              setAuthModalTab('password');
              setAuthModalOpen(true);
            }}
          />
        )}

        {activeView === 'reels' && (
          <ReelsFeed
            t={t}
            currentUser={currentUser}
            posts={posts}
            focusedReelId={focusedReelId}
            onClearFocusedReel={() => setFocusedReelId(null)}
            onRefresh={refreshAll}
            onNotify={notify}
            onRequireAuth={() => {
              setAuthModalTab('password');
              setAuthModalOpen(true);
            }}
            onSharePost={(post) => setShareSheetPost(post)}
            onAddReelToStory={(post) => {
              setStoryPreselectedFiles(undefined);
              setStoryPreselectedMedia(null);
              setStoryPreselectedReel(post);
              setCreateStoryOpen(true);
            }}
            onOpenUserProfile={(uid) => {
              setExploreTargetUserId(uid);
              setActiveView('explore');
            }}
            onOpenStudio={() => {
              setStudioInitialMode('camera');
              setActiveView('camera');
            }}
            onOpenProGallery={() => openProGallery('reel')}
            onFullscreenChange={setReelsFullscreen}
            onBack={() => {
              setReelsFullscreen(false);
              setActiveView('home');
            }}
          />
        )}

        {activeView === 'explore' && (
          <ExploreDirectory
            t={t}
            currentUser={currentUser}
            initialUserId={exploreTargetUserId}
            onClearInitialUser={() => setExploreTargetUserId(null)}
            onStartChat={(userId) => {
              setChatPeerId(userId);
              setActiveView('chats');
            }}
            onOpenUserProfile={(uid) => setExploreTargetUserId(uid)}
            onRefreshFeed={refreshAll}
            onNotify={notify}
            onRequireAuth={() => {
              setAuthModalTab('password');
              setAuthModalOpen(true);
            }}
          />
        )}

        {activeView === 'camera' && (
          <SnapStudio
            t={t}
            currentUser={currentUser}
            initialMode={studioInitialMode}
            initialEditorMedia={studioInitialMedia}
            onConsumeInitialMedia={() => setStudioInitialMedia(null)}
            onOpenProGallery={(fmt) => openProGallery(fmt)}
            onNotify={notify}
            onRequireAuth={() => {
              setAuthModalTab('password');
              setAuthModalOpen(true);
            }}
            onOpenStore={() => setActiveView('store')}
            onExitCamera={() => {
              setStudioInitialMode('camera');
              setCameraFullscreen(false);
              setActiveView('home');
            }}
            onFullscreenChange={setCameraFullscreen}
            onPublished={() => {
              setStudioInitialMode('camera');
              setCameraFullscreen(false);
              refreshAll();
              setActiveView('home');
            }}
          />
        )}


        {activeView === 'store' && (
          <PremiumStore
            t={t}
            currentUser={currentUser}
            onUserUpdated={(u) => setCurrentUser(u)}
            onNotify={notify}
            onCreateGroup={() => {
              setChatInitialTab('groups');
              setOpenCreateGroupShortcut(true);
              setActiveView('chats');
            }}
            onRequireAuth={() => {
              setAuthModalTab('password');
              setAuthModalOpen(true);
            }}
          />
        )}

        {activeView === 'profile' && (
          <ProfileAndSettings
            t={t}
            currentUser={currentUser}
            userStories={stories.filter((s) => s.userId === currentUser?.id)}
            userPosts={posts.filter((p) => p.userId === currentUser?.id)}
            language={language}
            apkDownloadReady={apkDownloadReady}
            isInsideApkOrApp={isInsideApkOrApp}
            onChangeLanguage={handleChangeLanguage}
            onUserUpdated={(u) => setCurrentUser(u)}
            onRefreshPosts={refreshAll}
            onLogout={handleLogout}
            onOpenAuth={(tab = 'otp') => {
              setAuthModalTab(tab === 'owner' ? 'password' : tab);
              setAuthModalMode(tab === 'owner' ? 'login' : 'register');
              setAuthModalOpen(true);
            }}
            onOpenOwnerDashboard={() => setActiveView('owner')}
            onOpenStore={() => setActiveView('store')}
            onOpenStory={(id) => setActiveStoryId(id)}
            onOpenCreateStory={(preselected) => {
              if (preselected && preselected.length > 0) {
                setStoryPreselectedReel(null);
                setStoryPreselectedMedia(null);
                setStoryPreselectedFiles(preselected);
                setCreateStoryOpen(true);
              } else {
                openProGallery('story');
              }
            }}
            onOpenSupport={() => setSupportOpen(true)}
            onOpenPrivacyPolicy={() => setPrivacyPolicyOpen(true)}
            onOpenUserProfile={(uid) => {
              setExploreTargetUserId(uid);
              setActiveView('explore');
            }}
            onOpenPromoVideo={() => setPromoVideoOpen(true)}
            onCheckForUpdates={() => checkForLiveAppUpdate(true)}
            notifPermission={notifPermission}
            onEnableAlerts={handleEnableAlerts}
            onTestAlerts={handleTestAlerts}
            onNotify={notify}
          />
        )}

        {activeView === 'owner' && (
          <OwnerDashboard
            currentUser={currentUser}
            initialSection={ownerInitialSection}
            onBack={() => {
              setOwnerInitialSection(undefined);
              setActiveView('profile');
            }}
            onNotify={notify}
            onEmailConfigChange={(configured) => setEmailOtpConfigured(configured)}
            onApkConfigChange={(ready) => setApkDownloadReady(ready)}
            onOpenPromoVideo={() => setPromoVideoOpen(true)}
          />
        )}
      </main>
      )}

      {/* Quiet Footer (hidden on full-screen Profile view) */}
      {!hideOuterChrome && !isProfileView && (
      <footer className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <span>VIBE TRIBE · {t.tagline}</span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setSupportOpen(true)}
            className="hover:text-white flex items-center gap-1"
          >
            <Headphones className="w-3.5 h-3.5" /> Support
          </button>
          <button
            type="button"
            data-testid="footer-privacy-policy"
            onClick={() => setPrivacyPolicyOpen(true)}
            className="hover:text-white"
          >
            Privacy Policy
          </button>
          {currentUser?.role === 'owner' && (
            <button
              type="button"
              onClick={() => setActiveView('owner')}
              className="hover:text-white flex items-center gap-1"
            >
              <Shield className="w-3.5 h-3.5" /> {t.ownerDashboard}
            </button>
          )}
          <span className="text-[11px] text-slate-400/90">© Sudip Dutta</span>
        </div>
      </footer>
      )}

      {/* Mobile Bottom Navigation Bar (5 Destinations: Home, Reels, Create, Chats, Profile) */}
      {!hideOuterChrome && (
      <nav
        aria-label="Bottom Navigation"
        style={{ paddingBottom: 'var(--vt-safe-bottom)' }}
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#110D22]/95 backdrop-blur-md border-t border-white/10"
      >
        <div className="h-16 grid grid-cols-5 items-center px-1">
        {(
          [
            { id: 'home', label: t.navHome, Icon: Home, primary: false },
            { id: 'reels', label: t.navReels, Icon: Film, primary: false },
            { id: 'camera', label: t.navCamera, Icon: Camera, primary: true },
            { id: 'chats', label: t.navChats, Icon: MessageCircle, primary: false },
            { id: 'profile', label: t.navProfile, Icon: User, primary: false },
          ] as const
        ).map(({ id, label, Icon, primary }) => {
          const active = activeView === id;
          return (
            <div key={id} className="relative flex items-center justify-center">
              {id === 'chats' && chatBubbleOpen && unreadChatCount > 0 && (
                <button
                  type="button"
                  data-testid="mobile-chat-popup"
                  onClick={() => {
                    setChatBubbleOpen(false);
                    if (alertBanner?.peerId || alertBanner?.groupId) {
                      openNotificationTarget({
                        type: 'message',
                        meta: {
                          ...(alertBanner.peerId ? { peerId: alertBanner.peerId } : {}),
                          ...(alertBanner.groupId ? { groupId: alertBanner.groupId } : {}),
                          chatTab: alertBanner.chatTab || 'direct',
                        },
                      });
                    } else {
                      setActiveView('chats');
                    }
                  }}
                  aria-label={`${unreadChatCount} new chat messages`}
                  className="absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 z-50 px-3 py-1 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-bold flex items-center gap-1 shadow-[0_8px_22px_rgba(139,92,246,0.45)] whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5 fill-white relative z-10" />
                  <span className="tabular-nums relative z-10">{unreadChatCount}</span>
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 bg-[#EC4899]" />
                </button>
              )}
              <button
                type="button"
                aria-label={label}
                onClick={() => {
                  if (id === 'chats') setChatBubbleOpen(false);
                  setActiveView(id);
                }}
                className="w-full min-h-[48px] flex flex-col items-center justify-center gap-0.5"
              >
                {primary ? (
                  <span className="w-10 h-10 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shadow-lg">
                    <Icon className="w-5 h-5" />
                  </span>
                ) : (
                  <>
                    <span className="relative">
                      <Icon className={`w-5 h-5 ${active ? 'text-pink-400' : 'text-slate-400'}`} />
                      {id === 'chats' && unreadChatCount > 0 && (
                        <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[9px] font-bold text-white flex items-center justify-center tabular-nums">
                          {unreadChatCount > 9 ? '9+' : unreadChatCount}
                        </span>
                      )}
                    </span>
                    <span
                      className={`text-[10px] font-medium whitespace-nowrap ${
                        active ? 'text-white' : 'text-slate-400'
                      }`}
                    >
                      {label}
                    </span>
                  </>
                )}
              </button>
            </div>
          );
        })}
        </div>
      </nav>
      )}

      {/* Modals & Toasts */}
      <AuthModal
        key={authResetCounter}
        open={authModalOpen}
        initialTab={authModalTab}
        initialMode={authModalMode}
        apkDownloadReady={apkDownloadReady}
        hideApkPrompt={isInsideApkOrApp}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <StoriesModal
        stories={stories}
        activeStoryId={activeStoryId}
        currentUser={currentUser}
        onClose={() => setActiveStoryId(null)}
        onRefresh={refreshAll}
        onNotify={notify}
        onRequireAuth={() => {
          setActiveStoryId(null);
          setAuthModalTab('password');
          setAuthModalOpen(true);
        }}
        onOpenReel={(reelId) => {
          setFocusedReelId(reelId);
          setActiveView('reels');
        }}
        onOpenUserProfile={(uid) => {
          setExploreTargetUserId(uid);
          setActiveView('explore');
        }}
      />

      <CreateStoryModal
        open={createStoryOpen}
        preselectedFiles={storyPreselectedFiles}
        preselectedMedia={storyPreselectedMedia}
        preselectedReel={storyPreselectedReel}
        availableReels={posts.filter((p) => Boolean(p.mediaUrl && (p.isReel || p.mediaType === 'video')))}
        isPremium={Boolean(currentUser?.isPremium || currentUser?.role === 'owner')}
        onOpenProGallery={() => {
          setCreateStoryOpen(false);
          openProGallery('story');
        }}
        onClose={() => {
          setCreateStoryOpen(false);
          setStoryPreselectedFiles(undefined);
          setStoryPreselectedMedia(null);
          setStoryPreselectedReel(null);
        }}
        onCreated={refreshAll}
        onNotify={notify}
      />

      <CreateMediaGalleryModal
        open={proGalleryOpen}
        initialFormat={proGalleryFormat}
        currentUser={currentUser}
        posts={posts}
        onClose={() => setProGalleryOpen(false)}
        onContinue={handleProGalleryContinue}
        onOpenCamera={handleProGalleryOpenCamera}
        onNotify={notify}
      />

      <ShareSheetModal
        post={shareSheetPost}
        currentUser={currentUser}
        onClose={() => setShareSheetPost(null)}
        onNotify={notify}
        onRequireAuth={() => {
          setShareSheetPost(null);
          setAuthModalTab('password');
          setAuthModalOpen(true);
        }}
        onSharedSuccess={(postId, newCount) => {
          setPosts((prev) =>
            prev.map((p) => (p.id === postId ? { ...p, sharesCount: newCount } : p))
          );
        }}
        onRepostToStory={handleRepostToStory}
        onOpenChatWithUser={(userId) => {
          setChatPeerId(userId);
          setActiveView('chats');
        }}
      />

      <SupportModal
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        onNotify={notify}
      />

      <PrivacyPolicyModal
        open={privacyPolicyOpen}
        onClose={() => setPrivacyPolicyOpen(false)}
        onNotify={notify}
      />

      <PromoVideoModal
        open={promoVideoOpen}
        shareUrl={typeof window !== 'undefined' ? window.location.origin : 'https://vibetribeofficial.in'}
        onClose={() => setPromoVideoOpen(false)}
        onNotify={notify}
      />

      <UpdateAvailableModal
        open={Boolean(pendingUpdate)}
        serverBuildId={pendingUpdate?.buildId || ''}
        builtAt={pendingUpdate?.builtAt || 0}
        onDismiss={() => {
          if (pendingUpdate) {
            persistDismissedBuildId(pendingUpdate.buildId);
            setDismissedBuildId(pendingUpdate.buildId);
          }
          setPendingUpdate(null);
        }}
      />

      <GlobalCallOverlay
        incomingCall={incomingCall}
        activeCall={globalCall.activeCall}
        callMinimized={globalCall.callMinimized}
        callSec={globalCall.callSec}
        micMuted={globalCall.micMuted}
        camOff={globalCall.camOff}
        speakerOn={globalCall.speakerOn}
        facingMode={globalCall.facingMode}
        screenSharing={globalCall.screenSharing}
        peerScreenSharing={globalCall.peerScreenSharing}
        screenShareSupported={globalCall.screenShareSupported}
        hasBottomNav={!hideOuterChrome}
        localVideoRef={globalCall.localVideoRef}
        remoteVideoRef={globalCall.remoteVideoRef}
        remoteAudioRef={globalCall.remoteAudioRef}
        onAcceptIncoming={globalCall.acceptIncomingCall}
        onRejectIncoming={globalCall.rejectIncomingCall}
        onMinimizeCall={() => globalCall.setCallMinimized(true)}
        onExpandCall={() => globalCall.setCallMinimized(false)}
        onEndCall={globalCall.endActiveCall}
        onToggleMic={globalCall.toggleMic}
        onToggleCam={globalCall.toggleCam}
        onSwitchCamera={globalCall.switchCamera}
        onToggleScreenShare={globalCall.toggleScreenShare}
        onToggleSpeaker={globalCall.toggleSpeaker}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          style={{ top: 'calc(4.25rem + var(--vt-safe-top))' }}
          className="fixed left-1/2 -translate-x-1/2 z-50 w-max max-w-[90vw] px-4 py-2.5 rounded-2xl bg-[#1E163B]/95 backdrop-blur-md border border-violet-400/40 shadow-2xl text-xs font-medium text-white text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
