import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDIAN_CURATED_SONGS,
  INDIAN_SONG_CATEGORIES,
  INDIAN_SONG_LANGUAGES,
  filterIndianSongs,
  findSongByMeta,
  formatSongDuration,
  formatSongLabel,
  sanitizeSongMetadata,
} from './music';

test('India music package ships comprehensive categories, languages, and latest songs', () => {
  assert.ok(INDIAN_CURATED_SONGS.length >= 50, 'Expected at least 50 curated Indian songs');
  assert.ok(INDIAN_SONG_CATEGORIES.length >= 10, 'Expected full Indian genre categories');
  assert.ok(INDIAN_SONG_LANGUAGES.includes('Hindi'));
  assert.ok(INDIAN_SONG_LANGUAGES.includes('Punjabi'));
  assert.ok(INDIAN_SONG_LANGUAGES.includes('Bhojpuri'));
  assert.ok(INDIAN_SONG_LANGUAGES.includes('Telugu'));
  assert.ok(INDIAN_SONG_LANGUAGES.includes('Tamil'));

  const latestSongs = filterIndianSongs({ category: 'Latest 2025-26' });
  assert.ok(latestSongs.length >= 12, 'Expected rich Latest 2025-26 Indian hits');

  const bhojpuriSongs = filterIndianSongs({ language: 'Bhojpuri' });
  assert.ok(bhojpuriSongs.length >= 2, 'Expected Bhojpuri songs');

  const bhaktiSongs = filterIndianSongs({ category: 'Bhakti' });
  assert.ok(bhaktiSongs.length >= 4, 'Expected Bhakti songs');
});

test('filterIndianSongs searches across title, artist, movie/album, and language', () => {
  const arijit = filterIndianSongs({ query: 'arijit' });
  assert.ok(arijit.length >= 5);
  assert.ok(arijit.some((s) => s.title === 'Kesariya'));

  const stree2 = filterIndianSongs({ query: 'stree 2' });
  assert.ok(stree2.some((s) => s.title === 'Aaj Ki Raat'));

  const punjabiLatest = filterIndianSongs({ category: 'Latest 2025-26', language: 'Punjabi' });
  assert.ok(punjabiLatest.some((s) => s.title === 'Tauba Tauba'));
});

test('song metadata lookup, formatting, duration, and sanitization work cleanly', () => {
  const found = findSongByMeta('Sajni', 'Arijit Singh, Ram Sampath');
  assert.ok(found);
  assert.equal(found?.movieOrAlbum, 'Laapataa Ladies');

  assert.equal(formatSongLabel('Kesariya', 'Arijit Singh'), 'Kesariya · Arijit Singh');
  assert.equal(formatSongDuration(30), '0:30');
  assert.equal(formatSongDuration(195), '3:15');

  const safeExternal = sanitizeSongMetadata({
    songTitle: 'Tauba Tauba',
    songArtist: 'Karan Aujla',
    songUrl: 'https://audio-ssl.itunes.apple.com/example.m4a',
  });
  assert.equal(safeExternal.songTitle, 'Tauba Tauba');
  assert.equal(safeExternal.songUrl, 'https://audio-ssl.itunes.apple.com/example.m4a');

  const unsafeUrl = sanitizeSongMetadata({
    songTitle: 'Bad Track',
    songArtist: 'X',
    songUrl: 'javascript:alert(1)',
  });
  assert.equal(unsafeUrl.songUrl, '');
});
