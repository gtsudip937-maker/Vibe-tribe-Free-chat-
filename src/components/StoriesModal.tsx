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
} from 'lucide-react';
import { apiFetch, triggerDeviceDownload, uploadFilesToCloud, formatRelativeTime } from '../utils/api';
import { formatSongLabel } from '../lib/music';
import { vibeSongPlayer } from '../utils/audioPlayer';
import type { MediaAsset, StoryItem, UserProfile } from '../types/vibe';
import { Avatar } from './Avatar';
import { SongPicker, type SelectedSongValue } from './SongPicker';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { MediaLibraryPicker, RichMediaTextRenderer } from './MediaLibraryPicker';

interface StoriesModalProps {
  stories: StoryItem[];
  activeStoryId: string | null;
  currentUser: UserProfile | null;
  onClose: () => void;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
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
}: StoriesModalProps) {
  const [index, setIndex] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [showViewers, setShowViewers] = useState(false);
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
  }, [activeStoryId, stories]);

  const story = stories[index];

  useEffect(() => {
    if (!activeStoryId || !story || !currentUser) return;
    apiFetch(`/api/stories/${story.id}/view`, { method: 'POST' }).catch(() => {});
  }, [activeStoryId, story?.id, currentUser?.id]);

  if (!activeStoryId || !story) return null;

  const isAuthor = currentUser?.id === story.userId;
  const songLabel = formatSongLabel(story.songTitle, story.songArtist);
  const storyAudioPlaying = playingKey === `story-${story.id}`;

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
      aria-label="Story Viewer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-3 sm:p-6"
    >
      <div className="relative w-full max-w-md h-[86vh] max-h-[760px] rounded-3xl overflow-hidden bg-[#120D24] border border-white/10 flex flex-col">
        {/* Progress Bars */}
        <div className="absolute top-3 left-3 right-3 z-20 flex gap-1.5">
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

        {/* Header */}
        <div className="relative z-20 flex items-center justify-between px-4 pt-7 pb-3 bg-gradient-to-b from-black/75 to-transparent">
          <div className="flex items-center gap-2.5 min-w-0">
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
              {songLabel && (
                <button
                  type="button"
                  onClick={() =>
                    vibeSongPlayer.toggle(`story-${story.id}`, {
                      songTitle: story.songTitle,
                      songArtist: story.songArtist,
                      songUrl: story.songUrl,
                    })
                  }
                  className="mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/55 border border-white/15 text-[10px] text-pink-200 max-w-[200px]"
                >
                  <Music2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">{songLabel}</span>
                  {storyAudioPlaying ? (
                    <Volume2 className="w-3 h-3 shrink-0 text-emerald-300" />
                  ) : (
                    <VolumeX className="w-3 h-3 shrink-0 opacity-75" />
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1">
            {(story.allowSave || isAuthor) && (
              <button
                type="button"
                onClick={handleSaveStory}
                aria-label="Save story to device"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-white/85 hover:bg-white/10"
              >
                <Download className="w-4 h-4" />
              </button>
            )}
            {isAuthor && (
              <button
                type="button"
                onClick={handleDeleteStory}
                aria-label="Delete story"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-rose-300 hover:bg-rose-500/20"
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
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-white hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Media Viewport */}
        <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
          {story.mediaType === 'video' ? (
            <video
              src={story.mediaUrl}
              controls
              autoPlay
              playsInline
              className="w-full h-full object-contain"
            />
          ) : (
            <img
              src={story.mediaUrl}
              alt={story.caption || `${story.author.displayName}'s story`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}

          {/* Left / Right tap navigation */}
          <button
            type="button"
            aria-label="Previous story"
            onClick={() => setIndex((i) => Math.max(0, i - 1))}
            className="absolute inset-y-12 left-0 w-1/4"
          />
          <button
            type="button"
            aria-label="Next story"
            onClick={() => (index < stories.length - 1 ? setIndex(index + 1) : onClose())}
            className="absolute inset-y-12 right-0 w-1/4"
          />

          {story.caption && (
            <div className="absolute bottom-4 inset-x-4 p-3 rounded-2xl bg-black/65 backdrop-blur-md text-xs text-white">
              <RichMediaTextRenderer text={story.caption} compact />
            </div>
          )}
        </div>

        {/* Footer: Viewers (if author) + Reactions + Reply */}
        <div className="p-4 bg-[#140F26] border-t border-white/10 space-y-3">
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
                className="min-h-[40px] flex-1 rounded-xl bg-white/5 hover:bg-white/15 text-base transition-colors"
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
              className="flex-1 h-11 px-3.5 rounded-xl bg-[#0B0816] border border-white/10 text-sm text-white placeholder:text-slate-500"
            />
            <button
              type="submit"
              aria-label="Send story reply"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center"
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
  isPremium?: boolean;
  onClose: () => void;
  onCreated: () => void;
  onNotify: (msg: string) => void;
}

export function CreateStoryModal({
  open,
  preselectedFiles,
  isPremium = false,
  onClose,
  onCreated,
  onNotify,
}: CreateStoryModalProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [recentLibrary, setRecentLibrary] = useState<MediaAsset[]>([]);
  const [pickedLibraryMedia, setPickedLibraryMedia] = useState<MediaAsset | null>(null);
  const [caption, setCaption] = useState('');
  const [privacy, setPrivacy] = useState<'everyone' | 'friends' | 'selected'>('everyone');
  const [allowSave, setAllowSave] = useState(true);
  const [storySong, setStorySong] = useState<SelectedSongValue>({
    songTitle: '',
    songArtist: '',
    songUrl: '',
  });
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const directInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setFiles([]);
      setPreviewUrl('');
      setPickedLibraryMedia(null);
      setPickerOpen(false);
      return;
    }
    if (preselectedFiles && preselectedFiles.length > 0) {
      setPickedLibraryMedia(null);
      setFiles(preselectedFiles);
      setPreviewUrl(URL.createObjectURL(preselectedFiles[0]));
    }
    apiFetch<{ items: MediaAsset[] }>('/api/media/my')
      .then((res) =>
        setRecentLibrary(
          res.items.filter((i) => i.mediaType === 'image' || i.mediaType === 'video').slice(0, 9)
        )
      )
      .catch(() => setRecentLibrary([]));
  }, [open, preselectedFiles]);

  if (!open) return null;

  function handleSelectFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;
    setPickedLibraryMedia(null);
    setFiles(selected);
    setPreviewUrl(URL.createObjectURL(selected[0]));
  }

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (files.length === 0 && !pickedLibraryMedia) return;
    setUploading(true);
    try {
      const targetPrivacy = privacy === 'everyone' ? 'public' : 'friends';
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
              songTitle: storySong.songTitle,
              songArtist: storySong.songArtist,
              songUrl: storySong.songUrl,
            }),
          });
        }
      } else if (pickedLibraryMedia) {
        await apiFetch('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            mediaUrl: pickedLibraryMedia.url,
            mediaType: pickedLibraryMedia.mediaType === 'video' ? 'video' : 'image',
            caption,
            privacy,
            allowSave,
            songTitle: storySong.songTitle,
            songArtist: storySong.songArtist,
            songUrl: storySong.songUrl,
          }),
        });
      }
      onNotify('24-hour story published.');
      setFiles([]);
      setPreviewUrl('');
      setPickedLibraryMedia(null);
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

  const activePreviewUrl = previewUrl || pickedLibraryMedia?.url || '';
  const activeIsVideo =
    files[0]?.type.startsWith('video/') || pickedLibraryMedia?.mediaType === 'video';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Upload Story"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <form
        onSubmit={handlePublish}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-[#141028] border border-white/10 p-6 text-white space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-lg font-semibold">Add 24h Story</h3>
            <p className="text-[11px] text-slate-400">Open phone gallery or pick from Recents</p>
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
          ref={directInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          onChange={handleSelectFiles}
          className="sr-only"
        />

        <button
          type="button"
          onClick={() => directInputRef.current?.click()}
          className="w-full cursor-pointer rounded-2xl border border-dashed border-violet-400/40 bg-[#0D0A1B] p-4 text-center hover:border-pink-400/70 transition-colors min-h-[160px] flex flex-col items-center justify-center gap-2"
        >
          {activePreviewUrl ? (
            activeIsVideo ? (
              <video src={activePreviewUrl} className="max-h-52 mx-auto rounded-xl" controls />
            ) : (
              <img src={activePreviewUrl} alt="Story preview" className="max-h-52 mx-auto rounded-xl object-cover" />
            )
          ) : (
            <div className="space-y-1.5 flex flex-col items-center">
              <ImagePlus className="w-8 h-8 text-pink-300" />
              <p className="text-sm font-medium text-white">Open Phone Storage / Gallery</p>
              <p className="text-xs text-slate-400">Select photo or video directly · Disappears in 24h</p>
            </div>
          )}
        </button>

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

        {/* Song Picker for Story */}
        <SongPicker
          value={storySong}
          onChange={setStorySong}
          onNotify={onNotify}
          compact
        />

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="story-caption" className="block text-xs text-slate-300">
              Caption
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
            placeholder="Share a moment or insert GIF/sticker..."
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
              <option value="friends">Friends &amp; Following</option>
              <option value="selected">Selected Friends</option>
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
          disabled={(files.length === 0 && !pickedLibraryMedia) || uploading}
          className="w-full h-11 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white disabled:opacity-50"
        >
          {uploading ? 'Uploading...' : 'Publish Story'}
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
