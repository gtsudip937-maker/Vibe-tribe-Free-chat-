import { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../utils/api';

interface HighlightItem {
  id: string;
  userId: string;
  title: string;
  coverUrl: string;
  coverEmoji: string;
  createdAt: number;
  items: Array<{ id: string; mediaUrl: string; mediaType: string; caption: string }>;
}

const COVER_EMOJIS = ['✨', '🏖️', '📸', '🎶', '☕', '🔥', '💜', '🌍', '🎬', '🏆'];

interface InstagramHighlightsRowProps {
  userId: string;
  isOwner: boolean;
  onNotify: (msg: string) => void;
}

export function InstagramHighlightsRow({ userId, isOwner, onNotify }: InstagramHighlightsRowProps) {
  const [highlights, setHighlights] = useState<HighlightItem[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('✨');
  const [creating, setCreating] = useState(false);
  const [activeHl, setActiveHl] = useState<HighlightItem | null>(null);

  async function loadHighlights() {
    try {
      const res = await apiFetch<{ highlights: HighlightItem[] }>(`/api/ig/highlights/${userId}`);
      setHighlights(res.highlights || []);
    } catch {
      // Non-fatal
    }
  }

  useEffect(() => {
    if (userId) void loadHighlights();
  }, [userId]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await apiFetch('/api/ig/highlights', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), coverEmoji: emoji }),
      });
      setTitle('');
      setCreateOpen(false);
      await loadHighlights();
      onNotify('Story Highlight created!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create highlight');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/ig/highlights/${id}`, { method: 'DELETE' });
      setActiveHl(null);
      await loadHighlights();
      onNotify('Highlight deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to delete highlight');
    }
  }

  if (!isOwner && highlights.length === 0) return null;

  return (
    <div data-testid="ig-highlights-row" className="pt-1">
      <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1">
        {isOwner && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex flex-col items-center gap-1.5 shrink-0 w-[64px]"
          >
            <span className="w-14 h-14 rounded-full bg-white/5 hover:bg-white/10 border border-dashed border-white/25 flex items-center justify-center text-slate-200 transition-colors">
              <Plus className="w-5 h-5" />
            </span>
            <span className="text-[11px] text-slate-300 truncate w-full text-center">New</span>
          </button>
        )}

        {highlights.map((h) => (
          <button
            key={h.id}
            type="button"
            onClick={() => setActiveHl(h)}
            className="flex flex-col items-center gap-1.5 shrink-0 w-[64px]"
          >
            <span className="w-14 h-14 rounded-full p-[2px] bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899] flex items-center justify-center">
              <span className="w-full h-full rounded-full bg-[#15112B] flex items-center justify-center overflow-hidden text-xl">
                {h.coverUrl ? (
                  <img src={h.coverUrl} alt={h.title} className="w-full h-full object-cover" />
                ) : (
                  h.coverEmoji || '✨'
                )}
              </span>
            </span>
            <span className="text-[11px] text-slate-200 truncate w-full text-center">{h.title}</span>
          </button>
        ))}
      </div>

      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#120F24] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-white">New Story Highlight</p>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {COVER_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setEmoji(em)}
                  className={`w-9 h-9 rounded-xl text-base shrink-0 border flex items-center justify-center ${
                    emoji === em ? 'bg-pink-500/25 border-pink-400' : 'bg-white/5 border-white/10'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
            <input
              type="text"
              maxLength={30}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Highlight name (e.g. Travel, Favorites)"
              className="w-full h-11 px-3.5 rounded-2xl bg-[#0B0918] border border-white/15 text-sm text-white"
            />
            <button
              type="submit"
              disabled={creating || !title.trim()}
              className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Highlight'}
            </button>
          </form>
        </div>
      )}

      {activeHl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveHl(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#120F24] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-base font-bold text-white flex items-center gap-2 truncate">
                <span>{activeHl.coverEmoji}</span>
                <span className="truncate">{activeHl.title}</span>
              </p>
              <div className="flex items-center gap-1.5">
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => handleDelete(activeHl.id)}
                    aria-label="Delete highlight"
                    className="w-8 h-8 rounded-full bg-rose-500/20 text-rose-200 flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveHl(null)}
                  className="w-8 h-8 rounded-full bg-white/10 text-slate-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {activeHl.items.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                No stories pinned inside this highlight yet.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {activeHl.items.map((it) => (
                  <div key={it.id} className="rounded-xl overflow-hidden bg-black aspect-[3/4]">
                    {it.mediaType === 'video' ? (
                      <video src={it.mediaUrl} className="w-full h-full object-cover" controls />
                    ) : (
                      <img src={it.mediaUrl} alt={it.caption} className="w-full h-full object-cover" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
