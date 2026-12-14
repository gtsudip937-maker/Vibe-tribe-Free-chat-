export type ChatMediaKind = 'image' | 'video' | 'audio' | 'location' | 'file';

const VIDEO_EXT_REGEX = /\.(mp4|webm|mov|m4v|3gp|mkv|avi|flv|wmv|mpeg|mpg|ogv|ts)$/i;
const AUDIO_EXT_REGEX = /\.(mp3|m4a|wav|ogg|aac|flac|opus|weba)$/i;
const IMAGE_EXT_REGEX = /\.(jpg|jpeg|png|webp|gif|bmp|avif|heic|heif|svg)$/i;

export function resolveChatMediaKind(
  mediaType?: string,
  fileName?: string,
  mediaUrl?: string
): ChatMediaKind {
  const cleanType = (mediaType || '').trim().toLowerCase();
  const cleanName = (fileName || '').trim();
  const cleanUrl = (mediaUrl || '').trim();

  if (cleanType === 'location' || cleanUrl.startsWith('geo:')) return 'location';
  if (cleanType === 'audio' || cleanName.toLowerCase().startsWith('voice-note')) return 'audio';
  if (cleanType === 'video') return 'video';
  if (cleanType === 'image') return 'image';

  // Fallback for files uploaded from device Files app where MIME was generic
  if (VIDEO_EXT_REGEX.test(cleanName) || VIDEO_EXT_REGEX.test(cleanUrl)) return 'video';
  if (AUDIO_EXT_REGEX.test(cleanName) || AUDIO_EXT_REGEX.test(cleanUrl)) return 'audio';
  if (IMAGE_EXT_REGEX.test(cleanName) || IMAGE_EXT_REGEX.test(cleanUrl)) return 'image';

  return 'file';
}

export const MIN_LIGHTBOX_ZOOM = 1;
export const MAX_LIGHTBOX_ZOOM = 4;

export function clampLightboxZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_LIGHTBOX_ZOOM;
  const clamped = Math.min(MAX_LIGHTBOX_ZOOM, Math.max(MIN_LIGHTBOX_ZOOM, zoom));
  return Math.round(clamped * 100) / 100;
}

export function stepLightboxZoom(currentZoom: number, delta: number): number {
  return clampLightboxZoom(currentZoom + delta);
}

export function clampLightboxPan(
  pan: { x: number; y: number },
  zoom: number,
  viewport: { width: number; height: number }
): { x: number; y: number } {
  const safeZoom = clampLightboxZoom(zoom);
  if (safeZoom <= 1.01) {
    return { x: 0, y: 0 };
  }
  const maxX = Math.max(0, ((viewport.width || 360) * (safeZoom - 1)) / 2);
  const maxY = Math.max(0, ((viewport.height || 480) * (safeZoom - 1)) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, Number.isFinite(pan.x) ? pan.x : 0)),
    y: Math.min(maxY, Math.max(-maxY, Number.isFinite(pan.y) ? pan.y : 0)),
  };
}

export function formatAudioDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const whole = Math.floor(totalSeconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const DEFAULT_VOICE_WAVEFORM_BARS = 36;

export function normalizeWaveformPeaks(
  rawSamples: readonly number[],
  barCount = DEFAULT_VOICE_WAVEFORM_BARS
): number[] {
  const count = Math.max(8, Math.min(64, Math.floor(barCount)));
  if (!rawSamples || rawSamples.length === 0) {
    return Array.from({ length: count }, (_, idx) => {
      const wave = 0.25 + 0.55 * Math.abs(Math.sin((idx + 1) * 0.65) * Math.cos(idx * 0.31));
      return Number(Math.min(1, Math.max(0.16, wave)).toFixed(2));
    });
  }
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * rawSamples.length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * rawSamples.length) / count));
    let peak = 0;
    for (let j = start; j < end && j < rawSamples.length; j++) {
      const val = Number(rawSamples[j]);
      if (Number.isFinite(val)) {
        peak = Math.max(peak, Math.min(1, Math.max(0, val)));
      }
    }
    out.push(Number(Math.min(1, Math.max(0.14, peak)).toFixed(2)));
  }
  return out;
}

export function pushLiveWaveformSample(
  currentBars: readonly number[],
  amplitude01: number,
  maxBars = DEFAULT_VOICE_WAVEFORM_BARS
): number[] {
  const clamped = Number(
    Math.min(1, Math.max(0.14, Number.isFinite(amplitude01) ? amplitude01 : 0.14)).toFixed(2)
  );
  const next = [...currentBars, clamped];
  return next.length > maxBars ? next.slice(next.length - maxBars) : next;
}

export function cycleVoicePlaybackRate(current: 1 | 1.5 | 2): 1 | 1.5 | 2 {
  if (current === 1) return 1.5;
  if (current === 1.5) return 2;
  return 1;
}

export function computeSeekTimeFromRatio(ratio01: number, durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio01) ? ratio01 : 0));
  return Math.round(clamped * durationSec * 100) / 100;
}

export function encodeVoiceNoteText(params: {
  peaks: readonly number[];
  transcript?: string;
}): string {
  const cleanPeaks = normalizeWaveformPeaks(params.peaks, DEFAULT_VOICE_WAVEFORM_BARS)
    .map((n) => Math.round(n * 100))
    .join(',');
  const cleanTranscript = (params.transcript || '')
    .replace(/\s+/g, ' ')
    .replace(/[[\]]/g, '')
    .trim()
    .slice(0, 600);
  const metaToken = `[VT_WAVE:${cleanPeaks}]`;
  return cleanTranscript ? `${metaToken} ${cleanTranscript}` : metaToken;
}

export function parseVoiceNoteText(rawText: string | undefined): {
  peaks: number[];
  transcript: string;
} {
  const src = (rawText || '').trim();
  const match = src.match(/^\[VT_WAVE:([0-9,]+)\]\s*(.*)$/s);
  if (!match) {
    return {
      peaks: normalizeWaveformPeaks([], DEFAULT_VOICE_WAVEFORM_BARS),
      transcript: src,
    };
  }
  const parsedPeaks = match[1]
    .split(',')
    .map((s) => Number.parseInt(s, 10) / 100)
    .filter((n) => Number.isFinite(n) && n >= 0);
  return {
    peaks: normalizeWaveformPeaks(parsedPeaks, DEFAULT_VOICE_WAVEFORM_BARS),
    transcript: (match[2] || '').trim(),
  };
}
