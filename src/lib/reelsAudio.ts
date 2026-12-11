export const REELS_SOUND_STORAGE_KEY = 'vt_reels_sound_on';

export function readSessionReelsMuted(): boolean {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return true;
    return window.sessionStorage.getItem(REELS_SOUND_STORAGE_KEY) !== '1';
  } catch {
    return true;
  }
}

export function saveSessionReelsMuted(muted: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(REELS_SOUND_STORAGE_KEY, muted ? '0' : '1');
  } catch {
    // Ignore storage errors in restricted webviews
  }
}

export interface ReelAudioResolutionInput {
  isActive: boolean;
  isPaused: boolean;
  isFullScreen: boolean;
  reelsMuted: boolean;
  hasVideo: boolean;
  hasSong: boolean;
}

export interface ReelAudioResolution {
  shouldPlayVideo: boolean;
  videoMuted: boolean;
  shouldPlaySong: boolean;
}

export function resolveReelPlaybackAudioState(
  input: ReelAudioResolutionInput
): ReelAudioResolution {
  const activePlaying = input.isFullScreen && input.isActive && !input.isPaused;
  return {
    shouldPlayVideo: activePlaying && input.hasVideo,
    videoMuted: activePlaying ? input.reelsMuted : true,
    shouldPlaySong: activePlaying && input.hasSong && !input.reelsMuted,
  };
}
