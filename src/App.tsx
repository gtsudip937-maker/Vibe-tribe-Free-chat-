import { useEffect, useRef, useState } from 'react';
import {
  Home,
  Film,
  Plus,
  Camera,
  MessageCircle,
  User,
  Bell,
  Crown,
  Shield,
  Lock,
  X,
  Search,
  UserPlus,
  Headphones,
  Share2,
  Compass,
} from 'lucide-react';
import { getTranslations, isRtlLanguage } from './lib/i18n';
import type {
  AppNotification,
  CommunityItem,
  FeedPost,
  StoryItem,
  UserProfile,
} from './types/vibe';
import { apiFetch, formatRelativeTime, setAuthToken } from './utils/api';
import {
  playCallRingtoneBurst,
  playMessageAlertSound,
  requestBrowserNotificationPermission,
  triggerBrowserNotification,
} from './utils/soundAlerts';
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
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  loadOwnerEmailConfigFromCloudVault,
  syncSignedInUserToFirestore,
} from './firebase';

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

  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [language, setLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('vibetribe_lang') || 'en';
    } catch {
      return 'en';
    }
  });

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [appLocked, setAppLocked] = useState<boolean>(() => hasAppPinConfigured());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'otp' | 'password' | 'owner'>('otp');

  // Feed & Stories state
  const [onlineCount, setOnlineCount] = useState(0);
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [newFriends, setNewFriends] = useState<UserProfile[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);
  const [storyPreselectedFiles, setStoryPreselectedFiles] = useState<File[] | undefined>(undefined);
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
  const [notifOpen, setNotifOpen] = useState(false);
  const [chatPeerId, setChatPeerId] = useState<string | null>(null);
  const [chatGroupId, setChatGroupId] = useState<string | null>(null);
  const [chatInitialTab, setChatInitialTab] = useState<'direct' | 'groups'>('direct');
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
  const [openCreateGroupShortcut, setOpenCreateGroupShortcut] = useState(false);
  const [cameraFullscreen, setCameraFullscreen] = useState(false);
  const [reelsFullscreen, setReelsFullscreen] = useState(true);
  const [incomingCall, setIncomingCall] = useState<{
    callId: string;
    callType: 'voice' | 'video';
    fromUserId: string;
    fromName: string;
    fromAvatar: string;
    sdp: RTCSessionDescriptionInit;
  } | null>(null);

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
  const [emailOtpConfigured, setEmailOtpConfigured] = useState<boolean | null>(null);

  const t = getTranslations(language);
  const rtl = isRtlLanguage(language);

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
      setAuthModalTab('otp');
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/social/users/${targetId}/follow`, {
        method: 'POST',
      });
      setUserSearchResults((prev) =>
        prev.map((u) => (u.id === targetId ? { ...u, isFollowing: res.following } : u))
      );
      notify(res.following ? 'Followed user!' : 'Unfollowed user');
      refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update follow status');
    }
  }

  function notify(msg: string) {
    setToast(msg);
  }

  async function handleShareApp() {
    const appUrl = window.location.origin;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'VIBE TRIBE — Your World, Your People.',
          text: 'Join me on VIBE TRIBE by Sudip Dutta!',
          url: appUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(appUrl);
      notify('VIBE TRIBE link copied! Share it anywhere.');
    } catch {
      notify(`Share link: ${appUrl}`);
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

  async function refreshAll() {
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
    } catch {
      // Ignore
    }

    try {
      const st = await apiFetch<{ stories: StoryItem[] }>('/api/stories');
      setStories(st.stories);
    } catch {
      // Ignore
    }

    if (token) {
      try {
        const [nf, convRes] = await Promise.all([
          apiFetch<{ notifications: AppNotification[] }>('/api/chat/notifications'),
          apiFetch<{ conversations: Array<{ unreadCount: number }> }>('/api/chat/conversations'),
        ]);
        setNotifications(nf.notifications);
        const totalUnread = (convRes.conversations || []).reduce(
          (sum, c) => sum + Number(c.unreadCount || 0),
          0
        );
        setUnreadChatCount(totalUnread);
      } catch {
        // Ignore
      }
    }
  }

  function openNotificationTarget(n: {
    type?: string;
    meta?: Record<string, string | number | boolean>;
  }) {
    const meta = n.meta || {};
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
    if (n.type === 'message' || n.type === 'call' || n.type === 'group') {
      setActiveView('chats');
      setNotifOpen(false);
      setAlertBanner(null);
    }
  }

  useEffect(() => {
    refreshAll();
    apiFetch<{ emailOtpConfigured: boolean }>('/api/auth/providers')
      .then((d) => setEmailOtpConfigured(d.emailOtpConfigured))
      .catch(() => setEmailOtpConfigured(null));
  }, [token]);

  // Real-time WebSocket Lifecycle
  useEffect(() => {
    if (!token) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
        setWsState(null);
      }
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${proto}://${window.location.host}/ws?token=${encodeURIComponent(token)}`);
    wsRef.current = socket;
    setWsState(socket);

    socket.onmessage = (ev) => {
      try {
        const { event, payload } = JSON.parse(ev.data) as {
          event: string;
          payload: Record<string, unknown>;
        };
        if (event === 'notification:new') {
          const item = payload as unknown as AppNotification;
          setNotifications((prev) => (prev.some((x) => x.id === item.id) ? prev : [item, ...prev]));
          if (item.type === 'message') {
            playMessageAlertSound();
            triggerBrowserNotification(item.title, item.body, () => openNotificationTarget(item));
            if (activeViewRef.current !== 'chats') {
              setUnreadChatCount((c) => c + 1);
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
            triggerBrowserNotification(item.title, item.body, () => openNotificationTarget(item));
            notify(`${item.title}: ${item.body}`);
          } else {
            notify(`${item.title}: ${item.body}`);
          }
        } else if (event === 'call:offer') {
          const callerName = String(payload.fromName || 'Caller');
          const callType = payload.callType === 'video' ? 'video' : 'voice';
          setIncomingCall({
            callId: String(payload.callId),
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
            () => setActiveView('chats')
          );
          setActiveView('chats');
        } else if (event === 'chat:message' && activeViewRef.current === 'chats') {
          playMessageAlertSound();
        } else if (event === 'chat:read') {
          refreshAll();
        } else if (event === 'presence:update') {
          refreshAll();
        } else if (event === 'user:entitlements_updated' && payload.user) {
          setCurrentUser(payload.user as unknown as UserProfile);
          notify('Owner verified your payment! Your VIBE TRIBE Premium is active now.');
          refreshAll();
          window.dispatchEvent(new CustomEvent('vibe:payment-sync'));
        } else if (event === 'user:payment_rejected') {
          notify(String(payload.note || 'Payment verification was rejected by Owner.'));
          refreshAll();
          window.dispatchEvent(new CustomEvent('vibe:payment-sync'));
        } else if (event === 'owner:payment_request') {
          notify(`New Paytm request: @${String(payload.username || 'user')} · ₹${String(payload.amountInr || '')} (UTR ${String(payload.utr || '')})`);
          window.dispatchEvent(new CustomEvent('vibe:payment-sync'));
        }
      } catch {
        // Ignore
      }
    };

    return () => {
      socket.close();
      wsRef.current = null;
      setWsState(null);
    };
  }, [token]);

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!active || !fbUser || !fbUser.emailVerified || !currentUser) return;
      void syncSignedInUserToFirestore({
        username: currentUser.username,
        displayName: currentUser.displayName,
        customNickname: currentUser.customNickname,
        avatarUrl: currentUser.avatarUrl,
        profileTheme: currentUser.profileTheme,
        language: currentUser.language,
        driveFolderLinked: false,
      }).catch((err) => {
        console.error('Firestore profile sync failed:', err);
      });
    });
    return () => {
      active = false;
      unsub();
    };
  }, [
    currentUser?.id,
    currentUser?.username,
    currentUser?.displayName,
    currentUser?.customNickname,
    currentUser?.avatarUrl,
    currentUser?.profileTheme,
    currentUser?.language,
  ]);

  // Auto-restore Owner Gmail OTP credentials from private Google Cloud Vault across restarts
  useEffect(() => {
    if (currentUser?.role !== 'owner' || !token) return;
    let cancelled = false;
    let attempted = false;

    async function tryAutoRestoreVault(fbUser: typeof auth.currentUser) {
      if (cancelled || attempted || !fbUser || !fbUser.emailVerified) return;
      if ((fbUser.email || '').trim().toLowerCase() !== 'gtsudip937@gmail.com') return;
      attempted = true;
      try {
        const status = await apiFetch<{
          emailSettings?: { configured?: boolean; savedInOwnerPanel?: boolean };
        }>('/api/owner/email-settings');
        if (status.emailSettings?.configured || status.emailSettings?.savedInOwnerPanel) {
          setEmailOtpConfigured(true);
          return;
        }
        const vault = await loadOwnerEmailConfigFromCloudVault();
        if (!vault || cancelled) return;
        const restored = await apiFetch<{
          ok?: boolean;
          emailSettings?: { configured?: boolean };
        }>('/api/owner/email-settings/restore', {
          method: 'POST',
          body: JSON.stringify(vault),
        });
        if (!cancelled && restored.emailSettings?.configured) {
          setEmailOtpConfigured(true);
          notify('Gmail OTP auto-restored from your Cloud Vault!');
          window.dispatchEvent(new CustomEvent('vibe:payment-sync'));
        }
      } catch {
        // Silent fallback if Vault is empty or unavailable
      }
    }

    if (auth.currentUser) {
      void tryAutoRestoreVault(auth.currentUser);
    }
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      void tryAutoRestoreVault(fbUser);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [currentUser?.id, currentUser?.role, token]);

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
    setActiveView('home');
    notify('Logged out safely.');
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

  const unreadNotifs = notifications.filter((n) => !n.isRead).length;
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

      {/* Top Navigation Bar (Instagram-inspired ergonomics with VIBE TRIBE · Sudip Dutta branding) */}
      {!hideOuterChrome && (
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-[#0E0C20]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setActiveView('camera')}
              aria-label="Create Reel, Story, or Post"
              title="Create Post / Story / Reel"
              className="md:hidden h-9 w-9 sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-white flex items-center justify-center shrink-0"
            >
              <Plus className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveView('home')}
              className="flex items-center gap-2 text-left whitespace-nowrap shrink-0"
            >
              <img
                src="/app-icon.png"
                alt="VIBE TRIBE App Icon"
                className="w-8 h-8 rounded-xl object-cover shadow ring-1 ring-white/15 shrink-0"
              />
              <span className="flex flex-col leading-none">
                <span className="font-display text-base sm:text-lg font-bold tracking-tight bg-gradient-to-r from-white via-violet-100 to-pink-200 bg-clip-text text-transparent">
                  VIBE TRIBE
                </span>
                <span className="hidden sm:inline text-[9px] font-medium tracking-wider uppercase text-violet-300/80">
                  by Sudip Dutta
                </span>
              </span>
            </button>
          </div>

          <nav aria-label="Primary Desktop Navigation" className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['home', t.navHome],
                ['reels', t.navReels],
                ['camera', t.navCamera],
                ['chats', t.navChats],
                ['store', 'Premium'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveView(id)}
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
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-pink-500 text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Desktop Inline User Search */}
            <div className="relative hidden lg:block w-56">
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
              className="lg:hidden h-9 w-9 sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center"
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
                className="h-9 w-9 sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-violet-300 flex items-center justify-center"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveView('store')}
              aria-label="VIBE TRIBE Premium"
              title="VIBE TRIBE Premium"
              className="md:hidden h-9 px-2.5 rounded-xl bg-gradient-to-r from-amber-500/20 to-pink-500/20 border border-amber-400/30 text-amber-200 flex items-center gap-1 text-[11px] font-semibold"
            >
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              <span className="hidden xs:inline">Pro</span>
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

            <button
              type="button"
              onClick={() => {
                setNotifOpen((o) => !o);
                if (currentUser && unreadNotifs > 0) {
                  apiFetch('/api/chat/notifications/read', { method: 'POST' }).then(() =>
                    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
                  );
                }
              }}
              aria-label={t.notifications}
              className="relative h-9 w-9 sm:min-h-[40px] sm:min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifs > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-pink-500 text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                  {unreadNotifs}
                </span>
              )}
            </button>

            {currentUser?.role === 'owner' && (
              <button
                type="button"
                onClick={() => setActiveView('owner')}
                className="relative h-9 px-2.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-200 text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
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
                className="flex items-center gap-2 pl-1 pr-1.5 sm:pr-2 py-1 rounded-xl hover:bg-white/5 transition-colors"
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
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthModalTab('otp');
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
          className="fixed top-28 lg:top-16 right-4 left-4 sm:left-auto sm:w-96 z-40 rounded-2xl bg-[#15112B] border border-white/15 shadow-2xl p-3 space-y-2"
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
                  <div className="flex items-center gap-2.5 min-w-0">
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
                  </div>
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
                        <button
                          type="button"
                          onClick={() => {
                            setUserSearchOpen(false);
                            setMobileSearchOpen(false);
                            if (!currentUser) {
                              setAuthModalTab('otp');
                              setAuthModalOpen(true);
                              return;
                            }
                            setChatPeerId(u.id);
                            setActiveView('chats');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-semibold text-white"
                        >
                          Chat
                        </button>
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

      {/* Notifications Popover */}
      {notifOpen && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="fixed top-16 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#15112B] border border-white/15 shadow-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">{t.notifications}</h3>
            <div className="flex items-center gap-1.5">
              {notifPermission !== 'unsupported' && notifPermission !== 'granted' && (
                <button
                  type="button"
                  onClick={async () => {
                    const perm = await requestBrowserNotificationPermission();
                    setNotifPermission(perm);
                    if (perm === 'granted') {
                      playMessageAlertSound();
                      notify('Call & message alerts enabled!');
                    }
                  }}
                  className="px-2 py-1 rounded-lg bg-violet-500/25 hover:bg-violet-500/35 text-[10px] font-semibold text-violet-200"
                >
                  Enable Alerts
                </button>
              )}
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                aria-label="Close notifications"
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No notifications yet.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {notifications.map((n) => {
                const clickable = Boolean(
                  n.meta?.peerId || n.meta?.groupId || n.type === 'message' || n.type === 'call' || n.type === 'group'
                );
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => clickable && openNotificationTarget(n)}
                    className={`w-full text-left p-2.5 rounded-xl bg-[#0B0918] border border-white/5 text-xs ${
                      clickable ? 'hover:border-violet-400/40 cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-white">{n.title}</p>
                      {clickable && <span className="text-[10px] text-pink-300 font-semibold shrink-0">Open</span>}
                    </div>
                    <p className="text-slate-300 mt-0.5">{n.body}</p>
                    <p className="text-[10px] text-slate-500 mt-1">{formatRelativeTime(n.createdAt)}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Content Workspace */}
      {activeView === 'chats' ? (
        <ChatAndCalls
          t={t}
          currentUser={currentUser}
          ws={wsState}
          initialPeerId={chatPeerId}
          initialGroupId={chatGroupId}
          initialTab={chatInitialTab}
          openCreateGroupOnMount={openCreateGroupShortcut}
          onConsumeGroupShortcut={() => setOpenCreateGroupShortcut(false)}
          incomingCall={incomingCall}
          onClearIncomingCall={() => setIncomingCall(null)}
          onUnlockClick={() => setActiveView('store')}
          onNotify={notify}
          onRequireAuth={() => {
            setAuthModalTab('otp');
            setAuthModalOpen(true);
          }}
          onBack={() => {
            setActiveView('home');
            refreshAll();
          }}
        />
      ) : (
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6">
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
              setStoryPreselectedFiles(preselected);
              setCreateStoryOpen(true);
            }}
            onNavigate={(tab) => setActiveView(tab)}
            onSharePost={(post) => setShareSheetPost(post)}
            onRefresh={refreshAll}
            onNotify={notify}
            highlightedPostId={sharedPostId}
            onRequireAuth={() => {
              setAuthModalTab('otp');
              setAuthModalOpen(true);
            }}
          />
        )}

        {activeView === 'reels' && (
          <ReelsFeed
            t={t}
            currentUser={currentUser}
            posts={posts}
            onRefresh={refreshAll}
            onNotify={notify}
            onRequireAuth={() => {
              setAuthModalTab('otp');
              setAuthModalOpen(true);
            }}
            onSharePost={(post) => setShareSheetPost(post)}
            onOpenStudio={() => setActiveView('camera')}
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
            onStartChat={(userId) => {
              setChatPeerId(userId);
              setActiveView('chats');
            }}
            onNotify={notify}
            onRequireAuth={() => {
              setAuthModalTab('otp');
              setAuthModalOpen(true);
            }}
          />
        )}

        {activeView === 'camera' && (
          <SnapStudio
            t={t}
            currentUser={currentUser}
            onNotify={notify}
            onRequireAuth={() => {
              setAuthModalTab('otp');
              setAuthModalOpen(true);
            }}
            onOpenStore={() => setActiveView('store')}
            onExitCamera={() => {
              setCameraFullscreen(false);
              setActiveView('home');
            }}
            onFullscreenChange={setCameraFullscreen}
            onPublished={() => {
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
              setAuthModalTab('otp');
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
            onChangeLanguage={handleChangeLanguage}
            onUserUpdated={(u) => setCurrentUser(u)}
            onRefreshPosts={refreshAll}
            onLogout={handleLogout}
            onOpenAuth={(tab = 'otp') => {
              setAuthModalTab(tab);
              setAuthModalOpen(true);
            }}
            onOpenOwnerDashboard={() => setActiveView('owner')}
            onOpenStore={() => setActiveView('store')}
            onOpenStory={(id) => setActiveStoryId(id)}
            onOpenCreateStory={(preselected) => {
              setStoryPreselectedFiles(preselected);
              setCreateStoryOpen(true);
            }}
            onOpenSupport={() => setSupportOpen(true)}
            onNotify={notify}
          />
        )}

        {activeView === 'owner' && (
          <OwnerDashboard
            currentUser={currentUser}
            onBack={() => setActiveView('profile')}
            onNotify={notify}
            onEmailConfigChange={(configured) => setEmailOtpConfigured(configured)}
          />
        )}
      </main>
      )}

      {/* Quiet Footer */}
      {!hideOuterChrome && (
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
            onClick={() => {
              if (currentUser?.role === 'owner') setActiveView('owner');
              else {
                setAuthModalTab('owner');
                setAuthModalOpen(true);
              }
            }}
            className="hover:text-white flex items-center gap-1"
          >
            <Shield className="w-3.5 h-3.5" /> {t.ownerDashboard}
          </button>
          <span className="text-[11px] text-slate-400/90">© Sudip Dutta</span>
        </div>
      </footer>
      )}

      {/* Mobile Bottom Navigation Bar (5 Destinations: Home, Reels, Create, Chats, Profile) */}
      {!hideOuterChrome && (
      <nav
        aria-label="Bottom Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#110D22]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-5 items-center px-1"
      >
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
            <button
              key={id}
              type="button"
              aria-label={label}
              onClick={() => setActiveView(id)}
              className="min-h-[48px] flex flex-col items-center justify-center gap-0.5"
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
                      <span className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-pink-500 text-[9px] font-bold text-white flex items-center justify-center tabular-nums">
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
          );
        })}
      </nav>
      )}

      {/* Modals & Toasts */}
      <AuthModal
        open={authModalOpen}
        initialTab={authModalTab}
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
          setAuthModalTab('otp');
          setAuthModalOpen(true);
        }}
      />

      <CreateStoryModal
        open={createStoryOpen}
        preselectedFiles={storyPreselectedFiles}
        isPremium={Boolean(currentUser?.isPremium || currentUser?.role === 'owner')}
        onClose={() => {
          setCreateStoryOpen(false);
          setStoryPreselectedFiles(undefined);
        }}
        onCreated={refreshAll}
        onNotify={notify}
      />

      <ShareSheetModal
        post={shareSheetPost}
        currentUser={currentUser}
        onClose={() => setShareSheetPost(null)}
        onNotify={notify}
        onRequireAuth={() => {
          setShareSheetPost(null);
          setAuthModalTab('otp');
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

      {alertBanner && activeView !== 'chats' && (
        <div
          role="alert"
          className="fixed top-4 right-4 left-4 sm:left-auto sm:w-80 z-50 rounded-2xl bg-[#1A1336]/95 backdrop-blur-md border border-pink-400/50 shadow-2xl p-3.5 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">{alertBanner.title}</p>
            <p className="text-[11px] text-slate-300 truncate">{alertBanner.body}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                openNotificationTarget({
                  type: 'message',
                  meta: {
                    ...(alertBanner.peerId ? { peerId: alertBanner.peerId } : {}),
                    ...(alertBanner.groupId ? { groupId: alertBanner.groupId } : {}),
                    chatTab: alertBanner.chatTab || 'direct',
                  },
                })
              }
              className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-semibold text-white"
            >
              Open
            </button>
            <button
              type="button"
              onClick={() => setAlertBanner(null)}
              aria-label="Dismiss message alert"
              className="p-1 text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-sm px-4 py-2.5 rounded-2xl bg-[#1E163B]/95 backdrop-blur-md border border-violet-400/40 shadow-2xl text-xs font-medium text-white text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
