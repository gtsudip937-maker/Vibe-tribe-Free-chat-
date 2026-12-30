import { useEffect, useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';

export interface SuggestedFollowerItem {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  profileFrame?: string;
  isPremium?: boolean;
  online?: boolean;
  isFollowing?: boolean;
  followsMe?: boolean;
  mutualCount?: number;
  suggestionReason?: string;
}

interface SuggestedFollowersStripProps {
  currentUserId?: string | null;
  onRequireAuth?: () => void;
  onOpenUserProfile?: (userId: string) => void;
  onSeeAll?: () => void;
  onNotify?: (msg: string) => void;
  onFollowChanged?: () => void;
  compact?: boolean;
  title?: string;
}

export function SuggestedFollowersStrip({
  currentUserId,
  onRequireAuth,
  onOpenUserProfile,
  onSeeAll,
  onNotify,
  onFollowChanged,
  compact = false,
  title = 'Suggested for you',
}: SuggestedFollowersStripProps) {
  const [items, setItems] = useState<SuggestedFollowerItem[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ suggestions: SuggestedFollowerItem[] }>('/api/social/suggested-followers?limit=12')
      .then((res) => {
        if (!cancelled) {
          setItems(res.suggestions || []);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  const visibleItems = items.filter((u) => !dismissedIds.has(u.id));
  if (!loaded || visibleItems.length === 0) return null;

  async function handleToggleFollow(userId: string, username: string) {
    if (!currentUserId) {
      onRequireAuth?.();
      return;
    }
    setBusyId(userId);
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/social/users/${userId}/follow`, {
        method: 'POST',
      });
      setItems((prev) =>
        prev.map((item) => (item.id === userId ? { ...item, isFollowing: res.following } : item))
      );
      onNotify?.(res.following ? `Following @${username}` : `Unfollowed @${username}`);
      onFollowChanged?.();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to update follow status');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      data-testid="suggested-followers-strip"
      className={
        compact
          ? 'space-y-2.5 pt-1'
          : 'rounded-3xl bg-[#131026] border border-white/10 p-4 space-y-3'
      }
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h3 className="text-xs sm:text-sm font-semibold text-white flex items-center gap-1.5">
          <UserPlus className="w-4 h-4 text-pink-400 shrink-0" />
          <span>{title}</span>
        </h3>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-xs font-medium text-violet-300 hover:text-white transition-colors"
          >
            See all
          </button>
        )}
      </div>

      <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
        {visibleItems.map((person) => (
          <div
            key={person.id}
            className="relative w-[142px] sm:w-[152px] shrink-0 rounded-2xl bg-[#0D0A1B] border border-white/10 p-3 flex flex-col items-center text-center gap-2"
          >
            <button
              type="button"
              onClick={() =>
                setDismissedIds((prev) => {
                  const next = new Set(prev);
                  next.add(person.id);
                  return next;
                })
              }
              aria-label={`Dismiss @${person.username}`}
              className="absolute top-2 right-2 p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={() => onOpenUserProfile?.(person.id)}
              className="flex flex-col items-center gap-1.5 min-w-0 w-full mt-1"
            >
              <Avatar
                src={person.avatarUrl}
                name={person.displayName}
                size="md"
                frame={person.profileFrame}
                online={person.online}
              />
              <div className="min-w-0 w-full">
                <p className="text-xs font-semibold text-white truncate flex items-center justify-center gap-1">
                  <span className="truncate">{person.displayName}</span>
                  {person.isPremium && <VerifiedBlueBadge size="xs" />}
                </p>
                <p className="text-[11px] text-slate-400 truncate">@{person.username}</p>
                <p className="text-[10px] text-violet-300/90 truncate mt-0.5">
                  {person.suggestionReason || 'Suggested for you'}
                </p>
              </div>
            </button>

            <button
              type="button"
              disabled={busyId === person.id}
              onClick={() => handleToggleFollow(person.id, person.username)}
              className={`mt-auto w-full h-8 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
                person.isFollowing
                  ? 'bg-white/10 hover:bg-white/15 text-slate-200 border border-white/10'
                  : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white hover:brightness-110'
              }`}
            >
              {person.isFollowing ? 'Following' : person.followsMe ? 'Follow back' : 'Follow'}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
