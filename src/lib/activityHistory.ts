export type ActivityCategory = 'posts' | 'interactions' | 'connections' | 'account';
export type ActivityFilterTab = 'all' | ActivityCategory;

export interface UserActivityHistoryItem {
  id: string;
  category: ActivityCategory;
  action: string;
  title: string;
  details: string;
  targetId?: string;
  targetType?: string;
  createdAt: number;
}

export interface ActivityHistorySummary {
  total: number;
  posts: number;
  interactions: number;
  connections: number;
  account: number;
}

export function filterActivityHistory(
  items: UserActivityHistoryItem[],
  category: ActivityFilterTab,
  query: string
): UserActivityHistoryItem[] {
  const cleanQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category !== 'all' && item.category !== category) {
      return false;
    }
    if (!cleanQuery) return true;
    const haystack = `${item.title} ${item.details} ${item.action} ${item.category}`.toLowerCase();
    return haystack.includes(cleanQuery);
  });
}

export function computeActivitySummary(items: UserActivityHistoryItem[]): ActivityHistorySummary {
  const summary: ActivityHistorySummary = {
    total: items.length,
    posts: 0,
    interactions: 0,
    connections: 0,
    account: 0,
  };
  for (const item of items) {
    summary[item.category] += 1;
  }
  return summary;
}

export function mergeAndSortActivityItems(
  primary: UserActivityHistoryItem[],
  historical: UserActivityHistoryItem[]
): UserActivityHistoryItem[] {
  const seen = new Set<string>();
  const merged: UserActivityHistoryItem[] = [];

  for (const item of [...primary, ...historical]) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }

  return merged.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function formatActivityDateTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  try {
    return new Date(timestamp).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ');
  }
}
