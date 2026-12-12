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

test('India music package ships 5000+ songs across all categories and 11 languages', () => {
  assert.ok(
    INDIAN_CURATED_SONGS.length >= 5000,
    `Expected at least 5000 Indian songs, got ${INDIAN_CURATED_SONGS.length}`
  );
  assert.ok(INDIAN_SONG_CATEGORIES.length >= 10, 'Expected full Indian genre categories');

  for (const lang of INDIAN_SONG_LANGUAGES) {
    if (lang === 'All') continue;
    const langSongs = filterIndianSongs({ language: lang });
    assert.ok(
      langSongs.length >= 400,
      `Expected at least 400 songs for ${lang}, got ${langSongs.length}`
    );
  }

  const latestSongs = filterIndianSongs({ category: 'Latest 2025-26' });
  assert.ok(latestSongs.length >= 200, 'Expected rich Latest 2025-26 Indian hits');

  const bhaktiSongs = filterIndianSongs({ category: 'Bhakti' });
  assert.ok(bhaktiSongs.length >= 100, 'Expected Bhakti songs');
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
