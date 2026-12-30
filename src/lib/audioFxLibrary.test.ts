import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REEL_DIALOGUES,
  REEL_SOUND_EFFECTS,
  filterDialogues,
  filterSoundEffects,
} from './audioFxLibrary.ts';
import { sanitizeSongMetadata } from './music.ts';

test('audioFxLibrary ships unique SFX and Reels dialogues with working search/filter', () => {
  assert.ok(REEL_SOUND_EFFECTS.length >= 25);
  assert.ok(REEL_DIALOGUES.length >= 20);
  assert.equal(new Set(REEL_SOUND_EFFECTS.map((s) => s.id)).size, REEL_SOUND_EFFECTS.length);
  assert.equal(new Set(REEL_DIALOGUES.map((d) => d.id)).size, REEL_DIALOGUES.length);

  assert.ok(filterSoundEffects('boom', 'All').some((s) => s.id === 'vine_boom'));
  assert.ok(filterSoundEffects('', 'Transitions').length >= 5);
  assert.ok(filterDialogues('sukoon', 'Love').some((d) => d.id === 'love_sukoon'));
  assert.ok(filterDialogues('jaani', 'Classic Cinema').length >= 5);
  assert.ok(filterDialogues('', 'Villain & Boss').length >= 5);
});

test('sanitizeSongMetadata preserves vibetribe-sfx and vibetribe-dialogue URLs safely', () => {
  const sfx = sanitizeSongMetadata({
    songTitle: 'Vine Boom',
    songArtist: 'SFX · Viral',
    songUrl: 'vibetribe-sfx:vine_boom',
  });
  assert.equal(sfx.songUrl, 'vibetribe-sfx:vine_boom');

  const dlg = sanitizeSongMetadata({
    songTitle: 'Tu Mera Sukoon',
    songArtist: 'Dialogue · Love',
    songUrl: 'vibetribe-dialogue:love_sukoon',
  });
  assert.equal(dlg.songUrl, 'vibetribe-dialogue:love_sukoon');
});
