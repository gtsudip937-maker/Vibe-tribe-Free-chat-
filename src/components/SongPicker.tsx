import { useEffect, useState } from 'react';
import { Music2, Play, Square, Upload, X, Search, Check } from 'lucide-react';
import { CURATED_SONGS, formatSongLabel, type VibeSong } from '../lib/music';
import { uploadFilesToCloud } from '../utils/api';
import { vibeSongPlayer } from '../utils/audioPlayer';

export interface SelectedSongValue {
  songTitle: string;
  songArtist: string;
  songUrl: string;
}

interface SongPickerProps {
  value: SelectedSongValue;
  onChange: (next: SelectedSongValue) => void;
  onNotify?: (msg: string) => void;
  compact?: boolean;
}

export function SongPicker({ value, onChange, onNotify, compact = false }: SongPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [customTitle, setCustomTitle] = useState(value.songTitle || '');
  const [customArtist, setCustomArtist] = useState(value.songArtist || '');
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [playingKey, setPlayingKey] = useState<string | null>(vibeSongPlayer.getPlayingKey());

  useEffect(() => {
    return vibeSongPlayer.subscribe(setPlayingKey);
  }, []);

  const hasSong = Boolean(value.songTitle.trim());
  const filteredSongs = CURATED_SONGS.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.title.toLowerCase().includes(q) ||
      s.artist.toLowerCase().includes(q) ||
      s.genre.toLowerCase().includes(q)
    );
  });

  function selectCurated(song: VibeSong) {
    const next: SelectedSongValue = {
      songTitle: song.title,
      songArtist: song.artist,
      songUrl: `vibetribe-synth:${song.id}`,
    };
    onChange(next);
    setCustomTitle(song.title);
    setCustomArtist(song.artist);
    setOpen(false);
    vibeSongPlayer.play(`picker-${song.id}`, next);
  }

  async function handleUploadAudio(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(true);
    try {
      const uploaded = await uploadFilesToCloud([file], 'gallery', 'public');
      const item = uploaded.items[0];
      const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const next: SelectedSongValue = {
        songTitle: (customTitle.trim() || baseTitle || 'My Audio Track').slice(0, 100),
        songArtist: customArtist.trim() || 'Uploaded Song',
        songUrl: item.url,
      };
      onChange(next);
      setCustomTitle(next.songTitle);
      setCustomArtist(next.songArtist);
      setOpen(false);
      vibeSongPlayer.play('picker-uploaded', next);
      onNotify?.(`Song "${next.songTitle}" added from device!`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Unable to upload audio file');
    } finally {
      setUploadingAudio(false);
      e.target.value = '';
    }
  }

  function applyCustomTitle() {
    const cleanTitle = customTitle.trim();
    if (!cleanTitle) return;
    onChange({
      songTitle: cleanTitle.slice(0, 100),
      songArtist: customArtist.trim().slice(0, 80) || 'Custom Sound',
      songUrl: value.songUrl || `vibetribe-synth:${CURATED_SONGS[0].id}`,
    });
    setOpen(false);
  }

  function clearSong() {
    vibeSongPlayer.stop();
    onChange({ songTitle: '', songArtist: '', songUrl: '' });
    setCustomTitle('');
    setCustomArtist('');
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`${compact ? 'min-h-[36px] px-3' : 'min-h-[40px] px-3.5'} rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
            hasSong
              ? 'bg-pink-500/15 border-pink-400/40 text-pink-100 hover:bg-pink-500/25'
              : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
          }`}
        >
          <Music2 className="w-3.5 h-3.5 text-pink-300" />
          <span className="max-w-[200px] truncate">
            {hasSong ? formatSongLabel(value.songTitle, value.songArtist) : 'Add Song / Music'}
          </span>
        </button>

        {hasSong && (
          <>
            <button
              type="button"
              onClick={() => vibeSongPlayer.toggle('picker-active', value)}
              aria-label={playingKey === 'picker-active' ? 'Stop song preview' : 'Play song preview'}
              className="min-h-[36px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-white flex items-center gap-1"
            >
              {playingKey === 'picker-active' ? (
                <>
                  <Square className="w-3 h-3 text-pink-300" /> Stop
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 text-violet-300" /> Play
                </>
              )}
            </button>
            <button
              type="button"
              onClick={clearSong}
              aria-label="Remove selected song"
              className="min-h-[36px] min-w-[36px] rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>

      {open && (
        <div className="rounded-2xl bg-[#0D0A1B] border border-violet-400/30 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Music2 className="w-4 h-4 text-pink-400" />
              Choose Music or Upload Song
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close song picker"
              className="p-1 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Direct Storage Upload for Audio Songs */}
          <label className="w-full min-h-[42px] px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6]/25 to-[#EC4899]/25 border border-violet-400/40 hover:border-pink-400 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer transition-colors">
            <Upload className="w-4 h-4 text-pink-300" />
            <span>
              {uploadingAudio
                ? 'Uploading song from device...'
                : 'Select Song / Audio from Phone Storage (MP3, M4A, WAV)'}
            </span>
            <input
              type="file"
              accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg"
              onChange={handleUploadAudio}
              disabled={uploadingAudio}
              className="sr-only"
            />
          </label>

          {/* Search Curated Tracks */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search trending songs..."
              className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#15112B] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
          </div>

          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {filteredSongs.map((song) => {
              const selected = value.songTitle === song.title;
              const isPlaying = playingKey === `picker-${song.id}`;
              return (
                <div
                  key={song.id}
                  className={`p-2 rounded-xl border flex items-center justify-between gap-2 ${
                    selected
                      ? 'bg-violet-500/20 border-violet-400/50'
                      : 'bg-[#15112B] border-white/5 hover:border-white/15'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      vibeSongPlayer.toggle(`picker-${song.id}`, {
                        songTitle: song.title,
                        songArtist: song.artist,
                        songUrl: `vibetribe-synth:${song.id}`,
                      })
                    }
                    aria-label={isPlaying ? `Stop ${song.title}` : `Preview ${song.title}`}
                    className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
                  >
                    {isPlaying ? <Square className="w-3.5 h-3.5 text-pink-300" /> : <Play className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => selectCurated(song)}
                    className="flex-1 text-left min-w-0"
                  >
                    <p className="text-xs font-semibold text-white truncate">{song.title}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {song.artist} · {song.genre}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectCurated(song)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                      selected
                        ? 'bg-pink-500 text-white'
                        : 'bg-white/10 hover:bg-violet-500 text-white'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" />}
                    {selected ? 'Added' : 'Use'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Custom Song Name Entry */}
          <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Or type custom song title..."
              aria-label="Custom song title"
              className="sm:col-span-5 h-9 px-3 rounded-xl bg-[#15112B] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={customArtist}
              onChange={(e) => setCustomArtist(e.target.value)}
              placeholder="Artist name (optional)"
              aria-label="Custom song artist"
              className="sm:col-span-4 h-9 px-3 rounded-xl bg-[#15112B] border border-white/10 text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={applyCustomTitle}
              disabled={!customTitle.trim()}
              className="sm:col-span-3 h-9 rounded-xl bg-white/10 hover:bg-violet-500/30 text-xs font-semibold text-white disabled:opacity-40"
            >
              Set Song
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
