import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSuggestionReason, rankSuggestedFollowers } from './suggestedFollowers.ts';

test('rankSuggestedFollowers prioritizes mutual friends, follows-back, shared interests, and creators', () => {
  const ranked = rankSuggestedFollowers(
    [
      { id: 'new', mutualCount: 0, sharedInterests: 0, followersCount: 0, postsCount: 0, isPremium: false, followsMe: false, createdAt: 100 },
      { id: 'interest', mutualCount: 0, sharedInterests: 2, followersCount: 1, postsCount: 1, isPremium: false, followsMe: false, createdAt: 200 },
      { id: 'mutual', mutualCount: 3, sharedInterests: 1, followersCount: 4, postsCount: 2, isPremium: false, followsMe: false, createdAt: 300 },
      { id: 'followsback', mutualCount: 0, sharedInterests: 0, followersCount: 2, postsCount: 1, isPremium: false, followsMe: true, createdAt: 400 },
    ],
    10
  );

  assert.equal(ranked[0].id, 'mutual');
  assert.equal(ranked[0].suggestionReason, 'Followed by 3 you follow');
  assert.equal(ranked[1].id, 'followsback');
  assert.equal(ranked[1].suggestionReason, 'Follows you');
  assert.equal(ranked[2].id, 'interest');
  assert.equal(ranked[2].suggestionReason, 'Shares 2 interests');
  assert.equal(ranked[3].id, 'new');
  assert.equal(formatSuggestionReason(ranked[3]), 'Suggested for you');
});
