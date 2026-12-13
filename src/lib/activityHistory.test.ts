import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeActivitySummary,
  filterActivityHistory,
  formatActivityDateTime,
  mergeAndSortActivityItems,
  type UserActivityHistoryItem,
} from './activityHistory';

const SAMPLE: UserActivityHistoryItem[] = [
  {
    id: 'a1',
    category: 'posts',
    action: 'post_created',
    title: 'Published a Reel',
    details: 'Mumbai skyline sunset reel',
    createdAt: 4000,
  },
  {
    id: 'a2',
    category: 'interactions',
    action: 'post_liked',
    title: 'Liked a post',
    details: 'Liked @kabir_frames photo',
    createdAt: 3000,
  },
  {
    id: 'a3',
    category: 'connections',
    action: 'user_followed',
    title: 'Followed @sudip',
    details: 'Started following Sudip Dutta',
    createdAt: 2000,
  },
  {
    id: 'a4',
    category: 'account',
    action: 'login',
    title: 'Signed in',
    details: 'Phone / Password login',
    createdAt: 1000,
  },
];

test('computes activity summary counts across all categories', () => {
  const summary = computeActivitySummary(SAMPLE);
  assert.deepEqual(summary, {
    total: 4,
    posts: 1,
    interactions: 1,
    connections: 1,
    account: 1,
  });
});

test('filters activity history by category and search query', () => {
  assert.equal(filterActivityHistory(SAMPLE, 'all', '').length, 4);
  assert.deepEqual(
    filterActivityHistory(SAMPLE, 'interactions', '').map((x) => x.id),
    ['a2']
  );
  assert.deepEqual(
    filterActivityHistory(SAMPLE, 'all', 'skyline').map((x) => x.id),
    ['a1']
  );
  assert.deepEqual(
    filterActivityHistory(SAMPLE, 'connections', 'sudip').map((x) => x.id),
    ['a3']
  );
  assert.equal(filterActivityHistory(SAMPLE, 'account', 'skyline').length, 0);
});

test('merges and deduplicates live and historical activity records sorted newest-first', () => {
  const historical: UserActivityHistoryItem[] = [
    {
      id: 'a2',
      category: 'interactions',
      action: 'post_liked',
      title: 'Liked a post (older dup)',
      details: 'Duplicate ID should be ignored',
      createdAt: 2500,
    },
    {
      id: 'a5',
      category: 'posts',
      action: 'story_created',
      title: 'Published a 24h Story',
      details: 'Coffee time',
      createdAt: 5000,
    },
  ];

  const merged = mergeAndSortActivityItems(SAMPLE, historical);
  assert.equal(merged.length, 5);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['a5', 'a1', 'a2', 'a3', 'a4']
  );
  assert.equal(merged.find((m) => m.id === 'a2')?.title, 'Liked a post');
});

test('formats valid activity timestamps cleanly', () => {
  const text = formatActivityDateTime(Date.UTC(2026, 5, 15, 10, 30));
  assert.ok(text.includes('2026'));
  assert.equal(formatActivityDateTime(0), '');
});
