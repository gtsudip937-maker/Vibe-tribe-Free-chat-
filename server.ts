import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { db, DB_FILE_PATH, getPersistenceStatus, getServerDeploymentConfig, triggerRemoteDbSync } from './server/db.ts';
import { shutdownRemotePersistence } from './server/persistence.ts';
import { attachWebSocketServer } from './server/ws.ts';
import { authRouter } from './server/routes/auth.ts';
import { socialRouter } from './server/routes/social.ts';
import { storiesRouter } from './server/routes/stories.ts';
import { mediaRouter } from './server/routes/media.ts';
import { chatRouter } from './server/routes/chat.ts';
import { paymentsRouter, razorpayWebhookHandler, scanGmailPaymentInboxNow } from './server/routes/payments.ts';
import { ownerRouter } from './server/routes/owner.ts';
import { groupsRouter } from './server/routes/groups.ts';
import { pushRouter } from './server/routes/push.ts';
import { musicRouter } from './server/routes/music.ts';
import { e2eeRouter } from './server/routes/e2ee.ts';
import { instagramRouter } from './server/routes/instagram.ts';
import { vibeUniqueRouter } from './server/routes/vibeUnique.ts';
import { computePhoneHash, encryptPhone, encryptSecret } from './server/authUtils.ts';
import { checkRateLimit } from './server/authUtils.ts';
import {
  buildAllowedOriginsSet,
  buildAndroidAssetLinks,
  isOriginAllowedForRequest,
} from './src/lib/standalone.ts';
import {
  LATEST_ANDROID_APK_VERSION_CODE,
  LATEST_ANDROID_APK_VERSION_NAME,
} from './src/lib/appVersion.ts';
import {
  PRIVACY_POLICY_SECTIONS,
  VIBE_TRIBE_PRIVACY_CONTACT_EMAIL,
  VIBE_TRIBE_PRIVACY_UPDATED,
  renderPrivacyPolicyHtml,
} from './src/lib/privacyPolicy.ts';
import { summarizeMemoryMb } from './src/lib/backupValidation.ts';
import {
  KEEP_ALIVE_INTERVAL_MS,
  KEEP_ALIVE_WARMUP_MS,
  buildKeepAlivePingTargets,
} from './src/lib/keepAlive.ts';

async function startServer() {
  const app = express();
  const host = (process.env.HOST || '0.0.0.0').trim();
  const port = Number(process.env.PORT || 3000);
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);
  let serverBuildInfo: { buildId: string; builtAt: number } = {
    buildId: isProd ? `vt-boot-${Date.now()}` : 'dev',
    builtAt: Date.now(),
  };
  if (isProd) {
    try {
      const manifestPath = path.join(distDir, 'app-version.json');
      if (fs.existsSync(manifestPath)) {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
          buildId?: string;
          builtAt?: number;
        };
        if (parsed.buildId) {
          serverBuildInfo = {
            buildId: parsed.buildId,
            builtAt: Number(parsed.builtAt || Date.now()),
          };
        }
      }
    } catch {
      // Fallback to boot timestamp buildId
    }
  }

  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // Security & standalone headers (allows cross-origin media inside native Android APK WebViews)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    const isCrossOriginMedia =
      req.path.startsWith('/api/media/file/') ||
      req.path.startsWith('/assets/') ||
      req.path === '/manifest.webmanifest' ||
      req.path === '/.well-known/assetlinks.json';
    res.setHeader('Cross-Origin-Resource-Policy', isCrossOriginMedia ? 'cross-origin' : 'same-origin');
    next();
  });

  // Dynamic CORS for configured custom domains and native APK WebView origins
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const cfg = getServerDeploymentConfig();
      const allowedOrigins = buildAllowedOriginsSet({
        APP_URL: process.env.APP_URL,
        PUBLIC_URL: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL,
        CUSTOM_DOMAIN: process.env.CUSTOM_DOMAIN,
        ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
        dbCustomDomain: cfg.customDomain,
        dbPublicUrl: cfg.publicUrl,
      });
      const reqHost = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
      const hasBearerAuth = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
      const check = isOriginAllowedForRequest({
        origin,
        host: reqHost,
        hasBearerAuth: hasBearerAuth || req.method === 'OPTIONS' || req.method === 'GET',
        allowedOrigins,
      });
      if (check.allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Raw body webhook MUST precede express.json()
  app.post('/api/payments/webhook', ...razorpayWebhookHandler);

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Lightweight gzip compression for GET JSON responses >= 1KB (saves ~70% outbound bandwidth on free tiers)
  app.use('/api', (req, res, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (req.method !== 'GET' || !accept.includes('gzip')) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origJson(body);
      }
      const raw = Buffer.from(JSON.stringify(body));
      if (raw.length < 1024) {
        return origJson(body);
      }
      try {
        const compressed = zlib.gzipSync(raw, { level: 6 });
        if (compressed.length < raw.length) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(compressed.length));
          return res.end(compressed);
        }
      } catch {
        // Fallback to uncompressed JSON
      }
      return origJson(body);
    };
    next();
  });

  // Global API rate-limiting + CSRF Origin check on mutating API calls
  app.use('/api', (req, res, next) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`api_global:${ip}`, 240, 60 * 1000)) {
      res.status(429).json({ error: 'Rate limit exceeded. Slow down requests and retry shortly.' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const origin = req.headers.origin;
      const reqHost = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
      const cfg = getServerDeploymentConfig();
      const allowedOrigins = buildAllowedOriginsSet({
        APP_URL: process.env.APP_URL,
        PUBLIC_URL: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL,
        CUSTOM_DOMAIN: process.env.CUSTOM_DOMAIN,
        ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
        dbCustomDomain: cfg.customDomain,
        dbPublicUrl: cfg.publicUrl,
      });
      const hasBearerAuth =
        typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
      const hasCookieSession =
        typeof req.headers.cookie === 'string' && req.headers.cookie.includes('vt_session=');
      const hasCustomHeader = Boolean(req.headers['x-requested-with']);
      const originDecision = isOriginAllowedForRequest({
        origin,
        host: reqHost,
        hasBearerAuth,
        allowedOrigins,
      });

      if (!originDecision.allowed || (hasCookieSession && !origin && !hasCustomHeader && !hasBearerAuth)) {
        res.status(403).json({ error: 'Cross-origin mutation blocked by security policy.' });
        return;
      }

      res.on('finish', () => {
        if (res.statusCode < 500) {
          triggerRemoteDbSync();
        }
      });
    }
    next();
  });

  // Android Digital Asset Links for Trusted Web Activity (APK) verification on custom domain
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const cfg = getServerDeploymentConfig();
    const fingerprints = (cfg.androidSha256 || '')
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const links = buildAndroidAssetLinks({
      packageName: cfg.androidPackageName || 'com.VibeTribeOfficial.app',
      sha256Fingerprints: fingerprints,
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.json(links);
  });

  // Public VIBE TRIBE Privacy Policy page & JSON endpoint
  app.get('/privacy-policy', (req, res) => {
    const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').toString().split(',')[0].trim();
    const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
    const origin = hostHeader ? `${proto}://${hostHeader}` : '';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderPrivacyPolicyHtml(origin));
  });

  app.get('/api/privacy-policy', (_req, res) => {
    res.json({
      appName: 'VIBE TRIBE',
      updatedAt: VIBE_TRIBE_PRIVACY_UPDATED,
      contactEmail: VIBE_TRIBE_PRIVACY_CONTACT_EMAIL,
      sections: PRIVACY_POLICY_SECTIONS,
    });
  });

  // Same-origin APK streamer (keeps Android WebView & in-app update inside app without opening Chrome)
  const extractDriveConfirmUrl = (html: string, baseUrl: string): string | null => {
    const formMatch = html.match(/<form[^>]+action=["']([^"']+)["']/i);
    const actionRaw = formMatch?.[1]?.replace(/&amp;/g, '&');
    if (actionRaw) {
      const target = new URL(actionRaw, baseUrl);
      const inputs = html.match(/<input[^>]+type=["']hidden["'][^>]*>/gi) || [];
      for (const tag of inputs) {
        const name = tag.match(/name=["']([^"']+)["']/i)?.[1];
        const value = tag.match(/value=["']([^"']*)["']/i)?.[1] ?? '';
        if (name) target.searchParams.set(name, value);
      }
      return target.toString();
    }
    const hrefRaw = html.match(/href=["']([^"']*confirm=[^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&');
    return hrefRaw ? new URL(hrefRaw, baseUrl).toString() : null;
  };

  const fetchApkStreamFollowRedirects = async (startUrl: string): Promise<Response | null> => {
    let currentUrl = startUrl;
    for (let hop = 0; hop < 8; hop++) {
      const upstream = await fetch(currentUrl, {
        redirect: 'manual',
        headers: {
          'User-Agent': 'VibeTribeOfficial-Updater/1.4',
          Accept: 'application/vnd.android.package-archive,application/octet-stream,*/*',
        },
      });
      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        const loc = upstream.headers.get('location');
        if (!loc) return null;
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      if (!upstream.ok) return null;
      const ctype = (upstream.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) {
        const html = (await upstream.text()).slice(0, 64_000);
        const nextUrl = extractDriveConfirmUrl(html, currentUrl);
        if (nextUrl && nextUrl !== currentUrl) {
          currentUrl = nextUrl;
          continue;
        }
        return null;
      }
      return upstream;
    }
    return null;
  };

  const resolveBundledApkPath = () => {
    const candidates = [
      path.resolve(process.cwd(), 'public', 'VIBE-TRIBE.apk'),
      path.resolve(process.cwd(), 'dist', 'VIBE-TRIBE.apk'),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  };

  const streamApkToClient = async (req: express.Request, res: express.Response, forceStream: boolean) => {
    const cfg = getServerDeploymentConfig();
    const bundledApk = resolveBundledApkPath();

    if (cfg.apkDownloadUrl) {
      const wantsSameOriginStream =
        forceStream ||
        req.query.stream === '1' ||
        /VibeTribeAPK|VibeTribeCode/i.test(String(req.headers['user-agent'] || '')) ||
        Boolean(req.headers['x-requested-with']);

      if (wantsSameOriginStream) {
        try {
          const upstream = await fetchApkStreamFollowRedirects(cfg.apkDownloadUrl);
          if (upstream?.body) {
            const len = upstream.headers.get('content-length');
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Disposition', 'attachment; filename="VibeTribeOfficial.apk"');
            res.setHeader('Cache-Control', 'no-store, no-cache');
            if (len) res.setHeader('Content-Length', len);
            const { Readable } = await import('node:stream');
            const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
            nodeStream.on('error', () => {
              if (!res.headersSent) {
                res.status(502).json({ error: 'APK stream interrupted.' });
              } else {
                res.destroy();
              }
            });
            res.on('close', () => {
              if (!res.writableEnded) {
                nodeStream.destroy();
              }
            });
            nodeStream.pipe(res);
            return;
          }
        } catch {
          // Fall back to bundled APK or redirect below
        }
      }
      res.redirect(302, cfg.apkDownloadUrl);
      return;
    }

    if (bundledApk) {
      res.download(bundledApk, 'VibeTribeOfficial.apk');
      return;
    }
    if (forceStream) {
      res.status(404).json({ error: 'APK binary is not uploaded yet.' });
      return;
    }
    res.redirect(302, '/?install=1');
  };

  app.get('/download-apk', (req, res) => {
    void streamApkToClient(req, res, false);
  });
  app.get('/api/apk/download', (req, res) => {
    void streamApkToClient(req, res, false);
  });
  app.get('/api/apk/stream', (req, res) => {
    void streamApkToClient(req, res, true);
  });

  const handlePromoVideoDownload = (_req: express.Request, res: express.Response) => {
    const candidates = [
      path.resolve(process.cwd(), 'public', 'vibe-tribe-promo-55s.mp4'),
      path.resolve(process.cwd(), 'dist', 'vibe-tribe-promo-55s.mp4'),
    ];
    const mp4Path = candidates.find((p) => fs.existsSync(p));
    if (mp4Path) {
      res.download(mp4Path, 'VIBE-TRIBE-Pro-Promo-55s.mp4');
      return;
    }
    res.status(404).json({ error: 'Promo video file not found.' });
  };
  app.get('/download-promo-video', handlePromoVideoDownload);
  app.get('/api/promo-video/download', handlePromoVideoDownload);

  const handlePromoVideo2Download = (_req: express.Request, res: express.Response) => {
    const candidates = [
      path.resolve(process.cwd(), 'public', 'vibe-tribe-promo-2-50s.mp4'),
      path.resolve(process.cwd(), 'dist', 'vibe-tribe-promo-2-50s.mp4'),
    ];
    const mp4Path = candidates.find((p) => fs.existsSync(p));
    if (mp4Path) {
      res.download(mp4Path, 'VIBE-TRIBE-Creator-Reel-2-50s.mp4');
      return;
    }
    res.status(404).json({ error: 'Promo video 2 file not found.' });
  };
  app.get('/download-promo-video-2', handlePromoVideo2Download);
  app.get('/api/promo-video/download-2', handlePromoVideo2Download);

  const UPTODOWN_ASSETS: Record<string, { file: string; downloadName: string; mime: string }> = {
    'screen-1.png': {
      file: 'uptodown-screen-1.png',
      downloadName: 'VIBE-TRIBE-Uptodown-Screenshot-1.png',
      mime: 'image/png',
    },
    'screen-2.png': {
      file: 'uptodown-screen-2.png',
      downloadName: 'VIBE-TRIBE-Uptodown-Screenshot-2.png',
      mime: 'image/png',
    },
    'screen-3.png': {
      file: 'uptodown-screen-3.png',
      downloadName: 'VIBE-TRIBE-Uptodown-Screenshot-3.png',
      mime: 'image/png',
    },
    'promo-video.mp4': {
      file: 'uptodown-promo-16x9.mp4',
      downloadName: 'VIBE-TRIBE-Uptodown-Promo-16x9.mp4',
      mime: 'video/mp4',
    },
  };

  app.get('/api/uptodown/asset/:asset', (req, res) => {
    const assetKey = String(req.params.asset || '').trim();
    const spec = UPTODOWN_ASSETS[assetKey];
    if (!spec) {
      res.status(404).json({ error: 'Uptodown media asset not found.' });
      return;
    }
    const candidates = [
      path.resolve(process.cwd(), 'public', 'uptodown', spec.file),
      path.resolve(process.cwd(), 'dist', 'uptodown', spec.file),
      path.resolve(process.cwd(), '.aistudio', 'artifacts', 'computer_use', spec.file),
    ];
    const resolved = candidates.find((p) => fs.existsSync(p));
    if (!resolved) {
      res.status(404).json({ error: 'Uptodown media file missing on server.' });
      return;
    }
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (req.query.download === '1') {
      res.download(resolved, spec.downloadName);
      return;
    }
    res.type(spec.mime);
    res.sendFile(resolved);
  });

  const resolveManualVideoFile = () => {
    const candidates = [
      path.resolve(process.cwd(), '.aistudio', 'artifacts', 'computer_use', 'vibe_tribe_user_manual_guide.mp4'),
      path.resolve(process.cwd(), '.aistudio', 'artifacts', 'computer_use', 'vibe_tribe_user_manual_guide.webm'),
      path.resolve(process.cwd(), 'public', 'VIBE-TRIBE-User-Manual.mp4'),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  };

  app.get('/stream-manual-video', (_req, res) => {
    const videoPath = resolveManualVideoFile();
    if (!videoPath) {
      res.status(404).json({ error: 'Manual video file not found.' });
      return;
    }
    res.sendFile(videoPath);
  });

  app.get('/download-manual-video', (_req, res) => {
    const videoPath = resolveManualVideoFile();
    if (!videoPath) {
      res.status(404).json({ error: 'Manual video file not found.' });
      return;
    }
    const ext = videoPath.endsWith('.webm') ? 'webm' : 'mp4';
    res.download(videoPath, `VIBE-TRIBE-User-Manual-Guide.${ext}`);
  });

  app.get('/manual-video', (_req, res) => {
    const videoPath = resolveManualVideoFile();
    if (!videoPath) {
      res.status(404).send('Manual video not found.');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>VIBE TRIBE — Personal App Usage Manual</title>
  <style>
    body{margin:0;min-height:100vh;background:#090714;color:#fff;font-family:system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}
    .card{width:100%;max-width:960px;background:#141028;border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,.6)}
    .top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
    h1{margin:0;font-size:18px}
    p{margin:4px 0 0;font-size:13px;color:#cbd5e1}
    .btn{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:12px;background:linear-gradient(90deg,#8b5cf6,#ec4899);color:#fff;text-decoration:none;font-size:13px;font-weight:700}
    video{width:100%;max-height:74vh;border-radius:14px;background:#000;display:block}
  </style>
</head>
<body>
  <div class="card">
    <div class="top">
      <div>
        <h1>VIBE TRIBE — App Usage Manual (Personal Guide)</h1>
        <p>Sign Up · Email OTP · Home/Camera · Reels · Pro Chats · Photo Zoom/Video · Logout</p>
      </div>
      <a class="btn" href="/download-manual-video">Download Video (.MP4)</a>
    </div>
    <video controls playsinline autoplay src="/stream-manual-video"></video>
  </div>
</body>
</html>`);
  });

  app.get('/api/app-version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const cfg = getServerDeploymentConfig();
    const hasBundledApk = Boolean(resolveBundledApkPath());
    const apkDownloadReady = Boolean(cfg.apkDownloadUrl || hasBundledApk);
    res.json({
      buildId: serverBuildInfo.buildId,
      builtAt: serverBuildInfo.builtAt,
      mode: isProd ? 'production' : 'development',
      apkVersionCode: LATEST_ANDROID_APK_VERSION_CODE,
      apkVersionName: LATEST_ANDROID_APK_VERSION_NAME,
      apkDownloadReady,
      apkDownloadUrl: apkDownloadReady ? '/download-apk' : '',
    });
  });

  app.head('/api/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(200).end();
  });

  app.get('/api/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.json({ ok: true, ts: Date.now() });
  });

  app.get('/api/health', (_req, res) => {
    const cfg = getServerDeploymentConfig();
    const persistence = getPersistenceStatus();
    res.json({
      ok: true,
      service: 'VIBE TRIBE',
      mode: isProd ? 'production' : 'development',
      buildId: serverBuildInfo.buildId,
      customDomain: cfg.customDomain || null,
      publicUrl: cfg.publicUrl || null,
      apkDownloadReady: Boolean(cfg.apkDownloadUrl || resolveBundledApkPath()),
      persistence: {
        mode: persistence.mode,
        connected: persistence.connected,
        lastSyncedAt: persistence.lastSyncedAt,
      },
      memoryMb: summarizeMemoryMb(process.memoryUsage()),
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/social', socialRouter);
  app.use('/api/stories', storiesRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/owner', ownerRouter);
  app.use('/api/groups', groupsRouter);
  app.use('/api/push', pushRouter);
  app.use('/api/music', musicRouter);
  app.use('/api/e2ee', e2eeRouter);
  app.use('/api/ig', instagramRouter);
  app.use('/api/vibe', vibeUniqueRouter);

  // One-time startup safeguard: encrypt any legacy plaintext phone numbers & WhatsApp bindings at rest
  try {
    const legacyUsers = db
      .prepare("SELECT id, phone_e164, phone_hash, phone_enc, social_bindings_json FROM users WHERE (phone_e164 IS NOT NULL AND phone_e164 != '') OR social_bindings_json LIKE '%\"whatsapp\"%'")
      .all() as Array<{ id: string; phone_e164: string | null; phone_hash: string | null; phone_enc: string | null; social_bindings_json: string }>;
    const updPhone = db.prepare('UPDATE users SET phone_hash = ?, phone_enc = ?, phone_e164 = NULL WHERE id = ?');
    const updBindings = db.prepare('UPDATE users SET social_bindings_json = ? WHERE id = ?');
    let migrated = 0;
    for (const u of legacyUsers) {
      if (u.phone_e164 && u.phone_e164.startsWith('+')) {
        const h = u.phone_hash || computePhoneHash(u.phone_e164);
        const enc = u.phone_enc || encryptPhone(u.phone_e164);
        updPhone.run(h, enc, u.id);
        migrated++;
      }
      if (u.social_bindings_json && u.social_bindings_json.includes('"whatsapp"')) {
        try {
          const parsed = JSON.parse(u.social_bindings_json) as Record<string, string>;
          if (parsed.whatsapp && parsed.whatsapp.startsWith('https://')) {
            parsed.whatsapp_enc = encryptSecret(parsed.whatsapp);
            delete parsed.whatsapp;
            updBindings.run(JSON.stringify(parsed), u.id);
            migrated++;
          }
        } catch {
          // Ignore malformed JSON
        }
      }
    }
    if (migrated > 0) triggerRemoteDbSync(400);
  } catch {
    // Non-fatal
  }

  // Unknown API route 404 (never fall through to HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // API error handler (multer errors, etc.)
  app.use('/api', (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(400).json({ error: err.message || 'Invalid API request.' });
  });

  const httpServer = http.createServer(app);
  // Prevent premature 502 disconnects behind reverse proxies (Back4App / Cloudflare)
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  attachWebSocketServer(httpServer);

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer, path: '/__vite_hmr' },
        ws: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        maxAge: '1d',
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('sw-push.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('app-version.json')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(mp4|mp3|png|jpg|jpeg|webp|svg|ico)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error('HTTP server error:', err.message);
    if (err.code === 'EADDRINUSE') {
      process.exit(1);
    }
  });

  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  let keepAliveWarmupTimer: ReturnType<typeof setTimeout> | null = null;
  let paymentEmailPollTimer: ReturnType<typeof setInterval> | null = null;
  let walCheckpointTimer: ReturnType<typeof setInterval> | null = null;

  httpServer.listen(port, host, () => {
    console.log(`VIBE TRIBE standalone server [${isProd ? 'production' : 'development'}] listening on http://${host}:${port}`);

    // Keep SQLite WAL file compact so low-RAM containers never bloat memory/disk
    walCheckpointTimer = setInterval(() => {
      try {
        db.exec('PRAGMA wal_checkpoint(PASSIVE);');
      } catch {
        // Ignore transient busy WAL checkpoint
      }
    }, 10 * 60 * 1000);
    walCheckpointTimer.unref();

    paymentEmailPollTimer = setInterval(() => {
      try {
        const pendingRow = db
          .prepare("SELECT COUNT(*) as c FROM transactions WHERE status IN ('pending', 'pending_approval')")
          .get() as { c: number } | undefined;
        if (pendingRow && pendingRow.c > 0) {
          void scanGmailPaymentInboxNow(false).catch(() => {});
        }
      } catch {
        // Ignore transient poll error
      }
    }, 60_000);
    paymentEmailPollTimer.unref();

    if (isProd && process.env.ENABLE_KEEP_ALIVE === 'true') {
      const cfg = getServerDeploymentConfig();
      const pingTargets = buildKeepAlivePingTargets({
        renderExternalUrl: process.env.RENDER_EXTERNAL_URL,
        publicUrl: process.env.PUBLIC_URL || cfg.publicUrl,
        customDomain: process.env.CUSTOM_DOMAIN || cfg.customDomain,
      });
      if (pingTargets.length > 0) {
        const pingAll = () => {
          for (const target of pingTargets) {
            fetch(target, {
              method: 'HEAD',
              headers: { 'Cache-Control': 'no-cache' },
              signal: AbortSignal.timeout(15_000),
            }).catch(() => {});
          }
        };
        keepAliveWarmupTimer = setTimeout(pingAll, KEEP_ALIVE_WARMUP_MS);
        keepAliveWarmupTimer.unref();
        keepAliveTimer = setInterval(pingAll, KEEP_ALIVE_INTERVAL_MS);
        keepAliveTimer.unref();
      }
    }
  });

  const shutdown = () => {
    if (keepAliveWarmupTimer) {
      clearTimeout(keepAliveWarmupTimer);
      keepAliveWarmupTimer = null;
    }
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    if (paymentEmailPollTimer) {
      clearInterval(paymentEmailPollTimer);
      paymentEmailPollTimer = null;
    }
    if (walCheckpointTimer) {
      clearInterval(walCheckpointTimer);
      walCheckpointTimer = null;
    }
    httpServer.close(async () => {
      try {
        await shutdownRemotePersistence(db, DB_FILE_PATH);
      } catch {
        // Ignore
      }
      try {
        db.close();
      } catch {
        // Ignore
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 7000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled promise rejection prevented crash:', reason instanceof Error ? reason.message : String(reason));
});
process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception prevented crash:', err?.message || err);
});

startServer();
