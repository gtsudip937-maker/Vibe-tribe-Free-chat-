import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Film,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Play,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { FeedPost, MediaAsset, UserProfile } from '../types/vibe';
import { apiFetch } from '../utils/api';
import { registerChildBackHandler } from '../lib/backNavigation';
import {
  buildUnifiedGalleryItems,
  filterGalleryItems,
  getCreateFormatCtaLabel,
  getCreateFormatHeaderTitle,
  isVideoFileOrMime,
  pickDefaultGallerySelection,
  type CreateFormat,
  type CreateGalleryItem,
  type GalleryFilterTab,
  type SelectedGalleryMedia,
} from '../lib/createGallery';
import studioImg from '../assets/images/vibe_post_studio_1796239142815.jpg';
import skylineImg from '../assets/images/vibe_post_skyline_1796239143206.jpg';
import communityImg from '../assets/images/vibe_hero_community_1796239141284.jpg';

const STARTER_GALLERY_MEDIA = [
  { id: 'starter-studio', url: studioImg, title: 'VIBE Studio Look', mediaType: 'image' as const },
  { id: 'starter-skyline', url: skylineImg, title: 'Neon Skyline', mediaType: 'image' as const },
  { id: 'starter-community', url: communityImg, title: 'Creator Tribe', mediaType: 'image' as const },
];

interface CreateMediaGalleryModalProps {
  open: boolean;
  initialFormat?: CreateFormat;
  currentUser: UserProfile | null;
  posts: FeedPost[];
  onClose: () => void;
  onContinue: (selection: SelectedGalleryMedia) => void;
  onOpenCamera: (format: CreateFormat) => void;
  onNotify?: (msg: string) => void;
}

export function CreateMediaGalleryModal({
  open,
  initialFormat = 'post',
  currentUser,
  posts,
  onClose,
  onContinue,
  onOpenCamera,
  onNotify,
}: CreateMediaGalleryModalProps) {
  const [format, setFormat] = useState<CreateFormat>(initialFormat);
  const [filterTab, setFilterTab] = useState<GalleryFilterTab>(
    initialFormat === 'reel' ? 'videos' : 'all'
  );
  const [cloudItems, setCloudItems] = useState<MediaAsset[]>([]);
  const [deviceItems, setDeviceItems] = useState<CreateGalleryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [fitContain, setFitContain] = useState<boolean>(true);
  const [loadingCloud, setLoadingCloud] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormat(initialFormat);
    setFilterTab(initialFormat === 'reel' ? 'videos' : 'all');
  }, [open, initialFormat]);

  useEffect(() => {
    if (!open || !currentUser) {
      if (!currentUser) setCloudItems([]);
      return;
    }
    setLoadingCloud(true);
    apiFetch<{ items: MediaAsset[] }>('/api/media/my')
      .then((res) => setCloudItems(res.items || []))
      .catch(() => setCloudItems([]))
      .finally(() => setLoadingCloud(false));
  }, [open, currentUser?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const unregister = registerChildBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unregister();
    };
  }, [open, onClose]);

  const userPosts = useMemo(
    () => (currentUser ? posts.filter((p) => p.userId === currentUser.id) : []),
    [posts, currentUser]
  );

  const allItems = useMemo(
    () =>
      buildUnifiedGalleryItems({
        deviceItems,
        cloudItems,
        userPosts,
        allPosts: posts,
        starterItems: STARTER_GALLERY_MEDIA,
      }),
    [deviceItems, cloudItems, userPosts, posts]
  );

  const visibleItems = useMemo(
    () => filterGalleryItems(allItems, filterTab),
    [allItems, filterTab]
  );

  const selectedItem = useMemo(() => {
    const foundInVisible = visibleItems.find((i) => i.id === selectedId);
    if (foundInVisible) return foundInVisible;
    const foundInAll = allItems.find((i) => i.id === selectedId);
    if (foundInAll) return foundInAll;
    return (
      pickDefaultGallerySelection(visibleItems, format) ||
      pickDefaultGallerySelection(allItems, format)
    );
  }, [visibleItems, allItems, selectedId, format]);

  useEffect(() => {
    if (open && !selectedId && selectedItem) {
      setSelectedId(selectedItem.id);
    }
  }, [open, selectedId, selectedItem]);

  if (!open) return null;

  function handlePickedFiles(fileList: FileList | null, expectedKind: 'image' | 'video') {
    const picked = Array.from(fileList || []);
    if (picked.length === 0) return;

    const now = Date.now();
    const mapped: CreateGalleryItem[] = picked.map((file, idx) => {
      const isVid =
        expectedKind === 'video' || isVideoFileOrMime(file.name, file.type);
      return {
        id: `device-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        url: URL.createObjectURL(file),
        mediaType: isVid ? 'video' : 'image',
        source: 'device',
        title: file.name || (isVid ? 'Phone Video' : 'Phone Photo'),
        createdAt: now + (picked.length - idx),
        file,
      };
    });

    setDeviceItems((prev) => [...mapped, ...prev]);
    setSelectedId(mapped[0].id);
    if (mapped[0].mediaType === 'video') {
      if (filterTab === 'photos') setFilterTab('all');
      if (format === 'post') setFormat('reel');
    } else if (filterTab === 'videos') {
      setFilterTab('photos');
    }
    onNotify?.(
      `${mapped.length} ${mapped.length === 1 ? (mapped[0].mediaType === 'video' ? 'video' : 'photo') : 'items'} added to Gallery`
    );
  }

  function handleContinue() {
    if (!selectedItem) {
      onNotify?.('Select a photo or video first, or open Camera.');
      return;
    }
    onContinue({
      url: selectedItem.url,
      mediaType: selectedItem.mediaType,
      format,
      file: selectedItem.file,
      title: selectedItem.title,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={getCreateFormatHeaderTitle(format)}
      data-testid="pro-create-gallery"
      className="fixed inset-0 z-[75] w-screen h-[100dvh] bg-[#070511] text-white flex flex-col overflow-hidden"
    >
      {/* Hidden Gallery-Specific Pickers (no capture attribute so OS opens Photo/Video Gallery cleanly) */}
      <input
        ref={photoInputRef}
        data-testid="gallery-input-photos"
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          handlePickedFiles(e.target.files, 'image');
          e.target.value = '';
        }}
        className="sr-only"
      />
      <input
        ref={videoInputRef}
        data-testid="gallery-input-videos"
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/*"
        multiple
        onChange={(e) => {
          handlePickedFiles(e.target.files, 'video');
          e.target.value = '';
        }}
        className="sr-only"
      />

      {/* Instagram Professional Account Top Header */}
      <header
        style={{ paddingTop: 'max(0.5rem, var(--vt-safe-top))' }}
        className="px-3 sm:px-5 min-h-[54px] border-b border-white/10 bg-[#0B0918]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Gallery"
            className="min-h-[42px] min-w-[42px] rounded-xl hover:bg-white/10 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-white truncate leading-tight">
              {getCreateFormatHeaderTitle(format)}
            </h2>
            <p className="text-[10px] text-slate-400 truncate">
              Creator Gallery · Photos &amp; Videos
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="pro-gallery-next"
          disabled={!selectedItem}
          onClick={handleContinue}
          className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white shadow-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap"
        >
          {getCreateFormatCtaLabel(format)}
        </button>
      </header>

      {/* Main Split Workspace: Live Media Preview (top / left) + Gallery Grid (bottom / right) */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
        {/* Live Preview Stage */}
        <div className="relative h-[37dvh] min-h-[220px] sm:h-[42dvh] lg:h-full lg:col-span-5 bg-black border-b lg:border-b-0 lg:border-r border-white/10 flex items-center justify-center overflow-hidden shrink-0">
          {selectedItem ? (
            selectedItem.mediaType === 'video' ? (
              <video
                key={selectedItem.id}
                src={selectedItem.url}
                controls
                autoPlay
                loop
                playsInline
                className={`w-full h-full ${fitContain ? 'object-contain' : 'object-cover'}`}
              />
            ) : (
              <img
                key={selectedItem.id}
                src={selectedItem.url}
                alt={selectedItem.title}
                referrerPolicy="no-referrer"
                className={`w-full h-full ${fitContain ? 'object-contain' : 'object-cover'}`}
              />
            )
          ) : (
            <div className="p-6 text-center space-y-2">
              <ImageIcon className="w-10 h-10 text-violet-300 mx-auto" />
              <p className="text-xs text-slate-300">
                Tap Photos, Videos, or Camera to select media
              </p>
            </div>
          )}

          {/* Subtle Corner Overlay Controls inside Preview */}
          {selectedItem && (
            <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
              <button
                type="button"
                onClick={() => setFitContain((v) => !v)}
                aria-label={fitContain ? 'Fill frame' : 'Fit full media'}
                className="pointer-events-auto h-9 w-9 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-md border border-white/15 text-white flex items-center justify-center"
              >
                {fitContain ? (
                  <Maximize2 className="w-4 h-4" />
                ) : (
                  <Minimize2 className="w-4 h-4" />
                )}
              </button>

              <span className="px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1.5 max-w-[72%] overflow-hidden">
                {selectedItem.mediaType === 'video' ? (
                  <Film className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                )}
                <span className="flex-1 min-w-0 truncate">{selectedItem.title}</span>
              </span>
            </div>
          )}
        </div>

        {/* Album / Media Filter Strip + Phone Gallery Actions + 3-Col Grid */}
        <div className="flex-1 min-h-0 lg:col-span-7 flex flex-col bg-[#0B0918]">
          {/* Source & Album Toolbar */}
          <div className="px-3 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#110E22] shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(
                [
                  ['all', 'Recents'],
                  ['photos', 'Photos'],
                  ['videos', 'Videos'],
                  ['reels', 'Reels'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  data-testid={`gallery-tab-${tabId}`}
                  onClick={() => setFilterTab(tabId)}
                  className={`h-8 px-3 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    filterTab === tabId
                      ? 'bg-white text-[#0B0918]'
                      : 'bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="gallery-add-photo-btn"
                onClick={() => photoInputRef.current?.click()}
                className="h-8 px-2.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/35 text-[11px] font-semibold text-violet-100 flex items-center gap-1 whitespace-nowrap"
              >
                <ImageIcon className="w-3.5 h-3.5 text-violet-300" />
                Phone Photos
              </button>
              <button
                type="button"
                data-testid="gallery-add-video-btn"
                onClick={() => videoInputRef.current?.click()}
                className="h-8 px-2.5 rounded-xl bg-pink-500/20 hover:bg-pink-500/35 border border-pink-400/35 text-[11px] font-semibold text-pink-100 flex items-center gap-1 whitespace-nowrap"
              >
                <Video className="w-3.5 h-3.5 text-pink-300" />
                Phone Videos
              </button>
              <button
                type="button"
                data-testid="gallery-open-camera-btn"
                onClick={() => onOpenCamera(format)}
                aria-label="Open Camera"
                className="h-8 w-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Edge-to-Edge 3-Column Gallery Grid */}
          <div className="flex-1 overflow-y-auto p-1">
            {loadingCloud && allItems.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-10">
                Loading your creator gallery...
              </p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1">
                {/* First Quick Tile: Pro Camera */}
                <button
                  type="button"
                  onClick={() => onOpenCamera(format)}
                  className="aspect-square bg-gradient-to-br from-[#1C1438] to-[#0E0B1D] border border-white/10 flex flex-col items-center justify-center gap-1.5 text-white hover:border-pink-400/60 transition-colors"
                >
                  <span className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                    <Camera className="w-5 h-5 text-pink-300" />
                  </span>
                  <span className="text-[11px] font-semibold">Camera</span>
                </button>

                {/* Second Quick Tile when viewing Videos tab with few videos: Pick Video from Phone */}
                {filterTab === 'videos' && (
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="aspect-square bg-[#15112B] border border-dashed border-pink-400/45 flex flex-col items-center justify-center gap-1.5 text-pink-200 hover:border-pink-400 transition-colors px-2 text-center"
                  >
                    <Video className="w-5 h-5 text-pink-300" />
                    <span className="text-[11px] font-semibold leading-tight">
                      Add Video
                    </span>
                  </button>
                )}

                {visibleItems.map((item) => {
                  const isSelected = selectedItem?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid="pro-gallery-item"
                      onClick={() => setSelectedId(item.id)}
                      aria-label={`Select ${item.mediaType}: ${item.title}`}
                      aria-pressed={isSelected}
                      className={`relative aspect-square bg-black overflow-hidden group text-left ${
                        isSelected
                          ? 'ring-2 ring-pink-400 ring-inset'
                          : 'opacity-90 hover:opacity-100'
                      }`}
                    >
                      {item.mediaType === 'video' ? (
                        <video
                          src={item.url}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={item.url}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}

                      {/* Video Badge */}
                      {item.mediaType === 'video' && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/75 text-[9px] font-bold text-white flex items-center gap-0.5">
                          <Play className="w-2.5 h-2.5 fill-white" />
                          VIDEO
                        </span>
                      )}

                      {/* Selected Radio / Check Circle */}
                      <span
                        className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full border-2 flex items-center justify-center text-[11px] font-bold transition-colors ${
                          isSelected
                            ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] border-white text-white shadow'
                            : 'bg-black/45 border-white/75 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {visibleItems.length === 0 && (
              <div className="py-10 px-6 text-center space-y-3">
                <p className="text-xs text-slate-300">
                  {filterTab === 'videos'
                    ? 'No videos in your recent library yet. Tap Phone Videos above to pick videos from your phone.'
                    : 'No items in this category yet.'}
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      filterTab === 'videos'
                        ? videoInputRef.current?.click()
                        : photoInputRef.current?.click()
                    }
                    className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                  >
                    {filterTab === 'videos' ? 'Open Video Gallery' : 'Open Photo Gallery'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Instagram Professional Format Switcher: POST · STORY · REEL */}
      <footer
        style={{ paddingBottom: 'max(0.6rem, var(--vt-safe-bottom))' }}
        className="px-4 pt-2 border-t border-white/10 bg-[#0B0918] flex items-center justify-center shrink-0"
      >
        <div
          role="tablist"
          aria-label="Choose creation format"
          className="inline-flex items-center gap-1 p-1 rounded-full bg-[#15112B] border border-white/10"
        >
          {(
            [
              ['post', 'POST'],
              ['story', 'STORY'],
              ['reel', 'REEL'],
            ] as const
          ).map(([fmt, label]) => (
            <button
              key={fmt}
              type="button"
              role="tab"
              data-testid={`gallery-format-${fmt}`}
              aria-selected={format === fmt}
              onClick={() => {
                setFormat(fmt);
                if (fmt === 'reel' && visibleItems.every((i) => i.mediaType !== 'video')) {
                  // Keep user able to browse all or videos smoothly
                  const hasAnyVid = allItems.some((i) => i.mediaType === 'video');
                  if (hasAnyVid) setFilterTab('videos');
                }
              }}
              className={`min-h-[34px] px-5 rounded-full text-xs font-bold tracking-wider transition-colors whitespace-nowrap ${
                format === fmt
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
}
