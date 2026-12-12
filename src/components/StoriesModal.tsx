import { useEffect, useRef, useState } from 'react';
import {
  X,
  Download,
  Eye,
  Send,
  Trash2,
  Lock,
  Users,
  Globe,
  Music2,
  Volume2,
  VolumeX,
  ImagePlus,
  Smile,
  Film,
  AtSign,
  Play,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { apiFetch, triggerDeviceDownload, uploadFilesToCloud, formatRelativeTime } from '../utils/api';
import { formatSongLabel } from '../lib/music';
import { vibeSongPlayer } from '../utils/audioPlayer';
import type { FeedPost, MediaAsset, StoryItem, UserMentionTag, UserProfile } from '../types/vibe';
import { Avatar } from './Avatar';
import { SongPicker, type SelectedSongValue } from './SongPicker';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { MediaLibraryPicker, RichMediaTextRenderer } from './MediaLibraryPicker';
import { PeopleTagPicker } from './PeopleTagPicker';

interface StoriesModalProps {
  stories: StoryItem[];
  activeStoryId: string | null;
  currentUser: UserProfile | null;
  onClose: () => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  onOpenReel?: (reelId: string) => void;
  onOpenUserProfile?: (userId: string) => void;
}

const REACTION_EMOJIS = ['❤️', '🔥', '✨', '👏', '😍'];

export function StoriesModal({
  stories,
  activeStoryId,
  currentUser,
  onClose,
  onRefresh,
  onNotify,
  onRequireAuth,
  onOpenReel,
  onOpenUserProfile,
}: StoriesModalProps) {
  const [index, setIndex] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [showViewers, setShowViewers] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [playingKey, setPlayingKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());

  useEffect(() => {
    return vibeSongPlayer.subscribe(setPlayingKey);
  }, []);

  useEffect(() => {
    if (!activeStoryId) {
      vibeSongPlayer.stop();
      return;
    }
    const found = stories.findIndex((s) => s.id === activeStoryId);
    setIndex(found >= 0 ? found : 0);
    setShowViewers(false);
  }, [activeStoryId, stories]);

  const story = stories[index];

  useEffect(() => {
    if (!activeStoryId || !story) return;
    if (currentUser) {
      apiFetch(`/api/stories/${story.id}/view`, { method: 'POST' }).catch(() => {});
    }
    const hasSong = Boolean(story.songUrl || story.songTitle);
    if (hasSong && !videoMuted) {
      vibeSongPlayer.play(`story-${story.id}`, {
        songTitle: story.songTitle,
        songArtist: story.songArtist,
        songUrl: story.songUrl,
      });
    } else if (vibeSongPlayer.getPlayingKey()?.startsWith('story-')) {
      vibeSongPlayer.stop();
    }
  }, [activeStoryId, story?.id, story?.songTitle, story?.songArtist, story?.songUrl, currentUser?.id, videoMuted]);

  useEffect(() => {
    if (!activeStoryId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        vibeSongPlayer.stop();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        setIndex((i) => {
          if (i < stories.length - 1) return i + 1;
          vibeSongPlayer.stop();
          onClose();
          return i;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeStoryId, stories.length, onClose]);

  if (!activeStoryId || !story) return null;

  const isAuthor = currentUser?.id === story.userId;
  const songLabel = formatSongLabel(story.songTitle, story.songArtist);
  const storyAudioPlaying = playingKey === `story-${story.id}`;
  const hasSharedReel = Boolean(story.sharedReelId || story.sharedReelAuthorUsername);

  async function handleReact(emoji: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch(`/api/stories/${story.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      onNotify(`Reacted ${emoji} to story`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to react');
    }
  }

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!replyText.trim()) return;
    try {
      await apiFetch(`/api/stories/${story.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ replyText }),
      });
      setReplyText('');
      onNotify('Reply sent to story author');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send reply');
    }
  }

  async function handleSaveStory() {
    if (!story.allowSave && !isAuthor) {
      onNotify('Story author has disabled saving.');
      return;
    }
    try {
      await triggerDeviceDownload(
        story.mediaUrl,
        `vibetribe-story-${story.author.username}-${story.id.slice(-6)}.${
          story.mediaType === 'video' ? 'mp4' : 'jpg'
        }`
      );
      onNotify('Story saved to your device Downloads folder.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save story.');
    }
  }

  async function handleDeleteStory() {
    try {
      await apiFetch(`/api/stories/${story.id}`, { method: 'DELETE' });
      onNotify('Story removed.');
      onRefresh();
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete story.');
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full-Screen Story Viewer"
      data-testid="story-fullscreen-viewer"
      className="fixed inset-0 z-50 w-screen h-[100dvh] bg-black flex flex-col overflow-hidden"
    >
      {/* Full-Screen Media Canvas */}
      <div className="relative flex-1 w-full h-full flex items-center justify-center bg-black overflow-hidden">
        {/* Progress Bars */}
        <div
          style={{ top: 'calc(0.75rem + var(--vt-safe-top))' }}
          className="absolute inset-x-3 sm:inset-x-6 z-30 flex gap-1.5 max-w-xl mx-auto"
        >
          {stories.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setIndex(idx)}
              aria-label={`Story ${idx + 1}`}
              className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"
            >
              <div
                className={`h-full transition-all ${
                  idx <= index ? 'w-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]' : 'w-0'
                }`}
              />
            </button>
          ))}
        </div>

        {/* Floating Full-Screen Top Header */}
        <div
          style={{ paddingTop: 'calc(1.75rem + var(--vt-safe-top))' }}
          className="absolute top-0 inset-x-0 z-20 pb-6 px-4 sm:px-6 bg-gradient-to-b from-black/85 via-black/45 to-transparent"
        >
          <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (onOpenUserProfile) {
                  vibeSongPlayer.stop();
                  onClose();
                  onOpenUserProfile(story.author.id);
                }
              }}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <Avatar src={story.author.avatarUrl} name={story.author.displayName} size="sm" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                  <span className="truncate">{story.author.displayName}</span>
                  {story.author.isPremium && <VerifiedBlueBadge size="xs" />}
                  {story.author.customNickname && (
                    <span className="text-[11px] text-violet-200 font-medium truncate">
                      · {story.author.customNickname}
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-300 flex items-center gap-1.5">
                  <span>{formatRelativeTime(story.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    {story.privacy === 'everyone' && <Globe className="w-3 h-3" />}
                    {story.privacy === 'friends' && <Users className="w-3 h-3" />}
                    {story.privacy === 'selected' && <Lock className="w-3 h-3" />}
                    {story.privacy === 'friends' ? 'Friends & Following' : story.privacy}
                  </span>
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              {(story.mediaType === 'video' || Boolean(story.songTitle || story.songUrl)) && (
                <button
                  type="button"
                  onClick={() => setVideoMuted((m) => !m)}
                  aria-label={videoMuted ? 'Unmute story audio' : 'Mute story audio'}
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-white/90 hover:bg-white/10"
                >
                  {videoMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}
              {(story.allowSave || isAuthor) && (
                <button
                  type="button"
                  onClick={handleSaveStory}
                  aria-label="Save story to device"
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-white/90 hover:bg-white/10"
                >
                  <Download className="w-4 h-4" />
                </button>
              )}
              {isAuthor && (
                <button
                  type="button"
                  onClick={handleDeleteStory}
                  aria-label="Delete story"
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  vibeSongPlayer.stop();
                  onClose();
                }}
                aria-label="Close story viewer"
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {songLabel && (
            <div className="max-w-xl mx-auto mt-2">
              <button
                type="button"
                onClick={() =>
                  vibeSongPlayer.toggle(`story-${story.id}`, {
                    songTitle: story.songTitle,
                    songArtist: story.songArtist,
                    songUrl: story.songUrl,
                  })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/60 border border-white/15 text-[11px] text-pink-200 max-w-[260px]"
              >
                <Music2 className="w-3 h-3 shrink-0" />
                <span className="truncate">{songLabel}</span>
                {storyAudioPlaying ? (
                  <Volume2 className="w-3 h-3 shrink-0 text-emerald-300" />
                ) : (
                  <VolumeX className="w-3 h-3 shrink-0 opacity-75" />
                )}
              </button>
            </div>
          )}
        </div>

        {/* Full-bleed Story Media Frame */}
        <div className="relative w-full h-full md:max-w-[540px] md:mx-auto flex items-center justify-center bg-black overflow-hidden">
          {story.mediaType === 'video' ? (
            <video
              key={story.id}
              src={story.mediaUrl}
              autoPlay
              loop
              playsInline
              muted={videoMuted}
              controls
              className="w-full h-full object-cover md:object-contain"
            />
          ) : (
            <img
              key={story.id}
              src={story.mediaUrl}
              alt={story.caption || `${story.author.displayName}'s story`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover md:object-contain"
            />
          )}

          {/* Left / Right tap navigation */}
          <button
            type="button"
            aria-label="Previous story"
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            className="absolute inset-y-20 left-0 w-1/4 z-10 flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition-opacity"
          >
            {index > 0 && (
              <span className="w-9 h-9 rounded-full bg-black/55 backdrop-blur-md text-white hidden sm:flex items-center justify-center">
                <ChevronLeft className="w-5 h-5" />
              </span>
            )}
          </button>
          <button
            type="button"
            aria-label="Next story"
            onClick={() => {
              if (index < stories.length - 1) setIndex(index + 1);
              else {
                vibeSongPlayer.stop();
                onClose();
              }
            }}
            className="absolute inset-y-20 right-0 w-1/4 z-10 flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition-opacity"
          >
            <span className="w-9 h-9 rounded-full bg-black/55 backdrop-blur-md text-white hidden sm:flex items-center justify-center">
              <ChevronRight className="w-5 h-5" />
            </span>
          </button>

          {/* Bottom Story Overlay: Shared Reel Card + @Mentions + Caption */}
          {(hasSharedReel || (story.mentions && story.mentions.length > 0) || story.caption) && (
            <div className="absolute bottom-3 inset-x-3 z-20 space-y-2 pointer-events-auto">
              {hasSharedReel && (
                <div className="p-2.5 rounded-2xl bg-black/75 backdrop-blur-md border border-pink-400/35 flex items-center justify-between gap-2.5">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shrink-0">
                      <Film className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-white truncate">
                        Reel by @{story.sharedReelAuthorUsername || story.author.username}
                      </p>
                      {story.sharedReelCaption && (
                        <p className="text-[10px] text-slate-300 truncate">{story.sharedReelCaption}</p>
                      )}
                    </div>
                  </div>
                  {onOpenReel && story.sharedReelId && (
                    <button
                      type="button"
                      onClick={() => {
                        vibeSongPlayer.stop();
                        onClose();
                        onOpenReel(story.sharedReelId!);
                      }}
                      className="h-8 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-[11px] font-semibold text-white flex items-center gap-1 shrink-0"
                    >
                      <Play className="w-3 h-3 fill-white" />
                      Watch Reel
                    </button>
                  )}
                </div>
              )}

              {story.mentions && story.mentions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {story.mentions.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (onOpenUserProfile) {
                          vibeSongPlayer.stop();
                          onClose();
                          onOpenUserProfile(m.id);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-black/75 backdrop-blur-md border border-violet-400/40 text-xs font-semibold text-pink-200 hover:text-white hover:border-pink-400 transition-colors"
                    >
                      <AtSign className="w-3 h-3 text-pink-400" />
                      <span>{m.username}</span>
                      {m.isPremium && <VerifiedBlueBadge size="xs" />}
                    </button>
                  ))}
                </div>
              )}

              {story.caption && (
                <div className="p-3 rounded-2xl bg-black/70 backdrop-blur-md border border-white/10 text-xs text-white">
                  <RichMediaTextRenderer text={story.caption} compact />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Interactive Footer */}
      <div className="relative z-20 bg-[#100B20]/95 backdrop-blur-md border-t border-white/10 px-4 py-3">
        <div className="max-w-xl mx-auto space-y-2.5">
          {isAuthor && (
            <div>
              <button
                type="button"
                onClick={() => setShowViewers((v) => !v)}
                className="flex items-center gap-2 text-xs font-medium text-violet-300 hover:text-white"
              >
                <Eye className="w-4 h-4" />
                <span className="tabular-nums">{story.viewersCount} viewers</span>
              </button>
              {showViewers && (
                <div className="mt-2 max-h-28 overflow-y-auto space-y-1.5 border-t border-white/10 pt-2">
                  {story.viewers.length === 0 ? (
                    <p className="text-xs text-slate-400">No viewers recorded yet.</p>
                  ) : (
                    story.viewers.map((v) => (
                      <div key={v.id} className="flex items-center justify-between text-xs">
                        <span className="text-white">{v.display_name}</span>
                        <span className="text-slate-400">{formatRelativeTime(v.viewed_at)}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-1">
            {REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleReact(emoji)}
                className="min-h-[38px] flex-1 rounded-xl bg-white/5 hover:bg-white/15 text-base transition-colors"
              >
                {emoji}
              </button>
            ))}
          </div>

          <form onSubmit={handleReply} className="flex items-center gap-2">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Reply to story..."
              className="flex-1 h-10 px-3.5 rounded-xl bg-[#070511] border border-white/10 text-sm text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              aria-label="Send story reply"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

interface CreateStoryModalProps {
  open: boolean;
  preselectedFiles?: File[];
  preselectedMedia?: { url: string; mediaType: 'image' | 'video' } | null;
  preselectedReel?: FeedPost | null;
  availableReels?: FeedPost[];
  isPremium?: boolean;
  onOpenProGallery?: () => void;
  onClose: () => void;
  onCreated: () => void;
  onNotify: (msg: string) => void;
}

export function CreateStoryModal({
  open,
  preselectedFiles,
  preselectedMedia = null,
  preselectedReel,
  availableReels = [],
  isPremium = false,
  onOpenProGallery,
  onClose,
  onCreated,
  onNotify,
}: CreateStoryModalProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [recentLibrary, setRecentLibrary] = useState<MediaAsset[]>([]);
  const [pickedLibraryMedia, setPickedLibraryMedia] = useState<MediaAsset | null>(null);
  const [pickedReel, setPickedReel] = useState<FeedPost | null>(null);
  const [caption, setCaption] = useState('');
  const [mentions, setMentions] = useState<UserMentionTag[]>([]);
  const [privacy, setPrivacy] = useState<'everyone' | 'friends' | 'selected'>('everyone');
  const [allowSave, setAllowSave] = useState(true);
  const [storySong, setStorySong] = useState<SelectedSongValue>({
    songTitle: '',
    songArtist: '',
    songUrl: '',
  });
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setFiles([]);
      setPreviewUrl('');
      setPickedLibraryMedia(null);
      setPickedReel(null);
      setMentions([]);
      setCaption('');
      setPickerOpen(false);
      return;
    }
    if (preselectedReel) {
      setFiles([]);
      setPreviewUrl('');
      setPickedLibraryMedia(null);
      setPickedReel(preselectedReel);
      setCaption(
        preselectedReel.caption
          ? `Shared @${preselectedReel.author.username}: ${preselectedReel.caption.slice(0, 100)}`
          : `Shared @${preselectedReel.author.username}'s Reel`
      );
      setStorySong({
        songTitle: preselectedReel.songTitle || '',
        songArtist: preselectedReel.songArtist || '',
        songUrl: preselectedReel.songUrl || '',
      });
    } else if (preselectedFiles && preselectedFiles.length > 0) {
      setPickedReel(null);
      setPickedLibraryMedia(null);
      setFiles(preselectedFiles);
      setPreviewUrl(URL.createObjectURL(preselectedFiles[0]));
    } else if (preselectedMedia?.url) {
      setPickedReel(null);
      setFiles([]);
      setPreviewUrl('');
      setPickedLibraryMedia({
        id: `pro-${Date.now()}`,
        url: preselectedMedia.url,
        mediaType: preselectedMedia.mediaType,
        source: 'gallery',
        privacy: 'public',
        originalName: 'Gallery Media',
        sizeBytes: 0,
        createdAt: Date.now(),
      });
    }
    apiFetch<{ items: MediaAsset[] }>('/api/media/my')
      .then((res) =>
        setRecentLibrary(
          res.items.filter((i) => i.mediaType === 'image' || i.mediaType === 'video').slice(0, 9)
        )
      )
      .catch(() => setRecentLibrary([]));
  }, [open, preselectedFiles, preselectedMedia, preselectedReel]);

  if (!open) return null;

  function handleSelectFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;
    setPickedLibraryMedia(null);
    setPickedReel(null);
    setFiles(selected);
    setPreviewUrl(URL.createObjectURL(selected[0]));
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (files.length === 0 && !pickedLibraryMedia && !pickedReel) return;
    setUploading(true);
    try {
      const targetPrivacy = privacy === 'everyone' ? 'public' : 'friends';
      const mentionIds = mentions.map((m) => m.id);

      if (files.length > 0) {
        const uploaded = await uploadFilesToCloud(files, 'story', targetPrivacy);
        for (const item of uploaded.items) {
          await apiFetch('/api/stories', {
            method: 'POST',
            body: JSON.stringify({
              mediaUrl: item.url,
              mediaType: item.mediaType === 'video' ? 'video' : 'image',
              caption,
              privacy,
              allowSave,
              mentionIds,
              songTitle: storySong.songTitle,
              songArtist: storySong.songArtist,
              songUrl: storySong.songUrl,
            }),
          });
        }
      } else if (pickedReel) {
        await apiFetch('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            mediaUrl: pickedReel.mediaUrl,
            mediaType: pickedReel.mediaType === 'video' ? 'video' : 'image',
            caption,
            privacy,
            allowSave,
            mentionIds,
            sharedReelId: pickedReel.id,
            sharedReelAuthorUsername: pickedReel.author.username,
            sharedReelAuthorName: pickedReel.author.displayName,
            sharedReelCaption: pickedReel.caption,
            songTitle: storySong.songTitle,
            songArtist: storySong.songArtist,
            songUrl: storySong.songUrl,
          }),
        });
      } else if (pickedLibraryMedia) {
        await apiFetch('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            mediaUrl: pickedLibraryMedia.url,
            mediaType: pickedLibraryMedia.mediaType === 'video' ? 'video' : 'image',
            caption,
            privacy,
            allowSave,
            mentionIds,
            songTitle: storySong.songTitle,
            songArtist: storySong.songArtist,
            songUrl: storySong.songUrl,
          }),
        });
      }
      onNotify(
        pickedReel
          ? 'Reel added to your 24-hour full-screen Story!'
          : mentions.length > 0
            ? `24h story published with ${mentions.length} mention(s)!`
            : '24-hour story published.'
      );
      setFiles([]);
      setPreviewUrl('');
      setPickedLibraryMedia(null);
      setPickedReel(null);
      setMentions([]);
      setCaption('');
      setStorySong({ songTitle: '', songArtist: '', songUrl: '' });
      vibeSongPlayer.stop();
      onCreated();
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Story upload failed.');
    } finally {
      setUploading(false);
    }
  }

  const activePreviewUrl = previewUrl || pickedReel?.mediaUrl || pickedLibraryMedia?.url || '';
  const activeIsVideo =
    files[0]?.type.startsWith('video/') ||
    pickedReel?.mediaType === 'video' ||
    pickedLibraryMedia?.mediaType === 'video';
  const reelPickList = availableReels.filter((r) => Boolean(r.mediaUrl)).slice(0, 8);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Upload Story"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
    >
      <form
        onSubmit={handlePublish}
        className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl bg-[#141028] border border-white/10 p-5 sm:p-6 text-white space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-semibold">
              {pickedReel ? 'Share Reel to Story' : 'Add 24h Full-Screen Story'}
            </h3>
            <p className="text-[11px] text-slate-400">
              Upload photo/video or pick an uploaded Reel &amp; @mention people
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              vibeSongPlayer.stop();
              onClose();
            }}
            aria-label="Close story uploader"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleSelectFiles}
          className="sr-only"
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/*"
          onChange={handleSelectFiles}
          className="sr-only"
        />

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => (onOpenProGallery ? onOpenProGallery() : photoInputRef.current?.click())}
            className="w-full cursor-pointer rounded-2xl border border-dashed border-violet-400/40 bg-[#0D0A1B] p-4 text-center hover:border-pink-400/70 transition-colors min-h-[150px] flex flex-col items-center justify-center gap-2"
          >
            {activePreviewUrl ? (
              <div className="space-y-2 w-full">
                {activeIsVideo ? (
                  <video src={activePreviewUrl} className="max-h-52 mx-auto rounded-xl" controls />
                ) : (
                  <img src={activePreviewUrl} alt="Story preview" className="max-h-52 mx-auto rounded-xl object-cover" />
                )}
                {pickedReel && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-pink-500/20 border border-pink-400/35 text-[11px] font-semibold text-pink-200">
                    <Film className="w-3.5 h-3.5" />
                    Reel by @{pickedReel.author.username}
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-1.5 flex flex-col items-center">
                <ImagePlus className="w-8 h-8 text-pink-300" />
                <p className="text-sm font-medium text-white">Open Creator Gallery</p>
                <p className="text-xs text-slate-400">Pick photos or videos cleanly · Disappears in 24h</p>
              </div>
            )}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="h-9 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-violet-200 flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-3.5 h-3.5" /> Phone Photos
            </button>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="h-9 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-pink-200 flex items-center justify-center gap-1.5"
            >
              <Film className="w-3.5 h-3.5" /> Phone Videos
            </button>
          </div>
        </div>

        {reelPickList.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-pink-400" />
              Or Put an Uploaded Reel on Story
            </p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {reelPickList.map((reel) => (
                <button
                  key={reel.id}
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    setPreviewUrl('');
                    setPickedLibraryMedia(null);
                    setPickedReel(reel);
                    if (!caption.trim()) {
                      setCaption(
                        reel.caption
                          ? `Shared @${reel.author.username}: ${reel.caption.slice(0, 90)}`
                          : `Shared @${reel.author.username}'s Reel`
                      );
                    }
                  }}
                  className={`relative w-20 h-24 shrink-0 rounded-xl overflow-hidden border text-left ${
                    pickedReel?.id === reel.id
                      ? 'border-pink-400 ring-2 ring-pink-400/50'
                      : 'border-white/10'
                  }`}
                >
                  {reel.mediaType === 'video' ? (
                    <video src={reel.mediaUrl} className="w-full h-full object-cover" muted />
                  ) : (
                    <img src={reel.mediaUrl} alt={reel.caption} className="w-full h-full object-cover" />
                  )}
                  <span className="absolute inset-x-0 bottom-0 p-1 bg-black/70 text-[9px] font-semibold text-white truncate">
                    @{reel.author.username}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {recentLibrary.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-300">Recents · Phone &amp; Cloud Gallery</p>
            <div className="grid grid-cols-3 gap-1.5">
              {recentLibrary.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    setPreviewUrl('');
                    setPickedReel(null);
                    setPickedLibraryMedia(item);
                  }}
                  className={`relative aspect-square rounded-xl overflow-hidden border ${
                    pickedLibraryMedia?.id === item.id
                      ? 'border-pink-400 ring-2 ring-pink-400/50'
                      : 'border-white/10'
                  }`}
                >
                  {item.mediaType === 'video' ? (
                    <video src={item.url} className="w-full h-full object-cover" />
                  ) : (
                    <img src={item.url} alt={item.originalName} className="w-full h-full object-cover" />
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Mention People in Story */}
        <PeopleTagPicker
          label="Mention People in Story (@)"
          selected={mentions}
          onChange={setMentions}
          placeholder="Search @username to mention..."
        />

        {/* Song Picker for Story */}
        <SongPicker
          value={storySong}
          onChange={setStorySong}
          onNotify={onNotify}
          compact
          contextLabel="Story"
        />

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="story-caption" className="block text-xs text-slate-300">
              Caption (you can also type @username)
            </label>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="text-[11px] font-medium text-pink-300 hover:text-white flex items-center gap-1"
            >
              <Smile className="w-3.5 h-3.5" /> GIF / Stickers
            </button>
          </div>
          <input
            id="story-caption"
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Share a moment, @mention people, or insert GIF..."
            className="w-full h-11 px-3.5 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="story-privacy" className="block text-xs text-slate-300 mb-1">
              Who can view
            </label>
            <select
              id="story-privacy"
              value={privacy}
              onChange={(e) => setPrivacy(e.target.value as 'everyone' | 'friends' | 'selected')}
              className="w-full h-11 px-3 rounded-xl bg-[#0D0A1B] border border-white/10 text-sm text-white"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Followers &amp; Following</option>
              <option value="selected">Selected People</option>
            </select>
          </div>
          <label className="flex items-center gap-2.5 pt-5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={allowSave}
              onChange={(e) => setAllowSave(e.target.checked)}
              className="w-4 h-4 accent-violet-500"
            />
            Allow viewers to save
          </label>
        </div>

        <button
          type="submit"
          disabled={(files.length === 0 && !pickedLibraryMedia && !pickedReel) || uploading}
          className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white disabled:opacity-50"
        >
          {uploading ? 'Publishing...' : pickedReel ? 'Add Reel to Story' : 'Publish Story'}
        </button>
      </form>

      <MediaLibraryPicker
        open={pickerOpen}
        isPremium={isPremium}
        onClose={() => setPickerOpen(false)}
        onSelectToken={(token) => {
          setCaption((prev) => `${prev} ${token}`.trim());
          setPickerOpen(false);
        }}
        onNotify={onNotify}
        currentUserLoggedIn={true}
      />
    </div>
  );
}
