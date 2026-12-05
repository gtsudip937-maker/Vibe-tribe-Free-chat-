import { useMemo, useState } from 'react';
import {
  X,
  Sparkles,
  Copy,
  Check,
  Star,
  Search,
  Lock,
  Wand2,
} from 'lucide-react';
import {
  NICKNAME_DESIGNS,
  UNICODE_FONT_STYLES,
  transformNicknameText,
  type NicknameCategory,
} from '../lib/nicknames';
import type { UserProfile } from '../types/vibe';
import { VerifiedBlueBadge } from './VerifiedBlueBadge';
import { apiFetch } from '../utils/api';

interface NicknameCreatorModalProps {
  open: boolean;
  currentUser: UserProfile | null;
  onClose: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onNotify: (msg: string) => void;
  onOpenStore?: () => void;
}

const FAV_NICK_KEY = 'vt_fav_nicknames_v1';

const CATEGORIES: Array<'All' | NicknameCategory> = [
  'All',
  'Aesthetic',
  'Attitude',
  'Gaming',
  'Cute',
  'Stylish English',
  'Hindi',
  'Love & Friendship',
];

const CUSTOM_FRAMES: Array<[string, string, string]> = [
  ['None', '', ''],
  ['Sparkles', '✨ ', ' ✨'],
  ['Crown', '♛ ', ' ♛'],
  ['Wings', '꧁ ', ' ꧂'],
  ['Brackets', '『', '』'],
  ['Heart', '𓆩♡𓆪 ', ' 𓆩♡𓆪'],
  ['Bolt', '⚡ ', ' ⚡'],
  ['Star', '★ ', ' ★'],
];

export function NicknameCreatorModal({
  open,
  currentUser,
  onClose,
  onUserUpdated,
  onNotify,
  onOpenStore,
}: NicknameCreatorModalProps) {
  const isPremium = Boolean(currentUser?.isPremium || currentUser?.role === 'owner');
  const [category, setCategory] = useState<'All' | NicknameCategory>('All');
  const [search, setSearch] = useState('');
  const [favOnly, setFavOnly] = useState(false);
  const [favIds, setFavIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_NICK_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  // Custom generator state
  const [customBase, setCustomBase] = useState(currentUser?.displayName || 'Sudip');
  const [selectedFontId, setSelectedFontId] = useState(UNICODE_FONT_STYLES[0].id);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState(1);
  const [previewText, setPreviewText] = useState(
    currentUser?.customNickname || currentUser?.displayName || ''
  );
  const [previewTier, setPreviewTier] = useState<'free' | 'premium'>('free');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedFont =
    UNICODE_FONT_STYLES.find((u) => u.id === selectedFontId) || UNICODE_FONT_STYLES[0];

  const generatedCustom = useMemo(() => {
    const [, prefix, suffix] = CUSTOM_FRAMES[selectedFrameIdx] || CUSTOM_FRAMES[0];
    return transformNicknameText(customBase, selectedFontId, prefix, suffix);
  }, [customBase, selectedFontId, selectedFrameIdx]);

  const filteredDesigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return NICKNAME_DESIGNS.filter((n) => {
      if (favOnly && !favIds.includes(n.id)) return false;
      if (category !== 'All' && n.category !== category) return false;
      if (!q) return true;
      return (
        n.label.toLowerCase().includes(q) ||
        n.styledText.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q)
      );
    }).slice(0, 120);
  }, [category, search, favOnly, favIds]);

  function toggleFav(id: string) {
    setFavIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 100);
      try {
        localStorage.setItem(FAV_NICK_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }

  async function handleCopy() {
    const value = previewText || generatedCustom;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onNotify(`Copied nickname "${value}"`);
    } catch {
      onNotify('Copy unavailable on this browser.');
    }
  }

  async function handleApplyNickname(clear = false) {
    if (!currentUser) {
      onNotify('Sign in to save your profile nickname.');
      return;
    }
    const targetNick = clear ? '' : (previewText || generatedCustom).trim();
    const tierToUse = clear ? 'free' : previewTier;
    if (tierToUse === 'premium' && !isPremium) {
      onNotify('Premium nickname styles require VIBE TRIBE Premium Membership.');
      onOpenStore?.();
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/social/nickname', {
        method: 'PATCH',
        body: JSON.stringify({
          customNickname: targetNick,
          tier: tierToUse,
        }),
      });
      onUserUpdated(res.user);
      onNotify(
        clear
          ? 'Custom nickname cleared. Original @username remains unchanged.'
          : 'Custom nickname applied! Your @username & ID stay untouched.'
      );
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save nickname');
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VIBE TRIBE Nickname Creator"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#110E22] border border-violet-400/30 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3 bg-gradient-to-r from-[#1E143B] to-[#110E22]">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Wand2 className="w-5 h-5 text-pink-400" />
              Nickname Creator · {NICKNAME_DESIGNS.length}+ Stylish Designs
            </h3>
            <p className="text-[11px] text-slate-300">
              Apply a display nickname without changing your account @username or User ID
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close nickname creator"
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Live Preview & Apply Bar */}
          <div className="rounded-2xl bg-gradient-to-r from-[#1B1438] to-[#2B123F] border border-violet-400/30 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-violet-300 font-semibold">
                  Live Profile Display Preview
                </p>
                <div className="flex items-center gap-1.5 mt-1">
                  <span className="text-lg font-bold text-white">
                    {previewText || currentUser?.displayName || 'Your Nickname'}
                  </span>
                  {isPremium && <VerifiedBlueBadge size="sm" />}
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  Original ID kept safe: @{currentUser?.username || 'member'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                {currentUser?.customNickname && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleApplyNickname(true)}
                    className="h-9 px-3 rounded-xl bg-white/5 hover:bg-white/15 text-xs text-slate-300"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleApplyNickname(false)}
                  className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {saving ? 'Applying...' : 'Apply to Profile'}
                </button>
              </div>
            </div>
          </div>

          {/* Custom Nickname Generator */}
          <div className="rounded-2xl bg-[#16122B] border border-white/10 p-4 space-y-3">
            <p className="text-xs font-semibold text-white">Custom Unicode &amp; Symbol Builder</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={customBase}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomBase(val);
                  const [, prefix, suffix] = CUSTOM_FRAMES[selectedFrameIdx] || CUSTOM_FRAMES[0];
                  setPreviewText(transformNicknameText(val, selectedFontId, prefix, suffix));
                  setPreviewTier(selectedFont.tier);
                }}
                placeholder="Type your name or nickname..."
                className="h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
              <select
                value={selectedFontId}
                onChange={(e) => {
                  const fid = e.target.value;
                  const f = UNICODE_FONT_STYLES.find((u) => u.id === fid) || UNICODE_FONT_STYLES[0];
                  setSelectedFontId(fid);
                  const [, prefix, suffix] = CUSTOM_FRAMES[selectedFrameIdx] || CUSTOM_FRAMES[0];
                  setPreviewText(transformNicknameText(customBase, fid, prefix, suffix));
                  setPreviewTier(f.tier);
                }}
                aria-label="Unicode font style"
                className="h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              >
                {UNICODE_FONT_STYLES.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} {u.tier === 'premium' && !isPremium ? '(Premium)' : ''}
                  </option>
                ))}
              </select>
              <select
                value={selectedFrameIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setSelectedFrameIdx(idx);
                  const [, prefix, suffix] = CUSTOM_FRAMES[idx] || CUSTOM_FRAMES[0];
                  setPreviewText(transformNicknameText(customBase, selectedFontId, prefix, suffix));
                  setPreviewTier(selectedFont.tier);
                }}
                aria-label="Symbol frame"
                className="h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              >
                {CUSTOM_FRAMES.map(([label], idx) => (
                  <option key={label} value={idx}>
                    Frame: {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Search & Category Filters */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search 525+ nickname styles, Hindi, gaming, attitude..."
                  className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                />
              </div>
              <button
                type="button"
                onClick={() => setFavOnly((f) => !f)}
                className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border ${
                  favOnly
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-[#16122B] border-white/10 text-slate-300'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${favOnly ? 'fill-amber-300 text-amber-300' : ''}`} />
                Favourites ({favIds.length})
              </button>
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap ${
                    category === c
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      : 'bg-[#16122B] text-slate-300 border border-white/10'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {/* Nickname Designs Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {filteredDesigns.map((nick) => {
              const locked = nick.tier === 'premium' && !isPremium;
              const isFav = favIds.includes(nick.id);
              const selected = previewText === nick.styledText;
              return (
                <div
                  key={nick.id}
                  className={`p-3 rounded-2xl border transition-colors flex items-center justify-between gap-2 ${
                    selected
                      ? 'bg-violet-500/20 border-violet-400'
                      : 'bg-[#16122B] border-white/10 hover:border-white/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (locked) {
                        onNotify(`"${nick.styledText}" is a Premium nickname style.`);
                        setPreviewTier('premium');
                      } else {
                        setPreviewTier(nick.tier);
                      }
                      setPreviewText(nick.styledText);
                    }}
                    className="flex-1 min-w-0 text-left"
                  >
                    <p className="text-sm font-semibold text-white truncate">{nick.styledText}</p>
                    <p className="text-[10px] text-slate-400 truncate mt-0.5">
                      {nick.category} · {nick.tier === 'free' ? 'Free' : 'Premium'}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {locked && <Lock className="w-3.5 h-3.5 text-pink-300" />}
                    <button
                      type="button"
                      onClick={() => toggleFav(nick.id)}
                      aria-label={`Favourite ${nick.label}`}
                      className="p-1"
                    >
                      <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-500'}`} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
