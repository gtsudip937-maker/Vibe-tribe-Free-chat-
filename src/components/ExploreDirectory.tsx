import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Search,
  MessageCircle,
  Ban,
  Flag,
  X,
  ShieldCheck,
  ExternalLink,
  Heart,
  Film,
  Image as ImageIcon,
  Send,
  Pin,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Music2,
  Play,
  Square,
} from 'lucide-react';
import { vibeSongPlayer } from '../utils/audioPlayer';
import { apiFetch, formatRelativeTime } from '../utils/api';
import type { FeedPost, PostComment, UserProfile } from '../types/vibe';
import type { TranslationKeys } from '../lib/i18n';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { RichMediaTextRenderer } from './MediaLibraryPicker';
import { registerChildBackHandler } from '../lib/backNavigation';
import { canMessageBetweenUsers } from '../lib/chatHelpers';
import { FollowConnectionsModal } from './FollowConnectionsModal';
import { PromotionProductCta, PromotionReelBadge } from './PromotionProductCta';

interface ExploreDirectoryProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  initialUserId?: string | null;
  onClearInitialUser?: () => void;
  onStartChat: (userId: string) => void;
  onOpenUserProfile?: (userId: string) => void;
  onRefreshFeed?: () => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
}

export function ExploreDirectory({
  t,
  currentUser,
  initialUserId,
  onClearInitialUser,
  onStartChat,
  onRefreshFeed,
  onNotify,
  onRequireAuth,
}: ExploreDirectoryProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'online' | 'recent'>('all');
  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<UserProfile | null>(null);
  const [profilePosts, setProfilePosts] = useState<FeedPost[]>([]);
  const [profilePostsLoading, setProfilePostsLoading] = useState(false);
  const [profileMediaTab, setProfileMediaTab] = useState<'all' | 'posts' | 'reels'>('all');
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [loadingCommentsPost, setLoadingCommentsPost] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [postingCommentId, setPostingCommentId] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<UserProfile | null>(null);
  const [reportReason, setReportReason] = useState('Harassment or spam');
  const [reportDetails, setReportDetails] = useState('');
  const [connectionsModalTab, setConnectionsModalTab] = useState<'followers' | 'following' | null>(null);
  const [fullscreenPost, setFullscreenPost] = useState<FeedPost | null>(null);
  const [playingSongKey, setPlayingSongKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());

  useEffect(() => {
    return vibeSongPlayer.subscribe(setPlayingSongKey);
  }, []);

  useEffect(() => {
    if (!fullscreenPost && vibeSongPlayer.getPlayingKey()?.startsWith('explore-post-')) {
      vibeSongPlayer.stop();
    }
  }, [fullscreenPost?.id]);

  async function loadDirectory() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      params.set('filter', filter);
      const data = await apiFetch<{ users: UserProfile[] }>(`/api/social/users?${params.toString()}`);
      setUsers(data.users);
    } catch {
      // Keep existing
    } finally {
      setLoading(false);
    }
  }

  async function openFullProfile(userIdOrSeed: string | UserProfile) {
    const targetId = typeof userIdOrSeed === 'string' ? userIdOrSeed : userIdOrSeed.id;
    if (typeof userIdOrSeed !== 'string') {
      setSelectedProfile(userIdOrSeed);
    }
    setProfileMediaTab('all');
    setExpandedComments({});
    setCommentDrafts({});
    setProfilePosts([]);
    setProfilePostsLoading(true);
    try {
      const res = await apiFetch<{ user: UserProfile; posts: FeedPost[] }>(
        `/api/social/users/${encodeURIComponent(targetId)}`
      );
      if (res.user) setSelectedProfile(res.user);
      setProfilePosts(res.posts || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to open user profile');
    } finally {
      setProfilePostsLoading(false);
    }
  }

  useEffect(() => {
    loadDirectory();
  }, [filter]);

  useEffect(() => {
    if (!initialUserId) return;
    void openFullProfile(initialUserId).finally(() => onClearInitialUser?.());
  }, [initialUserId]);

  useEffect(() => {
    const closeTop = () => {
      if (fullscreenPost) {
        setFullscreenPost(null);
        return true;
      }
      if (reportTarget) {
        setReportTarget(null);
        return true;
      }
      if (selectedProfile) {
        setSelectedProfile(null);
        return true;
      }
      return false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTop();
    };
    window.addEventListener('keydown', onKeyDown);
    const unreg = registerChildBackHandler(closeTop);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unreg();
    };
  }, [fullscreenPost, reportTarget, selectedProfile]);

  async function handleFollow(userId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/social/users/${userId}/follow`, {
        method: 'POST',
      });
      onNotify(res.following ? 'Following user' : 'Unfollowed user');
      setUsers((prev) =>
        prev.map((u) =>
          u.id === userId
            ? {
                ...u,
                isFollowing: res.following,
                canMessage: res.following || Boolean(u.followsMe),
                followersCount: Math.max(0, u.followersCount + (res.following ? 1 : -1)),
              }
            : u
        )
      );
      setSelectedProfile((prev) =>
        prev && prev.id === userId
          ? {
              ...prev,
              isFollowing: res.following,
              canMessage: res.following || Boolean(prev.followsMe),
              followersCount: Math.max(0, prev.followersCount + (res.following ? 1 : -1)),
            }
          : prev
      );
      loadDirectory();
      onRefreshFeed?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Follow action failed');
    }
  }

  async function handleBlock(userId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch(`/api/social/users/${userId}/block`, { method: 'POST' });
      onNotify('User blocked and removed from your feed.');
      setSelectedProfile(null);
      loadDirectory();
      onRefreshFeed?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Block failed');
    }
  }

  async function handleLikeProfilePost(postId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ liked: boolean }>(`/api/social/posts/${postId}/like`, {
        method: 'POST',
      });
      setProfilePosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                likedByMe: res.liked,
                likesCount: Math.max(0, p.likesCount + (res.liked ? 1 : -1)),
              }
            : p
        )
      );
      onRefreshFeed?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to like');
    }
  }

  async function loadCommentsForProfilePost(postId: string) {
    setLoadingCommentsPost(postId);
    try {
      const data = await apiFetch<{ comments: PostComment[] }>(`/api/social/posts/${postId}/comments`);
      setCommentsByPost((prev) => ({ ...prev, [postId]: data.comments }));
    } catch {
      // Ignore
    } finally {
      setLoadingCommentsPost((curr) => (curr === postId ? null : curr));
    }
  }

  function handleToggleComments(postId: string) {
    const nextOpen = !expandedComments[postId];
    setExpandedComments((prev) => ({ ...prev, [postId]: nextOpen }));
    if (nextOpen && !commentsByPost[postId]) {
      void loadCommentsForProfilePost(postId);
    }
  }

  async function handleAddComment(e: React.FormEvent, postId: string) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const text = (commentDrafts[postId] || '').trim();
    if (!text) return;
    setPostingCommentId(postId);
    try {
      const res = await apiFetch<{ comment: PostComment; commentsCount: number }>(
        `/api/social/posts/${postId}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ text }),
        }
      );
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] || []), res.comment],
      }));
      setProfilePosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, commentsCount: res.commentsCount } : p))
      );
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      onRefreshFeed?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to post comment');
    } finally {
      setPostingCommentId(null);
    }
  }

  async function handleDeleteComment(postId: string, commentId: string) {
    try {
      const res = await apiFetch<{ commentsCount: number }>(
        `/api/social/posts/${postId}/comments/${commentId}`,
        { method: 'DELETE' }
      );
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).filter((c) => c.id !== commentId),
      }));
      setProfilePosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, commentsCount: res.commentsCount } : p))
      );
      onRefreshFeed?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete comment');
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser || !reportTarget) return;
    try {
      await apiFetch(`/api/social/users/${reportTarget.id}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: reportReason, details: reportDetails }),
      });
      onNotify('Report submitted for Owner review.');
      setReportTarget(null);
      setReportDetails('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit report');
    }
  }

  const visibleProfilePosts = profilePosts.filter((p) => {
    if (profileMediaTab === 'reels') return Boolean(p.isReel || p.mediaType === 'video');
    if (profileMediaTab === 'posts') return !p.isReel && p.mediaType !== 'video';
    return true;
  });
  const totalPostsCount = profilePosts.filter((p) => !p.isReel && p.mediaType !== 'video').length;
  const totalReelsCount = profilePosts.filter((p) => Boolean(p.isReel || p.mediaType === 'video')).length;

  return (
    <div className="space-y-6">
      {/* Header + Search + Filters */}
      <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Discover People</h2>
            <p className="text-xs text-slate-400">
              Browse registered VIBE TRIBE members · Tap any user to view their profile, posts &amp; reels
            </p>
          </div>
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#0B0918] border border-white/10">
            {(['all', 'online', 'recent'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                  filter === f
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {f === 'all' ? 'All Users' : f === 'online' ? 'Online Now' : 'Recently Active'}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadDirectory();
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by @username, name, or interests..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
            />
          </div>
          <button
            type="submit"
            className="min-h-[44px] px-5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium text-white shrink-0"
          >
            Search
          </button>
        </form>
      </div>

      {/* Directory Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 rounded-3xl bg-[#131026] animate-pulse border border-white/5" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="rounded-3xl bg-[#131026] border border-white/10 p-10 text-center text-sm text-slate-400">
          No users match your current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {users.map((person) => (
            <article
              key={person.id}
              className="rounded-3xl bg-[#131026] border border-white/10 overflow-hidden flex flex-col justify-between"
            >
              {/* Clickable Cover + Avatar */}
              <button
                type="button"
                onClick={() => void openFullProfile(person)}
                className="relative h-44 w-full text-left bg-gradient-to-br from-[#2E1065] via-[#1E1B4B] to-[#0F172A] overflow-hidden group"
              >
                {(person.coverUrl || person.avatarUrl) && (
                  <img
                    src={person.coverUrl || person.avatarUrl}
                    alt={`${person.displayName} cover`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#131026] via-black/30 to-transparent" />
                <div className="absolute top-3 left-3 flex items-center gap-2 text-xs font-medium text-white bg-black/50 backdrop-blur-md px-2.5 py-1 rounded-lg">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      person.online ? 'bg-emerald-400' : 'bg-slate-400'
                    }`}
                  />
                  <span>{person.online ? 'Online' : formatRelativeTime(person.lastActiveAt)}</span>
                </div>
                {person.vipBadge && (
                  <span className="absolute top-3 right-3 text-xs font-semibold text-violet-200 bg-violet-950/80 px-2.5 py-1 rounded-lg">
                    {person.vipBadge}
                  </span>
                )}
                <div className="absolute bottom-3 left-4 right-4 flex items-end gap-3">
                  <Avatar
                    src={person.avatarUrl}
                    name={person.displayName}
                    size="md"
                    frame={person.profileFrame}
                  />
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold text-white truncate flex items-center gap-1.5">
                      <span className="truncate">{person.displayName}</span>
                      {person.isPremium && <VerifiedBlueBadge size="xs" />}
                    </h3>
                    <p className="text-xs text-violet-200 truncate">
                      @{person.username}
                      {person.customNickname ? ` · ${person.customNickname}` : ''}
                    </p>
                  </div>
                </div>
              </button>

              <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                    {person.bio || 'Exploring VIBE TRIBE.'}
                  </p>
                  <p className="text-xs text-slate-400 tabular-nums">
                    {person.followersCount} followers · {person.interests.slice(0, 3).join(' · ')}
                  </p>
                </div>

                {currentUser?.id !== person.id && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => handleFollow(person.id)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        person.isFollowing
                          ? 'bg-white/10 text-slate-200 hover:bg-white/15'
                          : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      }`}
                    >
                      {person.isFollowing ? t.following : t.follow}
                    </button>
                    <button
                      type="button"
                      onClick={() => void openFullProfile(person)}
                      className="flex-1 min-h-[40px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
                    >
                      Profile
                    </button>
                    {currentUser && canMessageBetweenUsers(person) && (
                      <button
                        type="button"
                        onClick={() => onStartChat(person.id)}
                        aria-label={`Message ${person.displayName}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Full-Screen Public Profile Modal (Coverless Full-Height Native Experience) */}
      {selectedProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedProfile.displayName} profile`}
          data-testid="user-profile-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A0817]/95 backdrop-blur-md md:p-4"
        >
          <div className="w-full h-[100dvh] md:max-w-4xl md:h-[94dvh] md:rounded-3xl bg-[#0B0A1A] md:border md:border-white/10 overflow-y-auto text-white shadow-2xl">
            {/* Sticky Clean Native Top Bar (No Cover Clutter) */}
            <div
              style={{ paddingTop: 'max(0.65rem, var(--vt-safe-top))' }}
              className="sticky top-0 z-20 px-4 sm:px-6 pb-3 bg-[#0B0A1A]/95 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedProfile(null)}
                  aria-label="Back from profile"
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-white flex items-center justify-center shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <span className="font-display text-base sm:text-lg font-bold text-white truncate">
                  @{selectedProfile.username}
                </span>
                {selectedProfile.isPremium && <VerifiedBlueBadge size="sm" />}
              </div>
              <button
                type="button"
                onClick={() => setSelectedProfile(null)}
                aria-label="Close profile dialog"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 sm:px-6 py-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <Avatar
                  src={selectedProfile.avatarUrl}
                  name={selectedProfile.displayName}
                  size="xl"
                  frame={selectedProfile.profileFrame}
                  online={selectedProfile.online}
                />
                {currentUser?.id !== selectedProfile.id && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleFollow(selectedProfile.id)}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold transition-colors ${
                        selectedProfile.isFollowing
                          ? 'bg-white/15 hover:bg-white/20 text-white'
                          : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      }`}
                    >
                      {selectedProfile.isFollowing ? t.following : t.follow}
                    </button>
                    {currentUser && canMessageBetweenUsers(selectedProfile) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProfile(null);
                          onStartChat(selectedProfile.id);
                        }}
                        className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                      >
                        Message
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div>
                <h3 className="font-display text-xl font-bold flex items-center gap-2 flex-wrap">
                  <span>{selectedProfile.displayName}</span>
                  {selectedProfile.isPremium && <VerifiedBlueBadge size="md" />}
                  {selectedProfile.vipBadge && (
                    <span className="text-xs font-medium text-violet-300 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> {selectedProfile.vipBadge}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-400">
                  @{selectedProfile.username} ·{' '}
                  {selectedProfile.profilePrivacy === 'friends' ? 'Followers Only' : 'Public Profile'}
                </p>
              </div>

              {selectedProfile.bio && (
                <p className="text-sm text-slate-200 leading-relaxed">{selectedProfile.bio}</p>
              )}

              {selectedProfile.bioLinks && selectedProfile.bioLinks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedProfile.bioLinks.map((lnk, idx) => (
                    <a
                      key={`${lnk.url}-${idx}`}
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/15 border border-violet-400/25 text-xs font-medium text-violet-200 hover:bg-violet-500/25 hover:text-white transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{lnk.label}</span>
                    </a>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-4 gap-2 py-2.5 px-3 rounded-2xl bg-[#0D0A1B] border border-white/10 text-center">
                <div>
                  <p className="text-sm font-bold text-white tabular-nums">{totalPostsCount}</p>
                  <p className="text-[11px] text-slate-400">Posts</p>
                </div>
                <div>
                  <p className="text-sm font-bold text-white tabular-nums">{totalReelsCount}</p>
                  <p className="text-[11px] text-slate-400">Reels</p>
                </div>
                <button
                  type="button"
                  data-testid="explore-followers-btn"
                  onClick={() => setConnectionsModalTab('followers')}
                  className="rounded-xl py-1 hover:bg-white/10 transition-colors"
                >
                  <p className="text-sm font-bold text-white tabular-nums">{selectedProfile.followersCount}</p>
                  <p className="text-[11px] text-slate-400">Followers</p>
                </button>
                <button
                  type="button"
                  data-testid="explore-following-btn"
                  onClick={() => setConnectionsModalTab('following')}
                  className="rounded-xl py-1 hover:bg-white/10 transition-colors"
                >
                  <p className="text-sm font-bold text-white tabular-nums">{selectedProfile.followingCount}</p>
                  <p className="text-[11px] text-slate-400">Following</p>
                </button>
              </div>

              {currentUser?.id !== selectedProfile.id && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleBlock(selectedProfile.id)}
                    className="flex-1 min-h-[38px] rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    {t.block}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      setReportTarget(selectedProfile);
                    }}
                    className="flex-1 min-h-[38px] rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    {t.report}
                  </button>
                </div>
              )}

              {/* Posts & Reels Uploaded By This User */}
              <div className="pt-3 border-t border-white/10 space-y-3" data-testid="user-profile-uploads">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-sm font-bold text-white">
                    Posts &amp; Reels by @{selectedProfile.username}
                  </h4>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D0A1B] border border-white/10 text-[11px]">
                    {(['all', 'posts', 'reels'] as const).map((tabKey) => (
                      <button
                        key={tabKey}
                        type="button"
                        onClick={() => setProfileMediaTab(tabKey)}
                        className={`px-2.5 py-1 rounded-lg font-medium flex items-center gap-1 ${
                          profileMediaTab === tabKey
                            ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {tabKey === 'reels' && <Film className="w-3 h-3" />}
                        {tabKey === 'posts' && <ImageIcon className="w-3 h-3" />}
                        <span>{tabKey === 'all' ? 'All' : tabKey === 'posts' ? 'Posts' : 'Reels'}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {profilePostsLoading ? (
                  <div className="space-y-3">
                    {[1, 2].map((i) => (
                      <div key={i} className="h-44 rounded-2xl bg-[#0D0A1B] animate-pulse border border-white/5" />
                    ))}
                  </div>
                ) : visibleProfilePosts.length === 0 ? (
                  <div className="rounded-2xl bg-[#0D0A1B] border border-white/5 py-8 text-center text-xs text-slate-400">
                    {profileMediaTab === 'reels'
                      ? `@${selectedProfile.username} hasn't uploaded any Reels yet.`
                      : `@${selectedProfile.username} hasn't uploaded any Posts yet.`}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {visibleProfilePosts.map((post) => {
                      const isReelItem = Boolean(post.isReel || post.mediaType === 'video');
                      const commentsOpen = Boolean(expandedComments[post.id]);
                      const commentsList = commentsByPost[post.id] || [];
                      return (
                        <article
                          key={post.id}
                          className="rounded-2xl bg-[#0D0A1B] border border-white/10 overflow-hidden"
                        >
                          <div className="px-3.5 py-2.5 flex items-center justify-between text-xs border-b border-white/5">
                            <span className="font-semibold text-white flex items-center gap-1.5">
                              {isReelItem ? (
                                <Film className="w-3.5 h-3.5 text-pink-400" />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5 text-violet-400" />
                              )}
                              <span>{isReelItem ? 'Reel' : 'Post'}</span>
                              <span className="text-slate-400 font-normal">
                                · {formatRelativeTime(post.createdAt)}
                              </span>
                            </span>
                            <div className="flex items-center gap-2">
                              {post.isPromotion && post.promoUrl && <PromotionReelBadge />}
                              {post.filterName && (
                                <span className="text-[10px] text-violet-300 bg-violet-500/10 px-2 py-0.5 rounded-md">
                                  {post.filterName}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setFullscreenPost(post)}
                                aria-label="Open post full screen"
                                className="min-h-[30px] px-2 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white flex items-center gap-1 text-[11px]"
                              >
                                <Maximize2 className="w-3 h-3" />
                                <span>Full Screen</span>
                              </button>
                            </div>
                          </div>

                          {post.mediaUrl && (
                            <div
                              onClick={() => setFullscreenPost(post)}
                              className="bg-black max-h-[65dvh] flex items-center justify-center overflow-hidden cursor-pointer relative group"
                            >
                              {post.mediaType === 'video' ? (
                                <video
                                  src={post.mediaUrl}
                                  controls
                                  playsInline
                                  className="w-full max-h-[65dvh] object-contain"
                                />
                              ) : (
                                <img
                                  src={post.mediaUrl}
                                  alt={post.caption || 'Uploaded post'}
                                  referrerPolicy="no-referrer"
                                  className="w-full max-h-[65dvh] object-contain group-hover:scale-[1.01] transition-transform"
                                />
                              )}
                            </div>
                          )}

                          <div className="p-3.5 space-y-2.5">
                            {post.isPromotion && post.promoUrl && (
                              <PromotionProductCta
                                promoUrl={post.promoUrl}
                                promoLabel={post.promoLabel}
                                variant="compact"
                              />
                            )}
                            {post.caption && (
                              <div className="text-xs text-slate-100 leading-relaxed">
                                <RichMediaTextRenderer text={post.caption} compact />
                              </div>
                            )}

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleLikeProfilePost(post.id)}
                                aria-label={`Like ${isReelItem ? 'reel' : 'post'} by @${selectedProfile.username}`}
                                className={`min-h-[34px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                                  post.likedByMe
                                    ? 'bg-pink-500/20 text-pink-300'
                                    : 'bg-white/5 text-slate-200 hover:text-white'
                                }`}
                              >
                                <Heart className={`w-3.5 h-3.5 ${post.likedByMe ? 'fill-pink-400 text-pink-400' : ''}`} />
                                <span className="tabular-nums">{post.likesCount}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleComments(post.id)}
                                aria-label={`Comment on ${isReelItem ? 'reel' : 'post'} by @${selectedProfile.username}`}
                                className={`min-h-[34px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-colors ${
                                  commentsOpen
                                    ? 'bg-violet-500/25 text-violet-200 border border-violet-400/30'
                                    : 'bg-white/5 text-slate-200 hover:text-white'
                                }`}
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span className="tabular-nums">{post.commentsCount}</span>
                              </button>
                            </div>

                            {!commentsOpen && post.recentComments && post.recentComments.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleToggleComments(post.id)}
                                className="w-full text-left p-2 rounded-xl bg-[#141028] border border-white/5 text-[11px] text-slate-300 hover:text-white"
                              >
                                <span className="font-semibold text-white mr-1">
                                  @{post.recentComments[0].author.username}
                                </span>
                                {post.recentComments[0].text}
                              </button>
                            )}

                            {commentsOpen && (
                              <div className="pt-2 border-t border-white/10 space-y-2">
                                {loadingCommentsPost === post.id && !commentsByPost[post.id] ? (
                                  <p className="text-[11px] text-slate-400">Loading comments...</p>
                                ) : commentsList.length === 0 ? (
                                  <p className="text-[11px] text-slate-400">
                                    No comments yet. Be the first to comment!
                                  </p>
                                ) : (
                                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                                    {commentsList.map((cmt) => {
                                      const canDelete = Boolean(
                                        currentUser &&
                                          (currentUser.id === cmt.userId ||
                                            currentUser.id === post.userId ||
                                            currentUser.role === 'owner')
                                      );
                                      return (
                                        <div
                                          key={cmt.id}
                                          className="p-2 rounded-xl bg-[#141028] border border-white/5 flex items-start justify-between gap-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <button
                                                type="button"
                                                onClick={() => void openFullProfile(cmt.userId)}
                                                className="font-semibold text-white hover:text-pink-300 inline-flex items-center gap-1"
                                              >
                                                @{cmt.author.username}
                                                {cmt.author.isPremium && <VerifiedBlueBadge size="xs" />}
                                              </button>
                                              {cmt.isPinned && (
                                                <span className="inline-flex items-center gap-0.5 text-[10px] text-pink-300">
                                                  <Pin className="w-2.5 h-2.5" /> Pinned
                                                </span>
                                              )}
                                              <span className="text-[10px] text-slate-400">
                                                · {formatRelativeTime(cmt.createdAt)}
                                              </span>
                                            </div>
                                            <div className="text-slate-200 mt-0.5 break-words">
                                              <RichMediaTextRenderer text={cmt.text} compact />
                                            </div>
                                          </div>
                                          {canDelete && (
                                            <button
                                              type="button"
                                              onClick={() => void handleDeleteComment(post.id, cmt.id)}
                                              aria-label="Delete comment"
                                              className="p-1 text-slate-400 hover:text-rose-300 shrink-0"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                <form
                                  onSubmit={(e) => void handleAddComment(e, post.id)}
                                  className="flex items-center gap-2 pt-1"
                                >
                                  <input
                                    type="text"
                                    value={commentDrafts[post.id] || ''}
                                    onChange={(e) =>
                                      setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                                    }
                                    placeholder={
                                      currentUser
                                        ? `Comment on @${selectedProfile.username}'s ${isReelItem ? 'reel' : 'post'}...`
                                        : 'Sign in to comment...'
                                    }
                                    className="flex-1 h-9 px-3 rounded-xl bg-[#141028] border border-white/10 text-xs text-white placeholder:text-slate-500"
                                  />
                                  <button
                                    type="submit"
                                    disabled={postingCommentId === post.id}
                                    aria-label="Post comment"
                                    className="h-9 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                  </button>
                                </form>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Viewer for Clicked Post / Reel Inside Any User Profile */}
      {fullscreenPost && selectedProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-screen user post viewer"
          data-testid="explore-post-fullscreen"
          className="fixed inset-0 z-[75] w-screen h-[100dvh] bg-black text-white flex flex-col overflow-hidden"
        >
          <div
            style={{ paddingTop: 'max(0.65rem, var(--vt-safe-top))' }}
            className="px-3 sm:px-6 pb-2.5 border-b border-white/10 bg-[#0A0817]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setFullscreenPost(null)}
                aria-label="Back to user profile"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <Avatar
                src={selectedProfile.avatarUrl}
                name={selectedProfile.displayName}
                size="sm"
                frame={selectedProfile.profileFrame}
              />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-white truncate">
                  @{selectedProfile.username}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {fullscreenPost.isReel || fullscreenPost.mediaType === 'video' ? 'Reel' : 'Post'} ·{' '}
                  {formatRelativeTime(fullscreenPost.createdAt)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {visibleProfilePosts.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = visibleProfilePosts.findIndex((p) => p.id === fullscreenPost.id);
                      const prev =
                        visibleProfilePosts[(idx - 1 + visibleProfilePosts.length) % visibleProfilePosts.length];
                      if (prev) setFullscreenPost(prev);
                    }}
                    aria-label="Previous user post"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = visibleProfilePosts.findIndex((p) => p.id === fullscreenPost.id);
                      const next = visibleProfilePosts[(idx + 1) % visibleProfilePosts.length];
                      if (next) setFullscreenPost(next);
                    }}
                    aria-label="Next user post"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setFullscreenPost(null)}
                aria-label="Close full-screen viewer"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 bg-black flex items-center justify-center relative overflow-hidden">
            {fullscreenPost.mediaUrl ? (
              fullscreenPost.mediaType === 'video' ? (
                <video
                  key={fullscreenPost.id}
                  src={fullscreenPost.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  loop
                  className="w-full h-full object-contain"
                />
              ) : (
                <img
                  src={fullscreenPost.mediaUrl}
                  alt={fullscreenPost.caption || 'Post'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              )
            ) : (
              <div className="w-full h-full flex items-center justify-center p-6 sm:p-10 bg-gradient-to-br from-[#1C1438] via-[#0B0918] to-black">
                <p className="max-w-xl text-center text-base sm:text-xl font-medium text-white leading-relaxed whitespace-pre-wrap">
                  {fullscreenPost.caption}
                </p>
              </div>
            )}

            {fullscreenPost.songTitle && (
              <div className="absolute bottom-3 left-3 right-3 sm:left-5 sm:right-auto max-w-sm">
                <button
                  type="button"
                  onClick={() =>
                    vibeSongPlayer.toggle(`explore-post-${fullscreenPost.id}`, {
                      songTitle: fullscreenPost.songTitle,
                      songArtist: fullscreenPost.songArtist,
                      songUrl: fullscreenPost.songUrl,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 hover:bg-black/90 backdrop-blur-md border border-white/20 text-[11px] font-medium text-pink-200 max-w-full cursor-pointer"
                >
                  {playingSongKey === `explore-post-${fullscreenPost.id}` ? (
                    <Square className="w-3 h-3 text-pink-400 shrink-0" />
                  ) : (
                    <Play className="w-3 h-3 text-pink-400 shrink-0" />
                  )}
                  <Music2 className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                  <span className="truncate">
                    {fullscreenPost.songTitle}
                    {fullscreenPost.songArtist ? ` · ${fullscreenPost.songArtist}` : ''}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div
            style={{ paddingBottom: 'max(0.85rem, var(--vt-safe-bottom))' }}
            className="px-4 sm:px-6 pt-3 border-t border-white/10 bg-[#0A0817]/95 space-y-2 shrink-0"
          >
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void handleLikeProfilePost(fullscreenPost.id)}
                className={`min-h-[38px] px-3.5 rounded-xl flex items-center gap-1.5 text-xs font-semibold ${
                  fullscreenPost.likedByMe
                    ? 'bg-pink-500/20 text-pink-300'
                    : 'bg-white/10 text-slate-200'
                }`}
              >
                <Heart className={`w-4 h-4 ${fullscreenPost.likedByMe ? 'fill-pink-400 text-pink-400' : ''}`} />
                <span className="tabular-nums">{fullscreenPost.likesCount}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const pid = fullscreenPost.id;
                  setFullscreenPost(null);
                  handleToggleComments(pid);
                }}
                className="min-h-[38px] px-3.5 rounded-xl bg-white/10 text-slate-200 flex items-center gap-1.5 text-xs font-medium"
              >
                <MessageCircle className="w-4 h-4" />
                <span className="tabular-nums">{fullscreenPost.commentsCount} Comments</span>
              </button>
            </div>
            {fullscreenPost.isPromotion && fullscreenPost.promoUrl && (
              <div className="flex items-center gap-2 flex-wrap">
                <PromotionReelBadge />
                <div className="flex-1 min-w-[220px] max-w-md">
                  <PromotionProductCta
                    promoUrl={fullscreenPost.promoUrl}
                    promoLabel={fullscreenPost.promoLabel}
                    variant="compact"
                  />
                </div>
              </div>
            )}
            {fullscreenPost.caption && fullscreenPost.mediaUrl && (
              <p className="text-xs sm:text-sm text-slate-200 max-h-20 overflow-y-auto leading-relaxed">
                <span className="font-semibold text-white mr-1.5">@{selectedProfile.username}</span>
                {fullscreenPost.caption}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Report User Modal */}
      {reportTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report Account"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/10 p-6 text-white space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">Report @{reportTarget.username}</h3>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                aria-label="Close report modal"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="report-reason" className="block text-xs text-slate-300 mb-1">
                Reason
              </label>
              <select
                id="report-reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
              >
                <option>Harassment or spam</option>
                <option>Impersonation</option>
                <option>Inappropriate media</option>
                <option>Scam or suspicious activity</option>
              </select>
            </div>
            <div>
              <label htmlFor="report-details" className="block text-xs text-slate-300 mb-1">
                Additional context
              </label>
              <textarea
                id="report-details"
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Describe the issue..."
                className="w-full p-3 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold text-white"
            >
              Submit Report
            </button>
          </form>
        </div>
      )}

      {selectedProfile && (
        <FollowConnectionsModal
          open={Boolean(connectionsModalTab)}
          userId={selectedProfile.id}
          username={selectedProfile.username}
          displayName={selectedProfile.displayName}
          initialTab={connectionsModalTab || 'followers'}
          currentUser={currentUser}
          onClose={() => setConnectionsModalTab(null)}
          onOpenProfile={(uid) => {
            setConnectionsModalTab(null);
            openFullProfile(uid);
          }}
          onFollowChanged={(targetId, isNowFollowing) => {
            setUsers((prev) =>
              prev.map((u) =>
                u.id === targetId
                  ? {
                      ...u,
                      isFollowing: isNowFollowing,
                      followersCount: Math.max(0, u.followersCount + (isNowFollowing ? 1 : -1)),
                    }
                  : u
              )
            );
            onRefreshFeed?.();
          }}
          onRequireAuth={onRequireAuth}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
