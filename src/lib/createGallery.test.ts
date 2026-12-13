import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedGalleryItems,
  filterGalleryItems,
  getCreateFormatCtaLabel,
  getCreateFormatHeaderTitle,
  isImageFileOrMime,
  isVideoFileOrMime,
  pickDefaultGallerySelection,
  type CreateGalleryItem,
} from './createGallery';
import type { FeedPost } from '../types/vibe';

function makePost(overrides: Partial<FeedPost> = {}): FeedPost {
  return {
    id: overrides.id || 'p1',
    userId: 'u1',
    caption: overrides.caption || 'Sunset vibe',
    mediaUrl: overrides.mediaUrl ?? '/uploads/p1.jpg',
    mediaType: overrides.mediaType || 'image',
    filterName: 'Original',
    likesCount: 0,
    commentsCount: 0,
    sharesCount: 0,
    isTrending: false,
    likedByMe: false,
    createdAt: overrides.createdAt || 1000,
    author: {
      id: 'u1',
      username: 'sudip',
      displayName: 'Sudip',
      avatarUrl: '',
      vipBadge: '',
      profileFrame: 'none',
      nameFont: 'outfit',
    },
    ...overrides,
  };
}

test('detects image and video files reliably even without browser mime hints', () => {
  assert.equal(isVideoFileOrMime('clip.mp4', ''), true);
  assert.equal(isVideoFileOrMime('story.MOV', ''), true);
  assert.equal(isVideoFileOrMime('reel.bin', 'video/webm'), true);
  assert.equal(isVideoFileOrMime('photo.jpg', 'image/jpeg'), false);

  assert.equal(isImageFileOrMime('dp.heic', ''), true);
  assert.equal(isImageFileOrMime('shot.PNG', ''), true);
  assert.equal(isImageFileOrMime('upload', 'image/webp'), true);
  assert.equal(isImageFileOrMime('clip.mp4', 'video/mp4'), false);
});

test('merges and deduplicates device, post/reel, and starter items in priority order', () => {
  const deviceItems: CreateGalleryItem[] = [
    {
      id: 'dev-1',
      url: 'blob:device-1',
      mediaType: 'video',
      source: 'device',
      title: 'phone_video.mp4',
      createdAt: 5000,
    },
  ];
  const userPosts: FeedPost[] = [
    makePost({ id: 'p-photo', mediaUrl: '/uploads/pic1.jpg', createdAt: 3500 }),
    makePost({
      id: 'p-reel',
      mediaUrl: '/uploads/reel1.mp4',
      mediaType: 'video',
      isReel: true,
      createdAt: 4200,
    }),
  ];

  const merged = buildUnifiedGalleryItems({
    deviceItems,
    userPosts,
    allPosts: [makePost({ id: 'p-dup', mediaUrl: '/uploads/pic1.jpg', createdAt: 2000 })],
    starterItems: [{ id: 'st-1', url: '/starter.jpg', title: 'Studio Sample' }],
  });

  assert.equal(merged.length, 4);
  assert.equal(merged[0].id, 'dev-1');
  assert.equal(merged[1].url, '/uploads/reel1.mp4');
  assert.equal(merged[2].url, '/uploads/pic1.jpg');
  assert.equal(merged[3].url, '/starter.jpg');
});

test('filters gallery tabs accurately for all, photos, videos, and reels', () => {
  const items: CreateGalleryItem[] = [
    { id: '1', url: '/1.jpg', mediaType: 'image', source: 'post', title: 'Photo', createdAt: 1 },
    { id: '2', url: '/2.mp4', mediaType: 'video', source: 'device', title: 'Video', createdAt: 2 },
    { id: '3', url: '/3.jpg', mediaType: 'image', source: 'reel', title: 'Photo Reel', createdAt: 3 },
  ];

  assert.equal(filterGalleryItems(items, 'all').length, 3);
  assert.deepEqual(
    filterGalleryItems(items, 'photos').map((i) => i.id),
    ['1', '3']
  );
  assert.deepEqual(
    filterGalleryItems(items, 'videos').map((i) => i.id),
    ['2']
  );
  assert.deepEqual(
    filterGalleryItems(items, 'reels').map((i) => i.id),
    ['2', '3']
  );
});

test('selects sensible defaults and header labels per creation format', () => {
  const items: CreateGalleryItem[] = [
    { id: 'img', url: '/a.jpg', mediaType: 'image', source: 'starter', title: 'Img', createdAt: 1 },
    { id: 'vid', url: '/b.mp4', mediaType: 'video', source: 'device', title: 'Vid', createdAt: 2 },
  ];

  assert.equal(pickDefaultGallerySelection(items, 'post')?.id, 'img');
  assert.equal(pickDefaultGallerySelection(items, 'reel')?.id, 'vid');
  assert.equal(getCreateFormatHeaderTitle('post'), 'New Post');
  assert.equal(getCreateFormatHeaderTitle('story'), 'Add to Story');
  assert.equal(getCreateFormatHeaderTitle('reel'), 'New Reel');
  assert.equal(getCreateFormatCtaLabel('reel'), 'Next · Reel');
});
