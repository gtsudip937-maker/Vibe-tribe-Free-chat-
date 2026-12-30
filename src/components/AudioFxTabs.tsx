import { useMemo, useState } from 'react';
import { Check, Play, Search, Square } from 'lucide-react';
import {
  DIALOGUE_CATEGORIES,
  SFX_CATEGORIES,
  filterDialogues,
  filterSoundEffects,
  type DialogueCategory,
  type ReelDialogueItem,
  type ReelSoundEffect,
  type SfxCategory,
} from '../lib/audioFxLibrary';
import { vibeSongPlayer } from '../utils/audioPlayer';
import type { SelectedSongValue } from './SongPicker';

interface AudioFxTabsProps {
  mode: 'dialogues' | 'sfx';
  selectedUrl: string;
  playingKey: string | null;
  onSelect: (next: SelectedSongValue) => void;
}

export function AudioFxTabs({ mode, selectedUrl, playingKey, onSelect }: AudioFxTabsProps) {
  const [search, setSearch] = useState('');
  const [sfxCat, setSfxCat] = useState<SfxCategory>('All');
  const [dlgCat, setDlgCat] = useState<DialogueCategory>('All');

  const sfxItems = useMemo(() => filterSoundEffects(search, sfxCat), [search, sfxCat]);
  const dlgItems = useMemo(() => filterDialogues(search, dlgCat), [search, dlgCat]);

  function handleSelectSfx(item: ReelSoundEffect) {
    const payload: SelectedSongValue = {
      songTitle: `${item.emoji} ${item.title}`,
      songArtist: `SFX · ${item.category}`,
      songUrl: `vibetribe-sfx:${item.id}`,
    };
    vibeSongPlayer.play(`sfx-${item.id}`, payload);
    onSelect(payload);
  }

  function handleSelectDialogue(item: ReelDialogueItem) {
    const payload: SelectedSongValue = {
      songTitle: `${item.emoji} ${item.title}`,
      songArtist: `Dialogue · ${item.category} (${item.language})`,
      songUrl: `vibetribe-dialogue:${item.id}`,
    };
    vibeSongPlayer.play(`dlg-${item.id}`, payload);
    onSelect(payload);
  }

  return (
    <div className="space-y-3" data-testid={`audio-tab-panel-${mode}`}>
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            mode === 'sfx'
              ? 'Search sound effect (Vine Boom, Whoosh, Shutter, Horn...)'
              : 'Search dialogue (Classic, Villain, Jaani, Attitude, Love...)'
          }
          className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#0B0918] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-pink-400"
        />
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {mode === 'sfx'
          ? SFX_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSfxCat(cat)}
                className={`h-7 px-3 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                  sfxCat === cat
                    ? 'bg-pink-500/20 border-pink-400 text-pink-100'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {cat}
              </button>
            ))
          : DIALOGUE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setDlgCat(cat)}
                className={`h-7 px-3 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                  dlgCat === cat
                    ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {cat}
              </button>
            ))}
      </div>

      {mode === 'sfx' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {sfxItems.map((item) => {
            const pKey = `sfx-${item.id}`;
            const isPlaying = playingKey === pKey;
            const isSelected = selectedUrl === `vibetribe-sfx:${item.id}`;
            return (
              <div
                key={item.id}
                className={`p-3 rounded-2xl border flex items-center justify-between gap-2.5 transition-colors ${
                  isSelected
                    ? 'bg-pink-500/15 border-pink-400/50'
                    : 'bg-[#16122D] border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() =>
                      vibeSongPlayer.toggle(pKey, {
                        songTitle: item.title,
                        songArtist: `SFX · ${item.category}`,
                        songUrl: `vibetribe-sfx:${item.id}`,
                      })
                    }
                    aria-label={isPlaying ? `Stop ${item.title}` : `Play ${item.title}`}
                    className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center text-white shadow-md bg-gradient-to-br from-[#8B5CF6] to-[#EC4899]"
                  >
                    {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {item.emoji} {item.title}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">{item.description}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectSfx(item)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                    isSelected
                      ? 'bg-pink-500 text-white'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {isSelected ? <Check className="w-3 h-3" /> : 'Use'}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {dlgItems.map((item) => {
            const pKey = `dlg-${item.id}`;
            const isPlaying = playingKey === pKey;
            const isSelected = selectedUrl === `vibetribe-dialogue:${item.id}`;
            return (
              <div
                key={item.id}
                className={`p-3 rounded-2xl border flex items-start justify-between gap-3 transition-colors ${
                  isSelected
                    ? 'bg-violet-500/20 border-violet-400/50'
                    : 'bg-[#16122D] border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() =>
                      vibeSongPlayer.toggle(pKey, {
                        songTitle: item.title,
                        songArtist: item.styleLabel || `Dialogue · ${item.category}`,
                        songUrl: `vibetribe-dialogue:${item.id}`,
                      })
                    }
                    aria-label={isPlaying ? `Stop ${item.title}` : `Play ${item.title}`}
                    style={{
                      backgroundImage: `linear-gradient(135deg, ${item.moodGradient[0]}, ${item.moodGradient[1]})`,
                    }}
                    className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center text-white shadow-md"
                  >
                    {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {item.emoji} {item.title}{' '}
                      <span className="text-[10px] font-normal text-violet-300">
                        · {item.styleLabel || item.category} · {item.language}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">“{item.line}”</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectDialogue(item)}
                  className={`h-8 px-3 rounded-lg text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                    isSelected
                      ? 'bg-violet-500 text-white'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {isSelected ? <Check className="w-3 h-3" /> : 'Use'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
