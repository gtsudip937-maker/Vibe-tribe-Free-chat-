import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, UserCheck, UserPlus, Users, X } from 'lucide-react';
import type { UserProfile } from '../types/vibe';
import { apiFetch } from '../utils/api';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { registerChildBackHandler } from '../lib/backNavigation';

interface FollowConnectionsModalProps {
  open: boolean;
  userId: string;
  username: string;
  displayName: string;
  initialTab?: 'followers' | 'following';
  currentUser: UserProfile | null;
  onClose: () => void;
  onOpenProfile?: (userId: string) => void;
  onFollowChanged?: (targetUserId: string, following: boolean) => void;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
}

interface ConnectionsResponse {
  targetId: string;
  targetUsername: string;
  targetDisplayName: string;
  followers: UserProfile[];
  following: UserProfile[];
  followersCount: number;
  followingCount: number;
}

export function FollowConnectionsModal({
  open,
  userId,
  username,
  displayName,
  initialTab = 'followers',
  currentUser,
  onClose,
  onOpenProfile,
  onFollowChanged,
  onRequireAuth,
  onNotify,
}: FollowConnectionsModalProps) {
  const [tab, setTab] = useState<'followers' | 'following'>(initialTab);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [followers, setFollowers] = useState<UserProfile[]>([]);
  const [following, setFollowing] = useState<UserProfile[]>([]);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setQuery('');
  }, [open, initialTab, userId]);

  useEffect(() => {
    if (!open || !userId) return;
    let cancelled = false;
    setLoading(true);
    apiFetch<ConnectionsResponse>(
      `/api/social/users/${encodeURIComponent(userId)}/connections`
    )
      .then((res) => {
        if (cancelled) return;
        setFollowers(res.followers || []);
        setFollowing(res.following || []);
      })
      .catch((err) => {
        if (!cancelled) {
          onNotify(err instanceof Error ? err.message : 'Unable to load connections');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, userId]);

  useEffect(() => {
    if (!open) return;
    return registerChildBackHandler(() => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeList = tab === 'followers' ? followers : following;

  const filteredList = useMemo(() => {
    const q = query.trim().replace(/^@+/, '').toLowerCase();
    if (!q) return activeList;
    return activeList.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
    );
  }, [activeList, query]);

  if (!open) return null;

  async function handleToggleFollow(person: UserProfile) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (person.id === currentUser.id) return;
    setTogglingId(person.id);
    try {
      const res = await apiFetch<{ following: boolean }>(
        `/api/social/users/${encodeURIComponent(person.id)}/follow`,
        { method: 'POST' }
      );
      const updateList = (list: UserProfile[]) =>
        list.map((item) =>
          item.id === person.id ? { ...item, isFollowing: res.following } : item
        );
      setFollowers((prev) => updateList(prev));
      setFollowing((prev) => updateList(prev));
      onFollowChanged?.(person.id, res.following);
      onNotify(
        res.following
          ? `Following @${person.username}`
          : `Unfollowed @${person.username}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Follow action failed');
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${displayName} followers and following`}
      data-testid="follow-connections-modal"
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md h-[84dvh] sm:h-[580px] rounded-t-3xl sm:rounded-3xl bg-[#131026] border border-white/15 text-white flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-[#16122E] shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-white truncate">
              @{username}
            </h3>
            <p className="text-[11px] text-slate-400 truncate">{displayName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close followers and following"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Followers / Following Tabs */}
        <div
          role="tablist"
          aria-label="Connections tabs"
          className="grid grid-cols-2 border-b border-white/10 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'followers'}
            data-testid="connections-tab-followers"
            onClick={() => setTab('followers')}
            className={`min-h-[44px] text-xs font-semibold border-b-2 transition-colors tabular-nums ${
              tab === 'followers'
                ? 'border-white text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Followers ({followers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'following'}
            data-testid="connections-tab-following"
            onClick={() => setTab('following')}
            className={`min-h-[44px] text-xs font-semibold border-b-2 transition-colors tabular-nums ${
              tab === 'following'
                ? 'border-white text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Following ({following.length})
          </button>
        </div>

        {/* Search */}
        <div className="px-4 py-3 border-b border-white/10 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${tab}...`}
              aria-label={`Search ${tab}`}
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        {/* Users List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
              <span className="text-xs">Loading {tab}...</span>
            </div>
          ) : filteredList.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Users className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-xs font-medium text-slate-300">
                {query.trim()
                  ? `No users matching "${query.trim()}"`
                  : tab === 'followers'
                    ? 'No followers yet'
                    : 'Not following anyone yet'}
              </p>
            </div>
          ) : (
            filteredList.map((person) => {
              const isSelf = currentUser?.id === person.id;
              return (
                <div
                  key={person.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-2xl hover:bg-white/5 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenProfile) {
                        onClose();
                        onOpenProfile(person.id);
                      }
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <Avatar
                      src={person.avatarUrl}
                      name={person.displayName}
                      size="md"
                      frame={person.profileFrame}
                      online={person.online}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-white truncate flex items-center gap-1">
                        <span className="truncate">{person.displayName}</span>
                        {person.isPremium && <VerifiedBlueBadge size="xs" />}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        @{person.username}
                        {person.followsMe && !isSelf ? ' · Follows you' : ''}
                      </p>
                    </div>
                  </button>

                  {!isSelf && (
                    <button
                      type="button"
                      disabled={togglingId === person.id}
                      onClick={() => handleToggleFollow(person)}
                      className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors ${
                        person.isFollowing
                          ? 'bg-white/10 hover:bg-white/15 text-slate-200'
                          : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      }`}
                    >
                      {person.isFollowing ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          Following
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          Follow
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
