import { useMemo, useState } from 'react';
import { Clock, Search, Sparkles, X } from 'lucide-react';
import {
  KEYBOARD_EMOJI_CATEGORIES,
  KEYBOARD_EMOJIS,
  type KeyboardEmojiCategory,
} from '../lib/keyboardEmojis';

const RECENT_KEYBOARD_EMOJIS_KEY = 'vt_recent_keyboard_emojis_v1';

interface EmojiKeyboardPopoverProps {
  open: boolean;
  onSelectEmoji: (emojiChar: string) => void;
  onOpenRichMediaTab: (tab: 'gifs' | 'memes' | 'emojis') => void;
  onClose: () => void;
}

export function EmojiKeyboardPopover({
  open,
  onSelectEmoji,
  onOpenRichMediaTab,
  onClose,
}: EmojiKeyboardPopoverProps) {
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<'Recent' | KeyboardEmojiCategory>('Smileys');
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEYBOARD_EMOJIS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string');
      }
    } catch {
      // Ignore storage failure
    }
    return ['😂', '❤️', '🔥', '👍', '😍', '🙏', '🥳', '😭', '🥰', '✨', '💯', '😎'];
  });

  const visibleEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return KEYBOARD_EMOJIS.filter(
        (e) => e.name.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)
      );
    }
    if (activeCat === 'Recent') {
      return recent.map((char) => ({ char, name: char, category: 'Smileys' as const }));
    }
    return KEYBOARD_EMOJIS.filter((e) => e.category === activeCat);
  }, [search, activeCat, recent]);

  if (!open) return null;

  function handlePick(char: string) {
    setRecent((prev) => {
      const next = [char, ...prev.filter((c) => c !== char)].slice(0, 24);
      try {
        localStorage.setItem(RECENT_KEYBOARD_EMOJIS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
    onSelectEmoji(char);
  }

  return (
    <div
      data-testid="emoji-keyboard-popover"
      className="rounded-2xl bg-[#16122E] border border-white/15 shadow-2xl overflow-hidden"
    >
      {/* Top Bar: Search + GIF/Sticker shortcut + Close */}
      <div className="p-2.5 border-b border-white/10 flex items-center gap-2 bg-[#120E26]">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search all keyboard emojis..."
            aria-label="Search keyboard emojis"
            className="w-full h-8 pl-8 pr-2.5 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white placeholder:text-slate-400 outline-none focus:border-violet-400"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenRichMediaTab('gifs');
          }}
          className="h-8 px-2.5 rounded-xl bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-400/30 text-[11px] font-semibold text-fuchsia-200 flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3 h-3" />
          <span>GIFs / Memes</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close emoji keyboard"
          className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Category Strip */}
      {!search.trim() && (
        <div className="px-2 py-1.5 border-b border-white/10 flex items-center gap-1 overflow-x-auto bg-[#130F28]">
          <button
            type="button"
            onClick={() => setActiveCat('Recent')}
            aria-label="Recent emojis"
            title="Recent"
            className={`h-8 px-2.5 rounded-lg text-xs flex items-center gap-1 shrink-0 ${
              activeCat === 'Recent'
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white font-semibold'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Recent</span>
          </button>
          {KEYBOARD_EMOJI_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCat(cat.id)}
              aria-label={cat.label}
              title={cat.label}
              className={`h-8 px-2 rounded-lg text-sm flex items-center gap-1 shrink-0 ${
                activeCat === cat.id
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white font-semibold'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <span>{cat.icon}</span>
              <span className="hidden md:inline text-[11px]">{cat.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Emoji Grid */}
      <div className="h-52 overflow-y-auto p-2 grid grid-cols-7 sm:grid-cols-10 gap-1">
        {visibleEmojis.length === 0 ? (
          <p className="col-span-full text-xs text-slate-400 text-center py-8">
            No matching emojis found.
          </p>
        ) : (
          visibleEmojis.map((item, idx) => (
            <button
              key={`${item.char}-${idx}`}
              type="button"
              onClick={() => handlePick(item.char)}
              title={item.name}
              aria-label={item.name}
              className="h-10 rounded-xl hover:bg-white/15 active:scale-90 transition-transform text-2xl flex items-center justify-center"
            >
              {item.char}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
