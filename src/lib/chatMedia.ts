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
