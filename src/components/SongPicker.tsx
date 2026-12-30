import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Disc3,
  Globe2,
  Loader2,
  Music2,
  Play,
  Search,
  Sparkles,
  Square,
  Upload,
  X,
} from 'lucide-react';
import {
  ALL_INSTAGRAM_QUICK_SEARCHES,
  INDIAN_CURATED_SONGS,
  INDIAN_SONG_CATEGORIES,
  INDIAN_SONG_LANGUAGES,
  filterIndianSongs,
  formatSongDuration,
  formatSongLabel,
  type IndianSongCategory,
  type IndianSongLanguage,
  type VibeSong,
} from '../lib/music';
import { registerChildBackHandler } from '../lib/backNavigation';
import { apiFetch, uploadFilesToCloud } from '../utils/api';
import { vibeSongPlayer } from '../utils/audioPlayer';
import { AudioFxTabs } from './AudioFxTabs';

export interface SelectedSongValue {
  songTitle: string;
  songArtist: string;
  songUrl: string;
}

interface LiveTrackItem {
  id: string;
  title: string;
  artist: string;
  movieOrAlbum: string;
  genre: string;
  durationSec: number;
  previewUrl: string;
  artworkUrl: string;
  year: number;
  source: 'live-in';
}

interface SongPickerProps {
  value: SelectedSongValue;
  onChange: (next: SelectedSongValue) => void;
  onNotify?: (msg: string) => void;
  compact?: boolean;
  contextLabel?: 'Story' | 'Reel' | 'Post';
}

export function SongPicker({
  value,
  onChange,
  onNotify,
  compact = false,
  contextLabel,
}: SongPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState<IndianSongCategory>('All');
  const [language, setLanguage] = useState<IndianSongLanguage>('All');
  const [customTitle, setCustomTitle] = useState(value.songTitle || '');
  const [customArtist, setCustomArtist] = useState(value.songArtist || '');
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [liveResults, setLiveResults] = useState<LiveTrackItem[]>([]);
  const [searchingLive, setSearchingLive] = useState(false);
  const [liveAvailable, setLiveAvailable] = useState(true);
  const [showCustomEntry, setShowCustomEntry] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [brokenArtIds, setBrokenArtIds] = useState<Record<string, boolean>>({});
  const [playingKey, setPlayingKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [studioTab, setStudioTab] = useState<'music' | 'dialogues' | 'sfx'>('music');
  const latestSelectionRef = useRef<string>('');

  useEffect(() => {
    return vibeSongPlayer.subscribe(setPlayingKey);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setVisibleLimit(60);
  }, [open, debouncedQuery, category, language]);

  useEffect(() => {
    if (!open) return;
    return registerChildBackHandler(() => {
      setOpen(false);
      return true;
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Live Indian song search when dialog is open and user searches OR switches language/category
  useEffect(() => {
    if (!open) return;
    const trimmed = debouncedQuery.trim();
    if (!open) {
      return;
    }

    let cancelled = false;
    setSearchingLive(true);
    const delay = trimmed.length > 0 ? 220 : 60;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{
          liveResults: LiveTrackItem[];
          liveAvailable: boolean;
        }>(
          `/api/music/search?q=${encodeURIComponent(trimmed)}&category=${encodeURIComponent(
            category
          )}&language=${encodeURIComponent(language)}&live=1`
        );
        if (cancelled) return;
        setLiveResults(res.liveResults || []);
        setLiveAvailable(res.liveAvailable !== false);
      } catch {
        if (!cancelled) {
          setLiveResults([]);
        }
      } finally {
        if (!cancelled) {
          setSearchingLive(false);
        }
      }
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, debouncedQuery, category, language]);

  const curatedSongs = useMemo(
    () =>
      filterIndianSongs({
        songs: INDIAN_CURATED_SONGS,
        query: debouncedQuery,
        category,
        language,
      }),
    [debouncedQuery, category, language]
  );

  const visibleCuratedSongs = useMemo(
    () => curatedSongs.slice(0, visibleLimit),
    [curatedSongs, visibleLimit]
  );

  // Deduplicate live results against exact curated title matches without allocating a 100k Set
  const dedupedLiveResults = useMemo(() => {
    if (liveResults.length === 0) return [];
    const liveTitles = new Set(liveResults.map((item) => item.title.trim().toLowerCase()));
    const matched = new Set<string>();
    for (let i = 0; i < curatedSongs.length; i += 1) {
      const titleLower = curatedSongs[i].title.trim().toLowerCase();
      if (liveTitles.has(titleLower)) {
        matched.add(titleLower);
        if (matched.size === liveTitles.size) break;
      }
    }
    return liveResults.filter((item) => !matched.has(item.title.trim().toLowerCase()));
  }, [curatedSongs, liveResults]);

  const hasSong = Boolean(value.songTitle.trim());

  async function selectCurated(song: VibeSong) {
    const selectionToken = `curated:${song.id}:${Date.now()}`;
    latestSelectionRef.current = selectionToken;

    const initial: SelectedSongValue = {
      songTitle: song.title,
      songArtist: song.artist,
      songUrl: song.url || `vibetribe-synth:${song.id}`,
    };
    onChange(initial);
    setCustomTitle(song.title);
    setCustomArtist(song.artist);
    setOpen(false);
    vibeSongPlayer.play(`picker-${song.id}`, initial);

    // Upgrade curated Indian track to real 30s studio preview URL seamlessly if available online
    if (!song.url && song.searchQuery) {
      const fallbackQ = song.language !== 'Instrumental' ? `${song.artist} ${song.language}` : undefined;
      const resolved = await vibeSongPlayer.resolvePreviewUrl(song.searchQuery, fallbackQ);
      if (resolved?.previewUrl && latestSelectionRef.current === selectionToken) {
        onChange({
          songTitle: song.title,
          songArtist: song.artist,
          songUrl: resolved.previewUrl,
        });
      }
    }
  }

  function selectLiveTrack(track: LiveTrackItem) {
    const selectionToken = `live:${track.id}:${Date.now()}`;
    latestSelectionRef.current = selectionToken;

    const next: SelectedSongValue = {
      songTitle: track.title.slice(0, 100),
      songArtist: track.artist.slice(0, 80),
      songUrl: track.previewUrl,
    };
    onChange(next);
    setCustomTitle(next.songTitle);
    setCustomArtist(next.songArtist);
    setOpen(false);
    vibeSongPlayer.play(`picker-live-${track.id}`, next);
    onNotify?.(`"${next.songTitle}" added to your ${contextLabel || 'post'}!`);
  }

  async function handleUploadAudio(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(true);
    setUploadError('');
    try {
      const uploaded = await uploadFilesToCloud([file], 'gallery', 'public');
      const item = uploaded.items[0];
      const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const next: SelectedSongValue = {
        songTitle: (customTitle.trim() || baseTitle || 'My Audio Track').slice(0, 100),
        songArtist: customArtist.trim() || 'Uploaded Song',
        songUrl: item.url,
      };
      latestSelectionRef.current = `upload:${item.id}`;
      onChange(next);
      setCustomTitle(next.songTitle);
      setCustomArtist(next.songArtist);
      setOpen(false);
      vibeSongPlayer.play('picker-uploaded', next);
      onNotify?.(`Song "${next.songTitle}" added from device!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to upload audio file';
      setUploadError(msg);
      onNotify?.(msg);
    } finally {
      setUploadingAudio(false);
      e.target.value = '';
    }
  }

  async function applyCustomTitle() {
    const cleanTitle = customTitle.trim();
    if (!cleanTitle) return;
    const cleanArtist = customArtist.trim().slice(0, 80) || 'Original Audio';
    const token = `custom:${Date.now()}`;
    latestSelectionRef.current = token;
    const initial: SelectedSongValue = {
      songTitle: cleanTitle.slice(0, 100),
      songArtist: cleanArtist,
      songUrl: value.songUrl || `vibetribe-synth:${INDIAN_CURATED_SONGS[0].id}`,
    };
    onChange(initial);
    setOpen(false);
    vibeSongPlayer.play('picker-custom', initial);
    onNotify?.(`"${initial.songTitle}" added to your ${contextLabel || 'post'}!`);

    const query = cleanArtist === 'Original Audio' ? cleanTitle : `${cleanTitle} ${cleanArtist}`;
    const resolved = await vibeSongPlayer.resolvePreviewUrl(query, cleanTitle);
    if (resolved?.previewUrl && latestSelectionRef.current === token) {
      onChange({
        songTitle: initial.songTitle,
        songArtist: initial.songArtist,
        songUrl: resolved.previewUrl,
      });
    }
  }

  function resetFilters() {
    setQuery('');
    setDebouncedQuery('');
    setCategory('All');
    setLanguage('All');
  }

  function clearSong() {
    latestSelectionRef.current = '';
    vibeSongPlayer.stop();
    onChange({ songTitle: '', songArtist: '', songUrl: '' });
    setCustomTitle('');
    setCustomArtist('');
    setUploadError('');
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="india-music-picker-trigger"
          onClick={() => setOpen(true)}
          className={`${compact ? 'min-h-[40px] px-3' : 'min-h-[44px] px-3.5'} rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors ${
            hasSong
              ? 'bg-pink-500/15 border-pink-400/45 text-pink-100 hover:bg-pink-500/25'
              : 'bg-white/5 border-white/15 text-slate-100 hover:bg-white/10'
          }`}
        >
          <Music2 className="w-4 h-4 text-pink-300 shrink-0" />
          <span className="max-w-[210px] truncate whitespace-nowrap">
            {hasSong
              ? formatSongLabel(value.songTitle, value.songArtist)
              : 'Add Song · 1 Lakh+ Hits'}
          </span>
        </button>

        {hasSong && (
          <>
            <button
              type="button"
              onClick={() => vibeSongPlayer.toggle('picker-active', value)}
              aria-label={playingKey === 'picker-active' ? 'Stop song preview' : 'Play song preview'}
              className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap"
            >
              {playingKey === 'picker-active' ? (
                <>
                  <Square className="w-3.5 h-3.5 text-pink-300" /> Stop
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-violet-300" /> Play
                </>
              )}
            </button>
            <button
              type="button"
              onClick={clearSong}
              aria-label="Remove selected song"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="India Music Pack"
          data-testid="india-music-studio-dialog"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="w-full sm:max-w-2xl h-[90dvh] sm:h-auto sm:max-h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-[#0F0C1F] border-t sm:border border-white/15 text-white flex flex-col overflow-hidden shadow-2xl">
            {/* Mobile Drag Handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1 rounded-full bg-white/25" />
            </div>

            {/* Header */}
            <div className="px-4 sm:px-6 pt-3 pb-3 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2 truncate">
                  <Disc3 className="w-5 h-5 text-pink-400 shrink-0" />
                  <span>Audio Studio · Songs, Dialogues &amp; SFX</span>
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-400 truncate mt-0.5">
                  1,00,000+ India + Global Songs · Viral Dialogues · 28 Sound Effects
                  {contextLabel ? ` · For ${contextLabel}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close India Music Pack"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 3-Tab Audio Studio Switcher */}
            <div className="grid grid-cols-3 border-b border-white/10 bg-[#0C091A] shrink-0">
              {([
                { id: 'music', label: '🎵 Songs' },
                { id: 'dialogues', label: '🎬 Dialogues' },
                { id: 'sfx', label: '🔊 Sound Effects' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`audio-studio-tab-${t.id}`}
                  onClick={() => setStudioTab(t.id)}
                  className={`py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                    studioTab === t.id
                      ? 'border-pink-500 text-white bg-white/5'
                      : 'border-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {studioTab !== 'music' ? (
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3">
                <AudioFxTabs
                  mode={studioTab}
                  selectedUrl={value.songUrl}
                  playingKey={playingKey}
                  onSelect={(next) => {
                    onChange(next);
                    setOpen(false);
                    onNotify?.(`Attached ${next.songTitle}`);
                  }}
                />
              </div>
            ) : (
            <>
            {/* Search & Filters */}
            <div className="px-4 sm:px-6 pt-3 pb-2.5 space-y-2.5 border-b border-white/10 bg-[#131028]/70 shrink-0">
              {/* Live Search Input */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="india-music-search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Indian song, singer, movie (Arijit, Stree 2...)"
                  aria-label="Search Indian songs"
                  className="w-full h-11 pl-10 pr-9 rounded-xl bg-[#0B0918] border border-white/15 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-pink-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear song search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Quick Artist / Movie / Global Instagram Search Buttons */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {ALL_INSTAGRAM_QUICK_SEARCHES.map((term) => {
                  const active = query.trim().toLowerCase() === term.toLowerCase();
                  return (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setQuery(active ? '' : term)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors border ${
                        active
                          ? 'bg-pink-500/20 border-pink-400 text-pink-100'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {term}
                    </button>
                  );
                })}
              </div>

              {/* Category Tabs */}
              <div
                role="tablist"
                aria-label="Indian song categories"
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
              >
                {INDIAN_SONG_CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setCategory(cat.id)}
                      className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white shadow-sm'
                          : 'bg-[#0B0918] border border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {/* Regional Language Filters */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <Globe2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-0.5" />
                {INDIAN_SONG_LANGUAGES.map((lang) => {
                  const active = language === lang;
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setLanguage(lang)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-white text-[#0B0918] font-semibold'
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {lang === 'All' ? 'All Languages' : lang}
                    </button>
                  );
                })}
              </div>
              {/* Active Selected Song Bar inside Modal */}
              {hasSong && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-pink-500/15 border border-pink-400/35 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Music2 className="w-3.5 h-3.5 text-pink-300 shrink-0" />
                    <span className="truncate font-medium text-pink-100">
                      {formatSongLabel(value.songTitle, value.songArtist)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => vibeSongPlayer.toggle('picker-modal-active', value)}
                      aria-label={playingKey === 'picker-modal-active' ? 'Stop active song' : 'Play active song'}
                      className="h-7 px-2.5 rounded-lg bg-white/15 hover:bg-white/20 text-[11px] font-semibold text-white flex items-center gap-1"
                    >
                      {playingKey === 'picker-modal-active' ? (
                        <>
                          <Square className="w-3 h-3 text-pink-300" /> Stop
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 text-violet-200" /> Play
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={clearSong}
                      aria-label="Clear active song"
                      className="h-7 px-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-[11px] font-semibold text-rose-200"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Song List Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-4">
              {/* Live Search Results Section (India + Global trending & search) */}
              {(dedupedLiveResults.length > 0 || searchingLive || query.trim().length > 0 || language !== 'All' || category !== 'All') && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold text-pink-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-pink-400" />
                      {query.trim()
                        ? `Live India & Global Results`
                        : language !== 'All'
                          ? `Live ${language} Song Results`
                          : 'Trending Global & India Hits'}
                    </span>
                    {searchingLive && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-violet-300">
                        <Loader2 className="w-3 h-3 animate-spin" /> Loading {language !== 'All' ? language : ''} hits...
                      </span>
                    )}
                  </div>

                  {!searchingLive && dedupedLiveResults.length === 0 && curatedSongs.length === 0 && (
                    <div className="rounded-2xl bg-[#16122D] border border-white/10 p-4 text-center space-y-1">
                      <p className="text-xs font-medium text-slate-200">
                        {liveAvailable
                          ? `No matching songs found${query.trim() ? ` for "${query.trim()}"` : ''}.`
                          : 'Showing built-in offline India catalog.'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Try another title/artist, or upload any MP3/M4A directly from your phone below.
                      </p>
                    </div>
                  )}

                  {dedupedLiveResults.length > 0 && (
                    <div className="divide-y divide-white/10 rounded-2xl bg-[#15112B] border border-white/10 overflow-hidden">
                      {dedupedLiveResults.map((track) => {
                        const selected =
                          value.songTitle === track.title && value.songArtist === track.artist;
                        const playKey = `picker-live-${track.id}`;
                        const isPlaying = playingKey === playKey;
                        const showArt = Boolean(track.artworkUrl && !brokenArtIds[track.id]);
                        return (
                          <div
                            key={track.id}
                            data-testid="india-song-row"
                            className={`px-3 py-2.5 flex items-center gap-3 transition-colors ${
                              selected ? 'bg-violet-500/20' : 'hover:bg-white/5'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                vibeSongPlayer.toggle(playKey, {
                                  songTitle: track.title,
                                  songArtist: track.artist,
                                  songUrl: track.previewUrl,
                                })
                              }
                              aria-label={isPlaying ? `Stop ${track.title}` : `Preview ${track.title}`}
                              className="relative w-11 h-11 rounded-xl overflow-hidden bg-gradient-to-br from-violet-600 to-pink-500 flex items-center justify-center shrink-0"
                            >
                              {showArt && (
                                <img
                                  src={track.artworkUrl}
                                  alt={track.title}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setBrokenArtIds((prev) => ({ ...prev, [track.id]: true }))
                                  }
                                  className="absolute inset-0 w-full h-full object-cover"
                                />
                              )}
                              <span className="relative z-10 w-7 h-7 rounded-full bg-black/55 backdrop-blur-sm text-white flex items-center justify-center">
                                {isPlaying ? (
                                  <Square className="w-3.5 h-3.5 text-pink-300" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 ml-0.5" />
                                )}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => selectLiveTrack(track)}
                              className="flex-1 text-left min-w-0"
                            >
                              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                                {track.title}
                              </p>
                              <p className="text-[11px] text-slate-400 truncate tabular-nums">
                                {track.artist} · {track.movieOrAlbum} · {formatSongDuration(track.durationSec)}
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => selectLiveTrack(track)}
                              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold shrink-0 flex items-center gap-1 whitespace-nowrap ${
                                selected
                                  ? 'bg-pink-500 text-white'
                                  : 'bg-white/10 hover:bg-violet-500 text-white'
                              }`}
                            >
                              {selected && <Check className="w-3.5 h-3.5" />}
                              {selected ? 'Added' : 'Use'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Curated India Pack Section */}
              <section className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-semibold text-slate-200">
                    {language !== 'All'
                      ? `${language} Library`
                      : category === 'All'
                        ? 'All-India Music Library'
                        : `${category} Hits`}
                  </span>
                  <span
                    data-testid="india-music-count"
                    className="tabular-nums text-[11px]"
                  >
                    {curatedSongs.length.toLocaleString()} {curatedSongs.length === 1 ? 'song' : 'songs'}
                  </span>
                </div>

                {curatedSongs.length === 0 ? (
                  <div className="rounded-2xl bg-[#16122D] border border-white/10 p-4 text-center space-y-2.5">
                    <p className="text-xs text-slate-300">
                      No curated tracks match this filter. Reset category/language or search above to fetch live songs.
                    </p>
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="min-h-[34px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
                    >
                      Reset Filters
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-white/10 rounded-2xl bg-[#15112B] border border-white/10 overflow-hidden">
                      {visibleCuratedSongs.map((song) => {
                        const selected =
                          value.songTitle === song.title &&
                          (!value.songArtist || value.songArtist === song.artist);
                        const playKey = `picker-${song.id}`;
                        const isPlaying = playingKey === playKey;
                        return (
                          <div
                            key={song.id}
                            data-testid="india-song-row"
                            className={`px-3 py-2.5 flex items-center gap-3 transition-colors ${
                              selected ? 'bg-violet-500/20' : 'hover:bg-white/5'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                vibeSongPlayer.toggle(playKey, {
                                  songTitle: song.title,
                                  songArtist: song.artist,
                                  songUrl: song.url || `vibetribe-synth:${song.id}`,
                                })
                              }
                              aria-label={isPlaying ? `Stop ${song.title}` : `Preview ${song.title}`}
                              style={{
                                backgroundImage: `linear-gradient(135deg, ${song.moodGradient[0]}, ${song.moodGradient[1]})`,
                              }}
                              className="w-11 h-11 rounded-xl text-white flex items-center justify-center shrink-0 shadow-sm relative overflow-hidden"
                            >
                              <span className="w-7 h-7 rounded-full bg-black/45 backdrop-blur-xs flex items-center justify-center">
                                {isPlaying ? (
                                  <Square className="w-3.5 h-3.5 text-pink-200" />
                                ) : (
                                  <Play className="w-3.5 h-3.5 ml-0.5" />
                                )}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void selectCurated(song)}
                              className="flex-1 text-left min-w-0"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs sm:text-sm font-semibold text-white truncate">
                                  {song.title}
                                </span>
                                {(song.isLatest || song.isTrending) && (
                                  <span className="text-[10px] font-semibold text-pink-300 shrink-0">
                                    · {song.isLatest ? 'Latest' : 'Trending'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-400 truncate tabular-nums mt-0.5">
                                {song.artist} · {song.movieOrAlbum} · {song.language} ·{' '}
                                {formatSongDuration(song.durationSec)}
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => void selectCurated(song)}
                              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold shrink-0 flex items-center gap-1 whitespace-nowrap ${
                                selected
                                  ? 'bg-pink-500 text-white'
                                  : 'bg-white/10 hover:bg-violet-500 text-white'
                              }`}
                            >
                              {selected && <Check className="w-3.5 h-3.5" />}
                              {selected ? 'Added' : 'Use'}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {curatedSongs.length > visibleLimit && (
                      <button
                        type="button"
                        onClick={() => setVisibleLimit((prev) => prev + 80)}
                        className="w-full min-h-[42px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 transition-colors"
                      >
                        Show More Songs ({(curatedSongs.length - visibleLimit).toLocaleString()} more)
                      </button>
                    )}
                  </>
                )}
              </section>
            </div>

            {/* Bottom Action Bar: Device Audio Upload + Optional Custom Track */}
            <div className="px-4 sm:px-6 py-3 border-t border-white/10 bg-[#131028] space-y-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <label className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6]/25 to-[#EC4899]/25 border border-violet-400/40 hover:border-pink-400 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap">
                  <Upload className="w-4 h-4 text-pink-300 shrink-0" />
                  <span className="truncate">
                    {uploadingAudio
                      ? 'Uploading audio...'
                      : 'Upload MP3 / Audio'}
                  </span>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg"
                    onChange={handleUploadAudio}
                    disabled={uploadingAudio}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowCustomEntry((v) => !v)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
                >
                  {showCustomEntry ? 'Hide Custom' : 'Custom Song'}
                </button>
              </div>

              {uploadError && (
                <p className="text-[11px] text-rose-300 bg-rose-500/15 border border-rose-400/30 rounded-lg px-2.5 py-1.5">
                  {uploadError}
                </p>
              )}

              {showCustomEntry && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void applyCustomTitle();
                      }
                    }}
                    placeholder="Type custom song title..."
                    aria-label="Custom song title"
                    className="sm:col-span-5 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/15 text-xs text-white placeholder:text-slate-500"
                  />
                  <input
                    type="text"
                    value={customArtist}
                    onChange={(e) => setCustomArtist(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void applyCustomTitle();
                      }
                    }}
                    placeholder="Singer / artist (optional)"
                    aria-label="Custom song artist"
                    className="sm:col-span-4 h-10 px-3 rounded-xl bg-[#0B0918] border border-white/15 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => void applyCustomTitle()}
                    disabled={!customTitle.trim()}
                    className="sm:col-span-3 h-10 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Set Song
                  </button>
                </div>
              )}
            </div>
            </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
