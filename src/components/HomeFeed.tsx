import { useEffect, useState } from 'react';
import {
  Camera,
  Heart,
  Plus,
  Users,
  Download,
  MessageCircle,
  TrendingUp,
  Pin,
  PinOff,
  Trash2,
  Send,
  Share2,
  Music2,
  Volume2,
  VolumeX,
  UserPlus,
  Check,
  AtSign,
  PlusCircle,
  Sparkles,
  Bookmark,
  MoreHorizontal,
  Archive,
  EyeOff,
  MessageSquareOff,
  Pencil,
} from 'lucide-react';
import type { TranslationKeys } from '../lib/i18n';
import { formatSongLabel } from '../lib/music';
import type {
  AppNotification,
  CommunityItem,
  FeedPost,
  PostComment,
  StoryItem,
  UserProfile,
} from '../types/vibe';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { SuggestedFollowersStrip } from './SuggestedFollowersStrip';
import { MediaLibraryPicker, RichMediaTextRenderer } from './MediaLibraryPicker';
import { NotificationCategoryBadge } from './NotificationsPanel';
import { formatNotificationActorHandle } from '../lib/notifications';
import { vibeSongPlayer } from '../utils/audioPlayer';
import { apiFetch, formatRelativeTime, triggerDeviceDownload } from '../utils/api';
import { registerChildBackHandler } from '../lib/backNavigation';
import { PromotionProductCta, PromotionReelBadge } from './PromotionProductCta';

interface HomeFeedProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  onlineCount: number;
  stories: StoryItem[];
  posts: FeedPost[];
  communities: CommunityItem[];
  newFriends: UserProfile[];
  notifications: AppNotification[];
  onOpenStory: (storyId: string) => void;
  onOpenCreateStory: (preselectedFiles?: File[]) => void;
  onAddReelToStory?: (post: FeedPost) => void;
  onOpenUserProfile?: (userId: string) => void;
  onNavigate: (tab: 'reels' | 'explore' | 'camera' | 'chats' | 'profile' | 'store') => void;
  onSharePost: (post: FeedPost) => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  highlightedPostId?: string | null;
  isLoading?: boolean;
}

const INTEREST_TOPICS = [
  'All Vibes',
  'Photography',
  'Design',
  'Indie Music',
  'Travel',
  'Cafes',
  'Cinema',
];

export function HomeFeed({
  t,
  currentUser,
  onlineCount,
  stories,
  posts,
  communities,
  newFriends,
  notifications,
  onOpenStory,
  onOpenCreateStory,
  onAddReelToStory,
  onOpenUserProfile,
  onNavigate,
  onSharePost,
  onRefresh,
  onNotify,
  onRequireAuth,
  highlightedPostId,
  isLoading = false,
}: HomeFeedProps) {
  const [selectedInterest, setSelectedInterest] = useState('All Vibes');
  const [playingKey, setPlayingKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());

  // Post & Reel Comments + Pinning + GIF/Meme/Emoji Picker state
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [loadingCommentsPost, setLoadingCommentsPost] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [submittingCommentPost, setSubmittingCommentPost] = useState<string | null>(null);
  const [replyingToComment, setReplyingToComment] = useState<Record<string, { id: string; username: string } | null>>({});
  const [mediaPickerTarget, setMediaPickerTarget] = useState<{ kind: 'comment'; postId: string } | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
  const [postMetaMap, setPostMetaMap] = useState<
    Record<
      string,
      { isPinned: boolean; hideLikes: boolean; commentsDisabled: boolean; isArchived: boolean; editedAt: number }
    >
  >({});
  const [openMenuPostId, setOpenMenuPostId] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editCaptionDraft, setEditCaptionDraft] = useState('');
  const [heartBurstPostId, setHeartBurstPostId] = useState<string | null>(null);
  const [commentLikesMap, setCommentLikesMap] = useState<Record<string, { count: number; likedByMe: boolean }>>({});
  const isPremium = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');

  useEffect(() => {
    apiFetch<{ meta: Record<string, { isPinned: boolean; hideLikes: boolean; commentsDisabled: boolean; isArchived: boolean; editedAt: number }> }>('/api/ig/posts-meta')
      .then((res) => setPostMetaMap(res.meta || {}))
      .catch(() => undefined);
  }, [posts.length]);

  useEffect(() => {
    if (!currentUser) {
      setSavedPostIds(new Set());
      return;
    }
    apiFetch<{ savedIds: string[] }>('/api/ig/saved/ids')
      .then((res) => setSavedPostIds(new Set(res.savedIds || [])))
      .catch(() => undefined);
  }, [currentUser?.id, posts.length]);

  async function handleToggleSavePost(postId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ saved: boolean }>(`/api/ig/saved/${postId}`, {
        method: 'POST',
        body: JSON.stringify({ action: 'toggle' }),
      });
      setSavedPostIds((prev) => {
        const next = new Set(prev);
        if (res.saved) next.add(postId);
        else next.delete(postId);
        return next;
      });
      onNotify(res.saved ? 'Saved to your collection!' : 'Removed from Saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save post');
    }
  }

  async function handlePatchPostControl(
    postId: string,
    patch: { caption?: string; isPinned?: boolean; hideLikes?: boolean; commentsDisabled?: boolean; isArchived?: boolean }
  ) {
    try {
      const res = await apiFetch<{
        post: { id: string; isPinned: boolean; hideLikes: boolean; commentsDisabled: boolean; isArchived: boolean; editedAt: number };
      }>(`/api/ig/posts/${postId}/controls`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setPostMetaMap((prev) => ({
        ...prev,
        [postId]: {
          isPinned: res.post.isPinned,
          hideLikes: res.post.hideLikes,
          commentsDisabled: res.post.commentsDisabled,
          isArchived: res.post.isArchived,
          editedAt: res.post.editedAt,
        },
      }));
      setOpenMenuPostId(null);
      setEditingPostId(null);
      if (patch.isArchived || patch.caption !== undefined) onRefresh();
      onNotify(
        patch.isArchived
          ? 'Post moved to Archive.'
          : patch.isPinned === true
            ? 'Post pinned to profile!'
            : patch.isPinned === false
              ? 'Post unpinned.'
              : 'Post updated!'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update post');
    }
  }

  async function handleToggleCommentLike(commentId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ likedByMe: boolean; count: number }>(`/api/ig/comments/${commentId}/like`, {
        method: 'POST',
      });
      setCommentLikesMap((prev) => ({
        ...prev,
        [commentId]: { count: res.count, likedByMe: res.likedByMe },
      }));
    } catch {
      // Non-fatal
    }
  }

  useEffect(() => {
    if (!highlightedPostId) return;
    const el = document.getElementById(`feed-post-${highlightedPostId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedPostId, posts.length]);

  useEffect(() => {
    return vibeSongPlayer.subscribe(setPlayingKey);
  }, []);

  useEffect(() => {
    return registerChildBackHandler(() => {
      if (mediaPickerTarget) {
        setMediaPickerTarget(null);
        return true;
      }
      return false;
    });
  }, [mediaPickerTarget]);

  async function loadPostComments(postId: string) {
    setLoadingCommentsPost(postId);
    try {
      const [res, likesRes] = await Promise.all([
        apiFetch<{ comments: PostComment[] }>(`/api/social/posts/${postId}/comments`),
        apiFetch<{ likes: Record<string, { count: number; likedByMe: boolean }> }>(`/api/ig/comments/likes/${postId}`).catch(() => ({ likes: {} })),
      ]);
      setCommentsByPost((prev) => ({ ...prev, [postId]: res.comments }));
      if (likesRes.likes) {
        setCommentLikesMap((prev) => ({ ...prev, ...likesRes.likes }));
      }
    } catch {
      // Ignore
    } finally {
      setLoadingCommentsPost(null);
    }
  }

  function handleToggleComments(postId: string) {
    const nextOpen = !expandedComments[postId];
    setExpandedComments((prev) => ({ ...prev, [postId]: nextOpen }));
    if (nextOpen) {
      loadPostComments(postId);
    }
  }

  async function handleSubmitComment(e: React.FormEvent, postId: string) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const text = (commentInputs[postId] || '').trim();
    if (!text) return;
    const replyTarget = replyingToComment[postId];
    setSubmittingCommentPost(postId);
    try {
      await apiFetch<{ comment: PostComment; commentsCount: number }>(
        `/api/social/posts/${postId}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ text, parentCommentId: replyTarget?.id || '' }),
        }
      );
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
      setReplyingToComment((prev) => ({ ...prev, [postId]: null }));
      await loadPostComments(postId);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to post comment');
    } finally {
      setSubmittingCommentPost(null);
    }
  }

  async function handleTogglePinComment(postId: string, commentId: string) {
    try {
      const res = await apiFetch<{ pinned: boolean }>(
        `/api/social/posts/${postId}/comments/${commentId}/pin`,
        { method: 'POST' }
      );
      onNotify(res.pinned ? 'Comment pinned to top!' : 'Comment unpinned.');
      await loadPostComments(postId);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to pin comment');
    }
  }

  async function handleDeleteComment(postId: string, commentId: string) {
    try {
      await apiFetch(`/api/social/posts/${postId}/comments/${commentId}`, {
        method: 'DELETE',
      });
      await loadPostComments(postId);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete comment');
    }
  }

  async function handleLike(postId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch(`/api/social/posts/${postId}/like`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to like post');
    }
  }

  async function handleFollowCreator(targetUserId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/social/users/${targetUserId}/follow`, {
        method: 'POST',
      });
      onNotify(res.following ? 'Following creator!' : 'Unfollowed creator');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update follow status');
    }
  }

  async function handleDeletePost(postId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setDeletingPostId(postId);
    try {
      await apiFetch(`/api/social/posts/${postId}`, { method: 'DELETE' });
      setConfirmDeletePostId(null);
      onNotify('Post deleted.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete post');
    } finally {
      setDeletingPostId(null);
    }
  }

  async function handleJoinCommunity(commId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ joined: boolean }>(`/api/social/communities/${commId}/join`, {
        method: 'POST',
      });
      onNotify(res.joined ? 'Joined community!' : 'Left community.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed');
    }
  }

  const filteredPosts =
    selectedInterest === 'All Vibes'
      ? posts
      : posts.filter(
          (p) =>
            p.caption.toLowerCase().includes(selectedInterest.toLowerCase()) ||
            p.filterName.toLowerCase().includes(selectedInterest.toLowerCase()) ||
            (p.songTitle || '').toLowerCase().includes(selectedInterest.toLowerCase())
        );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6">
      {/* Main Feed Column */}
      <div className="xl:col-span-8 space-y-3 sm:space-y-4">
        {/* Clean Instagram-Style Stories Strip directly at the top of Home */}
        <section aria-label={t.stories} className="pb-2.5 border-b border-white/10">
          <div className="flex items-center gap-3.5 overflow-x-auto pb-1">
            <button
              type="button"
              data-testid="home-your-story-btn"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                onOpenCreateStory();
              }}
              aria-label="Add to Your Story from Gallery"
              className="shrink-0 flex flex-col items-center gap-1.5 group"
            >
              <div className="relative w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full p-[2px] bg-white/15 group-hover:bg-gradient-to-tr group-hover:from-[#8B5CF6] group-hover:to-[#EC4899] transition-colors">
                <div className="w-full h-full rounded-full bg-[#0B0A1A] flex items-center justify-center overflow-hidden">
                  <Avatar
                    src={currentUser?.avatarUrl}
                    name={currentUser?.displayName || 'You'}
                    size="lg"
                  />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] border-2 border-[#0B0A1A] text-white flex items-center justify-center shadow">
                  <Plus className="w-3.5 h-3.5" />
                </span>
              </div>
              <span className="text-[11px] font-medium text-slate-200 max-w-[70px] truncate">
                Your Story
              </span>
            </button>

            {stories.map((story) => {
              const isConnected =
                story.connectionRelation === 'following' ||
                story.connectionRelation === 'follower' ||
                story.connectionRelation === 'you';
              return (
                <button
                  key={story.id}
                  type="button"
                  onClick={() => onOpenStory(story.id)}
                  className="shrink-0 flex flex-col items-center gap-1.5 group"
                >
                  <div
                    className={`p-[2.5px] rounded-full group-hover:scale-105 transition-transform ${
                      isConnected
                        ? 'bg-gradient-to-tr from-[#8B5CF6] via-pink-500 to-amber-400'
                        : 'bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600'
                    }`}
                  >
                    <div className="rounded-full bg-[#0B0A1A] p-[2px]">
                      <Avatar
                        src={story.author.avatarUrl}
                        name={story.author.displayName}
                        size="lg"
                      />
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-200 max-w-[72px] truncate">
                    {story.connectionRelation === 'you' ? 'You' : `@${story.author.username}`}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Trending Filter Row */}
        <section aria-label={t.interests} className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 flex-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white shrink-0 pr-1">
              <TrendingUp className="w-3.5 h-3.5 text-pink-400" />
              {t.trendingPosts}
            </span>
            {INTEREST_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => setSelectedInterest(topic)}
                className={`min-h-[32px] px-3 rounded-xl text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedInterest === topic
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                    : 'bg-[#131026] border border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {topic}
              </button>
            ))}
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0 tabular-nums">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            {onlineCount} {t.onlineNow}
          </span>
        </section>

        {/* Instagram-Style Suggested Followers (Mobile + Desktop) */}
        <SuggestedFollowersStrip
          currentUserId={currentUser?.id || null}
          onRequireAuth={onRequireAuth}
          onOpenUserProfile={onOpenUserProfile}
          onSeeAll={() => onNavigate('explore')}
          onNotify={onNotify}
          onFollowChanged={onRefresh}
        />

        {/* Full Instagram-Style Trending Feed Immediately Below Stories */}
        <section className="space-y-5">
          {filteredPosts.length === 0 && isLoading ? (
            <div data-testid="feed-loading-skeletons" className="space-y-5">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="-mx-4 sm:mx-0 sm:rounded-3xl bg-[#131026] border-y sm:border border-white/10 overflow-hidden shadow-lg p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-white/10 animate-pulse" />
                      <div className="space-y-1.5">
                        <div className="w-28 h-3 rounded-full bg-white/15 animate-pulse" />
                        <div className="w-20 h-2.5 rounded-full bg-white/10 animate-pulse" />
                      </div>
                    </div>
                    <div className="w-16 h-7 rounded-xl bg-white/10 animate-pulse" />
                  </div>
                  <div className="h-64 sm:h-72 rounded-2xl bg-gradient-to-br from-white/5 via-violet-500/10 to-pink-500/5 animate-pulse flex flex-col items-center justify-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#8B5CF6]/40 to-[#EC4899]/40 flex items-center justify-center animate-pulse">
                      <Sparkles className="w-5 h-5 text-violet-200/80" />
                    </div>
                    <div className="w-36 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] animate-vibe-progress" />
                    </div>
                    <p className="text-xs font-medium text-violet-200/75">
                      Loading your live feed...
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="rounded-3xl bg-[#131026] border border-white/10 p-8 text-center">
              <p className="text-sm text-slate-300">No posts match this interest filter yet.</p>
            </div>
          ) : (
            filteredPosts.map((post) => {
              const songLabel = formatSongLabel(post.songTitle, post.songArtist);
              const songPlaying = playingKey === `post-${post.id}`;

              return (
                <article
                  key={post.id}
                  id={`feed-post-${post.id}`}
                  className={`-mx-4 sm:mx-0 sm:rounded-3xl bg-[#131026] border-y sm:border overflow-hidden shadow-lg ${
                    highlightedPostId === post.id
                      ? 'border-pink-400 ring-2 ring-pink-500/40'
                      : 'border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between px-4 sm:px-5 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile?.(post.userId)}
                        aria-label={`View @${post.author.username} profile`}
                        className="p-[2px] rounded-full bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] hover:scale-105 transition-transform shrink-0"
                      >
                        <div className="rounded-full bg-[#131026] p-[1.5px]">
                          <Avatar
                            src={post.author.avatarUrl}
                            name={post.author.displayName}
                            size="sm"
                          />
                        </div>
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenUserProfile?.(post.userId)}
                            className="text-sm font-semibold text-white hover:text-pink-200 transition-colors truncate text-left"
                          >
                            {post.author.displayName}
                          </button>
                          {post.author.isPremium && <VerifiedBlueBadge size="xs" />}
                          {post.author.customNickname && (
                            <span className="text-[11px] font-medium text-violet-200 bg-violet-500/15 border border-violet-400/25 px-1.5 py-0.5 rounded-md truncate max-w-[140px]">
                              {post.author.customNickname}
                            </span>
                          )}
                          {post.author.vipBadge && (
                            <span className="text-[11px] font-semibold text-pink-300">
                              · {post.author.vipBadge}
                            </span>
                          )}
                        </div>
                        {songLabel ? (
                          <button
                            type="button"
                            onClick={() =>
                              vibeSongPlayer.toggle(`post-${post.id}`, {
                                songTitle: post.songTitle,
                                songArtist: post.songArtist,
                                songUrl: post.songUrl,
                              })
                            }
                            className="text-[11px] text-pink-300 hover:text-white flex items-center gap-1 truncate max-w-[230px] sm:max-w-xs"
                          >
                            <Music2 className="w-3 h-3 shrink-0" />
                            <span className="truncate">{songLabel}</span>
                            {songPlaying ? (
                              <Volume2 className="w-3 h-3 shrink-0 text-emerald-300" />
                            ) : (
                              <VolumeX className="w-3 h-3 shrink-0 opacity-70" />
                            )}
                          </button>
                        ) : (
                          <p className="text-[11px] text-slate-400">
                            <button
                              type="button"
                              onClick={() => onOpenUserProfile?.(post.userId)}
                              className="hover:text-pink-200 font-medium transition-colors"
                            >
                              @{post.author.username}
                            </button>{' '}
                            · {formatRelativeTime(post.createdAt)} ·{' '}
                            {post.mediaType === 'video' ? 'Reel · ' : ''}
                            {post.filterName}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {currentUser?.id !== post.userId && (
                        <button
                          type="button"
                          onClick={() => handleFollowCreator(post.userId)}
                          className={`min-h-[32px] px-3 rounded-xl text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                            post.author.isFollowing
                              ? 'bg-white/10 text-slate-200 hover:bg-white/15 border border-white/10'
                              : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                          }`}
                        >
                          {post.author.isFollowing ? (
                            <>
                              <Check className="w-3 h-3" /> {t.following}
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3 h-3" /> {t.follow}
                            </>
                          )}
                        </button>
                      )}
                      {post.isPromotion && post.promoUrl && <PromotionReelBadge />}
                      {post.isTrending && (
                        <span className="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-400/25 text-[10px] font-semibold text-violet-200 shrink-0">
                          Trending
                        </span>
                      )}
                      {postMetaMap[post.id]?.isPinned && (
                        <span className="px-2 py-0.5 rounded-md bg-pink-500/15 border border-pink-400/25 text-[10px] font-semibold text-pink-200 inline-flex items-center gap-0.5 shrink-0">
                          <Pin className="w-2.5 h-2.5" /> Pinned
                        </span>
                      )}
                      {currentUser && (currentUser.id === post.userId || currentUser.role === 'owner') && (
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            aria-label="Post options"
                            onClick={() => setOpenMenuPostId((cur) => (cur === post.id ? null : post.id))}
                            className="min-h-[32px] min-w-[32px] rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                          {openMenuPostId === post.id && (
                            <div className="absolute right-0 top-9 z-30 w-48 rounded-2xl bg-[#16122B] border border-white/15 shadow-2xl p-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPostId(post.id);
                                  setEditCaptionDraft(post.caption || '');
                                  setOpenMenuPostId(null);
                                }}
                                className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-left text-slate-100 flex items-center gap-2"
                              >
                                <Pencil className="w-3.5 h-3.5" /> Edit caption
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handlePatchPostControl(post.id, { isPinned: !postMetaMap[post.id]?.isPinned })
                                }
                                className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-left text-slate-100 flex items-center gap-2"
                              >
                                <Pin className="w-3.5 h-3.5" />
                                {postMetaMap[post.id]?.isPinned ? 'Unpin from profile' : 'Pin to profile'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handlePatchPostControl(post.id, { hideLikes: !postMetaMap[post.id]?.hideLikes })
                                }
                                className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-left text-slate-100 flex items-center gap-2"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                                {postMetaMap[post.id]?.hideLikes ? 'Show like count' : 'Hide like count'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handlePatchPostControl(post.id, {
                                    commentsDisabled: !postMetaMap[post.id]?.commentsDisabled,
                                  })
                                }
                                className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-left text-slate-100 flex items-center gap-2"
                              >
                                <MessageSquareOff className="w-3.5 h-3.5" />
                                {postMetaMap[post.id]?.commentsDisabled ? 'Turn on comments' : 'Turn off comments'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePatchPostControl(post.id, { isArchived: true })}
                                className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-left text-amber-200 flex items-center gap-2"
                              >
                                <Archive className="w-3.5 h-3.5" /> Archive post
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuPostId(null);
                                  setConfirmDeletePostId(post.id);
                                }}
                                className="w-full px-3 py-2 rounded-xl hover:bg-rose-500/20 text-left text-rose-300 flex items-center gap-2"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete post
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      {currentUser && (currentUser.id === post.userId || currentUser.role === 'owner') && confirmDeletePostId === post.id && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={deletingPostId === post.id}
                            onClick={() => handleDeletePost(post.id)}
                            className="min-h-[30px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-[11px] font-semibold text-white disabled:opacity-50"
                          >
                            {deletingPostId === post.id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(null)}
                            className="min-h-[30px] px-2 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] text-slate-200"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {post.mediaUrl && (
                    <div
                      onDoubleClick={() => {
                        if (!post.likedByMe) void handleLike(post.id);
                        setHeartBurstPostId(post.id);
                        window.setTimeout(() => setHeartBurstPostId((cur) => (cur === post.id ? null : cur)), 750);
                      }}
                      className="relative bg-black aspect-[4/5] sm:aspect-[16/11] overflow-hidden select-none"
                    >
                      {post.mediaType === 'video' ? (
                        <video src={post.mediaUrl} controls className="w-full h-full object-contain" />
                      ) : (
                        <img
                          src={post.mediaUrl}
                          alt={post.caption || 'Post image'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                      {heartBurstPostId === post.id && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <Heart className="w-24 h-24 text-white fill-pink-500 drop-shadow-[0_0_24px_rgba(236,72,153,0.9)] animate-ping" />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="px-4 sm:px-5 py-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleLike(post.id)}
                          aria-label={`Like post by @${post.author.username}`}
                          className={`min-h-[38px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                            post.likedByMe
                              ? 'bg-pink-500/20 text-pink-300'
                              : 'bg-white/5 text-slate-200 hover:text-white'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${post.likedByMe ? 'fill-pink-400 text-pink-400' : ''}`} />
                          {!postMetaMap[post.id]?.hideLikes && (
                            <span className="tabular-nums">{post.likesCount}</span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleComments(post.id)}
                          aria-label={`Comments on post by @${post.author.username}`}
                          aria-expanded={Boolean(expandedComments[post.id])}
                          className={`min-h-[38px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-colors ${
                            expandedComments[post.id]
                              ? 'bg-violet-500/25 text-violet-200 border border-violet-400/30'
                              : 'bg-white/5 text-slate-200 hover:text-white'
                          }`}
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span className="tabular-nums">{post.commentsCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSharePost(post)}
                          aria-label={`Share post by @${post.author.username}`}
                          className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition-colors"
                        >
                          <Share2 className="w-4 h-4" />
                          <span className="tabular-nums">{post.sharesCount || 0}</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`bookmark-post-${post.id}`}
                          onClick={() => handleToggleSavePost(post.id)}
                          aria-label={savedPostIds.has(post.id) ? 'Remove bookmark' : 'Save post to collection'}
                          className={`min-h-[38px] px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium transition-colors ${
                            savedPostIds.has(post.id)
                              ? 'bg-pink-500/20 text-pink-200 border border-pink-400/30'
                              : 'bg-white/5 text-slate-200 hover:text-white'
                          }`}
                        >
                          <Bookmark className={`w-4 h-4 ${savedPostIds.has(post.id) ? 'fill-pink-400 text-pink-400' : ''}`} />
                        </button>
                      </div>

                      {post.mediaUrl && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onAddReelToStory && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!currentUser) {
                                  onRequireAuth();
                                  return;
                                }
                                onAddReelToStory(post);
                              }}
                              aria-label={`Add @${post.author.username}'s post to your Story`}
                              className="min-h-[38px] px-3 rounded-xl bg-pink-500/15 hover:bg-pink-500/25 border border-pink-400/30 text-xs font-semibold text-pink-200 hover:text-white flex items-center gap-1.5 transition-colors"
                            >
                              <PlusCircle className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Add to Story</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              triggerDeviceDownload(
                                post.mediaUrl,
                                `vibetribe-${post.author.username}-${post.id}.jpg`
                              )
                                .then(() => onNotify(t.savedNotice))
                                .catch((e) => onNotify(e.message))
                            }
                            className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 hover:text-white flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Save</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {post.isPromotion && post.promoUrl && (
                      <PromotionProductCta
                        promoUrl={post.promoUrl}
                        promoLabel={post.promoLabel}
                        variant="card"
                      />
                    )}

                    <div className="text-sm text-slate-100 leading-relaxed pt-0.5">
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile?.(post.userId)}
                        className="font-semibold text-white hover:text-pink-200 transition-colors mr-2"
                      >
                        @{post.author.username}
                      </button>
                      <div className="mt-1">
                        {editingPostId === post.id ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editCaptionDraft}
                              onChange={(e) => setEditCaptionDraft(e.target.value)}
                              className="flex-1 h-9 px-3 rounded-xl bg-[#0B0918] border border-white/15 text-xs text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handlePatchPostControl(post.id, { caption: editCaptionDraft })}
                              className="h-9 px-3 rounded-xl bg-pink-500 text-xs font-semibold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPostId(null)}
                              className="h-9 px-2.5 rounded-xl bg-white/10 text-xs text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <RichMediaTextRenderer text={post.caption} />
                            {Boolean(postMetaMap[post.id]?.editedAt) && (
                              <span className="text-[10px] text-slate-400 ml-1">(edited)</span>
                            )}
                          </>
                        )}
                      </div>
                      {post.taggedUsers && post.taggedUsers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          {post.taggedUsers.map((tag) => (
                            <button
                              key={tag.id}
                              type="button"
                              onClick={() => onOpenUserProfile?.(tag.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-violet-500/15 border border-violet-400/30 text-[11px] font-medium text-violet-200 hover:text-white hover:border-pink-400/50 transition-colors"
                            >
                              <AtSign className="w-3 h-3 text-pink-300" />
                              <span>{tag.username}</span>
                              {tag.isPremium && <VerifiedBlueBadge size="xs" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Always Readable Inline Comments Preview (visible to everyone) */}
                    {!expandedComments[post.id] && (post.recentComments?.length || post.pinnedComment) && (
                      <div className="space-y-1.5 pt-0.5">
                        {(post.recentComments && post.recentComments.length > 0
                          ? post.recentComments.slice(0, 2)
                          : post.pinnedComment
                            ? [post.pinnedComment]
                            : []
                        ).map((cmt) => (
                          <div
                            key={cmt.id}
                            className={`w-full text-left p-2.5 rounded-xl text-xs flex items-start gap-2 transition-colors ${
                              cmt.isPinned
                                ? 'bg-violet-500/10 border border-violet-400/20 text-slate-200 hover:bg-violet-500/15'
                                : 'bg-[#0B0918] border border-white/5 text-slate-300 hover:bg-white/5'
                            }`}
                          >
                            {cmt.isPinned && <Pin className="w-3.5 h-3.5 text-pink-300 shrink-0 mt-0.5" />}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {cmt.isPinned && (
                                  <span className="font-semibold text-pink-300">Pinned</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onOpenUserProfile?.(cmt.userId)}
                                  className="font-semibold text-white hover:text-pink-200 inline-flex items-center gap-1 transition-colors"
                                >
                                  @{cmt.author.username}
                                  {cmt.author.isPremium && <VerifiedBlueBadge size="xs" />}
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleToggleComments(post.id)}
                                className="w-full text-left text-slate-300 break-words mt-0.5"
                              >
                                <RichMediaTextRenderer text={cmt.text} compact />
                              </button>
                            </div>
                          </div>
                        ))}
                        {post.commentsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleToggleComments(post.id)}
                            className="text-[11px] font-medium text-violet-300 hover:text-white px-1"
                          >
                            View all {post.commentsCount} comments
                          </button>
                        )}
                      </div>
                    )}

                    {/* Expandable Instagram-style Comments & Comment Pinning Section */}
                    {expandedComments[post.id] && (
                      <div className="pt-3 mt-2 border-t border-white/10 space-y-3">
                        {loadingCommentsPost === post.id && !commentsByPost[post.id] ? (
                          <p className="text-xs text-slate-400">Loading comments...</p>
                        ) : (commentsByPost[post.id] || []).length === 0 ? (
                          <p className="text-xs text-slate-400">
                            No comments yet. Be the first to comment on this {post.mediaType === 'video' ? 'reel' : 'post'}!
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                            {(commentsByPost[post.id] || []).map((cmt) => {
                              const canPin = Boolean(
                                currentUser && (currentUser.id === post.userId || currentUser.role === 'owner')
                              );
                              const canDelete = Boolean(
                                currentUser &&
                                  (currentUser.id === cmt.userId ||
                                    currentUser.id === post.userId ||
                                    currentUser.role === 'owner')
                              );
                              return (
                                <div
                                  key={cmt.id}
                                  className={`p-2.5 rounded-xl flex items-start justify-between gap-2.5 text-xs ${
                                    cmt.parentCommentId ? 'ml-6 border-l-2 border-l-violet-400/50 ' : ''
                                  }${
                                    cmt.isPinned
                                      ? 'bg-violet-500/15 border border-violet-400/30'
                                      : 'bg-[#0B0918] border border-white/5'
                                  }`}
                                >
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => onOpenUserProfile?.(cmt.userId)}
                                      aria-label={`View @${cmt.author.username} profile`}
                                      className="shrink-0 hover:scale-105 transition-transform"
                                    >
                                      <Avatar
                                        src={cmt.author.avatarUrl}
                                        name={cmt.author.displayName}
                                        size="xs"
                                      />
                                    </button>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => onOpenUserProfile?.(cmt.userId)}
                                          className="font-semibold text-white hover:text-pink-200 inline-flex items-center gap-1 transition-colors"
                                        >
                                          @{cmt.author.username}
                                          {cmt.author.isPremium && <VerifiedBlueBadge size="xs" />}
                                        </button>
                                        {cmt.isPinned && (
                                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-pink-300">
                                            <Pin className="w-3 h-3" /> Pinned
                                          </span>
                                        )}
                                        <span className="text-[10px] text-slate-400">
                                          · {formatRelativeTime(cmt.createdAt)}
                                        </span>
                                      </div>
                                      <div className="text-slate-200 mt-0.5 leading-relaxed break-words">
                                        <RichMediaTextRenderer text={cmt.text} compact />
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyingToComment((prev) => ({
                                          ...prev,
                                          [post.id]: { id: cmt.id, username: cmt.author.username },
                                        }));
                                        setCommentInputs((prev) => {
                                          const cur = prev[post.id] || '';
                                          return cur.startsWith(`@${cmt.author.username} `)
                                            ? prev
                                            : { ...prev, [post.id]: `@${cmt.author.username} ${cur}` };
                                        });
                                      }}
                                      aria-label={`Reply to @${cmt.author.username}`}
                                      className="px-1.5 py-1 rounded-lg text-[10px] font-medium text-slate-400 hover:text-violet-200 hover:bg-white/10 transition-colors"
                                    >
                                      Reply
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleCommentLike(cmt.id)}
                                      aria-label="Like comment"
                                      className={`px-1.5 py-1 rounded-lg inline-flex items-center gap-1 text-[10px] transition-colors ${
                                        commentLikesMap[cmt.id]?.likedByMe
                                          ? 'text-pink-400 bg-pink-500/15'
                                          : 'text-slate-400 hover:text-white hover:bg-white/10'
                                      }`}
                                    >
                                      <Heart className={`w-3 h-3 ${commentLikesMap[cmt.id]?.likedByMe ? 'fill-pink-400' : ''}`} />
                                      {(commentLikesMap[cmt.id]?.count || 0) > 0 && (
                                        <span className="tabular-nums">{commentLikesMap[cmt.id]?.count}</span>
                                      )}
                                    </button>
                                    {canPin && (
                                      <button
                                        type="button"
                                        onClick={() => handleTogglePinComment(post.id, cmt.id)}
                                        title={cmt.isPinned ? 'Unpin comment' : 'Pin comment'}
                                        aria-label={cmt.isPinned ? 'Unpin comment' : 'Pin comment'}
                                        className={`p-1.5 rounded-lg transition-colors ${
                                          cmt.isPinned
                                            ? 'text-pink-300 bg-pink-500/20 hover:bg-pink-500/30'
                                            : 'text-slate-400 hover:text-white hover:bg-white/10'
                                        }`}
                                      >
                                        {cmt.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                                      </button>
                                    )}
                                    {canDelete && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteComment(post.id, cmt.id)}
                                        title="Delete comment"
                                        aria-label="Delete comment"
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {postMetaMap[post.id]?.commentsDisabled ? (
                          <div className="px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-400 text-center">
                            Comments are turned off for this post.
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {replyingToComment[post.id] && (
                              <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-violet-500/15 border border-violet-400/25 text-[11px] text-violet-200">
                                <span>Replying to @{replyingToComment[post.id]?.username}</span>
                                <button
                                  type="button"
                                  onClick={() => setReplyingToComment((prev) => ({ ...prev, [post.id]: null }))}
                                  className="text-slate-300 hover:text-white"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                            <form
                              onSubmit={(e) => handleSubmitComment(e, post.id)}
                              className="flex items-center gap-2"
                            >
                            <button
                              type="button"
                              onClick={() => setMediaPickerTarget({ kind: 'comment', postId: post.id })}
                              aria-label="Insert GIF, Meme or Emoji"
                              className="h-9 px-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-violet-300 hover:text-white shrink-0"
                            >
                              GIF
                            </button>
                            <input
                              type="text"
                              value={commentInputs[post.id] || ''}
                              onChange={(e) =>
                                setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))
                              }
                              placeholder={
                                currentUser
                                  ? `Add a comment as @${currentUser.username}...`
                                  : 'Sign in to comment...'
                              }
                              aria-label="Write a comment"
                              className="flex-1 h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
                            />
                            <button
                              type="submit"
                              disabled={
                                submittingCommentPost === post.id ||
                                !(commentInputs[post.id] || '').trim()
                              }
                              className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1 disabled:opacity-40 shrink-0"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Post
                            </button>
                            </form>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      </div>

      {/* Right Discovery & Activity Rail */}
      <aside className="xl:col-span-4 space-y-6">
        <section className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white">{t.newFriends}</h3>
            <button
              type="button"
              onClick={() => onNavigate('explore')}
              className="text-xs font-medium text-violet-300 hover:text-white"
            >
              See all
            </button>
          </div>
          <div className="space-y-3">
            {newFriends.map((person) => (
              <div key={person.id} className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenUserProfile?.(person.id)}
                  className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 transition-opacity"
                >
                  <Avatar
                    src={person.avatarUrl}
                    name={person.displayName}
                    size="sm"
                    frame={person.profileFrame}
                    online={person.online}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate flex items-center gap-1">
                      <span className="truncate">{person.displayName}</span>
                      {person.isPremium && <VerifiedBlueBadge size="xs" />}
                    </p>
                    <p className="text-xs text-slate-400 truncate">@{person.username}</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleFollowCreator(person.id)}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                    person.isFollowing
                      ? 'bg-white/10 hover:bg-white/15 text-slate-200'
                      : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                  }`}
                >
                  {person.isFollowing ? t.following : t.follow}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-pink-400" />
              {t.communities}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('camera')}
              className="text-xs font-medium text-pink-300 hover:text-white flex items-center gap-1"
            >
              <Camera className="w-3.5 h-3.5" /> Snap Studio
            </button>
          </div>
          <div className="space-y-3">
            {communities.map((comm) => (
              <div
                key={comm.id}
                className="p-3.5 rounded-2xl bg-[#0D0A1B] border border-white/5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{comm.name}</p>
                  <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                    {comm.category} · {comm.memberCount.toLocaleString()} members
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleJoinCommunity(comm.id)}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-medium shrink-0 ${
                    comm.joined
                      ? 'bg-violet-500/25 text-violet-200 border border-violet-400/30'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {comm.joined ? 'Joined' : 'Join'}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-white">{t.recentActivity}</h3>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              Sign in or interact with posts, stories, and creators to see live activity updates here.
            </p>
          ) : (
            <div className="space-y-2.5">
              {notifications.slice(0, 6).map((n) => {
                const actorHandle = formatNotificationActorHandle(n);
                const actorId = n.actor?.id || n.actorId || (n.meta?.userId ? String(n.meta.userId) : '');
                return (
                  <div
                    key={n.id}
                    className="flex items-start gap-2.5 text-xs border-b border-white/5 pb-2.5 last:border-0 last:pb-0"
                  >
                    <div className="relative shrink-0 mt-0.5">
                      <Avatar
                        src={n.actor?.avatarUrl}
                        name={n.actor?.displayName || actorHandle || n.title}
                        size="xs"
                      />
                      <span className="absolute -bottom-1 -right-1 scale-75 origin-bottom-right">
                        <NotificationCategoryBadge type={n.type} />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {actorHandle && actorId ? (
                          <button
                            type="button"
                            onClick={() => onOpenUserProfile?.(actorId)}
                            className="font-semibold text-pink-200 hover:text-white truncate"
                          >
                            {actorHandle}
                          </button>
                        ) : (
                          <span className="font-medium text-white">{n.title}</span>
                        )}
                      </div>
                      <p className="text-slate-400 mt-0.5 break-words">{n.body}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </aside>

      <MediaLibraryPicker
        open={Boolean(mediaPickerTarget)}
        isPremium={isPremium}
        onClose={() => setMediaPickerTarget(null)}
        onOpenStore={() => onNavigate('store')}
        onSelectToken={(token) => {
          if (!mediaPickerTarget) return;
          const pid = mediaPickerTarget.postId;
          setCommentInputs((prev) => ({ ...prev, [pid]: `${prev[pid] || ''} ${token}`.trim() }));
          setMediaPickerTarget(null);
        }}
        onNotify={onNotify}
        currentUserLoggedIn={Boolean(currentUser)}
        onRequireAuth={onRequireAuth}
      />
    </div>
  );
}
