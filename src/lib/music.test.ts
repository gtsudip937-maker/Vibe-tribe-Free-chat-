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

test('India music package ships 1,00,000+ (1 lakh+) songs across all categories and 11 languages', () => {
  assert.ok(
    INDIAN_CURATED_SONGS.length >= 100000,
    `Expected at least 100,000 Indian songs, got ${INDIAN_CURATED_SONGS.length}`
  );
  assert.ok(INDIAN_SONG_CATEGORIES.length >= 10, 'Expected full Indian genre categories');

  for (const lang of INDIAN_SONG_LANGUAGES) {
    if (lang === 'All') continue;
    const langSongs = filterIndianSongs({ language: lang });
    assert.ok(
      langSongs.length >= 9000,
      `Expected at least 9,000 songs for ${lang}, got ${langSongs.length}`
    );
  }

  const latestSongs = filterIndianSongs({ category: 'Latest 2025-26' });
  assert.ok(latestSongs.length >= 2000, 'Expected rich Latest 2025-26 Indian hits');

  const bhaktiSongs = filterIndianSongs({ category: 'Bhakti' });
  assert.ok(bhaktiSongs.length >= 2000, 'Expected Bhakti songs');
});

test('filterIndianSongs searches across title, artist, movie/album, and language quickly', () => {
  const startMs = Date.now();
  const arijit = filterIndianSongs({ query: 'arijit' });
  const elapsedMs = Date.now() - startMs;

  assert.ok(arijit.length >= 5);
  assert.ok(arijit.some((s) => s.title === 'Kesariya'));
  assert.ok(elapsedMs < 500, `Expected 1 lakh search under 500ms, took ${elapsedMs}ms`);

  const stree2 = filterIndianSongs({ query: 'stree 2' });
  assert.ok(stree2.some((s) => s.title === 'Aaj Ki Raat'));

  const punjabiLatest = filterIndianSongs({ category: 'Latest 2025-26', language: 'Punjabi' });
  assert.ok(punjabiLatest.some((s) => s.title === 'Tauba Tauba'));

  assert.ok(filterIndianSongs({ category: 'Bhakti', language: 'Hindi' }).length >= 100);
  assert.ok(filterIndianSongs({ category: 'Party & DJ', language: 'Hindi' }).length >= 100);
  assert.ok(filterIndianSongs({ category: 'Romantic', language: 'Punjabi' }).length >= 100);
  assert.ok(filterIndianSongs({ category: 'Sad & Soul', language: 'Hindi' }).length >= 100);
  assert.ok(filterIndianSongs({ category: 'Bhakti', language: 'Bhojpuri' }).length >= 100);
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
