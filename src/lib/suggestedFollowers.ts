export interface SuggestedCandidateMetrics {
  id: string;
  mutualCount: number;
  sharedInterests: number;
  followersCount: number;
  postsCount: number;
  isPremium: boolean;
  followsMe: boolean;
  createdAt: number;
}

export interface ScoredSuggestion {
  id: string;
  score: number;
  reason: string;
}

export function formatSuggestionReason(c: SuggestedCandidateMetrics): string {
  if (c.mutualCount > 1) return `Followed by ${c.mutualCount} you follow`;
  if (c.mutualCount === 1) return 'Followed by 1 you follow';
  if (c.followsMe) return 'Follows you';
  if (c.sharedInterests > 1) return `Shares ${c.sharedInterests} interests`;
  if (c.sharedInterests === 1) return 'Shares an interest with you';
  if (c.isPremium || c.followersCount >= 5) return 'Popular creator';
  if (c.postsCount >= 2) return 'Active creator';
  return 'Suggested for you';
}

export function scoreSuggestedCandidate(c: SuggestedCandidateMetrics): number {
  let score = 0;
  score += Math.min(200, Math.max(0, c.mutualCount) * 35);
  if (c.followsMe) score += 45;
  score += Math.min(100, Math.max(0, c.sharedInterests) * 20);
  if (c.isPremium) score += 22;
  score += Math.min(40, Math.max(0, c.followersCount) * 3);
  score += Math.min(30, Math.max(0, c.postsCount) * 4);
  return score;
}

export function rankSuggestedFollowers<T extends SuggestedCandidateMetrics>(
  candidates: T[],
  limit = 12
): Array<T & { suggestionScore: number; suggestionReason: string }> {
  const maxItems = Math.min(30, Math.max(1, Math.floor(limit)));
  return candidates
    .map((c) => ({
      ...c,
      suggestionScore: scoreSuggestedCandidate(c),
      suggestionReason: formatSuggestionReason(c),
    }))
    .sort((a, b) => b.suggestionScore - a.suggestionScore || b.followersCount - a.followersCount || b.createdAt - a.createdAt)
    .slice(0, maxItems);
}
