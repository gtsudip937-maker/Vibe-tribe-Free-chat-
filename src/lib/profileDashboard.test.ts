import test from 'node:test';
import assert from 'node:assert/strict';
import type { FeedPost, StoryItem } from '../types/vibe';
import {
  buildProfileSharePayload,
  computeProfileReachSummary,
  formatCompactStat,
  splitProfilePostsByTab,
} from './profileDashboard';

function makePost(overrides: Partial<FeedPost> = {}): FeedPost {
  return {
    id: 'p1',
    userId: 'u1',
    caption: 'Test',
    mediaUrl: '/api/media/file/m1',
    mediaType: 'image',
    filterName: 'Natural Glow',
    likesCount: 0,
    commentsCount: 0,
    sharesCount: 0,
    isReel: false,
    isTrending: false,
    likedByMe: false,
    createdAt: 1000,
    author: {
      id: 'u1',
      username: 'sudip',
      displayName: 'Sudip Dutta',
      avatarUrl: '',
      vipBadge: '',
      profileFrame: 'none',
      nameFont: 'outfit',
    },
    ...overrides,
  };
}

test('formatCompactStat formats K, M, and raw numbers cleanly', () => {
  assert.equal(formatCompactStat(0), '0');
  assert.equal(formatCompactStat(256), '256');
  assert.equal(formatCompactStat(1800), '1.8K');
  assert.equal(formatCompactStat(2000), '2K');
  assert.equal(formatCompactStat(1250000), '1.3M');
});

test('computeProfileReachSummary aggregates post, story, and follower reach', () => {
  const posts = [
    makePost({ id: 'p1', mediaType: 'video', isReel: true, likesCount: 40, commentsCount: 5, sharesCount: 2 }),
    makePost({ id: 'p2', mediaType: 'image', isReel: false, likesCount: 20, commentsCount: 2 }),
  ];
  const stories = [{ id: 's1', viewersCount: 35 } as StoryItem];

  const summary = computeProfileReachSummary({
    posts,
    stories,
    followersCount: 64,
  });

  assert.ok(summary.viewsLast30Days > 1000);
  assert.equal(summary.interactionsCount, 40 + 5 + 2 + 20 + 2);
  assert.equal(summary.storyViewsCount, 35);
  assert.ok(summary.formattedViews.endsWith('K') || Number(summary.formattedViews) > 0);
});

test('splitProfilePostsByTab separates posts, reels, and photos accurately', () => {
  const p1 = makePost({ id: 'p1', mediaType: 'image', isReel: false, createdAt: 100 });
  const r1 = makePost({ id: 'r1', mediaType: 'video', isReel: true, createdAt: 300 });
  const p2 = makePost({ id: 'p2', mediaType: 'image', isReel: false, createdAt: 200 });

  assert.deepEqual(
    splitProfilePostsByTab([p1, r1, p2], 'posts').map((x) => x.id),
    ['r1', 'p2', 'p1']
  );
  assert.deepEqual(
    splitProfilePostsByTab([p1, r1, p2], 'reels').map((x) => x.id),
    ['r1']
  );
  assert.deepEqual(
    splitProfilePostsByTab([p1, r1, p2], 'photos').map((x) => x.id),
    ['p2', 'p1']
  );
});

test('buildProfileSharePayload generates clean profile link and copy text', () => {
  const payload = buildProfileSharePayload({
    origin: 'https://vibetribe.in/',
    username: '@sudip',
    displayName: 'Sudip Dutta',
  });
  assert.equal(payload.url, 'https://vibetribe.in/?profile=sudip');
  assert.ok(payload.text.includes('@sudip'));
});
