import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  Star,
  Lock,
  Upload,
  Smile,
  Sparkles,
  Image as ImageIcon,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  GIF_LIBRARY,
  MEME_LIBRARY,
  EXCLUSIVE_EMOJIS,
  buildGifPreviewDataUri,
  buildMemePreviewDataUri,
  canAccessMediaAsset,
  encodeRichMediaToken,
  extractRichMediaFromText,
  type GifCategory,
  type MemeCategory,
  type EmojiCategory,
} from '../lib/mediaStickers';
import { KEYBOARD_EMOJIS } from '../lib/keyboardEmojis';
import type { UserMemeItem } from '../types/vibe';
import { apiFetch, uploadFilesToCloud } from '../utils/api';

interface MediaLibraryPickerProps {
  open: boolean;
  initialTab?: 'gifs' | 'memes' | 'emojis';
  isPremium: boolean;
  onClose: () => void;
  onSelectToken: (token: string, previewLabel: string) => void;
  onNotify: (msg: string) => void;
  onOpenStore?: () => void;
  currentUserLoggedIn: boolean;
  onRequireAuth?: () => void;
}

const FAV_STORAGE_KEY = 'vt_fav_media_ids_v1';

const GIF_CATEGORIES: Array<'All' | GifCategory> = [
  'All',
  'Trending',
  'Funny',
  'Reaction',
  'Gaming',
  'Love & Friendship',
  'Celebration',
];

const MEME_CATEGORIES: Array<'All' | MemeCategory | 'Community'> = [
  'All',
  'Trending Memes',
  'Funny Reaction',
  'Gaming Memes',
  'Friendship Memes',
  'Community',
];

const EMOJI_CATEGORIES: Array<'All Keyboard' | 'All' | EmojiCategory> = [
  'All Keyboard',
  'All',
  '3D Animated',
  'Premium Reaction',
  'Cute',
  'Funny',
  'Aesthetic',
  'Animated Stickers',
  'VIBE TRIBE Exclusive',
];

export function MediaLibraryPicker({
  open,
  initialTab = 'gifs',
  isPremium,
  onClose,
  onSelectToken,
  onNotify,
  onOpenStore,
  currentUserLoggedIn,
  onRequireAuth,
}: MediaLibraryPickerProps) {
  const [tab, setTab] = useState<'gifs' | 'memes' | 'emojis'>(initialTab);
  const [search, setSearch] = useState('');
  const [favOnly, setFavOnly] = useState(false);
  const [gifCat, setGifCat] = useState<'All' | GifCategory>('All');
  const [memeCat, setMemeCat] = useState<'All' | MemeCategory | 'Community'>('All');
  const [emojiCat, setEmojiCat] = useState<'All Keyboard' | 'All' | EmojiCategory>('All Keyboard');
  const [favIds, setFavIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  // User-uploaded Memes + Upload form
  const [communityMemes, setCommunityMemes] = useState<UserMemeItem[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [memeTitle, setMemeTitle] = useState('');
  const [memeTop, setMemeTop] = useState('');
  const [memeBottom, setMemeBottom] = useState('');
  const [memeUploadCat, setMemeUploadCat] = useState<MemeCategory>('Trending Memes');
  const [memeFile, setMemeFile] = useState<File | null>(null);
  const [uploadingMeme, setUploadingMeme] = useState(false);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    apiFetch<{ memes: UserMemeItem[] }>('/api/media/memes')
      .then((res) => setCommunityMemes(res.memes || []))
      .catch(() => {});
  }, [open]);

  function toggleFav(id: string) {
    setFavIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 120);
      try {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  const filteredGifs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return GIF_LIBRARY.filter((g) => {
      if (favOnly && !favIds.includes(g.id)) return false;
      if (gifCat !== 'All' && g.category !== gifCat) return false;
      if (!q) return true;
      return g.title.toLowerCase().includes(q) || g.category.toLowerCase().includes(q);
    }).slice(0, 90);
  }, [search, favOnly, favIds, gifCat]);

  const filteredMemes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (memeCat === 'Community') return [];
    return MEME_LIBRARY.filter((m) => {
      if (favOnly && !favIds.includes(m.id)) return false;
      if (memeCat !== 'All' && m.category !== memeCat) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.topText.toLowerCase().includes(q) ||
        m.bottomText.toLowerCase().includes(q)
      );
    }).slice(0, 80);
  }, [search, favOnly, favIds, memeCat]);

  const filteredCommunityMemes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return communityMemes.filter((m) => {
      if (memeCat !== 'All' && memeCat !== 'Community' && m.category !== memeCat) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.topText.toLowerCase().includes(q) ||
        m.bottomText.toLowerCase().includes(q)
      );
    });
  }, [communityMemes, memeCat, search]);

  const filteredEmojis = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (emojiCat === 'All Keyboard') return [];
    return EXCLUSIVE_EMOJIS.filter((e) => {
      if (favOnly && !favIds.includes(e.id)) return false;
      if (emojiCat !== 'All' && e.category !== emojiCat) return false;
      if (!q) return true;
      return e.label.toLowerCase().includes(q) || e.category.toLowerCase().includes(q);
    });
  }, [search, favOnly, favIds, emojiCat]);

  const filteredKeyboardEmojis = useMemo(() => {
    if (emojiCat !== 'All Keyboard') return [];
    const q = search.trim().toLowerCase();
    if (!q) return KEYBOARD_EMOJIS;
    return KEYBOARD_EMOJIS.filter(
      (e) => e.name.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)
    );
  }, [search, emojiCat]);

  async function handleSubmitCommunityMeme(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUserLoggedIn) {
      onRequireAuth?.();
      return;
    }
    if (!memeTitle.trim() && !memeFile) {
      onNotify('Enter a meme title or choose an image from your device.');
      return;
    }
    setUploadingMeme(true);
    try {
      let mediaUrl = '';
      if (memeFile) {
        const up = await uploadFilesToCloud([memeFile], 'gallery', 'public');
        mediaUrl = up.items[0]?.url || '';
      }
      const res = await apiFetch<{ meme: UserMemeItem }>('/api/media/memes', {
        method: 'POST',
        body: JSON.stringify({
          title: memeTitle.trim() || 'Community Meme',
          category: memeUploadCat,
          topText: memeTop.trim(),
          bottomText: memeBottom.trim(),
          mediaUrl,
        }),
      });
      setCommunityMemes((prev) => [res.meme, ...prev]);
      setMemeTitle('');
      setMemeTop('');
      setMemeBottom('');
      setMemeFile(null);
      setUploadOpen(false);
      onNotify(
        res.meme.status === 'approved'
          ? 'Meme published immediately to Community Memes!'
          : 'Meme submitted! Pending moderation approval in Owner Admin.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to upload meme');
    } finally {
      setUploadingMeme(false);
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VIBE TRIBE GIF, Meme, and Emoji Library"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#110E22] border border-violet-400/30 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3 bg-gradient-to-r from-[#1A1336] to-[#110E22]">
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-pink-400" />
              GIFs, Memes &amp; Exclusive Emojis
            </h3>
            <p className="text-[11px] text-slate-400">
              {GIF_LIBRARY.length}+ GIFs · {MEME_LIBRARY.length}+ Memes · {EXCLUSIVE_EMOJIS.length}+ Animated Emojis
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sticker picker"
            className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs & Search */}
        <div className="p-3.5 border-b border-white/10 space-y-2.5 bg-[#0D0A1B]">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['gifs', `GIFs (${GIF_LIBRARY.length})`],
                ['memes', `Memes (${MEME_LIBRARY.length + communityMemes.length})`],
                ['emojis', `Emojis (${EXCLUSIVE_EMOJIS.length})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`h-9 px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                  tab === k
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                    : 'bg-[#17132E] text-slate-300 hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setFavOnly((f) => !f)}
              className={`ml-auto h-9 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border ${
                favOnly
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-[#17132E] border-white/10 text-slate-300'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${favOnly ? 'fill-amber-300 text-amber-300' : ''}`} />
              Favourites ({favIds.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${tab === 'gifs' ? 'trending, funny, gaming GIFs' : tab === 'memes' ? 'memes & captions' : '3D animated & VIBE TRIBE emojis'}...`}
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#16122B] border border-white/10 text-xs text-white placeholder:text-slate-500"
              />
            </div>
            {tab === 'memes' && (
              <button
                type="button"
                onClick={() => setUploadOpen((o) => !o)}
                className="h-9 px-3 rounded-xl bg-violet-600/80 hover:bg-violet-500 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Meme
              </button>
            )}
          </div>

          {/* Category Strip */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {tab === 'gifs' &&
              GIF_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setGifCat(c)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                    gifCat === c ? 'bg-violet-500/30 text-violet-100 border border-violet-400/50' : 'bg-white/5 text-slate-400'
                  }`}
                >
                  {c}
                </button>
              ))}
            {tab === 'memes' &&
              MEME_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setMemeCat(c)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                    memeCat === c ? 'bg-pink-500/30 text-pink-100 border border-pink-400/50' : 'bg-white/5 text-slate-400'
                  }`}
                >
                  {c}
                </button>
              ))}
            {tab === 'emojis' &&
              EMOJI_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setEmojiCat(c)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                    emojiCat === c ? 'bg-violet-500/30 text-violet-100 border border-violet-400/50' : 'bg-white/5 text-slate-400'
                  }`}
                >
                  {c}
                </button>
              ))}
          </div>
        </div>

        {/* Upload Meme Inline Panel */}
        {tab === 'memes' && uploadOpen && (
          <form onSubmit={handleSubmitCommunityMeme} className="p-3.5 bg-[#191334] border-b border-violet-400/25 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={memeTitle}
                onChange={(e) => setMemeTitle(e.target.value)}
                placeholder="Meme title"
                className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
              <input
                type="text"
                value={memeTop}
                onChange={(e) => setMemeTop(e.target.value)}
                placeholder="Top caption"
                className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
              <input
                type="text"
                value={memeBottom}
                onChange={(e) => setMemeBottom(e.target.value)}
                placeholder="Bottom punchline"
                className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={memeUploadCat}
                onChange={(e) => setMemeUploadCat(e.target.value as MemeCategory)}
                className="h-9 px-3 rounded-xl bg-[#0B0918] border border-white/10 text-xs text-white"
              >
                <option value="Trending Memes">Trending Memes</option>
                <option value="Funny Reaction">Funny Reaction</option>
                <option value="Gaming Memes">Gaming Memes</option>
                <option value="Friendship Memes">Friendship Memes</option>
              </select>
              <label className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-white flex items-center gap-1.5 cursor-pointer">
                <ImageIcon className="w-3.5 h-3.5 text-pink-300" />
                {memeFile ? memeFile.name.slice(0, 18) : 'Optional Meme Image'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setMemeFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
              <button
                type="submit"
                disabled={uploadingMeme}
                className="ml-auto h-9 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-50"
              >
                {uploadingMeme ? 'Submitting...' : 'Submit for Moderation'}
              </button>
            </div>
          </form>
        )}

        {/* Content Grid */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'gifs' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredGifs.map((gif) => {
                const unlocked = canAccessMediaAsset(gif.tier, isPremium);
                const isFav = favIds.includes(gif.id);
                return (
                  <div
                    key={gif.id}
                    className="group relative rounded-2xl overflow-hidden border border-white/10 bg-[#17132E] hover:border-violet-400/60 transition-all"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (!unlocked) {
                          onNotify(`${gif.title} GIF requires VIBE TRIBE Premium.`);
                          onOpenStore?.();
                          return;
                        }
                        onSelectToken(
                          encodeRichMediaToken({
                            kind: 'gif',
                            id: gif.id,
                            title: gif.title,
                            glyph: gif.glyph,
                            category: gif.category,
                            bgFrom: gif.bgFrom,
                            bgTo: gif.bgTo,
                            accent: gif.accent,
                          }),
                          gif.title
                        );
                      }}
                      className="w-full text-left"
                    >
                      <img
                        src={buildGifPreviewDataUri(gif)}
                        alt={gif.title}
                        className="w-full aspect-[16/10] object-cover group-hover:scale-[1.03] transition-transform"
                      />
                      {!unlocked && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/75 text-[10px] font-semibold text-pink-200 flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" /> PRO
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFav(gif.id)}
                      aria-label={`Favourite ${gif.title}`}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/55 flex items-center justify-center"
                    >
                      <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'memes' && (
            <div className="space-y-4">
              {filteredCommunityMemes.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-violet-300">Community Memes ({filteredCommunityMemes.length})</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {filteredCommunityMemes.map((cm) => (
                      <div key={cm.id} className="rounded-2xl overflow-hidden border border-violet-400/25 bg-[#17132E] p-2.5 space-y-1.5">
                        {cm.mediaUrl && (
                          <img src={cm.mediaUrl} alt={cm.title} className="w-full h-28 object-cover rounded-xl" />
                        )}
                        <p className="text-xs font-bold text-white truncate">{cm.title}</p>
                        {(cm.topText || cm.bottomText) && (
                          <p className="text-[11px] text-amber-200 truncate">
                            {cm.topText} {cm.bottomText ? `· ${cm.bottomText}` : ''}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[10px] text-slate-400 flex items-center gap-1">
                            {cm.status === 'approved' ? (
                              <><CheckCircle2 className="w-3 h-3 text-emerald-400" /> Approved</>
                            ) : (
                              <><Clock className="w-3 h-3 text-amber-300" /> {cm.status}</>
                            )}
                          </span>
                          {cm.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                onSelectToken(
                                  cm.mediaUrl
                                    ? encodeRichMediaToken({ kind: 'usermeme', id: cm.id, title: cm.title, url: cm.mediaUrl })
                                    : encodeRichMediaToken({
                                        kind: 'meme',
                                        id: cm.id,
                                        topText: cm.topText || cm.title,
                                        bottomText: cm.bottomText || 'VIBE TRIBE MEME',
                                        glyph: '😂',
                                        category: (cm.category as MemeCategory) || 'Trending Memes',
                                        bgFrom: '#1E1B4B',
                                        bgTo: '#312E81',
                                      }),
                                  cm.title
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-violet-600 text-[11px] font-semibold text-white"
                            >
                              Use
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {filteredMemes.map((meme) => {
                  const unlocked = canAccessMediaAsset(meme.tier, isPremium);
                  const isFav = favIds.includes(meme.id);
                  return (
                    <div
                      key={meme.id}
                      className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#17132E] hover:border-pink-400/60 transition-all"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!unlocked) {
                            onNotify(`${meme.title} meme requires VIBE TRIBE Premium.`);
                            onOpenStore?.();
                            return;
                          }
                          onSelectToken(
                            encodeRichMediaToken({
                              kind: 'meme',
                              id: meme.id,
                              topText: meme.topText,
                              bottomText: meme.bottomText,
                              glyph: meme.glyph,
                              category: meme.category,
                              bgFrom: meme.bgFrom,
                              bgTo: meme.bgTo,
                            }),
                            meme.title
                          );
                        }}
                        className="w-full text-left"
                      >
                        <img
                          src={buildMemePreviewDataUri(meme)}
                          alt={meme.title}
                          className="w-full aspect-[16/11] object-cover"
                        />
                        {!unlocked && (
                          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/75 text-[10px] font-semibold text-pink-200 flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" /> PRO
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFav(meme.id)}
                        aria-label={`Favourite ${meme.title}`}
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/55 flex items-center justify-center"
                      >
                        <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'emojis' && emojiCat === 'All Keyboard' && (
            <div className="grid grid-cols-6 sm:grid-cols-9 md:grid-cols-11 gap-1.5">
              {filteredKeyboardEmojis.map((em, idx) => (
                <button
                  key={`${em.char}-${idx}`}
                  type="button"
                  title={em.name}
                  aria-label={em.name}
                  onClick={() => onSelectToken(em.char, em.name)}
                  className="h-11 rounded-xl border border-white/10 bg-[#17132E] hover:bg-white/15 hover:border-violet-400/50 text-2xl flex items-center justify-center transition-transform active:scale-90"
                >
                  {em.char}
                </button>
              ))}
            </div>
          )}

          {tab === 'emojis' && emojiCat !== 'All Keyboard' && (
            <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
              {filteredEmojis.map((em) => {
                const unlocked = canAccessMediaAsset(em.tier, isPremium);
                const isFav = favIds.includes(em.id);
                return (
                  <div
                    key={em.id}
                    className="relative rounded-2xl border border-white/10 bg-[#17132E] hover:border-violet-400/50 p-2.5 flex flex-col items-center justify-center text-center gap-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (!unlocked) {
                          onNotify(`${em.label} sticker requires VIBE TRIBE Premium.`);
                          onOpenStore?.();
                          return;
                        }
                        onSelectToken(
                          encodeRichMediaToken({
                            kind: 'emoji',
                            id: em.id,
                            glyph: em.glyph,
                            label: em.label,
                            animation: em.animation,
                            glowColor: em.glowColor,
                          }),
                          em.label
                        );
                      }}
                      className="w-full flex flex-col items-center gap-1"
                    >
                      <span
                        style={{ filter: `drop-shadow(0 0 8px ${em.glowColor}88)` }}
                        className={`text-3xl leading-none ${
                          em.animation === 'bounce'
                            ? 'animate-bounce'
                            : em.animation === 'pulse'
                              ? 'animate-pulse'
                              : ''
                        }`}
                      >
                        {em.glyph}
                      </span>
                      <span className="text-[10px] text-slate-300 truncate w-full">{em.label}</span>
                    </button>
                    {!unlocked && (
                      <Lock className="w-3 h-3 text-pink-300 absolute top-1.5 left-1.5" />
                    )}
                    <button
                      type="button"
                      onClick={() => toggleFav(em.id)}
                      aria-label={`Favourite ${em.label}`}
                      className="absolute top-1.5 right-1.5"
                    >
                      <Star className={`w-3 h-3 ${isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-500'}`} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {!isPremium && (
            <div className="p-3 rounded-2xl bg-gradient-to-r from-[#2D1859] to-[#4A1942] border border-pink-400/30 flex items-center justify-between gap-3">
              <p className="text-xs text-pink-100">
                Unlock all 500+ GIFs, 300+ Memes, and 100+ 3D Animated Emojis with VIBE TRIBE Premium (From ₹19).
              </p>
              {onOpenStore && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStore();
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white text-[#120F24] text-xs font-bold shrink-0"
                >
                  Get Premium
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function RichMediaTextRenderer({
  text,
  compact = false,
}: {
  text: string;
  compact?: boolean;
}) {
  const { cleanText, items } = extractRichMediaFromText(text);

  return (
    <div className="space-y-1.5">
      {cleanText && <p className="leading-relaxed whitespace-pre-wrap break-words">{cleanText}</p>}
      {items.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {items.map((item, idx) => {
            if (item.kind === 'gif') {
              return (
                <img
                  key={`${item.id}-${idx}`}
                  src={buildGifPreviewDataUri({
                    title: item.title,
                    category: item.category,
                    glyph: item.glyph,
                    bgFrom: item.bgFrom,
                    bgTo: item.bgTo,
                    accent: item.accent,
                    motionLabel: 'LOOP',
                  })}
                  alt={item.title}
                  className={`${compact ? 'w-36' : 'w-56'} rounded-2xl border border-white/15 shadow-lg`}
                />
              );
            }
            if (item.kind === 'meme') {
              return (
                <img
                  key={`${item.id}-${idx}`}
                  src={buildMemePreviewDataUri({
                    topText: item.topText,
                    bottomText: item.bottomText,
                    glyph: item.glyph,
                    bgFrom: item.bgFrom,
                    bgTo: item.bgTo,
                    category: item.category,
                  })}
                  alt={item.topText}
                  className={`${compact ? 'w-40' : 'w-60'} rounded-2xl border border-white/15 shadow-lg`}
                />
              );
            }
            if (item.kind === 'usermeme') {
              return (
                <div key={`${item.id}-${idx}`} className="rounded-2xl overflow-hidden border border-white/15 bg-black/30 max-w-[220px]">
                  <img src={item.url} alt={item.title} className="w-full max-h-40 object-cover" />
                  <p className="text-[11px] px-2.5 py-1 text-amber-200 font-semibold">{item.title}</p>
                </div>
              );
            }
            return (
              <span
                key={`${item.id}-${idx}`}
                title={item.label}
                style={{ filter: `drop-shadow(0 0 8px ${item.glowColor}99)` }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-2xl bg-white/10 border border-white/15 ${
                  item.animation === 'bounce' ? 'animate-bounce' : item.animation === 'pulse' ? 'animate-pulse' : ''
                }`}
              >
                <span className={compact ? 'text-xl' : 'text-3xl'}>{item.glyph}</span>
                {!compact && <span className="text-[11px] text-slate-200 font-medium">{item.label}</span>}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
