import { useEffect, useState } from 'react';
import { Bookmark, Archive, Star, RotateCcw, X, Film, Check } from 'lucide-react';
import { apiFetch } from '../utils/api';
import { PRESET_SAVE_COLLECTIONS } from '../lib/instagramFeatures';
import type { UserProfile } from '../types/vibe';
import { Avatar } from './Avatar';

interface SavedPostCard {
  id: string;
  caption: string;
  mediaUrl: string;
  mediaType: string;
  collectionName: string;
  author?: { displayName: string; username: string };
}

export function InstagramSavedPanel({
  onNotify,
  onOpenPost,
}: {
  onNotify: (msg: string) => void;
  onOpenPost?: (postId: string) => void;
}) {
  const [collection, setCollection] = useState<string>('All Posts');
  const [collections, setCollections] = useState<string[]>([...PRESET_SAVE_COLLECTIONS]);
  const [posts, setPosts] = useState<SavedPostCard[]>([]);
  const [loading, setLoading] = useState(true);

  async function loadSaved(col: string) {
    setLoading(true);
    try {
      const qs = col && col !== 'All Posts' ? `?collection=${encodeURIComponent(col)}` : '';
      const res = await apiFetch<{ collections: string[]; posts: SavedPostCard[] }>(`/api/ig/saved${qs}`);
      setPosts(res.posts || []);
      const merged = Array.from(new Set([...PRESET_SAVE_COLLECTIONS, ...(res.collections || [])]));
      setCollections(merged);
    } catch {
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSaved(collection);
  }, [collection]);

  async function handleUnsave(postId: string) {
    try {
      await apiFetch(`/api/ig/saved/${postId}`, {
        method: 'POST',
        body: JSON.stringify({ action: 'unsave' }),
      });
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      onNotify('Removed from Saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update saved post');
    }
  }

  return (
    <div data-testid="ig-saved-panel" className="space-y-3">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {collections.map((col) => (
          <button
            key={col}
            type="button"
            onClick={() => setCollection(col)}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap border transition-colors ${
              collection === col
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white border-transparent'
                : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
            }`}
          >
            {col}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-xs text-slate-400 text-center py-8">Loading saved posts...</p>
      ) : posts.length === 0 ? (
        <div className="text-center py-10 space-y-2 rounded-2xl bg-white/[0.03] border border-white/10">
          <Bookmark className="w-7 h-7 text-slate-500 mx-auto" />
          <p className="text-sm font-semibold text-white">No saved posts yet</p>
          <p className="text-xs text-slate-400">Tap the bookmark icon on any post or reel to save it here.</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          {posts.map((p) => (
            <div
              key={p.id}
              onClick={() => onOpenPost?.(p.id)}
              className="group relative aspect-square rounded-xl overflow-hidden bg-black cursor-pointer"
            >
              {p.mediaType === 'video' ? (
                <>
                  <video src={p.mediaUrl} className="w-full h-full object-cover" muted />
                  <Film className="w-4 h-4 text-white absolute top-2 right-2 drop-shadow" />
                </>
              ) : (
                <img src={p.mediaUrl} alt={p.caption} className="w-full h-full object-cover" />
              )}
              <button
                type="button"
                aria-label="Remove from saved"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleUnsave(p.id);
                }}
                className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-1.5 right-1.5 w-7 h-7 rounded-lg bg-black/75 text-white flex items-center justify-center"
              >
                <Bookmark className="w-3.5 h-3.5 fill-current text-pink-400" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function InstagramArchivedPanel({ onNotify }: { onNotify: (msg: string) => void }) {
  const [posts, setPosts] = useState<Array<{ id: string; caption: string; mediaUrl: string; mediaType: string }>>([]);
  const [loading, setLoading] = useState(true);

  async function loadArchived() {
    setLoading(true);
    try {
      const res = await apiFetch<{ posts: Array<{ id: string; caption: string; mediaUrl: string; mediaType: string }> }>('/api/ig/archived');
      setPosts(res.posts || []);
    } catch {
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadArchived();
  }, []);

  async function handleRestore(postId: string) {
    try {
      await apiFetch(`/api/ig/posts/${postId}/controls`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: false }),
      });
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      onNotify('Post restored to your profile!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to restore post');
    }
  }

  if (loading) return <p className="text-xs text-slate-400 text-center py-8">Loading archived posts...</p>;
  if (posts.length === 0) {
    return (
      <div className="text-center py-10 space-y-2 rounded-2xl bg-white/[0.03] border border-white/10">
        <Archive className="w-7 h-7 text-slate-500 mx-auto" />
        <p className="text-sm font-semibold text-white">No archived posts</p>
        <p className="text-xs text-slate-400">Posts you archive from the feed menu stay private here.</p>
      </div>
    );
  }

  return (
    <div data-testid="ig-archived-panel" className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {posts.map((p) => (
        <div key={p.id} className="relative aspect-square rounded-xl overflow-hidden bg-black border border-white/10">
          {p.mediaType === 'video' ? (
            <video src={p.mediaUrl} className="w-full h-full object-cover opacity-80" muted />
          ) : (
            <img src={p.mediaUrl} alt={p.caption} className="w-full h-full object-cover opacity-80" />
          )}
          <button
            type="button"
            onClick={() => handleRestore(p.id)}
            className="absolute bottom-2 inset-x-2 min-h-[32px] rounded-lg bg-black/80 hover:bg-emerald-600/90 text-[11px] font-semibold text-white flex items-center justify-center gap-1 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Restore
          </button>
        </div>
      ))}
    </div>
  );
}

export function CloseFriendsModal({
  open,
  onClose,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}) {
  const [candidates, setCandidates] = useState<UserProfile[]>([]);
  const [closeIds, setCloseIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    Promise.all([
      apiFetch<{ users: UserProfile[] }>('/api/social/users'),
      apiFetch<{ friendIds: string[] }>('/api/ig/close-friends'),
    ])
      .then(([uRes, cfRes]) => {
        setCandidates(uRes.users || []);
        setCloseIds(new Set(cfRes.friendIds || []));
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  async function toggleFriend(friendId: string) {
    try {
      const res = await apiFetch<{ isCloseFriend: boolean }>(`/api/ig/close-friends/${friendId}`, {
        method: 'POST',
      });
      setCloseIds((prev) => {
        const next = new Set(prev);
        if (res.isCloseFriend) next.add(friendId);
        else next.delete(friendId);
        return next;
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update Close Friends');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[80vh] flex flex-col rounded-3xl bg-[#120F24] border border-emerald-400/30 shadow-2xl overflow-hidden"
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center">
              <Star className="w-4 h-4 fill-current" />
            </span>
            <div>
              <p className="text-sm font-bold text-white">Close Friends</p>
              <p className="text-[11px] text-emerald-300">{closeIds.size} selected · Green Ring Audience</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loading ? (
            <p className="text-xs text-slate-400 text-center py-6">Loading friends...</p>
          ) : (
            candidates.map((u) => {
              const selected = closeIds.has(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleFriend(u.id)}
                  className="w-full p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{u.displayName}</p>
                      <p className="text-[11px] text-slate-400 truncate">@{u.username}</p>
                    </div>
                  </div>
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 ${
                      selected
                        ? 'bg-emerald-500 border-emerald-400 text-white'
                        : 'border-white/25 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
