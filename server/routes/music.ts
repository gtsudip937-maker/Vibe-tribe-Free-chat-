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

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchItunesStorefront(
  query: string,
  country: 'IN' | 'US',
  limit: number
): Promise<{ results: LiveIndianSongResult[]; ok: boolean }> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=${country}&media=music&entity=song&limit=${limit}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'VibeTribe/2.0',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return { results: [], ok: false };
    const payload = (await response.json()) as { results?: ItunesTrackItem[] };
    const mapped: LiveIndianSongResult[] = (payload.results || [])
      .filter((item) => Boolean(item.trackName && item.previewUrl && isSafeHttpsUrl(item.previewUrl.trim())))
      .map((item) => {
        const rawYear = item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : 2025;
        const preview = (item.previewUrl || '').trim();
        const rawArt = (item.artworkUrl100 || item.artworkUrl60 || '').trim();
        const artwork = isSafeHttpsUrl(rawArt) ? rawArt : '';
        return {
          id: `${country.toLowerCase()}_live_${item.trackId || Math.random().toString(36).slice(2, 10)}`,
          title: (item.trackName || '').trim().slice(0, 100),
          artist: (item.artistName || 'Artist').trim().slice(0, 80),
          movieOrAlbum: (item.collectionName || 'Single').trim().slice(0, 90),
          genre: (item.primaryGenreName || 'Pop').trim().slice(0, 50),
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
    return { results: mapped, ok: true };
  } catch {
    return { results: [], ok: false };
  }
}

async function queryItunesGlobal(query: string, limit = 24): Promise<{ results: LiveIndianSongResult[]; liveAvailable: boolean }> {
  const cleanQ = query.trim();
  if (!cleanQ) {
    return { results: [], liveAvailable: true };
  }

  const cacheKey = `global::${cleanQ.toLowerCase()}::${limit}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { results: cached.results, liveAvailable: true };
  }

  const perStoreLimit = Math.min(30, Math.max(12, Math.ceil(limit * 0.75)));
  const [inRes, usRes] = await Promise.all([
    fetchItunesStorefront(cleanQ, 'IN', perStoreLimit),
    fetchItunesStorefront(cleanQ, 'US', perStoreLimit),
  ]);

  if (!inRes.ok && !usRes.ok) {
    return { results: [], liveAvailable: false };
  }

  // Merge IN + Global (US) results and deduplicate by title + artist
  const seen = new Set<string>();
  const merged: LiveIndianSongResult[] = [];
  for (const item of [...inRes.results, ...usRes.results]) {
    const key = `${item.title.toLowerCase()}::${item.artist.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= limit) break;
  }

  setCacheEntry(cacheKey, merged);
  return { results: merged, liveAvailable: true };
}

const LANGUAGE_LIVE_QUERIES: Record<Exclude<IndianSongLanguage, 'All'>, string> = {
  Hindi: 'Bollywood Hindi latest hit songs 2025 Arijit Singh',
  Punjabi: 'Punjabi latest hit songs Karan Aujla Diljit Dosanjh',
  Telugu: 'Telugu Tollywood latest hit songs Anirudh Devi Sri Prasad',
  Tamil: 'Tamil Kollywood latest hit songs Anirudh AR Rahman',
  Bhojpuri: 'Bhojpuri hit songs Pawan Singh Khesari Lal Yadav',
  Haryanvi: 'Haryanvi latest hit songs Masoom Sharma Sapna Choudhary',
  Marathi: 'Marathi hit songs Ajay Atul Shreya Ghoshal',
  Gujarati: 'Gujarati hit songs Garba Jigrra Aditya Gadhvi',
  Bengali: 'Bengali modern film songs Arijit Singh Anupam Roy',
  Malayalam: 'Malayalam latest hit songs Sushin Shyam Vineeth Sreenivasan',
  Instrumental: 'Indian instrumental flute sitar lofi bansuri',
};

function buildLiveIndiaQuery(q: string, category: IndianSongCategory, language: IndianSongLanguage): string {
  if (q) {
    if (language !== 'All' && language !== 'Instrumental') {
      return `${q} ${language}`;
    }
    return q;
  }
  if (language !== 'All' && category !== 'All') {
    return `${language} ${category.replace('&', '')} Indian songs`;
  }
  if (language !== 'All') {
    return LANGUAGE_LIVE_QUERIES[language] || `${language} Indian songs`;
  }
  if (category !== 'All') {
    return `${category.replace('&', '')} Indian Hindi hit songs 2025`;
  }
  return 'Bollywood latest hits 2025 Arijit Singh';
}

// Complete India Music Package Catalog (supports optional language/category/q/limit/offset pagination)
musicRouter.get('/catalog', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  const category = (typeof req.query.category === 'string' ? req.query.category : 'All') as IndianSongCategory;
  const language = (typeof req.query.language === 'string' ? req.query.language : 'All') as IndianSongLanguage;
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const requestedLimit = Number(req.query.limit);
  const limit = req.query.all === '1'
    ? INDIAN_CURATED_SONGS.length
    : Math.min(500, Math.max(20, Number.isFinite(requestedLimit) && requestedLimit > 0 ? requestedLimit : 120));

  const filtered = filterIndianSongs({ query: q, category, language });

  res.json({
    categories: INDIAN_SONG_CATEGORIES,
    languages: INDIAN_SONG_LANGUAGES,
    quickSearches: INDIAN_QUICK_SEARCHES,
    totalCurated: INDIAN_CURATED_SONGS.length,
    totalMatched: filtered.length,
    songs: filtered.slice(offset, offset + limit),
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

  if (!q && !includeLiveDefault && language === 'All' && category === 'All') {
    res.json({
      query: q,
      curatedTotal: curatedMatches.length,
      curatedMatches: curatedMatches.slice(0, 120),
      liveResults: [],
      liveAvailable: true,
    });
    return;
  }

  const liveQuery = buildLiveIndiaQuery(q, category, language);
  const { results, liveAvailable } = await queryItunesGlobal(liveQuery, 48);

  res.json({
    query: q,
    curatedTotal: curatedMatches.length,
    curatedMatches: curatedMatches.slice(0, 120),
    liveResults: results,
    liveAvailable,
  });
});

// Fast single-track preview resolver (India + Global catalog)
musicRouter.get('/preview', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const fallback = typeof req.query.fallback === 'string' ? req.query.fallback.trim().slice(0, 100) : '';
  if (!q && !fallback) {
    res.json({ found: false });
    return;
  }

  let liveAvailable = true;
  let first: LiveIndianSongResult | undefined;

  if (q) {
    const primary = await queryItunesGlobal(q, 5);
    liveAvailable = primary.liveAvailable;
    first = primary.results.find((r) => Boolean(r.previewUrl));
  }

  if ((!first || !first.previewUrl) && fallback && fallback.toLowerCase() !== q.toLowerCase()) {
    const secondary = await queryItunesGlobal(fallback, 6);
    liveAvailable = secondary.liveAvailable;
    first = secondary.results.find((r) => Boolean(r.previewUrl));
  }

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
