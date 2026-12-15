import { useEffect, useRef, useState } from 'react';
import {
  Film,
  Heart,
  MessageCircle,
  Share2,
  Download,
  Plus,
  Send,
  Pin,
  PinOff,
  Trash2,
  Volume2,
  VolumeX,
  Upload,
  Sparkles,
  Camera,
  Music2,
  UserPlus,
  Check,
  X,
  ArrowLeft,
  LayoutGrid,
  Maximize2,
  Play,
  ChevronUp,
  ChevronDown,
  PlusCircle,
  AtSign,
} from 'lucide-react';
import type { TranslationKeys } from '../lib/i18n';
import { formatSongLabel } from '../lib/music';
import {
  ALL_CATALOG_FILTERS,
  FILTER_CATEGORIES,
  buildCanvasFilterString,
  canUseFilter,
} from '../lib/filters';
import type { FeedPost, MediaAsset, PostComment, UserMentionTag, UserProfile } from '../types/vibe';
import { Avatar } from './Avatar';
import { SongPicker, type SelectedSongValue } from './SongPicker';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { MediaLibraryPicker, RichMediaTextRenderer } from './MediaLibraryPicker';
import { PeopleTagPicker } from './PeopleTagPicker';
import { vibeSongPlayer } from '../utils/audioPlayer';
import {
  apiFetch,
  formatRelativeTime,
  triggerDeviceDownload,
  uploadFilesToCloud,
} from '../utils/api';
import { registerChildBackHandler } from '../lib/backNavigation';
import {
  readSessionReelsMuted,
  resolveReelPlaybackAudioState,
  saveSessionReelsMuted,
} from '../lib/reelsAudio';
import {
  canCreatePromotionReel,
  sanitizePromoLabel,
  validatePromotionLink,
} from '../lib/promoReels';
import { PromotionReelControls } from './PromotionReelControls';
import { PromotionProductCta, PromotionReelBadge } from './PromotionProductCta';

interface ReelsFeedProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  posts: FeedPost[];
  focusedReelId?: string | null;
  onClearFocusedReel?: () => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  onSharePost: (post: FeedPost) => void;
  onAddReelToStory?: (reel: FeedPost) => void;
  onOpenUserProfile?: (userId: string) => void;
  onOpenStudio: () => void;
  onOpenProGallery?: () => void;
  onFullscreenChange?: (fullscreen: boolean) => void;
  onBack?: () => void;
}

export function ReelsFeed({
  t,
  currentUser,
  posts,
  focusedReelId,
  onClearFocusedReel,
  onRefresh,
  onNotify,
  onRequireAuth,
  onSharePost,
  onAddReelToStory,
  onOpenUserProfile,
  onOpenStudio,
  onOpenProGallery,
  onFullscreenChange,
  onBack,
}: ReelsFeedProps) {
  const [isFullScreen, setIsFullScreen] = useState(true);
  const [activeReelIndex, setActiveReelIndex] = useState(0);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const gridVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const programmaticScrollUntilRef = useRef<number>(0);

  const [reelTab, setReelTab] = useState<'all' | 'videos' | 'promo' | 'mine'>('all');
  const [reelsMuted, setReelsMuted] = useState<boolean>(() => readSessionReelsMuted());
  const [playingKey, setPlayingKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());

  // Inline Reel Uploader Drawer + Direct Storage Picker
  const [uploaderOpen, setUploaderOpen] = useState(false);
  const [reelFiles, setReelFiles] = useState<File[]>([]);
  const [reelPreview, setReelPreview] = useState('');
  const [recentPickedMedia, setRecentPickedMedia] = useState<MediaAsset | null>(null);
  const [reelCaption, setReelCaption] = useState('');
  const [reelFilter, setReelFilter] = useState('Cinematic');
  const [reelFilterCat, setReelFilterCat] = useState<string>('All');
  const [reelSong, setReelSong] = useState<SelectedSongValue>({
    songTitle: '',
    songArtist: '',
    songUrl: '',
  });
  const [reelTaggedUsers, setReelTaggedUsers] = useState<UserMentionTag[]>([]);
  const [isPromotionReel, setIsPromotionReel] = useState(false);
  const [promoUrl, setPromoUrl] = useState('');
  const [promoLabel, setPromoLabel] = useState('Shop Product');
  const [uploading, setUploading] = useState(false);
  const directReelVideoInputRef = useRef<HTMLInputElement | null>(null);
  const directReelPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Readable Comments Sheet / Panel per Reel + GIF/Meme/Emoji Picker
  const [openCommentsReelId, setOpenCommentsReelId] = useState<string | null>(null);
  const [commentsByReel, setCommentsByReel] = useState<Record<string, PostComment[]>>({});
  const [loadingComments, setLoadingComments] = useState<string | null>(null);
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [submittingComment, setSubmittingComment] = useState(false);
  const [mediaPickerReelId, setMediaPickerReelId] = useState<string | null>(null);
  const [confirmDeleteReelId, setConfirmDeleteReelId] = useState<string | null>(null);
  const [deletingReelId, setDeletingReelId] = useState<string | null>(null);
  const isPremium = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');

  useEffect(() => {
    onFullscreenChange?.(isFullScreen);
  }, [isFullScreen, onFullscreenChange]);

  useEffect(() => {
    return () => {
      onFullscreenChange?.(false);
      if (vibeSongPlayer.getPlayingKey()?.startsWith('reel-')) {
        vibeSongPlayer.stop();
      }
    };
  }, [onFullscreenChange]);

  useEffect(() => {
    return vibeSongPlayer.subscribe(setPlayingKey);
  }, []);

  useEffect(() => {
    return registerChildBackHandler(() => {
      if (mediaPickerReelId) {
        setMediaPickerReelId(null);
        return true;
      }
      if (openCommentsReelId) {
        setOpenCommentsReelId(null);
        return true;
      }
      if (confirmDeleteReelId) {
        setConfirmDeleteReelId(null);
        return true;
      }
      if (uploaderOpen) {
        setUploaderOpen(false);
        return true;
      }
      return false;
    });
  }, [mediaPickerReelId, openCommentsReelId, confirmDeleteReelId, uploaderOpen]);

  const allReels = posts.filter((p) => Boolean(p.isReel || p.mediaType === 'video' || p.mediaUrl));
  const promoReelsCount = allReels.filter((r) => Boolean(r.isPromotion && r.promoUrl)).length;
  const visibleReels = allReels.filter((r) => {
    if (reelTab === 'videos') return r.mediaType === 'video';
    if (reelTab === 'promo') return Boolean(r.isPromotion && r.promoUrl);
    if (reelTab === 'mine') return Boolean(currentUser && r.userId === currentUser.id);
    return true;
  });

  useEffect(() => {
    if (visibleReels.length > 0 && activeReelIndex >= visibleReels.length) {
      setActiveReelIndex(0);
    }
  }, [visibleReels.length, activeReelIndex]);

  useEffect(() => {
    if (!focusedReelId) return;
    setReelTab('all');
    const idx = allReels.findIndex((r) => r.id === focusedReelId);
    if (idx >= 0) {
      setIsFullScreen(true);
      setActiveReelIndex(idx);
      programmaticScrollUntilRef.current = Date.now() + 250;
      const syncScroll = () => {
        const el = scrollContainerRef.current;
        if (!el) return;
        const slide = el.querySelector<HTMLElement>(`[data-reel-id="${focusedReelId}"]`);
        const targetTop = slide ? slide.offsetTop : idx * (el.clientHeight || window.innerHeight);
        el.scrollTop = targetTop;
      };
      requestAnimationFrame(() => {
        syncScroll();
        window.setTimeout(syncScroll, 60);
      });
    }
    onClearFocusedReel?.();
  }, [focusedReelId, allReels.length]);

  useEffect(() => {
    if (!isFullScreen || !scrollContainerRef.current) return;
    const el = scrollContainerRef.current;
    const h = el.clientHeight || window.innerHeight;
    if (h > 0 && Math.abs(el.scrollTop - activeReelIndex * h) > 12) {
      programmaticScrollUntilRef.current = Date.now() + 200;
      el.scrollTop = activeReelIndex * h;
    }
  }, [isFullScreen]);

  useEffect(() => {
    if (!isFullScreen) {
      Object.values(videoRefs.current).forEach((vid) => {
        if (vid) {
          vid.pause();
          vid.muted = true;
        }
      });
      if (vibeSongPlayer.getPlayingKey()?.startsWith('reel-')) {
        vibeSongPlayer.stop();
      }
      return;
    }

    let activeSongReel: FeedPost | null = null;

    visibleReels.forEach((reel, idx) => {
      const isActive = idx === activeReelIndex;
      const isPaused = Boolean(pausedMap[reel.id]);
      const hasSong = Boolean(reel.songUrl || reel.songTitle);
      const audioState = resolveReelPlaybackAudioState({
        isActive,
        isPaused,
        isFullScreen,
        reelsMuted,
        hasVideo: reel.mediaType === 'video',
        hasSong,
      });

      if (audioState.shouldPlaySong) {
        activeSongReel = reel;
      }

      const vid = videoRefs.current[reel.id];
      if (!vid) return;

      vid.muted = audioState.videoMuted;
      if (!audioState.videoMuted) {
        vid.volume = 1;
      }

      if (audioState.shouldPlayVideo) {
        const playPromise = vid.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // If browser autoplay policy blocks unmuted playback on initial load before user gesture,
            // keep the video playing muted instead of stalling playback.
            if (!vid.muted) {
              vid.muted = true;
              setReelsMuted(true);
              saveSessionReelsMuted(true);
              vid.play().catch(() => {});
            }
          });
        }
      } else {
        vid.pause();
      }
    });

    if (activeSongReel) {
      const targetReel = activeSongReel as FeedPost;
      const targetKey = `reel-${targetReel.id}`;
      if (vibeSongPlayer.getPlayingKey() !== targetKey) {
        vibeSongPlayer.play(targetKey, {
          songTitle: targetReel.songTitle,
          songArtist: targetReel.songArtist,
          songUrl: targetReel.songUrl,
        });
      }
    } else if (vibeSongPlayer.getPlayingKey()?.startsWith('reel-')) {
      vibeSongPlayer.stop();
    }
  }, [isFullScreen, activeReelIndex, visibleReels, pausedMap, reelsMuted]);

  useEffect(() => {
    Object.values(gridVideoRefs.current).forEach((vid) => {
      if (!vid) return;
      vid.muted = reelsMuted;
      if (!reelsMuted) {
        vid.volume = 1;
      }
    });
  }, [reelsMuted, isFullScreen, visibleReels]);

  function handleToggleReelsSound(targetReel?: FeedPost) {
    const nextMuted = !reelsMuted;
    setReelsMuted(nextMuted);
    saveSessionReelsMuted(nextMuted);

    const activeReel = targetReel || visibleReels[activeReelIndex];
    if (activeReel) {
      const fsVid = videoRefs.current[activeReel.id];
      if (fsVid) {
        fsVid.muted = nextMuted;
        if (!nextMuted) {
          fsVid.volume = 1;
          if (!pausedMap[activeReel.id]) {
            fsVid.play().catch(() => {});
          }
        }
      }
      const gridVid = gridVideoRefs.current[activeReel.id];
      if (gridVid) {
        gridVid.muted = nextMuted;
        if (!nextMuted) {
          gridVid.volume = 1;
        }
      }
      if (activeReel.songUrl || activeReel.songTitle) {
        const key = `reel-${activeReel.id}`;
        if (!nextMuted && !pausedMap[activeReel.id]) {
          vibeSongPlayer.play(key, {
            songTitle: activeReel.songTitle,
            songArtist: activeReel.songArtist,
            songUrl: activeReel.songUrl,
          });
        } else if (nextMuted && vibeSongPlayer.getPlayingKey()?.startsWith('reel-')) {
          vibeSongPlayer.stop();
        }
      }
    }
  }

  function scrollToReelIndex(idx: number) {
    const clamped = Math.max(0, Math.min(idx, visibleReels.length - 1));
    setActiveReelIndex(clamped);
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({ top: clamped * (el.clientHeight || window.innerHeight), behavior: 'smooth' });
    }
  }

  function handleSelectMedia(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (!selected.length) return;
    setRecentPickedMedia(null);
    setReelFiles(selected);
    setReelPreview(URL.createObjectURL(selected[0]));
    setIsFullScreen(false);
    setUploaderOpen(true);
  }

  function handleOpenDirectReelPicker() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setIsFullScreen(false);
    if (onOpenProGallery) {
      onOpenProGallery();
      return;
    }
    setUploaderOpen(true);
  }

  async function handlePublishReel(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (reelFiles.length === 0 && !recentPickedMedia && !reelCaption.trim()) {
      onNotify('Select a video or photo from your device storage or write a caption.');
      return;
    }

    let validatedPromoUrl = '';
    let validatedPromoLabel = '';
    if (isPromotionReel) {
      if (!canCreatePromotionReel(currentUser)) {
        onNotify('Promotion Reels unlock at 1,000 followers (always active for Admin).');
        return;
      }
      const linkCheck = validatePromotionLink(promoUrl);
      if (!linkCheck.valid) {
        onNotify(linkCheck.error || 'Enter a valid product link for your Promotion Reel.');
        return;
      }
      validatedPromoUrl = linkCheck.normalizedUrl;
      validatedPromoLabel = sanitizePromoLabel(promoLabel);
    }

    setUploading(true);
    try {
      let mediaUrl = recentPickedMedia?.url || '';
      let mediaType: 'image' | 'video' =
        recentPickedMedia?.mediaType === 'video' ? 'video' : 'image';

      if (reelFiles.length > 0) {
        const up = await uploadFilesToCloud(reelFiles, 'gallery', 'public');
        mediaUrl = up.items[0].url;
        mediaType = up.items[0].mediaType === 'video' ? 'video' : 'image';
      }
      await apiFetch('/api/social/posts', {
        method: 'POST',
        body: JSON.stringify({
          caption: reelCaption.trim() || 'Shared a new VIBE TRIBE Reel',
          mediaUrl,
          mediaType,
          filterName: reelFilter,
          isReel: true,
          isPromotion: isPromotionReel,
          promoUrl: validatedPromoUrl,
          promoLabel: validatedPromoLabel,
          taggedUserIds: reelTaggedUsers.map((u) => u.id),
          songTitle: reelSong.songTitle,
          songArtist: reelSong.songArtist,
          songUrl: reelSong.songUrl,
        }),
      });
      setReelFiles([]);
      setReelPreview('');
      setRecentPickedMedia(null);
      setReelCaption('');
      setReelTaggedUsers([]);
      setReelSong({ songTitle: '', songArtist: '', songUrl: '' });
      setIsPromotionReel(false);
      setPromoUrl('');
      setPromoLabel('Shop Product');
      setUploaderOpen(false);
      vibeSongPlayer.stop();
      onNotify(
        isPromotionReel
          ? 'Promotion Reel published with product link!'
          : reelTaggedUsers.length > 0
            ? `Reel published & tagged ${reelTaggedUsers.length} user(s)!`
            : 'Reel published to VIBE TRIBE!'
      );
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to upload Reel');
    } finally {
      setUploading(false);
    }
  }

  async function handleLike(reelId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch(`/api/social/posts/${reelId}/like`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to like Reel');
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
      onNotify(err instanceof Error ? err.message : 'Unable to follow user');
    }
  }

  async function loadComments(reelId: string) {
    setLoadingComments(reelId);
    try {
      const res = await apiFetch<{ comments: PostComment[] }>(`/api/social/posts/${reelId}/comments`);
      setCommentsByReel((prev) => ({ ...prev, [reelId]: res.comments }));
    } catch {
      // Ignore
    } finally {
      setLoadingComments(null);
    }
  }

  function handleOpenComments(reelId: string) {
    const next = openCommentsReelId === reelId ? null : reelId;
    setOpenCommentsReelId(next);
    if (next) {
      loadComments(next);
    }
  }

  async function handleSubmitComment(e: React.FormEvent, reelId: string) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const text = (commentInputs[reelId] || '').trim();
    if (!text) return;
    setSubmittingComment(true);
    try {
      await apiFetch(`/api/social/posts/${reelId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      setCommentInputs((prev) => ({ ...prev, [reelId]: '' }));
      await loadComments(reelId);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post comment');
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleTogglePin(reelId: string, commentId: string) {
    try {
      const res = await apiFetch<{ pinned: boolean }>(
        `/api/social/posts/${reelId}/comments/${commentId}/pin`,
        { method: 'POST' }
      );
      onNotify(res.pinned ? 'Comment pinned to top!' : 'Comment unpinned.');
      await loadComments(reelId);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to pin comment');
    }
  }

  async function handleDeleteComment(reelId: string, commentId: string) {
    try {
      await apiFetch(`/api/social/posts/${reelId}/comments/${commentId}`, { method: 'DELETE' });
      await loadComments(reelId);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete comment');
    }
  }

  async function handleDeleteReel(reelId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setDeletingReelId(reelId);
    try {
      await apiFetch(`/api/social/posts/${reelId}`, { method: 'DELETE' });
      setConfirmDeleteReelId(null);
      onNotify('Reel deleted.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete reel');
    } finally {
      setDeletingReelId(null);
    }
  }

  const activeCommentReel = openCommentsReelId
    ? visibleReels.find((r) => r.id === openCommentsReelId) || null
    : null;
  const activeDrawerComments = activeCommentReel
    ? commentsByReel[activeCommentReel.id] || activeCommentReel.recentComments || []
    : [];

  return (
    <div className="space-y-6">
      {/* Separated Phone Video & Photo Gallery Inputs */}
      <input
        ref={directReelVideoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        onChange={handleSelectMedia}
        className="sr-only"
      />
      <input
        ref={directReelPhotoInputRef}
        type="file"
        accept="image/*"
        onChange={handleSelectMedia}
        className="sr-only"
      />

      {isFullScreen ? (
        <div
          data-testid="reels-fullscreen-viewer"
          className="fixed inset-0 z-40 bg-black flex flex-col overflow-hidden"
        >
          {/* Floating Top Controls */}
          <div
            style={{ paddingTop: 'calc(0.75rem + var(--vt-safe-top))' }}
            className="absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pb-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (onBack) onBack();
                  else setIsFullScreen(false);
                }}
                aria-label="Exit Full-Screen Reels"
                className="h-9 px-2.5 sm:px-3 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Back</span>
              </button>
              <span className="text-xs font-display font-bold text-white tracking-tight hidden xs:inline">
                Reels
              </span>
              {visibleReels.length > 0 && (
                <span className="text-[11px] font-medium text-slate-300 tabular-nums">
                  {Math.min(activeReelIndex + 1, visibleReels.length)}/{visibleReels.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(
                [
                  ['all', 'All'],
                  ['videos', 'Videos'],
                  ['mine', 'Mine'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setReelTab(id);
                    setActiveReelIndex(0);
                  }}
                  className={`h-8 px-3 rounded-full text-[11px] font-semibold whitespace-nowrap backdrop-blur-md transition-colors ${
                    reelTab === id
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      : 'bg-black/50 border border-white/15 text-slate-200 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleOpenDirectReelPicker}
                aria-label="Upload Reel"
                title="Upload Reel"
                className="h-9 px-3 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1 shadow-lg"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Upload</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsFullScreen(false);
                  onOpenStudio();
                }}
                aria-label="Open Snap Studio"
                title="Snap Studio"
                className="h-9 w-9 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 text-white flex items-center justify-center"
              >
                <Camera className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsFullScreen(false)}
                aria-label="Grid View"
                title="Grid View"
                className="h-9 px-2.5 sm:px-3 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 text-xs font-medium text-white flex items-center gap-1"
              >
                <LayoutGrid className="w-4 h-4" />
                <span className="hidden md:inline">Grid</span>
              </button>
            </div>
          </div>

          {visibleReels.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
              <Film className="w-12 h-12 text-pink-400" />
              <p className="text-sm font-medium text-slate-200">
                {reelTab === 'mine'
                  ? 'You have not uploaded a Reel yet.'
                  : 'No Reels available in this filter yet.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenDirectReelPicker}
                  className="h-10 px-5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Upload Reel
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullScreen(false)}
                  className="h-10 px-4 rounded-full bg-white/10 text-xs font-medium text-white"
                >
                  Open Grid View
                </button>
              </div>
            </div>
          ) : (
            <div
              ref={scrollContainerRef}
              onScroll={(e) => {
                if (Date.now() < programmaticScrollUntilRef.current) return;
                const el = e.currentTarget;
                const h = el.clientHeight || 1;
                const nextIdx = Math.round(el.scrollTop / h);
                if (nextIdx !== activeReelIndex && nextIdx >= 0 && nextIdx < visibleReels.length) {
                  setActiveReelIndex(nextIdx);
                }
              }}
              className="flex-1 h-[100dvh] w-full overflow-y-auto snap-y snap-mandatory"
            >
              {visibleReels.map((reel, idx) => {
                const isMuted = reelsMuted;
                const isActiveSlide = idx === activeReelIndex;
                const isPaused = Boolean(pausedMap[reel.id]);
                const songLabel = formatSongLabel(reel.songTitle, reel.songArtist);
                const songPlaying = playingKey === `reel-${reel.id}`;
                const filterObj = ALL_CATALOG_FILTERS.find((x) => x.name === reel.filterName);
                const cssFilter = filterObj
                  ? buildCanvasFilterString(filterObj, {
                      intensity: 100,
                      brightness: 100,
                      contrast: 100,
                      saturation: 100,
                    })
                  : undefined;

                return (
                  <article
                    key={reel.id}
                    data-reel-id={reel.id}
                    data-testid="fullscreen-reel-slide"
                    className="relative h-[100dvh] w-full snap-start snap-always flex items-center justify-center bg-black overflow-hidden"
                  >
                    <div className="relative w-full h-full md:max-w-[540px] md:mx-auto flex items-center justify-center bg-black">
                      {reel.mediaType === 'video' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPausedMap((prev) => ({ ...prev, [reel.id]: !isPaused }))
                          }
                          aria-label={isPaused ? 'Play reel video' : 'Pause reel video'}
                          className="relative w-full h-full flex items-center justify-center bg-black"
                        >
                          <video
                            ref={(el) => {
                              videoRefs.current[reel.id] = el;
                            }}
                            src={reel.mediaUrl}
                            playsInline
                            loop
                            muted={isActiveSlide ? isMuted : true}
                            style={{ filter: cssFilter }}
                            className="w-full h-full object-cover md:object-contain"
                          />
                          {isPaused && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
                              <span className="w-16 h-16 rounded-full bg-black/65 backdrop-blur-md flex items-center justify-center text-white">
                                <Play className="w-8 h-8 fill-white ml-1" />
                              </span>
                            </span>
                          )}
                        </button>
                      ) : reel.mediaUrl ? (
                        <img
                          src={reel.mediaUrl}
                          alt={reel.caption || 'VIBE TRIBE Reel'}
                          referrerPolicy="no-referrer"
                          style={{ filter: cssFilter }}
                          className="w-full h-full object-cover md:object-contain"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#2E1065] to-[#130D24] p-8 text-center">
                          <p className="text-lg font-medium text-white max-w-md">{reel.caption}</p>
                        </div>
                      )}

                      {/* Right Vertical Action Rail */}
                      <div className="absolute right-3 bottom-20 sm:bottom-24 z-20 flex flex-col items-center gap-3">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => scrollToReelIndex(idx - 1)}
                            aria-label="Previous Reel"
                            className="hidden md:flex w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md border border-white/15 text-white items-center justify-center"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>
                        )}
                        {idx < visibleReels.length - 1 && (
                          <button
                            type="button"
                            onClick={() => scrollToReelIndex(idx + 1)}
                            aria-label="Next Reel"
                            className="hidden md:flex w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md border border-white/15 text-white items-center justify-center"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleLike(reel.id)}
                          aria-label={`Like reel by @${reel.author.username}`}
                          className="flex flex-col items-center gap-0.5 text-white drop-shadow"
                        >
                          <span
                            className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                              reel.likedByMe
                                ? 'bg-pink-500/85 text-white'
                                : 'bg-black/55 hover:bg-black/75 text-white'
                            }`}
                          >
                            <Heart className={`w-5 h-5 ${reel.likedByMe ? 'fill-white' : ''}`} />
                          </span>
                          <span className="text-[11px] font-bold tabular-nums">{reel.likesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenComments(reel.id)}
                          aria-label={`Comments on reel by @${reel.author.username}`}
                          className="flex flex-col items-center gap-0.5 text-white drop-shadow"
                        >
                          <span className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md flex items-center justify-center">
                            <MessageCircle className="w-5 h-5" />
                          </span>
                          <span className="text-[11px] font-bold tabular-nums">{reel.commentsCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSharePost(reel)}
                          aria-label={`Share reel by @${reel.author.username}`}
                          className="flex flex-col items-center gap-0.5 text-white drop-shadow"
                        >
                          <span className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md flex items-center justify-center">
                            <Share2 className="w-4 h-4" />
                          </span>
                          <span className="text-[11px] font-bold tabular-nums">{reel.sharesCount}</span>
                        </button>

                        {onAddReelToStory && reel.mediaUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!currentUser) {
                                onRequireAuth();
                                return;
                              }
                              onAddReelToStory(reel);
                            }}
                            aria-label={`Add reel by @${reel.author.username} to your Story`}
                            title="Add Reel to Story"
                            className="flex flex-col items-center gap-0.5 text-white drop-shadow"
                          >
                            <span className="w-11 h-11 rounded-full bg-gradient-to-tr from-[#8B5CF6]/80 to-[#EC4899]/80 hover:opacity-95 backdrop-blur-md flex items-center justify-center">
                              <PlusCircle className="w-4 h-4" />
                            </span>
                            <span className="text-[10px] font-semibold">Story</span>
                          </button>
                        )}

                        {reel.mediaUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              triggerDeviceDownload(
                                reel.mediaUrl,
                                `vibetribe-reel-${reel.author.username}-${reel.id}.${
                                  reel.mediaType === 'video' ? 'mp4' : 'jpg'
                                }`
                              )
                                .then(() => onNotify(t.savedNotice))
                                .catch((e) => onNotify(e.message))
                            }
                            aria-label={`Save reel by @${reel.author.username}`}
                            className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md text-white flex items-center justify-center"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                        )}

                        {(reel.mediaType === 'video' || Boolean(reel.songUrl || reel.songTitle)) && (
                          <button
                            type="button"
                            data-testid="reel-sound-toggle"
                            onClick={() => handleToggleReelsSound(reel)}
                            aria-label={isMuted ? 'Unmute reel' : 'Mute reel'}
                            aria-pressed={!isMuted}
                            className={`w-11 h-11 rounded-full backdrop-blur-md text-white flex items-center justify-center transition-colors ${
                              isMuted
                                ? 'bg-black/55 hover:bg-black/75'
                                : 'bg-gradient-to-tr from-[#8B5CF6]/85 to-[#EC4899]/85 ring-2 ring-white/30'
                            }`}
                          >
                            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                          </button>
                        )}

                        {currentUser && (currentUser.id === reel.userId || currentUser.role === 'owner') && (
                          confirmDeleteReelId === reel.id ? (
                            <div className="flex flex-col items-center gap-1 bg-black/85 backdrop-blur-md rounded-2xl p-1.5 border border-rose-400/30">
                              <button
                                type="button"
                                disabled={deletingReelId === reel.id}
                                onClick={() => handleDeleteReel(reel.id)}
                                className="px-2.5 py-1 rounded-xl bg-rose-600 text-[10px] font-bold text-white"
                              >
                                {deletingReelId === reel.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteReelId(null)}
                                className="px-2 py-0.5 rounded-lg text-[10px] text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteReelId(reel.id)}
                              aria-label={`Delete reel by @${reel.author.username}`}
                              title="Delete Reel"
                              className="w-11 h-11 rounded-full bg-black/55 hover:bg-rose-600/85 backdrop-blur-md text-white flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>

                      {/* Bottom Creator Profile, Caption & Song Overlay */}
                      <div className="absolute bottom-0 inset-x-0 z-10 p-4 pr-16 pb-6 bg-gradient-to-t from-black/90 via-black/50 to-transparent space-y-2">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              setIsFullScreen(false);
                              onOpenUserProfile?.(reel.userId);
                            }}
                            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 transition-opacity"
                          >
                            <Avatar
                              src={reel.author.avatarUrl}
                              name={reel.author.displayName}
                              size="sm"
                              frame={reel.author.profileFrame}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white flex items-center gap-1 flex-wrap">
                                <span className="truncate">@{reel.author.username}</span>
                                {reel.author.isPremium && <VerifiedBlueBadge size="xs" />}
                                {reel.isPromotion && reel.promoUrl && <PromotionReelBadge />}
                                {reel.author.vipBadge ? ` · ${reel.author.vipBadge}` : ''}
                              </p>
                              <p className="text-[10px] text-slate-300">
                                {formatRelativeTime(reel.createdAt)} · {reel.filterName}
                              </p>
                            </div>
                          </button>
                          {currentUser?.id !== reel.userId && (
                            <button
                              type="button"
                              onClick={() => handleFollowCreator(reel.userId)}
                              className={`h-7 px-3 rounded-full text-[11px] font-semibold backdrop-blur-md flex items-center gap-1 ${
                                reel.author.isFollowing
                                  ? 'bg-white/15 border border-white/25 text-white'
                                  : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                              }`}
                            >
                              {reel.author.isFollowing ? (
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
                        </div>

                        <div className="text-xs text-white leading-relaxed line-clamp-3">
                          <RichMediaTextRenderer text={reel.caption} compact />
                        </div>

                        {reel.isPromotion && reel.promoUrl && (
                          <div className="pt-0.5">
                            <PromotionProductCta
                              promoUrl={reel.promoUrl}
                              promoLabel={reel.promoLabel}
                              variant="overlay"
                            />
                          </div>
                        )}

                        {reel.taggedUsers && reel.taggedUsers.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {reel.taggedUsers.map((tag) => (
                              <button
                                key={tag.id}
                                type="button"
                                onClick={() => onOpenUserProfile?.(tag.id)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/65 backdrop-blur-md border border-violet-400/35 text-[11px] font-semibold text-pink-200 hover:text-white"
                              >
                                <AtSign className="w-3 h-3 text-pink-400" />
                                <span>{tag.username}</span>
                              </button>
                            ))}
                          </div>
                        )}

                        {songLabel && (
                          <button
                            type="button"
                            onClick={() => handleToggleReelsSound(reel)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px] text-pink-200 max-w-full"
                          >
                            <Music2 className="w-3 h-3 shrink-0" />
                            <span className="truncate">{songLabel}</span>
                            {songPlaying || !isMuted ? (
                              <Volume2 className="w-3 h-3 shrink-0 text-emerald-300" />
                            ) : (
                              <VolumeX className="w-3 h-3 shrink-0 opacity-75" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Slide-Up Comments Sheet in Full-Screen Mode */}
          {activeCommentReel && (
            <div
              role="dialog"
              aria-label="Reel Comments"
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end justify-center"
            >
              <div className="w-full max-w-lg max-h-[75dvh] rounded-t-3xl bg-[#131026] border-t border-white/15 p-4 flex flex-col gap-3 shadow-2xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <MessageCircle className="w-4 h-4 text-pink-400" />
                    Comments ({activeCommentReel.commentsCount})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setOpenCommentsReelId(null)}
                    aria-label="Close comments"
                    className="p-1.5 rounded-full bg-white/10 text-slate-300 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {loadingComments === activeCommentReel.id && !commentsByReel[activeCommentReel.id] ? (
                    <p className="text-xs text-slate-400 py-4 text-center">Loading comments...</p>
                  ) : activeDrawerComments.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      No comments yet. Start the conversation!
                    </p>
                  ) : (
                    activeDrawerComments.map((cmt) => {
                      const canPin = Boolean(
                        currentUser &&
                          (currentUser.id === activeCommentReel.userId || currentUser.role === 'owner')
                      );
                      const canDelete = Boolean(
                        currentUser &&
                          (currentUser.id === cmt.userId ||
                            currentUser.id === activeCommentReel.userId ||
                            currentUser.role === 'owner')
                      );
                      return (
                        <div
                          key={cmt.id}
                          className={`p-2.5 rounded-2xl flex items-start justify-between gap-2 text-xs ${
                            cmt.isPinned
                              ? 'bg-violet-500/15 border border-violet-400/30'
                              : 'bg-[#0B0918] border border-white/5'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenCommentsReelId(null);
                                  setIsFullScreen(false);
                                  onOpenUserProfile?.(cmt.userId);
                                }}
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
                            <div className="text-slate-200 mt-0.5 break-words">
                              <RichMediaTextRenderer text={cmt.text} compact />
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {canPin && (
                              <button
                                type="button"
                                onClick={() => handleTogglePin(activeCommentReel.id, cmt.id)}
                                aria-label={cmt.isPinned ? 'Unpin comment' : 'Pin comment'}
                                className={`p-1 rounded-lg ${
                                  cmt.isPinned ? 'text-pink-300 bg-pink-500/20' : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                {cmt.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteComment(activeCommentReel.id, cmt.id)}
                                aria-label="Delete comment"
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-300"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form
                  onSubmit={(e) => handleSubmitComment(e, activeCommentReel.id)}
                  className="flex items-center gap-2 pt-2 border-t border-white/10"
                >
                  <button
                    type="button"
                    onClick={() => setMediaPickerReelId(activeCommentReel.id)}
                    aria-label="Insert GIF, Meme or Emoji"
                    className="h-10 px-3 rounded-xl bg-white/5 border border-white/10 text-xs text-violet-300 hover:text-white shrink-0"
                  >
                    GIF
                  </button>
                  <input
                    type="text"
                    value={commentInputs[activeCommentReel.id] || ''}
                    onChange={(e) =>
                      setCommentInputs((prev) => ({ ...prev, [activeCommentReel.id]: e.target.value }))
                    }
                    placeholder={currentUser ? 'Write a comment or pick GIF...' : 'Sign in to comment...'}
                    aria-label="Write a reel comment"
                    className="flex-1 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={submittingComment || !(commentInputs[activeCommentReel.id] || '').trim()}
                    className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1 disabled:opacity-40 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Post
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
      {/* Reels Header & Creator Bar (Grid & Uploader View) */}
      <section className="rounded-3xl bg-gradient-to-br from-[#191233] via-[#131026] to-[#0F0C20] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2">
            <Film className="w-6 h-6 text-pink-400" />
            VIBE TRIBE Reels
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            Select videos/photos straight from gallery, add your own songs, like, share &amp; read comments · Sudip Dutta
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsFullScreen(true)}
            className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Maximize2 className="w-4 h-4 text-pink-300" />
            Full Screen
          </button>
          <button
            type="button"
            onClick={uploaderOpen ? () => setUploaderOpen(false) : handleOpenDirectReelPicker}
            className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1.5 shadow-lg hover:opacity-95"
          >
            <Plus className="w-4 h-4" />
            {uploaderOpen ? 'Close Uploader' : 'Upload Reel'}
          </button>
          {onOpenProGallery && (
            <button
              type="button"
              data-testid="reels-quick-upload-btn"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                setUploaderOpen((prev) => !prev);
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Upload className="w-4 h-4 text-amber-300" />
              {uploaderOpen ? 'Hide Form' : 'Quick Upload'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenStudio}
            className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5"
          >
            <Camera className="w-4 h-4 text-violet-300" />
            Snap Studio
          </button>
        </div>
      </section>

      {/* Inline Upload Reel / Recents Gallery & Song Drawer */}
      {uploaderOpen && (
        <section className="rounded-3xl bg-[#131026] border border-violet-400/30 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-pink-400" />
              New Reel · Gallery &amp; Music
            </h3>
            <button
              type="button"
              onClick={() => setUploaderOpen(false)}
              aria-label="Close Reel uploader"
              className="p-1.5 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handlePublishReel} className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5 space-y-3">
              <div className="rounded-2xl border border-dashed border-violet-400/40 bg-[#0B0918] p-4 text-center min-h-[220px] flex flex-col items-center justify-center gap-3">
                {(reelPreview || recentPickedMedia?.url) ? (
                  (reelFiles[0]?.type.startsWith('video/') || recentPickedMedia?.mediaType === 'video') ? (
                    <video
                      src={reelPreview || recentPickedMedia?.url || ''}
                      controls
                      style={{
                        filter: (() => {
                          const fObj = ALL_CATALOG_FILTERS.find((x) => x.name === reelFilter);
                          return fObj
                            ? buildCanvasFilterString(fObj, { intensity: 100, brightness: 100, contrast: 100, saturation: 100 })
                            : undefined;
                        })(),
                      }}
                      className="w-full max-h-56 rounded-xl object-contain bg-black"
                    />
                  ) : (
                    <img
                      src={reelPreview || recentPickedMedia?.url || ''}
                      alt="Reel upload preview"
                      style={{
                        filter: (() => {
                          const fObj = ALL_CATALOG_FILTERS.find((x) => x.name === reelFilter);
                          return fObj
                            ? buildCanvasFilterString(fObj, { intensity: 100, brightness: 100, contrast: 100, saturation: 100 })
                            : undefined;
                        })(),
                      }}
                      className="w-full max-h-56 rounded-xl object-cover"
                    />
                  )
                ) : (
                  <>
                    <Film className="w-8 h-8 text-pink-300" />
                    <span className="text-xs font-semibold text-white">
                      Choose Reel Video or Photo
                    </span>
                    <span className="text-[11px] text-slate-400">Open Pro Gallery or pick directly from Phone Videos / Photos</span>
                  </>
                )}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {onOpenProGallery && (
                    <button
                      type="button"
                      onClick={onOpenProGallery}
                      className="h-8 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-semibold text-white"
                    >
                      Pro Gallery
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => directReelVideoInputRef.current?.click()}
                    className="h-8 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-pink-200"
                  >
                    Phone Videos
                  </button>
                  <button
                    type="button"
                    onClick={() => directReelPhotoInputRef.current?.click()}
                    className="h-8 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-violet-200"
                  >
                    Phone Photos
                  </button>
                </div>
              </div>

              {(reelPreview || recentPickedMedia?.url) && (
                <div className="p-3 rounded-2xl bg-[#0B0918] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-violet-300" /> Filter ({reelFilter})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="Filter category for Reel"
                        value={reelFilterCat}
                        onChange={(e) => setReelFilterCat(e.target.value)}
                        className="h-7 px-2 rounded-lg bg-[#131026] border border-white/10 text-[11px] text-slate-200"
                      >
                        <option value="All">All 220 Filters</option>
                        {FILTER_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={onOpenStudio}
                        className="h-7 px-2 rounded-lg bg-violet-500/20 border border-violet-400/30 text-[11px] font-semibold text-violet-200 hover:text-white whitespace-nowrap"
                      >
                        Pro Studio
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {ALL_CATALOG_FILTERS.filter(
                      (f) => reelFilterCat === 'All' || f.category === reelFilterCat
                    )
                      .slice(0, 28)
                      .map((flt) => {
                        const locked = !canUseFilter(flt, isPremium);
                        return (
                          <button
                            key={flt.id}
                            type="button"
                            onClick={() => {
                              if (locked) {
                                onNotify(`${flt.name} requires VIBE TRIBE Premium.`);
                                return;
                              }
                              setReelFilter(flt.name);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap ${
                              reelFilter === flt.name
                                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                                : 'bg-[#131026] border border-white/10 text-slate-300'
                            }`}
                          >
                            {flt.name} {locked ? '🔒' : ''}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

            </div>

            <div className="md:col-span-7 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                {/* Song Selector */}
                <div>
                  <span className="block text-xs text-slate-300 mb-1.5 flex items-center gap-1">
                    <Music2 className="w-3.5 h-3.5 text-pink-300" /> Add Song / Background Music
                  </span>
                  <SongPicker
                    value={reelSong}
                    onChange={setReelSong}
                    onNotify={onNotify}
                    contextLabel="Reel"
                  />
                </div>

                <div>
                  <label htmlFor="reel-caption" className="block text-xs text-slate-300 mb-1">
                    Reel Caption, Hashtags &amp; @mentions
                  </label>
                  <textarea
                    id="reel-caption"
                    rows={3}
                    value={reelCaption}
                    onChange={(e) => setReelCaption(e.target.value)}
                    placeholder="Describe your Reel, mood, @mention people, or #vibetribe tags..."
                    className="w-full p-3 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500 resize-none"
                  />
                </div>

                <PeopleTagPicker
                  label="Tag People in Reel (@)"
                  selected={reelTaggedUsers}
                  onChange={setReelTaggedUsers}
                  placeholder="Search @username to tag in Reel..."
                />

                <PromotionReelControls
                  currentUser={currentUser}
                  isPromotion={isPromotionReel}
                  promoUrl={promoUrl}
                  promoLabel={promoLabel}
                  onTogglePromotion={setIsPromotionReel}
                  onChangePromoUrl={setPromoUrl}
                  onChangePromoLabel={setPromoLabel}
                  idPrefix="reels-drawer-promo"
                />
              </div>

              <button
                type="submit"
                disabled={uploading}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
              >
                {uploading ? 'Uploading & Publishing Reel...' : 'Publish Reel Now'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            ['all', `All Reels (${allReels.length})`],
            ['videos', 'Video Reels'],
            ['promo', `Promotions (${promoReelsCount})`],
            ['mine', 'My Reels'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`reels-tab-${id}`}
            onClick={() => setReelTab(id)}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              reelTab === id
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                : 'bg-[#131026] border border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Instagram-style Vertical Reels Stream */}
      {visibleReels.length === 0 ? (
        <div className="rounded-3xl bg-[#131026] border border-white/10 p-10 text-center space-y-3">
          <Film className="w-10 h-10 text-violet-400 mx-auto" />
          <p className="text-sm text-slate-200 font-medium">
            {reelTab === 'mine'
              ? 'You have not uploaded a Reel yet.'
              : reelTab === 'promo'
                ? 'No Promotion Reels with product links yet.'
                : 'No Reels found in this category yet.'}
          </p>
          <button
            type="button"
            onClick={handleOpenDirectReelPicker}
            className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Upload Your First Reel
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {visibleReels.map((reel, idx) => {
            const isMuted = reelsMuted;
            const commentsOpen = openCommentsReelId === reel.id;
            const commentsList = commentsByReel[reel.id] || reel.recentComments || [];
            const canPin = Boolean(
              currentUser && (currentUser.id === reel.userId || currentUser.role === 'owner')
            );
            const songLabel = formatSongLabel(reel.songTitle, reel.songArtist);
            const songPlaying = playingKey === `reel-${reel.id}`;

            return (
              <article
                key={reel.id}
                className="rounded-3xl bg-[#131026] border border-white/10 overflow-hidden shadow-xl flex flex-col"
              >
                {/* Vertical Reel Media Canvas */}
                <div className="relative aspect-[9/13] bg-black overflow-hidden">
                  {reel.mediaType === 'video' ? (
                    <video
                      ref={(el) => {
                        gridVideoRefs.current[reel.id] = el;
                      }}
                      src={reel.mediaUrl}
                      controls
                      playsInline
                      loop
                      muted={isMuted}
                      style={{
                        filter: (() => {
                          const fObj = ALL_CATALOG_FILTERS.find((x) => x.name === reel.filterName);
                          return fObj
                            ? buildCanvasFilterString(fObj, { intensity: 100, brightness: 100, contrast: 100, saturation: 100 })
                            : undefined;
                        })(),
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : reel.mediaUrl ? (
                    <img
                      src={reel.mediaUrl}
                      alt={reel.caption || 'VIBE TRIBE Reel'}
                      referrerPolicy="no-referrer"
                      style={{
                        filter: (() => {
                          const fObj = ALL_CATALOG_FILTERS.find((x) => x.name === reel.filterName);
                          return fObj
                            ? buildCanvasFilterString(fObj, { intensity: 100, brightness: 100, contrast: 100, saturation: 100 })
                            : undefined;
                        })(),
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#2E1065] to-[#130D24] p-6 text-center">
                      <p className="text-base font-medium text-white">{reel.caption}</p>
                    </div>
                  )}

                  {/* Top Gradient Author Overlay */}
                  <div className="absolute top-0 inset-x-0 p-3.5 bg-gradient-to-b from-black/75 via-black/30 to-transparent flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenUserProfile?.(reel.userId)}
                      className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 transition-opacity"
                    >
                      <Avatar
                        src={reel.author.avatarUrl}
                        name={reel.author.displayName}
                        size="sm"
                        frame={reel.author.profileFrame}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate flex items-center gap-1">
                          <span className="truncate">@{reel.author.username}</span>
                          {reel.author.isPremium && <VerifiedBlueBadge size="xs" />}
                          {reel.author.customNickname && (
                            <span className="text-[10px] font-medium text-violet-200 truncate">
                              · {reel.author.customNickname}
                            </span>
                          )}
                          {reel.author.vipBadge ? ` · ${reel.author.vipBadge}` : ''}
                        </p>
                        <p className="text-[10px] text-slate-200/80">
                          {formatRelativeTime(reel.createdAt)} · {reel.filterName}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {currentUser?.id !== reel.userId && (
                        <button
                          type="button"
                          onClick={() => handleFollowCreator(reel.userId)}
                          className={`h-8 px-2.5 rounded-full text-[11px] font-semibold backdrop-blur-md flex items-center gap-1 ${
                            reel.author.isFollowing
                              ? 'bg-black/60 border border-white/25 text-white'
                              : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                          }`}
                        >
                          {reel.author.isFollowing ? (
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
                      <button
                        type="button"
                        onClick={() => {
                          setActiveReelIndex(idx);
                          setIsFullScreen(true);
                        }}
                        aria-label={`Open full screen reel by @${reel.author.username}`}
                        title="Full Screen"
                        className="w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md text-white flex items-center justify-center"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                      {(reel.mediaType === 'video' || Boolean(reel.songUrl || reel.songTitle)) && (
                        <button
                          type="button"
                          onClick={() => handleToggleReelsSound(reel)}
                          aria-label={isMuted ? 'Unmute reel' : 'Mute reel'}
                          aria-pressed={!isMuted}
                          className={`w-9 h-9 rounded-full backdrop-blur-md text-white flex items-center justify-center transition-colors ${
                            isMuted ? 'bg-black/55' : 'bg-gradient-to-tr from-[#8B5CF6]/85 to-[#EC4899]/85'
                          }`}
                        >
                          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                        </button>
                      )}
                      {currentUser && (currentUser.id === reel.userId || currentUser.role === 'owner') && (
                        confirmDeleteReelId === reel.id ? (
                          <div className="flex items-center gap-1 bg-black/75 backdrop-blur-md rounded-full p-1">
                            <button
                              type="button"
                              disabled={deletingReelId === reel.id}
                              onClick={() => handleDeleteReel(reel.id)}
                              className="h-7 px-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-[11px] font-semibold text-white disabled:opacity-50"
                            >
                              {deletingReelId === reel.id ? '...' : 'Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteReelId(null)}
                              className="h-7 px-2 rounded-full bg-white/15 text-[11px] text-white"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteReelId(reel.id)}
                            aria-label={`Delete reel by @${reel.author.username}`}
                            title="Delete Reel"
                            className="w-9 h-9 rounded-full bg-black/55 hover:bg-rose-600/85 backdrop-blur-md text-white flex items-center justify-center transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Right Vertical Instagram Reels Action Rail */}
                  <div className="absolute right-3 bottom-16 flex flex-col items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleLike(reel.id)}
                      aria-label={`Like reel by @${reel.author.username}`}
                      className="flex flex-col items-center gap-0.5 text-white drop-shadow"
                    >
                      <span
                        className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                          reel.likedByMe
                            ? 'bg-pink-500/80 text-white'
                            : 'bg-black/55 hover:bg-black/75 text-white'
                        }`}
                      >
                        <Heart className={`w-5 h-5 ${reel.likedByMe ? 'fill-white' : ''}`} />
                      </span>
                      <span className="text-[11px] font-bold tabular-nums">{reel.likesCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenComments(reel.id)}
                      aria-label={`Comments on reel by @${reel.author.username}`}
                      aria-expanded={commentsOpen}
                      className="flex flex-col items-center gap-0.5 text-white drop-shadow"
                    >
                      <span
                        className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                          commentsOpen
                            ? 'bg-violet-500/85 text-white'
                            : 'bg-black/55 hover:bg-black/75 text-white'
                        }`}
                      >
                        <MessageCircle className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-bold tabular-nums">{reel.commentsCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSharePost(reel)}
                      aria-label={`Share reel by @${reel.author.username}`}
                      className="flex flex-col items-center gap-0.5 text-white drop-shadow"
                    >
                      <span className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md flex items-center justify-center">
                        <Share2 className="w-4 h-4" />
                      </span>
                      <span className="text-[11px] font-bold tabular-nums">{reel.sharesCount}</span>
                    </button>

                    {reel.mediaUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerDeviceDownload(
                            reel.mediaUrl,
                            `vibetribe-reel-${reel.author.username}-${reel.id}.${
                              reel.mediaType === 'video' ? 'mp4' : 'jpg'
                            }`
                          )
                            .then(() => onNotify(t.savedNotice))
                            .catch((e) => onNotify(e.message))
                        }
                        aria-label={`Save reel by @${reel.author.username}`}
                        className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md text-white flex items-center justify-center"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Bottom Caption & Song Scrim */}
                  <div className="absolute bottom-0 inset-x-0 p-3.5 pr-16 bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-1.5">
                    {reel.isPromotion && reel.promoUrl && (
                      <div>
                        <PromotionReelBadge />
                      </div>
                    )}
                    <div className="text-xs text-white leading-relaxed line-clamp-3">
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile?.(reel.userId)}
                        className="font-bold mr-1.5 inline-flex items-center gap-1 hover:text-pink-200 transition-colors"
                      >
                        @{reel.author.username}
                        {reel.author.isPremium && <VerifiedBlueBadge size="xs" />}
                      </button>
                      <RichMediaTextRenderer text={reel.caption} compact />
                    </div>
                    {reel.taggedUsers && reel.taggedUsers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {reel.taggedUsers.map((tag) => (
                          <button
                            key={tag.id}
                            type="button"
                            onClick={() => onOpenUserProfile?.(tag.id)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/65 border border-violet-400/35 text-[10px] font-semibold text-pink-200 hover:text-white"
                          >
                            <AtSign className="w-2.5 h-2.5 text-pink-400" />
                            {tag.username}
                          </button>
                        ))}
                      </div>
                    )}
                    {songLabel && (
                      <button
                        type="button"
                        onClick={() =>
                          vibeSongPlayer.toggle(`reel-${reel.id}`, {
                            songTitle: reel.songTitle,
                            songArtist: reel.songArtist,
                            songUrl: reel.songUrl,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-[11px] text-pink-200 max-w-full"
                      >
                        <Music2 className="w-3 h-3 shrink-0" />
                        <span className="truncate">{songLabel}</span>
                        {songPlaying ? (
                          <Volume2 className="w-3 h-3 shrink-0 text-emerald-300" />
                        ) : (
                          <VolumeX className="w-3 h-3 shrink-0 opacity-75" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Readable Comment Preview + Expandable Full Comments Panel */}
                <div className="p-3.5 space-y-2.5 bg-[#131026] flex-1 flex flex-col justify-between">
                  {reel.isPromotion && reel.promoUrl && (
                    <PromotionProductCta
                      promoUrl={reel.promoUrl}
                      promoLabel={reel.promoLabel}
                      variant="compact"
                    />
                  )}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleOpenComments(reel.id)}
                      className="text-violet-300 hover:text-white font-semibold flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {commentsOpen
                        ? 'Hide Comments'
                        : reel.commentsCount > 0
                          ? `Read all ${reel.commentsCount} comments`
                          : 'Be first to comment'}
                    </button>
                    <div className="flex items-center gap-3">
                      {onAddReelToStory && reel.mediaUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!currentUser) {
                              onRequireAuth();
                              return;
                            }
                            onAddReelToStory(reel);
                          }}
                          className="text-pink-300 hover:text-white font-semibold flex items-center gap-1"
                        >
                          <PlusCircle className="w-3.5 h-3.5" /> Story
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onSharePost(reel)}
                        className="text-slate-300 hover:text-white font-medium flex items-center gap-1"
                      >
                        <Share2 className="w-3.5 h-3.5" /> Share
                      </button>
                    </div>
                  </div>

                  {/* Always show readable pinned/latest comment preview when collapsed */}
                  {!commentsOpen && (reel.pinnedComment || (reel.recentComments && reel.recentComments.length > 0)) && (
                    <div className="space-y-1.5">
                      {(reel.recentComments || []).slice(0, 2).map((cmt) => (
                        <div
                          key={cmt.id}
                          className={`w-full text-left px-2.5 py-1.5 rounded-xl text-[11px] flex items-center gap-1.5 transition-colors ${
                            cmt.isPinned
                              ? 'bg-violet-500/15 border border-violet-400/25 text-slate-100'
                              : 'bg-[#0B0918] text-slate-300 hover:text-white'
                          }`}
                        >
                          {cmt.isPinned && <Pin className="w-3 h-3 text-pink-300 shrink-0" />}
                          <button
                            type="button"
                            onClick={() => onOpenUserProfile?.(cmt.userId)}
                            className="font-bold text-white hover:text-pink-200 inline-flex items-center gap-1 shrink-0 transition-colors"
                          >
                            @{cmt.author.username}
                            {cmt.author.isPremium && <VerifiedBlueBadge size="xs" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenComments(reel.id)}
                            className="truncate text-left flex-1 min-w-0"
                          >
                            {cmt.text}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {commentsOpen && (
                    <div className="pt-2 border-t border-white/10 space-y-2.5">
                      {loadingComments === reel.id && !commentsByReel[reel.id] ? (
                        <p className="text-xs text-slate-400">Loading comments...</p>
                      ) : commentsList.length === 0 ? (
                        <p className="text-xs text-slate-400">No comments yet. Start the conversation!</p>
                      ) : (
                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {commentsList.map((cmt) => {
                            const canDelete = Boolean(
                              currentUser &&
                                (currentUser.id === cmt.userId ||
                                  currentUser.id === reel.userId ||
                                  currentUser.role === 'owner')
                            );
                            return (
                              <div
                                key={cmt.id}
                                className={`p-2 rounded-xl flex items-start justify-between gap-2 text-xs ${
                                  cmt.isPinned
                                    ? 'bg-violet-500/15 border border-violet-400/30'
                                    : 'bg-[#0B0918] border border-white/5'
                                }`}
                              >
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
                                  <div className="text-slate-200 mt-0.5 break-words">
                                    <RichMediaTextRenderer text={cmt.text} compact />
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {canPin && (
                                    <button
                                      type="button"
                                      onClick={() => handleTogglePin(reel.id, cmt.id)}
                                      aria-label={cmt.isPinned ? 'Unpin comment' : 'Pin comment'}
                                      className={`p-1 rounded-lg ${
                                        cmt.isPinned ? 'text-pink-300 bg-pink-500/20' : 'text-slate-400 hover:text-white'
                                      }`}
                                    >
                                      {cmt.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteComment(reel.id, cmt.id)}
                                      aria-label="Delete comment"
                                      className="p-1 rounded-lg text-slate-400 hover:text-rose-300"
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
                        onSubmit={(e) => handleSubmitComment(e, reel.id)}
                        className="flex items-center gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => setMediaPickerReelId(reel.id)}
                          aria-label="Insert GIF, Meme or Emoji"
                          className="h-9 px-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-violet-300 hover:text-white shrink-0"
                        >
                          GIF
                        </button>
                        <input
                          type="text"
                          value={commentInputs[reel.id] || ''}
                          onChange={(e) =>
                            setCommentInputs((prev) => ({ ...prev, [reel.id]: e.target.value }))
                          }
                          placeholder={currentUser ? 'Write a comment or pick GIF...' : 'Sign in to comment...'}
                          aria-label="Write a reel comment"
                          className="flex-1 h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
                        />
                        <button
                          type="submit"
                          disabled={submittingComment || !(commentInputs[reel.id] || '').trim()}
                          className="h-9 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white flex items-center gap-1 disabled:opacity-40 shrink-0"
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
          })}
        </div>
      )}
        </>
      )}

      <MediaLibraryPicker
        open={Boolean(mediaPickerReelId)}
        isPremium={isPremium}
        onClose={() => setMediaPickerReelId(null)}
        onSelectToken={(token) => {
          if (!mediaPickerReelId) return;
          setCommentInputs((prev) => ({
            ...prev,
            [mediaPickerReelId]: `${prev[mediaPickerReelId] || ''} ${token}`.trim(),
          }));
          setMediaPickerReelId(null);
        }}
        onNotify={onNotify}
        currentUserLoggedIn={Boolean(currentUser)}
        onRequireAuth={onRequireAuth}
      />
    </div>
  );
}
