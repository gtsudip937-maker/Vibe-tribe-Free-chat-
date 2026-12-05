import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { db, UPLOADS_DIR } from '../db.ts';
import { optionalAuth, requireAuth, type AuthedRequest } from '../authUtils.ts';
import { canDownloadUserMedia, isPathInsideDir } from '../../src/lib/security.ts';

export const mediaRouter = Router();

const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const ALLOWED_EXTRA_MIMES = new Set([
  'application/pdf',
  'application/x-pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const authedReq = req as AuthedRequest;
    const userFolder = authedReq.user?.id.replace(/[^a-zA-Z0-9_-]/g, '') || 'public';
    const dest = path.join(UPLOADS_DIR, userFolder);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10) || '.bin';
    cb(null, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});

const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif', '.heic', '.heif', '.svg']);
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.3gp']);
const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.m4a', '.wav', '.ogg', '.aac', '.flac', '.opus']);
const ALLOWED_DOC_EXTS = new Set(['.pdf', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip']);

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const ok =
      ALLOWED_MIME_PREFIXES.some((p) => file.mimetype.startsWith(p)) ||
      ALLOWED_EXTRA_MIMES.has(file.mimetype) ||
      ALLOWED_IMAGE_EXTS.has(ext) ||
      ALLOWED_VIDEO_EXTS.has(ext) ||
      ALLOWED_AUDIO_EXTS.has(ext) ||
      ALLOWED_DOC_EXTS.has(ext);
    if (!ok) {
      cb(new Error('Unsupported file type. Upload images, videos, songs/audio, PDF, TXT, DOC, XLS, PPT, or ZIP files.'));
      return;
    }
    cb(null, true);
  },
});

mediaRouter.post('/upload', requireAuth, upload.array('files', 10), (req: AuthedRequest, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'Select at least one file to upload.' });
    return;
  }

  const source = typeof req.body.source === 'string' ? req.body.source : 'gallery';
  const privacy =
    req.body.privacy === 'friends' || req.body.privacy === 'private' ? req.body.privacy : 'public';
  const now = Date.now();

  const insert = db.prepare(
    `INSERT INTO media_library (id, user_id, file_path, url, media_type, source, privacy, original_name, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const items = files.map((file) => {
    const id = `med_${crypto.randomUUID()}`;
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mediaType =
      file.mimetype.startsWith('video/') || ALLOWED_VIDEO_EXTS.has(ext)
        ? 'video'
        : file.mimetype.startsWith('image/') || ALLOWED_IMAGE_EXTS.has(ext)
          ? 'image'
          : file.mimetype.startsWith('audio/') || ALLOWED_AUDIO_EXTS.has(ext)
            ? 'audio'
            : 'file';
    const url = `/api/media/file/${id}`;
    const relPath = path.relative(UPLOADS_DIR, file.path);

    insert.run(
      id,
      req.user!.id,
      relPath,
      url,
      mediaType,
      source,
      privacy,
      file.originalname.slice(0, 120),
      file.size,
      now
    );

    return {
      id,
      url,
      mediaType,
      source,
      privacy,
      originalName: file.originalname,
      sizeBytes: file.size,
      createdAt: now,
    };
  });

  res.status(201).json({ items });
});

mediaRouter.get('/my', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM media_library WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(req.user!.id) as Array<{
      id: string;
      url: string;
      media_type: string;
      source: string;
      privacy: string;
      original_name: string;
      size_bytes: number;
      created_at: number;
    }>;

  res.json({
    items: rows.map((r) => ({
      id: r.id,
      url: r.url,
      mediaType: r.media_type,
      source: r.source,
      privacy: r.privacy,
      originalName: r.original_name,
      sizeBytes: r.size_bytes,
      createdAt: r.created_at,
    })),
  });
});

mediaRouter.get('/memes', optionalAuth, (req: AuthedRequest, res) => {
  const viewerId = req.user?.id ?? null;
  const rows = db
    .prepare(
      `SELECT m.*, u.username, u.display_name
       FROM user_memes m
       JOIN users u ON u.id = m.user_id
       WHERE m.status = 'approved' OR m.user_id = ?
       ORDER BY m.created_at DESC
       LIMIT 100`
    )
    .all(viewerId || '') as Array<{
    id: string;
    user_id: string;
    title: string;
    category: string;
    top_text: string;
    bottom_text: string;
    media_url: string;
    status: 'pending' | 'approved' | 'rejected';
    created_at: number;
    username: string;
    display_name: string;
  }>;

  res.json({
    memes: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      authorUsername: r.username,
      authorDisplayName: r.display_name,
      title: r.title,
      category: r.category,
      topText: r.top_text,
      bottomText: r.bottom_text,
      mediaUrl: r.media_url,
      status: r.status,
      createdAt: r.created_at,
    })),
  });
});

mediaRouter.post('/memes', requireAuth, (req: AuthedRequest, res) => {
  const { title, category, topText, bottomText, mediaUrl } = req.body as {
    title?: string;
    category?: string;
    topText?: string;
    bottomText?: string;
    mediaUrl?: string;
  };
  const cleanTitle = (title || '').trim().slice(0, 80);
  const cleanTop = (topText || '').trim().slice(0, 80);
  const cleanBottom = (bottomText || '').trim().slice(0, 80);
  const cleanUrl = (mediaUrl || '').trim().slice(0, 500);

  if (!cleanTitle && !cleanUrl) {
    res.status(400).json({ error: 'Provide a meme title or image.' });
    return;
  }

  const allowedCats = ['Trending Memes', 'Funny Reaction', 'Gaming Memes', 'Friendship Memes'];
  const safeCategory = allowedCats.includes(category || '') ? category! : 'Trending Memes';
  const id = `umeme_${crypto.randomUUID()}`;
  const now = Date.now();
  const status = req.user!.role === 'owner' ? 'approved' : 'pending';

  db.prepare(
    `INSERT INTO user_memes (id, user_id, title, category, top_text, bottom_text, media_url, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.id, cleanTitle || 'Community Meme', safeCategory, cleanTop, cleanBottom, cleanUrl, status, now);

  res.status(201).json({
    meme: {
      id,
      userId: req.user!.id,
      authorUsername: req.user!.username,
      authorDisplayName: req.user!.display_name,
      title: cleanTitle || 'Community Meme',
      category: safeCategory,
      topText: cleanTop,
      bottomText: cleanBottom,
      mediaUrl: cleanUrl,
      status,
      createdAt: now,
    },
  });
});

mediaRouter.get('/file/:id', optionalAuth, (req: AuthedRequest, res) => {
  const mediaId = String(req.params.id);
  const row = db
    .prepare(
      `SELECT m.*, u.allow_media_save FROM media_library m
       JOIN users u ON u.id = m.user_id
       WHERE m.id = ?`
    )
    .get(mediaId) as
    | {
        id: string;
        user_id: string;
        file_path: string;
        privacy: 'public' | 'friends' | 'private';
        allow_media_save: number;
        original_name: string;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }

  const viewerId = req.user?.id ?? null;
  const isFriend = viewerId
    ? Boolean(
        db
          .prepare(
            "SELECT 1 FROM friendships WHERE status = 'accepted' AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))"
          )
          .get(viewerId, row.user_id, row.user_id, viewerId)
      )
    : false;
  const isBlocked = viewerId
    ? Boolean(
        db
          .prepare(
            'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
          )
          .get(viewerId, row.user_id, row.user_id, viewerId)
      )
    : false;

  const isDownload = req.query.download === '1';
  if (isDownload) {
    const canSave = canDownloadUserMedia(
      viewerId,
      row.user_id,
      row.privacy,
      Boolean(row.allow_media_save),
      isFriend,
      isBlocked
    );
    if (!canSave) {
      res.status(403).json({ error: 'Owner privacy settings do not allow downloading this media.' });
      return;
    }
  } else if (row.privacy === 'private' && viewerId !== row.user_id) {
    res.status(403).json({ error: 'Private media access denied.' });
    return;
  }

  const resolved = path.resolve(UPLOADS_DIR, row.file_path);
  if (!isPathInsideDir(resolved, UPLOADS_DIR) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File unavailable.' });
    return;
  }

  if (isDownload) {
    res.download(resolved, row.original_name);
  } else {
    res.sendFile(resolved);
  }
});

mediaRouter.delete('/:id', requireAuth, (req: AuthedRequest, res) => {
  const mediaId = String(req.params.id);
  const row = db
    .prepare('SELECT id, file_path FROM media_library WHERE id = ? AND user_id = ?')
    .get(mediaId, req.user!.id) as { id: string; file_path: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Media item not found.' });
    return;
  }

  const resolved = path.resolve(UPLOADS_DIR, row.file_path);
  if (isPathInsideDir(resolved, UPLOADS_DIR) && fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
  db.prepare('DELETE FROM media_library WHERE id = ?').run(mediaId);
  res.json({ ok: true });
});

// Server-side Gemini AI Photo Effect (for Premium members)
mediaRouter.post('/ai-effect', requireAuth, async (req: AuthedRequest, res) => {
  if (!req.user!.is_premium && req.user!.role !== 'owner') {
    res.status(403).json({ error: 'AI Photo Effects require VIBE TRIBE Premium Membership.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({ error: 'GEMINI_API_KEY is not configured in server secrets.' });
    return;
  }

  const { mood } = req.body as { mood?: string };
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'vibe-tribe-standalone/1.0' } },
    });
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Create a balanced photo color-grading preset for mood "${(mood || 'Twilight Editorial').slice(0, 80)}". Return values within realistic photography ranges.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            presetName: { type: Type.STRING },
            brightness: { type: Type.NUMBER, description: '75 to 125' },
            contrast: { type: Type.NUMBER, description: '80 to 135' },
            saturation: { type: Type.NUMBER, description: '60 to 150' },
            intensity: { type: Type.NUMBER, description: '60 to 100' },
          },
          required: ['presetName', 'brightness', 'contrast', 'saturation', 'intensity'],
        },
      },
    });
    const parsed = JSON.parse(response.text || '{}');
    res.json({ preset: parsed });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'AI photo grading failed.',
    });
  }
});
