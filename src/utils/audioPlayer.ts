import { INDIAN_CURATED_SONGS, findSongByMeta } from '../lib/music';
import { REEL_DIALOGUES, triggerWebAudioSfx } from '../lib/audioFxLibrary';

type PlaybackListener = (playingKey: string | null) => void;

interface PreviewCacheEntry {
  previewUrl: string;
  artworkUrl: string;
}

// Tiny silent WAV data URI used to synchronously unlock an HTMLAudioElement during the user tap gesture
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

class VibeSongPlayer {
  private audioEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private synthTimer: number | null = null;
  private currentKey: string | null = null;
  private playbackSessionId = 0;
  private previewCache = new Map<string, PreviewCacheEntry | null>();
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

  private unlockAudioContextSync() {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      // Play a silent 1-sample buffer synchronously inside the click gesture
      const buffer = this.audioCtx.createBuffer(1, 1, 22050);
      const source = this.audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.audioCtx.destination);
      source.start(0);
    } catch {
      // Ignore WebAudio unlock errors
    }
  }

  stop() {
    this.playbackSessionId += 1;
    if (this.audioEl) {
      this.audioEl.onerror = null;
      this.audioEl.onended = null;
      this.audioEl.pause();
      try {
        this.audioEl.currentTime = 0;
      } catch {
        // Ignore seek reset errors when no media loaded
      }
      this.audioEl.removeAttribute('src');
    }
    if (this.synthTimer !== null) {
      window.clearInterval(this.synthTimer);
      window.clearTimeout(this.synthTimer);
      this.synthTimer = null;
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore speech cancel errors
    }
    this.currentKey = null;
    this.emit();
  }

  toggle(key: string, opts: { songTitle?: string; songArtist?: string; songUrl?: string }) {
    if (this.currentKey === key) {
      this.stop();
      return;
    }
    void this.play(key, opts);
  }

  async resolvePreviewUrl(query: string, fallbackQuery?: string): Promise<PreviewCacheEntry | null> {
    const cleanQ = query.trim();
    const cleanFallback = (fallbackQuery || '').trim();
    if (!cleanQ && !cleanFallback) return null;
    const cacheKey = `${cleanQ.toLowerCase()}||${cleanFallback.toLowerCase()}`;
    if (this.previewCache.has(cacheKey)) {
      return this.previewCache.get(cacheKey) ?? null;
    }

    try {
      const params = new URLSearchParams();
      if (cleanQ) params.set('q', cleanQ);
      if (cleanFallback && cleanFallback.toLowerCase() !== cleanQ.toLowerCase()) {
        params.set('fallback', cleanFallback);
      }
      const res = await fetch(`/api/music/preview?${params.toString()}`, {
        method: 'GET',
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        this.previewCache.set(cacheKey, null);
        return null;
      }
      const data = (await res.json()) as {
        found?: boolean;
        previewUrl?: string;
        artworkUrl?: string;
      };
      if (data.found && data.previewUrl) {
        const entry: PreviewCacheEntry = {
          previewUrl: data.previewUrl,
          artworkUrl: data.artworkUrl || '',
        };
        this.previewCache.set(cacheKey, entry);
        return entry;
      }
      this.previewCache.set(cacheKey, null);
      return null;
    } catch {
      return null;
    }
  }

  async play(key: string, opts: { songTitle?: string; songArtist?: string; songUrl?: string }) {
    this.stop();
    const sessionId = this.playbackSessionId;
    this.currentKey = key;
    this.emit();

    // Synchronously unlock both Web Audio and reusable HTMLAudioElement inside the user gesture
    this.unlockAudioContextSync();
    if (!this.audioEl) {
      this.audioEl = new Audio();
    }
    const audio = this.audioEl;
    audio.onerror = null;
    audio.onended = null;

    let url = (opts.songUrl || '').trim();

    // Instant zero-latency synthesized Sound Effects playback
    if (url.startsWith('vibetribe-sfx:')) {
      const sfxId = url.slice('vibetribe-sfx:'.length);
      try {
        if (this.audioCtx) {
          const durMs = triggerWebAudioSfx(this.audioCtx, sfxId);
          this.synthTimer = window.setTimeout(() => {
            if (this.playbackSessionId === sessionId) {
              this.currentKey = null;
              this.emit();
            }
          }, durMs);
        } else {
          this.currentKey = null;
          this.emit();
        }
      } catch {
        this.currentKey = null;
        this.emit();
      }
      return;
    }

    // Dramatic spoken Reels Dialogue playback (Web Speech API + cinematic intro SFX)
    if (url.startsWith('vibetribe-dialogue:')) {
      const dlgId = url.slice('vibetribe-dialogue:'.length);
      const item = REEL_DIALOGUES.find((d) => d.id === dlgId);
      if (!item) {
        this.currentKey = null;
        this.emit();
        return;
      }
      try {
        if (this.audioCtx) {
          triggerWebAudioSfx(this.audioCtx, item.bgmSfx || 'cinematic_hit');
        }
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          const utter = new SpeechSynthesisUtterance(item.speakText || item.line);
          const targetLang = item.language === 'Hindi' ? 'hi-IN' : 'en-US';
          utter.lang = targetLang;
          utter.rate = item.voiceRate ?? 0.88;
          utter.pitch = item.voicePitch ?? 0.86;
          utter.volume = 1.0;

          const voices = window.speechSynthesis.getVoices?.() || [];
          const preferredVoice =
            item.language === 'Hindi'
              ? voices.find((v) => /hi[-_]?IN/i.test(v.lang) && /male|madhur|rishi|hemant|prabhat|google हिन्दी/i.test(v.name)) ||
                voices.find((v) => /hi[-_]?IN/i.test(v.lang))
              : voices.find((v) => /en[-_]?IN/i.test(v.lang));
          if (preferredVoice) {
            utter.voice = preferredVoice;
          }

          utter.onend = () => {
            if (this.playbackSessionId === sessionId) {
              this.currentKey = null;
              this.emit();
            }
          };
          utter.onerror = () => {
            if (this.playbackSessionId === sessionId) {
              this.currentKey = null;
              this.emit();
            }
          };
          // Give the dramatic bass/thunder hit a short lead before speaking
          const leadDelayMs = item.bgmSfx ? 280 : 0;
          if (leadDelayMs > 0) {
            this.synthTimer = window.setTimeout(() => {
              if (this.playbackSessionId === sessionId) {
                window.speechSynthesis.speak(utter);
              }
            }, leadDelayMs);
          } else {
            window.speechSynthesis.speak(utter);
          }
        } else {
          this.synthTimer = globalThis.setTimeout(() => {
            if (this.playbackSessionId === sessionId) {
              this.currentKey = null;
              this.emit();
            }
          }, 2200) as unknown as number;
        }
      } catch {
        this.currentKey = null;
        this.emit();
      }
      return;
    }

    const matched =
      (url.startsWith('vibetribe-synth:')
        ? INDIAN_CURATED_SONGS.find((s) => `vibetribe-synth:${s.id}` === url)
        : undefined) || findSongByMeta(opts.songTitle, opts.songArtist);

    // If URL is not ready yet (curated synth ID or custom title), prime the HTMLAudioElement with a silent frame
    // during the user gesture so browser autoplay stays unlocked after the async preview fetch!
    if (!url || url.startsWith('vibetribe-synth:')) {
      try {
        audio.loop = false;
        audio.volume = 0.01;
        audio.src = SILENT_WAV_DATA_URI;
        await audio.play().catch(() => {});
        audio.pause();
      } catch {
        // Ignore silent prime failure
      }

      if (this.playbackSessionId !== sessionId || this.currentKey !== key) {
        return;
      }

      const query =
        matched?.searchQuery ||
        (opts.songTitle && matched?.language !== 'Instrumental'
          ? `${opts.songTitle} ${opts.songArtist || ''}`.trim()
          : '');
      const fallbackQuery =
        matched && matched.language !== 'Instrumental'
          ? `${matched.artist} ${matched.language}`
          : opts.songArtist && opts.songArtist !== 'Original Audio'
            ? opts.songArtist
            : opts.songTitle || '';

      if (query) {
        const resolved = await this.resolvePreviewUrl(query, fallbackQuery);
        if (this.playbackSessionId !== sessionId || this.currentKey !== key) {
          return;
        }
        if (resolved?.previewUrl) {
          url = resolved.previewUrl;
        }
      }
    }

    if (this.playbackSessionId !== sessionId || this.currentKey !== key) {
      return;
    }

    if (url && !url.startsWith('vibetribe-synth:')) {
      try {
        audio.pause();
        audio.loop = true;
        audio.volume = 0.78;
        audio.src = url;
        let fallbackTriggered = false;
        const triggerFallback = () => {
          if (fallbackTriggered) return;
          fallbackTriggered = true;
          if (this.playbackSessionId === sessionId && this.currentKey === key) {
            this.startSynthLoop(key, sessionId, opts, matched);
          }
        };
        audio.onerror = triggerFallback;
        audio.onended = () => {
          if (this.playbackSessionId === sessionId && this.currentKey === key) {
            this.stop();
          }
        };
        audio.play().catch((err: unknown) => {
          if (this.playbackSessionId !== sessionId || this.currentKey !== key) {
            return;
          }
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          triggerFallback();
        });
        return;
      } catch {
        // Fall through to multi-voice synth
      }
    }

    this.startSynthLoop(key, sessionId, opts, matched);
  }

  private startSynthLoop(
    key: string,
    sessionId: number,
    opts: { songTitle?: string; songArtist?: string; songUrl?: string },
    preMatched?: (typeof INDIAN_CURATED_SONGS)[number]
  ) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
    } catch {
      return;
    }

    const matched =
      preMatched ||
      findSongByMeta(opts.songTitle, opts.songArtist) ||
      INDIAN_CURATED_SONGS.find((s) => opts.songUrl === `vibetribe-synth:${s.id}`) ||
      INDIAN_CURATED_SONGS[0];

    let step = 0;
    const playStep = () => {
      if (this.playbackSessionId !== sessionId || this.currentKey !== key || !this.audioCtx) return;
      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const notes = matched.notesHz;
      const freq = notes[step % notes.length];
      const bassFreq = notes[0] / 2;
      const isDownbeat = step % 4 === 0;
      step += 1;

      // Lead plucked synth / sitar-like shimmer
      const leadOsc = ctx.createOscillator();
      const leadGain = ctx.createGain();
      leadOsc.type = 'triangle';
      leadOsc.frequency.setValueAtTime(freq, now);
      leadGain.gain.setValueAtTime(0.001, now);
      leadGain.gain.exponentialRampToValueAtTime(0.075, now + 0.03);
      leadGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      leadOsc.connect(leadGain);
      leadGain.connect(ctx.destination);
      leadOsc.start(now);
      leadOsc.stop(now + 0.48);

      // Warm harmonic bass / tabla pulse on downbeats
      if (isDownbeat || step % 2 === 0) {
        const bassOsc = ctx.createOscillator();
        const bassGain = ctx.createGain();
        bassOsc.type = 'sine';
        bassOsc.frequency.setValueAtTime(isDownbeat ? bassFreq : bassFreq * 1.5, now);
        bassGain.gain.setValueAtTime(0.001, now);
        bassGain.gain.exponentialRampToValueAtTime(isDownbeat ? 0.07 : 0.04, now + 0.025);
        bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        bassOsc.connect(bassGain);
        bassGain.connect(ctx.destination);
        bassOsc.start(now);
        bassOsc.stop(now + 0.3);
      }
    };

    playStep();
    const intervalMs = Math.max(240, Math.round((60 / matched.bpm) * 500));
    this.synthTimer = window.setInterval(playStep, intervalMs);
  }
}

export const vibeSongPlayer = new VibeSongPlayer();
