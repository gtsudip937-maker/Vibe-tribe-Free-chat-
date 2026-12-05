export interface VibeSong {
  id: string;
  title: string;
  artist: string;
  genre: string;
  durationSec: number;
  bpm: number;
  notesHz: number[];
  url?: string;
  isCustom?: boolean;
}

export const CURATED_SONGS: VibeSong[] = [
  {
    id: 'song_midnight_lofi',
    title: 'Midnight Monsoon Lo-Fi',
    artist: 'VIBE Studio',
    genre: 'Lo-Fi Chill',
    durationSec: 28,
    bpm: 84,
    notesHz: [261.63, 329.63, 392.0, 493.88],
  },
  {
    id: 'song_golden_hour',
    title: 'Golden Hour Dreams',
    artist: 'Sudip Beats',
    genre: 'Warm Acoustic',
    durationSec: 30,
    bpm: 96,
    notesHz: [293.66, 369.99, 440.0, 554.37],
  },
  {
    id: 'song_neon_pulse',
    title: 'Neon City Drive',
    artist: 'Tribe Synth',
    genre: 'Synthwave',
    durationSec: 25,
    bpm: 118,
    notesHz: [220.0, 261.63, 329.63, 440.0],
  },
  {
    id: 'song_chai_rain',
    title: 'Kolkata Rain & Chai',
    artist: 'Ananya Strings',
    genre: 'Indie Acoustic',
    durationSec: 30,
    bpm: 88,
    notesHz: [246.94, 311.13, 369.99, 493.88],
  },
  {
    id: 'song_rooftop_party',
    title: 'Rooftop Afterparty',
    artist: 'Kabir Mix',
    genre: 'Upbeat Pop',
    durationSec: 24,
    bpm: 124,
    notesHz: [329.63, 415.3, 493.88, 659.25],
  },
  {
    id: 'song_velvet_night',
    title: 'Velvet Sky Slowed',
    artist: 'Aarav Tape',
    genre: 'Ambient Soul',
    durationSec: 32,
    bpm: 76,
    notesHz: [196.0, 246.94, 293.66, 392.0],
  },
];

export function findSongByMeta(title?: string, artist?: string): VibeSong | undefined {
  const cleanTitle = (title || '').trim().toLowerCase();
  if (!cleanTitle) return undefined;
  return CURATED_SONGS.find(
    (s) =>
      s.title.toLowerCase() === cleanTitle &&
      (!artist || s.artist.toLowerCase() === artist.trim().toLowerCase())
  );
}

export function formatSongLabel(songTitle?: string, songArtist?: string): string {
  const t = (songTitle || '').trim();
  const a = (songArtist || '').trim();
  if (!t) return '';
  return a ? `${t} · ${a}` : t;
}

export function sanitizeSongMetadata(input: {
  songTitle?: string;
  songArtist?: string;
  songUrl?: string;
}): { songTitle: string; songArtist: string; songUrl: string } {
  const songTitle = (input.songTitle || '').trim().slice(0, 100);
  const songArtist = (input.songArtist || '').trim().slice(0, 80);
  const rawUrl = (input.songUrl || '').trim().slice(0, 500);
  const safeUrl =
    rawUrl.startsWith('/api/media/file/') ||
    rawUrl.startsWith('https://') ||
    rawUrl.startsWith('http://') ||
    rawUrl.startsWith('vibetribe-synth:')
      ? rawUrl
      : '';
  return {
    songTitle,
    songArtist: songTitle ? songArtist || 'Original Audio' : '',
    songUrl: songTitle ? safeUrl : '',
  };
}
