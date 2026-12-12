import type { FeedPost, MediaAsset } from '../types/vibe';

export type CreateFormat = 'post' | 'story' | 'reel';
export type GalleryFilterTab = 'all' | 'photos' | 'videos' | 'reels';

export interface CreateGalleryItem {
  id: string;
  url: string;
  mediaType: 'image' | 'video';
  source: 'device' | 'cloud' | 'reel' | 'post' | 'starter';
  title: string;
  createdAt: number;
  file?: File;
}

export interface SelectedGalleryMedia {
  url: string;
  mediaType: 'image' | 'video';
  format: CreateFormat;
  file?: File;
  title?: string;
}

const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v|3gp|mkv|avi|flv|mpeg|mpg|ogv|ts)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|bmp|avif|heic|heif|svg)$/i;

export function isVideoFileOrMime(fileName: string, mimeType = ''): boolean {
  if (mimeType.toLowerCase().startsWith('video/')) return true;
  return VIDEO_EXT_RE.test(fileName.trim());
}

export function isImageFileOrMime(fileName: string, mimeType = ''): boolean {
  if (mimeType.toLowerCase().startsWith('image/')) return true;
  return IMAGE_EXT_RE.test(fileName.trim());
}

export function getCreateFormatHeaderTitle(format: CreateFormat): string {
  if (format === 'story') return 'Add to Story';
  if (format === 'reel') return 'New Reel';
  return 'New Post';
}

export function getCreateFormatCtaLabel(format: CreateFormat): string {
  if (format === 'story') return 'Next · Story';
  if (format === 'reel') return 'Next · Reel';
  return 'Next';
}

export function buildUnifiedGalleryItems(input: {
  deviceItems?: CreateGalleryItem[];
  cloudItems?: MediaAsset[];
  userPosts?: FeedPost[];
  allPosts?: FeedPost[];
  starterItems?: Array<{ id: string; url: string; title: string; mediaType?: 'image' | 'video' }>;
}): CreateGalleryItem[] {
  const seenUrls = new Set<string>();
  const result: CreateGalleryItem[] = [];

  const pushUnique = (item: CreateGalleryItem) => {
    const key = (item.url || '').trim();
    if (!key || seenUrls.has(key)) return;
    seenUrls.add(key);
    result.push(item);
  };

  for (const d of input.deviceItems || []) {
    pushUnique(d);
  }

  const sortedCloud = [...(input.cloudItems || [])].sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  for (const c of sortedCloud) {
    if (c.mediaType !== 'image' && c.mediaType !== 'video') continue;
    pushUnique({
      id: `cloud-${c.id}`,
      url: c.url,
      mediaType: c.mediaType,
      source: 'cloud',
      title: c.originalName || (c.mediaType === 'video' ? 'Saved Video' : 'Saved Photo'),
      createdAt: c.createdAt || 0,
    });
  }

  const combinedPosts = [...(input.userPosts || []), ...(input.allPosts || [])].sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  for (const p of combinedPosts) {
    if (!p.mediaUrl) continue;
    const isReelItem = Boolean(p.isReel || p.mediaType === 'video');
    pushUnique({
      id: `post-${p.id}`,
      url: p.mediaUrl,
      mediaType: p.mediaType === 'video' ? 'video' : 'image',
      source: isReelItem ? 'reel' : 'post',
      title: p.caption ? p.caption.slice(0, 48) : `@${p.author.username}`,
      createdAt: p.createdAt || 0,
    });
  }

  (input.starterItems || []).forEach((s, idx) => {
    pushUnique({
      id: s.id,
      url: s.url,
      mediaType: s.mediaType || 'image',
      source: 'starter',
      title: s.title,
      createdAt: idx + 1,
    });
  });

  return result;
}

export function filterGalleryItems(
  items: CreateGalleryItem[],
  tab: GalleryFilterTab
): CreateGalleryItem[] {
  if (tab === 'photos') return items.filter((item) => item.mediaType === 'image');
  if (tab === 'videos') return items.filter((item) => item.mediaType === 'video');
  if (tab === 'reels') {
    return items.filter((item) => item.mediaType === 'video' || item.source === 'reel');
  }
  return items;
}

export function pickDefaultGallerySelection(
  items: CreateGalleryItem[],
  format: CreateFormat
): CreateGalleryItem | null {
  if (items.length === 0) return null;
  if (format === 'reel') {
    const firstVideo = items.find((item) => item.mediaType === 'video');
    if (firstVideo) return firstVideo;
  }
  return items[0] || null;
}
