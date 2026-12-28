import { useEffect, useState } from 'react';
import { Plus, Trash2, X, Send, Sparkles } from 'lucide-react';
import type { UserProfile } from '../types/vibe';
import { apiFetch } from '../utils/api';
import { NOTE_MAX_LENGTH, NOTE_MOOD_EMOJIS } from '../lib/instagramFeatures';
import { Avatar } from './Avatar';

interface UserNoteItem {
  userId: string;
  text: string;
  moodEmoji: string;
  songTitle: string;
  expiresAt: number;
  createdAt: number;
  isMine: boolean;
  user?: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    isPremium: boolean;
  };
}

interface InstagramNotesBarProps {
  currentUser: UserProfile | null;
  onReplyToUser: (userId: string, initialText: string) => void;
  onNotify: (msg: string) => void;
}

export function InstagramNotesBar({
  currentUser,
  onReplyToUser,
  onNotify,
}: InstagramNotesBarProps) {
  const [myNote, setMyNote] = useState<UserNoteItem | null>(null);
  const [notes, setNotes] = useState<UserNoteItem[]>([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftEmoji, setDraftEmoji] = useState('✨');
  const [saving, setSaving] = useState(false);
  const [viewingNote, setViewingNote] = useState<UserNoteItem | null>(null);
  const [replyDraft, setReplyDraft] = useState('');

  async function loadNotes() {
    if (!currentUser) return;
    try {
      const res = await apiFetch<{ myNote: UserNoteItem | null; notes: UserNoteItem[] }>('/api/ig/notes');
      setMyNote(res.myNote || null);
      setNotes(res.notes || []);
    } catch {
      // Non-fatal
    }
  }

  useEffect(() => {
    void loadNotes();
  }, [currentUser?.id]);

  if (!currentUser) return null;

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!draftText.trim()) return;
    setSaving(true);
    try {
      await apiFetch('/api/ig/notes', {
        method: 'PUT',
        body: JSON.stringify({ text: draftText.trim(), moodEmoji: draftEmoji }),
      });
      await loadNotes();
      setComposerOpen(false);
      onNotify('24h Note posted!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save note');
    } finally {
      setSaving(false);
    }
  }

  async function handleClearNote() {
    try {
      await apiFetch('/api/ig/notes', { method: 'DELETE' });
      setMyNote(null);
      setDraftText('');
      setComposerOpen(false);
      onNotify('Note removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to remove note');
    }
  }

  return (
    <div data-testid="ig-notes-bar" className="px-3 pt-3 pb-2 border-b border-white/10">
      <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1">
        {/* Own Note bubble */}
        <button
          type="button"
          onClick={() => {
            setDraftText(myNote?.text || '');
            setDraftEmoji(myNote?.moodEmoji || '✨');
            setComposerOpen(true);
          }}
          className="flex flex-col items-center gap-1 shrink-0 w-[68px] group"
        >
          <div className="relative pt-4">
            <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 z-10 max-w-[74px] px-2 py-0.5 rounded-xl bg-[#241E46] border border-white/15 text-[9px] text-white truncate shadow-md">
              {myNote ? `${myNote.moodEmoji} ${myNote.text}` : 'Note...'}
            </div>
            <Avatar src={currentUser.avatarUrl} name={currentUser.displayName} size="md" />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] border-2 border-[#0B0918] flex items-center justify-center text-white">
              <Plus className="w-3 h-3" />
            </span>
          </div>
          <span className="text-[10px] text-slate-300 truncate w-full text-center">Your note</span>
        </button>

        {/* Friends' active 24h Notes */}
        {notes.map((n) => (
          <button
            key={n.userId}
            type="button"
            onClick={() => {
              setViewingNote(n);
              setReplyDraft('');
            }}
            className="flex flex-col items-center gap-1 shrink-0 w-[68px]"
          >
            <div className="relative pt-4">
              <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 z-10 max-w-[76px] px-2 py-0.5 rounded-xl bg-[#1A1533] border border-pink-400/25 text-[9px] text-slate-100 truncate shadow-md">
                {n.moodEmoji} {n.text}
              </div>
              <Avatar
                src={n.user?.avatarUrl || ''}
                name={n.user?.displayName || 'User'}
                size="md"
              />
            </div>
            <span className="text-[10px] text-slate-300 truncate w-full text-center">
              {n.user?.displayName || 'Friend'}
            </span>
          </button>
        ))}
      </div>

      {/* Note Composer Modal */}
      {composerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setComposerOpen(false)}
        >
          <form
            onSubmit={handleSaveNote}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#120F24] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-pink-400" />
                New 24h Note
              </p>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {NOTE_MOOD_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setDraftEmoji(em)}
                  className={`w-9 h-9 rounded-xl text-base shrink-0 flex items-center justify-center border ${
                    draftEmoji === em
                      ? 'bg-pink-500/25 border-pink-400'
                      : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>

            <div>
              <input
                type="text"
                maxLength={NOTE_MAX_LENGTH}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Share a thought... (visible 24h)"
                className="w-full h-11 px-3.5 rounded-2xl bg-[#0B0918] border border-white/15 text-sm text-white placeholder:text-slate-500"
              />
              <p className="text-[10px] text-slate-400 mt-1 text-right tabular-nums">
                {draftText.length}/{NOTE_MAX_LENGTH}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {myNote && (
                <button
                  type="button"
                  onClick={handleClearNote}
                  className="min-h-[42px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-xs font-semibold text-rose-200 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              )}
              <button
                type="submit"
                disabled={saving || !draftText.trim()}
                className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Sharing...' : 'Share Note'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* View & Quick-Reply Friend's Note Modal */}
      {viewingNote && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setViewingNote(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#120F24] border border-white/15 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar src={viewingNote.user?.avatarUrl || ''} name={viewingNote.user?.displayName || 'User'} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    {viewingNote.user?.displayName}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate">@{viewingNote.user?.username}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingNote(null)}
                className="w-8 h-8 rounded-full bg-white/10 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-[#1C1736] border border-white/10 text-center">
              <p className="text-2xl mb-1">{viewingNote.moodEmoji || '💭'}</p>
              <p className="text-sm text-white font-medium">{viewingNote.text}</p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!replyDraft.trim()) return;
                onReplyToUser(
                  viewingNote.userId,
                  `Replied to note "${viewingNote.text}": ${replyDraft.trim()}`
                );
                setViewingNote(null);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                placeholder={`Reply to ${viewingNote.user?.displayName || 'note'}...`}
                className="flex-1 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/15 text-xs text-white"
              />
              <button
                type="submit"
                disabled={!replyDraft.trim()}
                className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white disabled:opacity-40 flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
