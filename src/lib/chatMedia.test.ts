import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampLightboxPan,
  clampLightboxZoom,
  formatAudioDuration,
  resolveChatMediaKind,
  stepLightboxZoom,
} from './chatMedia.ts';
import {
  KEYBOARD_EMOJI_CATEGORIES,
  KEYBOARD_EMOJIS,
} from './keyboardEmojis.ts';

test('resolveChatMediaKind distinguishes Gallery/Files videos, voice notes, images, locations, and docs', () => {
  assert.equal(resolveChatMediaKind('file', 'vacation-clip.mkv', '/api/media/file/1'), 'video');
  assert.equal(resolveChatMediaKind('file', 'camera-roll.MOV', '/api/media/file/2'), 'video');
  assert.equal(resolveChatMediaKind('video', 'clip.mp4', '/api/media/file/3'), 'video');

  assert.equal(resolveChatMediaKind('audio', 'voice-note-123.webm', '/api/media/file/4'), 'audio');
  assert.equal(resolveChatMediaKind('file', 'voice-note-999.webm', '/api/media/file/5'), 'audio');
  assert.equal(resolveChatMediaKind('file', 'recording.m4a', '/api/media/file/6'), 'audio');

  assert.equal(resolveChatMediaKind('image', 'photo.png', '/api/media/file/7'), 'image');
  assert.equal(resolveChatMediaKind('file', 'snapshot.webp', '/api/media/file/8'), 'image');
  assert.equal(resolveChatMediaKind('location', 'Marine Drive', 'geo:18.94,72.82'), 'location');
  assert.equal(resolveChatMediaKind('file', 'invoice.pdf', '/api/media/file/9'), 'file');
});

test('lightbox zoom and pan helpers clamp zoom [1, 4] and prevent panning past stage bounds', () => {
  assert.equal(clampLightboxZoom(0.2), 1);
  assert.equal(clampLightboxZoom(6.5), 4);
  assert.equal(stepLightboxZoom(1, 0.5), 1.5);
  assert.equal(stepLightboxZoom(1.5, -1), 1);

  assert.deepEqual(clampLightboxPan({ x: 80, y: -40 }, 1, { width: 400, height: 600 }), {
    x: 0,
    y: 0,
  });
  assert.deepEqual(clampLightboxPan({ x: 900, y: -900 }, 2, { width: 400, height: 600 }), {
    x: 200,
    y: -300,
  });
});

test('formatAudioDuration formats mm:ss cleanly for voice notes', () => {
  assert.equal(formatAudioDuration(0), '0:00');
  assert.equal(formatAudioDuration(7), '0:07');
  assert.equal(formatAudioDuration(65), '1:05');
  assert.equal(formatAudioDuration(-4), '0:00');
});

test('keyboard emoji catalog covers all categories with searchable entries', () => {
  assert.equal(KEYBOARD_EMOJI_CATEGORIES.length, 9);
  assert.ok(KEYBOARD_EMOJIS.length >= 180);
  for (const cat of KEYBOARD_EMOJI_CATEGORIES) {
    assert.ok(
      KEYBOARD_EMOJIS.some((item) => item.category === cat.id),
      `Missing emojis for category ${cat.id}`
    );
  }
});
