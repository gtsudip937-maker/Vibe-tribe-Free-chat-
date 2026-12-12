import { Router } from 'express';
import {
  INDIAN_CURATED_SONGS,
  INDIAN_QUICK_SEARCHES,
  INDIAN_SONG_CATEGORIES,
  INDIAN_SONG_LANGUAGES,
  filterIndianSongs,
  type IndianSongCategory,
  type IndianSongLanguage,
} from '../../src/lib/music.ts';

export const musicRouter = Router();

export interface LiveIndianSongResult {
  id: string;
  title: string;
  artist: string;
  movieOrAlbum: string;
  genre: string;
  durationSec: number;
  previewUrl: string;
  artworkUrl: string;
  year: number;
  source: 'live-in';
}

interface ItunesTrackItem {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  releaseDate?: string;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;
const searchCache = new Map<string, { ts: number; results: LiveIndianSongResult[] }>();

function setCacheEntry(key: string, results: LiveIndianSongResult[]) {
  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(key, { ts: Date.now(), results });
}

async function queryItunesIndia(query: string, limit = 24): Promise<{ results: LiveIndianSongResult[]; liveAvailable: boolean }> {
  const cleanQ = query.trim();
  if (!cleanQ) {
    return { results: [], liveAvailable: true };
  }

  const cacheKey = `${cleanQ.toLowerCase()}::${limit}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { results: cached.results, liveAvailable: true };
  }

  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(cleanQ)}&country=IN&media=music&entity=song&limit=${limit}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VibeTribe/2.0',
      },
      signal: AbortSignal.timeout(4500),
    });

    if (!response.ok) {
      return { results: [], liveAvailable: false };
    }

    const payload = (await response.json()) as { results?: ItunesTrackItem[] };
    const mapped: LiveIndianSongResult[] = (payload.results || [])
      .filter((item) => Boolean(item.trackName && item.previewUrl))
      .map((item) => {
        const rawYear = item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : 2025;
        const preview = (item.previewUrl || '').trim();
        const artwork = (item.artworkUrl100 || item.artworkUrl60 || '').trim();
        return {
          id: `in_live_${item.trackId || Math.random().toString(36).slice(2, 10)}`,
          title: (item.trackName || '').trim().slice(0, 100),
          artist: (item.artistName || 'Indian Artist').trim().slice(0, 80),
          movieOrAlbum: (item.collectionName || 'Single').trim().slice(0, 90),
          genre: (item.primaryGenreName || 'Indian Music').trim().slice(0, 50),
          durationSec: Math.min(
            30,
            Math.max(15, Math.round(Number(item.trackTimeMillis || 30000) / 1000) > 30 ? 30 : Math.round(Number(item.trackTimeMillis || 30000) / 1000))
          ),
          previewUrl: preview,
          artworkUrl: artwork,
          year: Number.isFinite(rawYear) && rawYear > 1950 ? rawYear : 2025,
          source: 'live-in',
        };
      });

    setCacheEntry(cacheKey, mapped);
    return { results: mapped, liveAvailable: true };
  } catch {
    return { results: [], liveAvailable: false };
  }
}

// Complete India Music Package Catalog
musicRouter.get('/catalog', (_req, res) => {
  res.json({
    categories: INDIAN_SONG_CATEGORIES,
    languages: INDIAN_SONG_LANGUAGES,
    quickSearches: INDIAN_QUICK_SEARCHES,
    totalCurated: INDIAN_CURATED_SONGS.length,
    songs: INDIAN_CURATED_SONGS,
  });
});

// Unified Curated + Live All-India Song Search
musicRouter.get('/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  const category = (typeof req.query.category === 'string' ? req.query.category : 'All') as IndianSongCategory;
  const language = (typeof req.query.language === 'string' ? req.query.language : 'All') as IndianSongLanguage;
  const includeLiveDefault = req.query.live === '1';

  const curatedMatches = filterIndianSongs({
    query: q,
    category,
    language,
  });

  if (!q && !includeLiveDefault) {
    res.json({
      query: q,
      curatedMatches,
      liveResults: [],
      liveAvailable: true,
    });
    return;
  }

  const liveQuery =
    q ||
    (category !== 'All'
      ? `${category} Indian Hindi songs`
      : language !== 'All' && language !== 'Instrumental'
        ? `${language} latest hit songs`
        : 'Bollywood latest hits 2025 Arijit Singh');

  const { results, liveAvailable } = await queryItunesIndia(liveQuery, 24);

  res.json({
    query: q,
    curatedMatches,
    liveResults: results,
    liveAvailable,
  });
});

// Fast single-track preview resolver (used when playing/attaching curated Indian tracks)
musicRouter.get('/preview', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (!q) {
    res.json({ found: false });
    return;
  }

  const { results, liveAvailable } = await queryItunesIndia(q, 3);
  const first = results[0];
  if (!first || !first.previewUrl) {
    res.json({ found: false, liveAvailable });
    return;
  }

  res.json({
    found: true,
    liveAvailable,
    previewUrl: first.previewUrl,
    artworkUrl: first.artworkUrl,
    title: first.title,
    artist: first.artist,
    movieOrAlbum: first.movieOrAlbum,
    durationSec: first.durationSec,
  });
});
