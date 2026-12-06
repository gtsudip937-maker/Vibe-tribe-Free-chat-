import { useEffect, useState } from 'react';
import {
  Search,
  UserPlus,
  Check,
  MessageCircle,
  Ban,
  Flag,
  X,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { apiFetch, formatRelativeTime } from '../utils/api';
import type { UserProfile } from '../types/vibe';
import type { TranslationKeys } from '../lib/i18n';
import { Avatar } from './Avatar';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';

interface ExploreDirectoryProps {
  t: TranslationKeys;
  currentUser: UserProfile | null;
  initialUserId?: string | null;
  onClearInitialUser?: () => void;
  onStartChat: (userId: string) => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
}

export function ExploreDirectory({
  t,
  currentUser,
  initialUserId,
  onClearInitialUser,
  onStartChat,
  onNotify,
  onRequireAuth,
}: ExploreDirectoryProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'online' | 'recent'>('all');
  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<UserProfile | null>(null);
  const [reportTarget, setReportTarget] = useState<UserProfile | null>(null);
  const [reportReason, setReportReason] = useState('Harassment or spam');
  const [reportDetails, setReportDetails] = useState('');

  async function loadDirectory() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      params.set('filter', filter);
      const data = await apiFetch<{ users: UserProfile[] }>(`/api/social/users?${params.toString()}`);
      setUsers(data.users);
    } catch {
      // Keep existing
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDirectory();
  }, [filter]);

  useEffect(() => {
    if (!initialUserId) return;
    apiFetch<{ user: UserProfile }>(`/api/social/users/${initialUserId}`)
      .then((res) => {
        if (res.user) setSelectedProfile(res.user);
      })
      .catch((err) => onNotify(err instanceof Error ? err.message : 'Unable to open user profile'))
      .finally(() => onClearInitialUser?.());
  }, [initialUserId]);

  async function handleFriendRequest(userId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch('/api/social/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: userId }),
      });
      onNotify('Friend request sent.');
      loadDirectory();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send friend request');
    }
  }

  async function handleAcceptFriend(userId: string) {
    try {
      await apiFetch('/api/social/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ fromUserId: userId, action: 'accept' }),
      });
      onNotify('Friend request accepted!');
      loadDirectory();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed');
    }
  }

  async function handleFollow(userId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/social/users/${userId}/follow`, {
        method: 'POST',
      });
      onNotify(res.following ? 'Following user' : 'Unfollowed user');
      loadDirectory();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Follow action failed');
    }
  }

  async function handleBlock(userId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch(`/api/social/users/${userId}/block`, { method: 'POST' });
      onNotify('User blocked and removed from your feed.');
      setSelectedProfile(null);
      loadDirectory();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Block failed');
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser || !reportTarget) return;
    try {
      await apiFetch(`/api/social/users/${reportTarget.id}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: reportReason, details: reportDetails }),
      });
      onNotify('Report submitted for Owner review.');
      setReportTarget(null);
      setReportDetails('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit report');
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Search + Filters */}
      <div className="rounded-3xl bg-[#131026] border border-white/10 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Discover People</h2>
            <p className="text-xs text-slate-400">
              Browse registered VIBE TRIBE members · Privacy settings respected
            </p>
          </div>
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#0B0918] border border-white/10">
            {(['all', 'online', 'recent'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                  filter === f
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {f === 'all' ? 'All Users' : f === 'online' ? 'Online Now' : 'Recently Active'}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadDirectory();
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by @username, name, or interests..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white placeholder:text-slate-500"
            />
          </div>
          <button
            type="submit"
            className="min-h-[44px] px-5 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium text-white shrink-0"
          >
            Search
          </button>
        </form>
      </div>

      {/* Directory Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 rounded-3xl bg-[#131026] animate-pulse border border-white/5" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="rounded-3xl bg-[#131026] border border-white/10 p-10 text-center text-sm text-slate-400">
          No users match your current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {users.map((person) => (
            <article
              key={person.id}
              className="rounded-3xl bg-[#131026] border border-white/10 overflow-hidden flex flex-col justify-between"
            >
              {/* Visual Cover + Avatar */}
              <div className="relative h-44 bg-gradient-to-br from-[#2E1065] via-[#1E1B4B] to-[#0F172A] overflow-hidden">
                {(person.coverUrl || person.avatarUrl) && (
                  <img
                    src={person.coverUrl || person.avatarUrl}
                    alt={`${person.displayName} cover`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#131026] via-black/30 to-transparent" />
                <div className="absolute top-3 left-3 flex items-center gap-2 text-xs font-medium text-white bg-black/50 backdrop-blur-md px-2.5 py-1 rounded-lg">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      person.online ? 'bg-emerald-400' : 'bg-slate-400'
                    }`}
                  />
                  <span>{person.online ? 'Online' : formatRelativeTime(person.lastActiveAt)}</span>
                </div>
                {person.vipBadge && (
                  <span className="absolute top-3 right-3 text-xs font-semibold text-violet-200 bg-violet-950/80 px-2.5 py-1 rounded-lg">
                    {person.vipBadge}
                  </span>
                )}
                <div className="absolute bottom-3 left-4 right-4 flex items-end gap-3">
                  <Avatar
                    src={person.avatarUrl}
                    name={person.displayName}
                    size="md"
                    frame={person.profileFrame}
                  />
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold text-white truncate flex items-center gap-1.5">
                      <span className="truncate">{person.displayName}</span>
                      {person.isPremium && <VerifiedBlueBadge size="xs" />}
                    </h3>
                    <p className="text-xs text-violet-200 truncate">
                      @{person.username}
                      {person.customNickname ? ` · ${person.customNickname}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                    {person.bio || 'Exploring VIBE TRIBE.'}
                  </p>
                  <p className="text-xs text-slate-400 tabular-nums">
                    {person.followersCount} followers · {person.interests.slice(0, 3).join(' · ')}
                  </p>
                </div>

                {currentUser?.id !== person.id && (
                  <div className="flex items-center gap-1.5 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => handleFollow(person.id)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                        person.isFollowing
                          ? 'bg-white/10 text-slate-200 hover:bg-white/15'
                          : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      }`}
                    >
                      {person.isFollowing ? t.following : t.follow}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedProfile(person)}
                      className="flex-1 min-h-[40px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white"
                    >
                      Profile
                    </button>
                    {person.friendStatus === 'received' ? (
                      <button
                        type="button"
                        onClick={() => handleAcceptFriend(person.id)}
                        className="min-h-[40px] px-2.5 rounded-xl bg-emerald-500/20 text-emerald-200 text-xs font-medium"
                      >
                        Accept
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleFriendRequest(person.id)}
                        disabled={person.friendStatus !== 'none'}
                        className="min-h-[40px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white disabled:opacity-50 flex items-center gap-1"
                      >
                        {person.friendStatus === 'friends' ? (
                          <>
                            <Check className="w-3.5 h-3.5" /> Friends
                          </>
                        ) : person.friendStatus === 'sent' ? (
                          'Requested'
                        ) : (
                          <>
                            <UserPlus className="w-3.5 h-3.5" /> Add
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => (currentUser ? onStartChat(person.id) : onRequireAuth())}
                      aria-label={`Message ${person.displayName}`}
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Public Profile Modal */}
      {selectedProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedProfile.displayName} profile`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/10 overflow-hidden text-white">
            <div className="h-32 bg-gradient-to-r from-[#2E1065] to-[#831843] relative">
              {selectedProfile.coverUrl && (
                <img
                  src={selectedProfile.coverUrl}
                  alt="Profile cover"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-80"
                />
              )}
              <button
                type="button"
                onClick={() => setSelectedProfile(null)}
                aria-label="Close profile dialog"
                className="absolute top-3 right-3 min-h-[40px] min-w-[40px] rounded-xl bg-black/50 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 pb-6 -mt-10 relative space-y-4">
              <div className="flex items-end justify-between">
                <Avatar
                  src={selectedProfile.avatarUrl}
                  name={selectedProfile.displayName}
                  size="xl"
                  frame={selectedProfile.profileFrame}
                  online={selectedProfile.online}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleFollow(selectedProfile.id)}
                    className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                  >
                    {selectedProfile.isFollowing ? t.following : t.follow}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProfile(null);
                      if (currentUser) onStartChat(selectedProfile.id);
                      else onRequireAuth();
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white"
                  >
                    Message
                  </button>
                </div>
              </div>

              <div>
                <h3 className="font-display text-xl font-bold flex items-center gap-2">
                  <span>{selectedProfile.displayName}</span>
                  {selectedProfile.isPremium && <VerifiedBlueBadge size="md" />}
                  {selectedProfile.vipBadge && (
                    <span className="text-xs font-medium text-violet-300 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> {selectedProfile.vipBadge}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-400">
                  @{selectedProfile.username} ·{' '}
                  {selectedProfile.profilePrivacy === 'friends' ? 'Friends Only' : 'Public Profile'}
                </p>
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">{selectedProfile.bio}</p>

              {selectedProfile.bioLinks && selectedProfile.bioLinks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedProfile.bioLinks.map((lnk, idx) => (
                    <a
                      key={`${lnk.url}-${idx}`}
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/15 border border-violet-400/25 text-xs font-medium text-violet-200 hover:bg-violet-500/25 hover:text-white transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{lnk.label}</span>
                    </a>
                  ))}
                </div>
              )}

              <p className="text-xs text-slate-400 tabular-nums">
                {selectedProfile.followersCount} followers · {selectedProfile.followingCount} following ·{' '}
                {selectedProfile.interests.join(' · ')}
              </p>

              <div className="flex items-center gap-3 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => handleBlock(selectedProfile.id)}
                  className="flex-1 min-h-[40px] rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Ban className="w-3.5 h-3.5" />
                  {t.block}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      onRequireAuth();
                      return;
                    }
                    setReportTarget(selectedProfile);
                  }}
                  className="flex-1 min-h-[40px] rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Flag className="w-3.5 h-3.5" />
                  {t.report}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Report User Modal */}
      {reportTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report Account"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md rounded-3xl bg-[#141028] border border-white/10 p-6 text-white space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">Report @{reportTarget.username}</h3>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                aria-label="Close report modal"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="report-reason" className="block text-xs text-slate-300 mb-1">
                Reason
              </label>
              <select
                id="report-reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
              >
                <option>Harassment or spam</option>
                <option>Impersonation</option>
                <option>Inappropriate media</option>
                <option>Scam or suspicious activity</option>
              </select>
            </div>
            <div>
              <label htmlFor="report-details" className="block text-xs text-slate-300 mb-1">
                Additional context
              </label>
              <textarea
                id="report-details"
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Describe the issue..."
                className="w-full p-3 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold text-white"
            >
              Submit Report
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
