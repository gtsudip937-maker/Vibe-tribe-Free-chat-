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
  RotateCcw,
} from 'lucide-react';
import {
  NICKNAME_CUSTOM_FRAMES,
  NICKNAME_DESIGNS,
  NICKNAME_SYMBOL_CHIPS,
  UNICODE_FONT_STYLES,
  buildCustomNickname,
  type NicknameCaseMode,
  type NicknameCategory,
  type NicknameSpacerMode,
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

const CASE_MODES: Array<{ id: NicknameCaseMode; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'upper', label: 'UPPER' },
  { id: 'lower', label: 'lower' },
  { id: 'title', label: 'Title' },
];

const SPACER_MODES: Array<{ id: NicknameSpacerMode; label: string }> = [
  { id: 'none', label: 'Normal' },
  { id: 'dot', label: 'A·B' },
  { id: 'star', label: 'A✦B' },
  { id: 'dash', label: 'A•B' },
  { id: 'space', label: 'A B' },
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

  // Full custom builder state (keeps all Unicode fonts + customizes prefix/suffix/symbols/case/spacing/direct edit)
  const [customBase, setCustomBase] = useState(currentUser?.displayName || 'VibeStar');
  const [selectedFontId, setSelectedFontId] = useState(UNICODE_FONT_STYLES[0].id);
  const [customPrefix, setCustomPrefix] = useState('✨ ');
  const [customSuffix, setCustomSuffix] = useState(' ✨');
  const [caseMode, setCaseMode] = useState<NicknameCaseMode>('normal');
  const [spacerMode, setSpacerMode] = useState<NicknameSpacerMode>('none');
  const [chipSide, setChipSide] = useState<'prefix' | 'suffix'>('prefix');
  const [previewText, setPreviewText] = useState(
    currentUser?.customNickname ||
      buildCustomNickname({
        baseText: currentUser?.displayName || 'VibeStar',
        styleId: UNICODE_FONT_STYLES[0].id,
        prefix: '✨ ',
        suffix: ' ✨',
      })
  );
  const [previewTier, setPreviewTier] = useState<'free' | 'premium'>('free');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedFont =
    UNICODE_FONT_STYLES.find((u) => u.id === selectedFontId) || UNICODE_FONT_STYLES[0];

  function rebuildAndPreview(next: {
    baseText?: string;
    styleId?: string;
    prefix?: string;
    suffix?: string;
    caseMode?: NicknameCaseMode;
    spacerMode?: NicknameSpacerMode;
  }) {
    const resolvedBase = next.baseText ?? customBase;
    const resolvedFontId = next.styleId ?? selectedFontId;
    const resolvedPrefix = next.prefix ?? customPrefix;
    const resolvedSuffix = next.suffix ?? customSuffix;
    const resolvedCase = next.caseMode ?? caseMode;
    const resolvedSpacer = next.spacerMode ?? spacerMode;
    const fontObj =
      UNICODE_FONT_STYLES.find((u) => u.id === resolvedFontId) || UNICODE_FONT_STYLES[0];

    const built = buildCustomNickname({
      baseText: resolvedBase,
      styleId: resolvedFontId,
      prefix: resolvedPrefix,
      suffix: resolvedSuffix,
      caseMode: resolvedCase,
      spacerMode: resolvedSpacer,
    });
    setPreviewText(built);
    setPreviewTier(fontObj.tier);
  }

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
    }).slice(0, 90);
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
    const value = previewText.trim();
    if (!value) return;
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
    const targetNick = clear ? '' : previewText.trim();
    const tierToUse = clear ? 'free' : previewTier;
    if (!clear && !targetNick) {
      onNotify('Enter or build a nickname first.');
      return;
    }
    if (tierToUse === 'premium' && !isPremium) {
      onNotify('This font or preset uses VIBE TRIBE Premium. Switch to any Free font or unlock Premium.');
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
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#110E22] border border-violet-400/30 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3 bg-gradient-to-r from-[#1E143B] to-[#110E22]">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Wand2 className="w-5 h-5 text-pink-400" />
              Custom Nickname Studio · Fonts &amp; Symbols
            </h3>
            <p className="text-[11px] text-slate-300">
              Keep your @username &amp; User ID safe — customize fonts, symbols, spacing &amp; style freely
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
          {/* Live Direct-Editable Preview & Apply Bar */}
          <div className="rounded-2xl bg-gradient-to-r from-[#1B1438] to-[#2B123F] border border-violet-400/30 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase tracking-wider text-violet-300 font-semibold">
                  Live Editable Nickname Preview
                </p>
                <div className="flex items-center gap-1.5 mt-1">
                  <span data-testid="nickname-live-preview" className="text-lg font-bold text-white truncate">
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
                  data-testid="apply-nickname-btn"
                  disabled={saving}
                  onClick={() => handleApplyNickname(false)}
                  className="h-9 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-bold text-white flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {saving ? 'Applying...' : 'Apply to Profile'}
                </button>
              </div>
            </div>

            {/* Direct custom text edit input */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={previewText}
                maxLength={48}
                data-testid="nickname-direct-input"
                onChange={(e) => {
                  setPreviewText(e.target.value);
                  setPreviewTier(selectedFont.tier);
                }}
                placeholder="Edit your final nickname directly..."
                aria-label="Direct edit final nickname"
                className="flex-1 h-9 px-3 rounded-xl bg-[#0B0918]/90 border border-white/15 text-xs text-white"
              />
              <span className="text-[11px] font-mono text-slate-300 shrink-0 tabular-nums">
                {previewText.length}/48
              </span>
            </div>
          </div>

          {/* Step 1: Base Name + Case + Letter Spacing */}
          <div className="rounded-2xl bg-[#16122B] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white">1. Customize Text, Case &amp; Spacing</p>
              <button
                type="button"
                onClick={() => {
                  const base = currentUser?.displayName || 'VibeStar';
                  setCustomBase(base);
                  setSelectedFontId(UNICODE_FONT_STYLES[0].id);
                  setCustomPrefix('');
                  setCustomSuffix('');
                  setCaseMode('normal');
                  setSpacerMode('none');
                  setPreviewText(base);
                  setPreviewTier('free');
                }}
                className="text-[11px] text-slate-300 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Clear Style
              </button>
            </div>

            <input
              type="text"
              value={customBase}
              maxLength={28}
              data-testid="nickname-base-input"
              onChange={(e) => {
                const val = e.target.value;
                setCustomBase(val);
                rebuildAndPreview({ baseText: val });
              }}
              placeholder="Type your name or nickname..."
              className="w-full h-10 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-sm text-white"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-[11px] text-slate-400 mb-1.5">Letter Case</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {CASE_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setCaseMode(m.id);
                        rebuildAndPreview({ caseMode: m.id });
                      }}
                      className={`h-8 rounded-lg text-[11px] font-medium border transition-colors ${
                        caseMode === m.id
                          ? 'bg-violet-500/25 border-violet-400 text-white'
                          : 'bg-[#0B0918] border-white/10 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] text-slate-400 mb-1.5">Letter Spacing / Separator</p>
                <div className="grid grid-cols-5 gap-1.5">
                  {SPACER_MODES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSpacerMode(s.id);
                        rebuildAndPreview({ spacerMode: s.id });
                      }}
                      className={`h-8 rounded-lg text-[11px] font-medium border transition-colors ${
                        spacerMode === s.id
                          ? 'bg-pink-500/25 border-pink-400 text-white'
                          : 'bg-[#0B0918] border-white/10 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Step 2: Live Unicode Font Picker Grid (Preserves All Fonts!) */}
          <div className="rounded-2xl bg-[#16122B] border border-white/10 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white">
                2. Choose Font ({UNICODE_FONT_STYLES.length} Unicode Fonts)
              </p>
              <span className="text-[11px] text-violet-300">{selectedFont.name}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
              {UNICODE_FONT_STYLES.map((font) => {
                const locked = font.tier === 'premium' && !isPremium;
                const active = selectedFontId === font.id;
                const sample = font.transform((customBase.trim() || 'VibeStar').slice(0, 14));
                return (
                  <button
                    key={font.id}
                    type="button"
                    data-testid={`nickname-font-${font.id}`}
                    onClick={() => {
                      setSelectedFontId(font.id);
                      rebuildAndPreview({ styleId: font.id });
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-violet-500/25 border-violet-400 ring-1 ring-violet-400/50'
                        : 'bg-[#0B0918] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <p className="text-sm font-semibold text-white truncate">{sample}</p>
                    <div className="flex items-center justify-between gap-1 mt-1">
                      <span className="text-[10px] text-slate-400 truncate">{font.name}</span>
                      {locked ? (
                        <Lock className="w-3 h-3 text-pink-300 shrink-0" />
                      ) : (
                        <span className="text-[9px] text-emerald-300 font-semibold shrink-0">Free</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Custom Prefix / Suffix + Quick Frames + 1-Tap Emoji & Symbol Chips */}
          <div className="rounded-2xl bg-[#16122B] border border-white/10 p-4 space-y-3">
            <p className="text-xs font-semibold text-white">3. Customize Symbols, Prefix &amp; Suffix</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Left Prefix</label>
                <input
                  type="text"
                  value={customPrefix}
                  maxLength={12}
                  data-testid="nickname-prefix-input"
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomPrefix(val);
                    rebuildAndPreview({ prefix: val });
                  }}
                  placeholder="e.g. ✨ ♛ ꧁"
                  className="w-full h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Right Suffix</label>
                <input
                  type="text"
                  value={customSuffix}
                  maxLength={12}
                  data-testid="nickname-suffix-input"
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomSuffix(val);
                    rebuildAndPreview({ suffix: val });
                  }}
                  placeholder="e.g. ✨ ♛ ꧂"
                  className="w-full h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
                />
              </div>
            </div>

            {/* Quick Frame Chips */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {NICKNAME_CUSTOM_FRAMES.map((frame) => {
                const isSelected = customPrefix === frame.prefix && customSuffix === frame.suffix;
                return (
                  <button
                    key={frame.label}
                    type="button"
                    onClick={() => {
                      setCustomPrefix(frame.prefix);
                      setCustomSuffix(frame.suffix);
                      rebuildAndPreview({ prefix: frame.prefix, suffix: frame.suffix });
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] whitespace-nowrap border ${
                      isSelected
                        ? 'bg-pink-500/25 border-pink-400 text-white'
                        : 'bg-[#0B0918] border-white/10 text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    {frame.prefix || ''}{frame.label}{frame.suffix || ''}
                  </button>
                );
              })}
            </div>

            {/* 1-Tap Symbol Chips */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">Tap symbols to add</span>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0B0918] border border-white/10 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setChipSide('prefix')}
                    className={`px-2 py-0.5 rounded ${
                      chipSide === 'prefix' ? 'bg-violet-500 text-white' : 'text-slate-400'
                    }`}
                  >
                    Add Left
                  </button>
                  <button
                    type="button"
                    onClick={() => setChipSide('suffix')}
                    className={`px-2 py-0.5 rounded ${
                      chipSide === 'suffix' ? 'bg-pink-500 text-white' : 'text-slate-400'
                    }`}
                  >
                    Add Right
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {NICKNAME_SYMBOL_CHIPS.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => {
                      if (chipSide === 'prefix') {
                        const nextPrefix = `${customPrefix}${sym}`.slice(0, 12);
                        setCustomPrefix(nextPrefix);
                        rebuildAndPreview({ prefix: nextPrefix });
                      } else {
                        const nextSuffix = `${sym}${customSuffix}`.slice(0, 12);
                        setCustomSuffix(nextSuffix);
                        rebuildAndPreview({ suffix: nextSuffix });
                      }
                    }}
                    className="min-w-[34px] h-8 px-2 rounded-lg bg-[#0B0918] hover:bg-white/10 border border-white/10 text-sm text-white"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Preset Ideas (Optional 1-tap starters) */}
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-200">
                Preset Inspirations ({NICKNAME_DESIGNS.length}+ Ready Ideas)
              </p>
              <button
                type="button"
                onClick={() => setFavOnly((f) => !f)}
                className={`h-8 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border ${
                  favOnly
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-[#16122B] border-white/10 text-slate-300'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${favOnly ? 'fill-amber-300 text-amber-300' : ''}`} />
                Favourites ({favIds.length})
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search preset styles, Hindi, gaming, attitude..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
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
                        setSelectedFontId(nick.styleId);
                        setCustomPrefix(nick.prefix);
                        setCustomSuffix(nick.suffix);
                        setPreviewText(nick.styledText);
                        setPreviewTier(nick.tier);
                        if (locked) {
                          onNotify(`"${nick.styledText}" uses a Premium preset.`);
                        }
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
    </div>
  );
}
