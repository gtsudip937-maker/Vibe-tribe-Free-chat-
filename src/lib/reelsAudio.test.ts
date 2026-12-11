import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveReelPlaybackAudioState } from './reelsAudio';

test('active reel stays unmuted across slides when speaker is enabled globally', () => {
  const slide1 = resolveReelPlaybackAudioState({
    isActive: true,
    isPaused: false,
    isFullScreen: true,
    reelsMuted: false,
    hasVideo: true,
    hasSong: false,
  });
  assert.deepEqual(slide1, {
    shouldPlayVideo: true,
    videoMuted: false,
    shouldPlaySong: false,
  });

  // Moving to the next reel keeps videoMuted = false (speaker stays ON)
  const slide2 = resolveReelPlaybackAudioState({
    isActive: true,
    isPaused: false,
    isFullScreen: true,
    reelsMuted: false,
    hasVideo: true,
    hasSong: true,
  });
  assert.deepEqual(slide2, {
    shouldPlayVideo: true,
    videoMuted: false,
    shouldPlaySong: true,
  });
});

test('inactive reels are paused and muted so background slides never leak audio', () => {
  const inactive = resolveReelPlaybackAudioState({
    isActive: false,
    isPaused: false,
    isFullScreen: true,
    reelsMuted: false,
    hasVideo: true,
    hasSong: true,
  });
  assert.deepEqual(inactive, {
    shouldPlayVideo: false,
    videoMuted: true,
    shouldPlaySong: false,
  });
});

test('when muted globally, neither video nor reel song plays audio', () => {
  const mutedActive = resolveReelPlaybackAudioState({
    isActive: true,
    isPaused: false,
    isFullScreen: true,
    reelsMuted: true,
    hasVideo: true,
    hasSong: true,
  });
  assert.deepEqual(mutedActive, {
    shouldPlayVideo: true,
    videoMuted: true,
    shouldPlaySong: false,
  });
});
