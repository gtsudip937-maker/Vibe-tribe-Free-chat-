import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SAVE_COLLECTION,
  MAX_PINNED_POSTS,
  NOTE_MAX_LENGTH,
  NOTE_TTL_MS,
  canPinAnotherPost,
  extractHashtags,
  isNoteActive,
  sanitizeCollectionName,
  validateHighlightInput,
  validateNoteInput,
} from './instagramFeatures.ts';

test('validateNoteInput enforces 60-char cap and accepts mood/song notes', () => {
  assert.equal(validateNoteInput({ text: '' }).valid, false);
  assert.equal(validateNoteInput({ text: 'a'.repeat(NOTE_MAX_LENGTH + 1) }).valid, false);
  const ok = validateNoteInput({ text: '  Chilling   with chai  ', moodEmoji: '☕', songTitle: 'Kesariya' });
  assert.equal(ok.valid, true);
  assert.equal(ok.text, 'Chilling with chai');
  assert.equal(ok.moodEmoji, '☕');
  assert.equal(ok.songTitle, 'Kesariya');
  assert.equal(isNoteActive(Date.now() + NOTE_TTL_MS), true);
  assert.equal(isNoteActive(Date.now() - 1000), false);
});

test('validateHighlightInput blocks unsafe cover URL schemes', () => {
  assert.equal(validateHighlightInput({ title: '' }).valid, false);
  assert.equal(validateHighlightInput({ title: 'Goa', coverUrl: 'javascript:alert(1)' }).valid, false);
  const ok = validateHighlightInput({ title: 'Goa Trip', coverUrl: '/uploads/goa.jpg', coverEmoji: '🏖️' });
  assert.equal(ok.valid, true);
  assert.equal(ok.title, 'Goa Trip');
});

test('pin limit, saved collections, and hashtag extraction work accurately', () => {
  assert.equal(canPinAnotherPost(MAX_PINNED_POSTS - 1, false), true);
  assert.equal(canPinAnotherPost(MAX_PINNED_POSTS, false), false);
  assert.equal(canPinAnotherPost(MAX_PINNED_POSTS, true), true);
  assert.equal(sanitizeCollectionName('   '), DEFAULT_SAVE_COLLECTION);
  assert.equal(sanitizeCollectionName('  Travel   Vibes '), 'Travel Vibes');
  assert.deepEqual(extractHashtags('Love #Travel and #Photography #travel #VibeTribe!'), [
    'travel',
    'photography',
    'vibetribe',
  ]);
});
