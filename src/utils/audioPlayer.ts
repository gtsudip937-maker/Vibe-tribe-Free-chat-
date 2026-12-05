import { CURATED_SONGS, findSongByMeta } from '../lib/music';

type PlaybackListener = (playingKey: string | null) => void;

class VibeSongPlayer {
  private audioEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private synthTimer: number | null = null;
  private currentKey: string | null = null;
  private listeners = new Set<PlaybackListener>();

  subscribe(fn: PlaybackListener): () => void {
    this.listeners.add(fn);
    fn(this.currentKey);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) {
      fn(this.currentKey);
    }
  }

  getPlayingKey(): string | null {
    return this.currentKey;
  }

  stop() {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
      this.audioEl = null;
    }
    if (this.synthTimer !== null) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    this.currentKey = null;
    this.emit();
  }

  toggle(key: string, opts: { songTitle?: string; songArtist?: string; songUrl?: string }) {
    if (this.currentKey === key) {
      this.stop();
      return;
    }
    this.play(key, opts);
  }

  play(key: string, opts: { songTitle?: string; songArtist?: string; songUrl?: string }) {
    this.stop();
    this.currentKey = key;
    this.emit();

    const url = (opts.songUrl || '').trim();
    if (url && !url.startsWith('vibetribe-synth:')) {
      try {
        const audio = new Audio(url);
        audio.loop = true;
        audio.volume = 0.7;
        this.audioEl = audio;
        audio.onended = () => {
          if (this.currentKey === key) this.stop();
        };
        audio.play().catch(() => {
          // Fallback to gentle synth chord if audio stream blocked/unavailable
          this.startSynthLoop(key, opts);
        });
        return;
      } catch {
        // Fallback below
      }
    }

    this.startSynthLoop(key, opts);
  }

  private startSynthLoop(key: string, opts: { songTitle?: string; songArtist?: string; songUrl?: string }) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
    } catch {
      return;
    }

    const matched =
      findSongByMeta(opts.songTitle, opts.songArtist) ||
      CURATED_SONGS.find((s) => opts.songUrl === `vibetribe-synth:${s.id}`) ||
      CURATED_SONGS[0];

    let step = 0;
    const playStep = () => {
      if (this.currentKey !== key || !this.audioCtx) return;
      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const freq = matched.notesHz[step % matched.notesHz.length];
      step += 1;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.55);
    };

    playStep();
    const intervalMs = Math.max(280, Math.round((60 / matched.bpm) * 1000));
    this.synthTimer = window.setInterval(playStep, intervalMs);
  }
}

export const vibeSongPlayer = new VibeSongPlayer();
