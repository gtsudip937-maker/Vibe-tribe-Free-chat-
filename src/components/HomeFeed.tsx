import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Heart,
  ImagePlus,
  Plus,
  Sparkles,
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
  Smile,
  X,
  AtSign,
  PlusCircle,
} from 'lucide-react';
import type { TranslationKeys } from '../lib/i18n';
import { formatSongLabel } from '../lib/music';
import type {
  AppNotification,
  CommunityItem,
  FeedPost,
  PostComment,
  StoryItem,
  UserMentionTag,
  UserProfile,
} from '../types/vibe';
import { Avatar } from './Avatar';
import { SongPicker, type SelectedSongValue } from './SongPicker';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { MediaLibraryPicker, RichMediaTextRenderer } from './MediaLibraryPicker';
import { PeopleTagPicker } from './PeopleTagPicker';
import { NotificationCategoryBadge } from './NotificationsPanel';
import { formatNotificationActorHandle } from '../lib/notifications';
import { vibeSongPlayer } from '../utils/audioPlayer';
import { apiFetch, formatRelativeTime, triggerDeviceDownload, uploadFilesToCloud } from '../utils/api';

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
}: HomeFeedProps) {
  const [selectedInterest, setSelectedInterest] = useState('All Vibes');
  const [composerOpen, setComposerOpen] = useState(false);
  const [caption, setCaption] = useState('');
  const [postFiles, setPostFiles] = useState<File[]>([]);
  const [postPreview, setPostPreview] = useState<string>('');
  const [postTaggedUsers, setPostTaggedUsers] = useState<UserMentionTag[]>([]);
  const [postSong, setPostSong] = useState<SelectedSongValue>({
    songTitle: '',
    songArtist: '',
    songUrl: '',
  });
  const [posting, setPosting] = useState(false);
  const [playingKey, setPlayingKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());
  const postFileInputRef = useRef<HTMLInputElement | null>(null);
  const storyFileInputRef = useRef<HTMLInputElement | null>(null);

  // Post & Reel Comments + Pinning + GIF/Meme/Emoji Picker state
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostComment[]>>({});
  const [loadingCommentsPost, setLoadingCommentsPost] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [submittingCommentPost, setSubmittingCommentPost] = useState<string | null>(null);
  const [mediaPickerTarget, setMediaPickerTarget] = useState<
    { kind: 'composer' } | { kind: 'comment'; postId: string } | null
  >(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const isPremium = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');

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

  async function loadPostComments(postId: string) {
    setLoadingCommentsPost(postId);
    try {
      const res = await apiFetch<{ comments: PostComment[] }>(`/api/social/posts/${postId}/comments`);
      setCommentsByPost((prev) => ({ ...prev, [postId]: res.comments }));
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
    setSubmittingCommentPost(postId);
    try {
      await apiFetch<{ comment: PostComment; commentsCount: number }>(
        `/api/social/posts/${postId}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ text }),
        }
      );
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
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

  async function handleAddFriend(userId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: userId }),
      });
      onNotify('Friend request sent.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send request');
    }
  }

  function handleSelectPostMedia(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;
    setPostFiles(selected);
    setPostPreview(URL.createObjectURL(selected[0]));
    setComposerOpen(true);
  }

  function handleOpenDirectGalleryPost() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setComposerOpen(true);
    postFileInputRef.current?.click();
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!caption.trim() && postFiles.length === 0) return;

    setPosting(true);
    try {
      let mediaUrl = '';
      let mediaType: 'image' | 'video' = 'image';
      if (postFiles.length > 0) {
        const up = await uploadFilesToCloud(postFiles, 'gallery', 'public');
        mediaUrl = up.items[0].url;
        mediaType = up.items[0].mediaType === 'video' ? 'video' : 'image';
      }
      await apiFetch('/api/social/posts', {
        method: 'POST',
        body: JSON.stringify({
          caption,
          mediaUrl,
          mediaType,
          filterName: 'Natural Glow',
          taggedUserIds: postTaggedUsers.map((u) => u.id),
          songTitle: postSong.songTitle,
          songArtist: postSong.songArtist,
          songUrl: postSong.songUrl,
        }),
      });
      setCaption('');
      setPostFiles([]);
      setPostPreview('');
      setPostTaggedUsers([]);
      setPostSong({ songTitle: '', songArtist: '', songUrl: '' });
      setComposerOpen(false);
      vibeSongPlayer.stop();
      onNotify('Post published to VIBE TRIBE!');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to publish post');
    } finally {
      setPosting(false);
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
          <input
            ref={storyFileInputRef}
            type="file"
            accept="image/*,video/*"
            multiple
            onChange={(e) => {
              const selected = Array.from(e.target.files || []);
              e.target.value = '';
              if (selected.length > 0) {
                onOpenCreateStory(selected);
              }
            }}
            className="sr-only"
          />
          <div className="flex items-center gap-3.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                if (storyFileInputRef.current) {
                  storyFileInputRef.current.click();
                } else {
                  onOpenCreateStory();
                }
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
                story.connectionRelation === 'friend' ||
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

        {/* Compact Quick Post Bar (opens Phone Gallery / Storage directly or expands composer) */}
        <section className="rounded-2xl bg-[#131026] border border-white/10 px-3.5 py-2.5">
          <input
            ref={postFileInputRef}
            type="file"
            accept="image/*,video/*"
            multiple
            onChange={handleSelectPostMedia}
            className="sr-only"
          />

          {!composerOpen ? (
            <div className="flex items-center gap-2.5">
              <Avatar
                src={currentUser?.avatarUrl}
                name={currentUser?.displayName || 'Guest'}
                size="xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    onRequireAuth();
                    return;
                  }
                  setComposerOpen(true);
                }}
                className="flex-1 h-9 px-3.5 rounded-xl bg-[#0B0918] border border-white/10 text-left text-xs text-slate-400 hover:text-white truncate transition-colors"
              >
                Share a photo, reel, or song vibe...
              </button>
              <button
                type="button"
                onClick={handleOpenDirectGalleryPost}
                className="h-9 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Gallery</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleCreatePost} className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Create Post</span>
                <button
                  type="button"
                  onClick={() => {
                    setComposerOpen(false);
                    setPostFiles([]);
                    setPostPreview('');
                    setPostTaggedUsers([]);
                  }}
                  aria-label="Collapse post composer"
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-start gap-3">
                <Avatar
                  src={currentUser?.avatarUrl}
                  name={currentUser?.displayName || 'Guest'}
                  size="sm"
                />
                <textarea
                  rows={2}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Write a caption for your post... Use @username to tag friends"
                  className="flex-1 bg-[#0B0918] border border-white/10 rounded-2xl px-3.5 py-2 text-sm text-white placeholder:text-slate-500 resize-none"
                />
              </div>

              {postPreview && (
                <div className="relative rounded-2xl overflow-hidden max-h-64 bg-black">
                  {postFiles[0]?.type.startsWith('video/') ? (
                    <video src={postPreview} controls className="max-h-64 mx-auto" />
                  ) : (
                    <img src={postPreview} alt="Upload preview" className="max-h-64 w-full object-cover" />
                  )}
                </div>
              )}

              <PeopleTagPicker
                label="Tag Friends / People (@username)"
                selected={postTaggedUsers}
                onChange={setPostTaggedUsers}
                placeholder="Search @username to tag..."
              />

              <SongPicker
                value={postSong}
                onChange={setPostSong}
                onNotify={onNotify}
                compact
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => postFileInputRef.current?.click()}
                    className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                  >
                    <ImagePlus className="w-4 h-4 text-violet-300" />
                    <span>{postPreview ? 'Change Media' : 'Open Gallery'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaPickerTarget({ kind: 'composer' })}
                    className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                  >
                    <Smile className="w-4 h-4 text-amber-300" />
                    <span>GIF / Meme / Emoji</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('camera')}
                    className="min-h-[38px] px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                  >
                    <Sparkles className="w-4 h-4 text-pink-300" />
                    <span>Studio Filters</span>
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={posting || (!caption.trim() && postFiles.length === 0)}
                  className="min-h-[38px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-40"
                >
                  {posting ? 'Posting...' : 'Post Vibe'}
                </button>
              </div>
            </form>
          )}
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

        {/* Full Instagram-Style Trending Feed Immediately Below Stories */}
        <section className="space-y-5">
          {filteredPosts.length === 0 ? (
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
                      <div className="p-[2px] rounded-full bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899]">
                        <div className="rounded-full bg-[#131026] p-[1.5px]">
                          <Avatar
                            src={post.author.avatarUrl}
                            name={post.author.displayName}
                            size="sm"
                          />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-semibold text-white truncate">
                            {post.author.displayName}
                          </p>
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
                            @{post.author.username} · {formatRelativeTime(post.createdAt)} ·{' '}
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
                      {post.isTrending && (
                        <span className="px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-400/25 text-[10px] font-semibold text-violet-200 shrink-0">
                          Trending
                        </span>
                      )}
                      {currentUser && (currentUser.id === post.userId || currentUser.role === 'owner') && (
                        confirmDeletePostId === post.id ? (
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
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(post.id)}
                            aria-label={`Delete post by @${post.author.username}`}
                            title="Delete post"
                            className="min-h-[32px] min-w-[32px] rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 flex items-center justify-center transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {post.mediaUrl && (
                    <div className="relative bg-black aspect-[4/5] sm:aspect-[16/11] overflow-hidden">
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
                          <span className="tabular-nums">{post.likesCount}</span>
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

                    <div className="text-sm text-slate-100 leading-relaxed pt-0.5">
                      <span className="font-semibold text-white mr-2">@{post.author.username}</span>
                      <div className="mt-1">
                        <RichMediaTextRenderer text={post.caption} />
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
                          <button
                            key={cmt.id}
                            type="button"
                            onClick={() => handleToggleComments(post.id)}
                            className={`w-full text-left p-2.5 rounded-xl text-xs flex items-start gap-2 transition-colors ${
                              cmt.isPinned
                                ? 'bg-violet-500/10 border border-violet-400/20 text-slate-200 hover:bg-violet-500/15'
                                : 'bg-[#0B0918] border border-white/5 text-slate-300 hover:bg-white/5'
                            }`}
                          >
                            {cmt.isPinned && <Pin className="w-3.5 h-3.5 text-pink-300 shrink-0 mt-0.5" />}
                            <div className="min-w-0">
                              {cmt.isPinned && (
                                <span className="font-semibold text-pink-300 mr-1.5">Pinned</span>
                              )}
                              <span className="font-semibold text-white mr-1.5 inline-flex items-center gap-1">
                                @{cmt.author.username}
                                {cmt.author.isPremium && <VerifiedBlueBadge size="xs" />}
                              </span>
                              <div className="text-slate-300 break-words mt-0.5">
                                <RichMediaTextRenderer text={cmt.text} compact />
                              </div>
                            </div>
                          </button>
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
                                    cmt.isPinned
                                      ? 'bg-violet-500/15 border border-violet-400/30'
                                      : 'bg-[#0B0918] border border-white/5'
                                  }`}
                                >
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    <Avatar
                                      src={cmt.author.avatarUrl}
                                      name={cmt.author.displayName}
                                      size="xs"
                                    />
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold text-white inline-flex items-center gap-1">
                                          @{cmt.author.username}
                                          {cmt.author.isPremium && <VerifiedBlueBadge size="xs" />}
                                        </span>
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
                <div className="flex items-center gap-2.5 min-w-0">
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
                </div>
                <button
                  type="button"
                  onClick={() => handleAddFriend(person.id)}
                  className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-violet-500/30 text-xs font-medium text-white shrink-0"
                >
                  {t.addFriend}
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
              Sign in or interact with posts, stories, and friends to see live activity updates here.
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
          if (mediaPickerTarget.kind === 'composer') {
            setCaption((prev) => `${prev} ${token}`.trim());
          } else {
            const pid = mediaPickerTarget.postId;
            setCommentInputs((prev) => ({ ...prev, [pid]: `${prev[pid] || ''} ${token}`.trim() }));
          }
          setMediaPickerTarget(null);
        }}
        onNotify={onNotify}
        currentUserLoggedIn={Boolean(currentUser)}
        onRequireAuth={onRequireAuth}
      />
    </div>
  );
}
