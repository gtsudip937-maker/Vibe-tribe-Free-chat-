import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { db, DB_FILE_PATH, getPersistenceStatus, getServerDeploymentConfig, triggerRemoteDbSync } from './server/db.ts';
import { shutdownRemotePersistence } from './server/persistence.ts';
import { attachWebSocketServer } from './server/ws.ts';
import { authRouter } from './server/routes/auth.ts';
import { socialRouter } from './server/routes/social.ts';
import { storiesRouter } from './server/routes/stories.ts';
import { mediaRouter } from './server/routes/media.ts';
import { chatRouter } from './server/routes/chat.ts';
import { paymentsRouter, razorpayWebhookHandler } from './server/routes/payments.ts';
import { ownerRouter } from './server/routes/owner.ts';
import { groupsRouter } from './server/routes/groups.ts';
import { pushRouter } from './server/routes/push.ts';
import { musicRouter } from './server/routes/music.ts';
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
        PUBLIC_URL: process.env.PUBLIC_URL,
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
        PUBLIC_URL: process.env.PUBLIC_URL,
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
      packageName: cfg.androidPackageName || 'com.vibetribe.app',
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

  // Permanent Android APK Download endpoint (redirects to Owner-configured APK URL, bundled file, or instant mobile install guide)
  const handleApkDownload = (_req: express.Request, res: express.Response) => {
    const cfg = getServerDeploymentConfig();
    if (cfg.apkDownloadUrl) {
      res.redirect(302, cfg.apkDownloadUrl);
      return;
    }
    const bundledApk = path.resolve(process.cwd(), 'public', 'VIBE-TRIBE.apk');
    if (fs.existsSync(bundledApk)) {
      res.download(bundledApk, 'VIBE-TRIBE.apk');
      return;
    }
    res.redirect(302, '/?install=1');
  };
  app.get('/download-apk', handleApkDownload);
  app.get('/api/apk/download', handleApkDownload);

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
    const hasBundledApk = fs.existsSync(path.resolve(process.cwd(), 'public', 'VIBE-TRIBE.apk'));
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
      apkDownloadReady: Boolean(cfg.apkDownloadUrl),
      persistence: {
        mode: persistence.mode,
        connected: persistence.connected,
        lastSyncedAt: persistence.lastSyncedAt,
      },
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

  // Unknown API route 404 (never fall through to HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // API error handler (multer errors, etc.)
  app.use('/api', (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(400).json({ error: err.message || 'Invalid API request.' });
  });

  const httpServer = http.createServer(app);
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
        maxAge: '1h',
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

  httpServer.listen(port, host, () => {
    console.log(`VIBE TRIBE standalone server [${isProd ? 'production' : 'development'}] listening on http://${host}:${port}`);

    if (isProd) {
      const cfg = getServerDeploymentConfig();
      const rawKeepAliveUrl = (process.env.RENDER_EXTERNAL_URL || cfg.publicUrl || '').trim();
      try {
        if (rawKeepAliveUrl) {
          const parsedUrl = new URL(rawKeepAliveUrl);
          const h = parsedUrl.hostname.toLowerCase();
          const isPublicHttps =
            parsedUrl.protocol === 'https:' &&
            h !== 'localhost' &&
            h !== '127.0.0.1' &&
            !h.startsWith('10.') &&
            !h.startsWith('192.168.') &&
            !h.endsWith('.local');
          if (isPublicHttps) {
            const pingTarget = `${parsedUrl.origin}/api/ping`;
            keepAliveTimer = setInterval(() => {
              fetch(pingTarget, { method: 'GET', headers: { 'Cache-Control': 'no-cache' } }).catch(() => {});
            }, 9 * 60 * 1000);
            keepAliveTimer.unref();
          }
        }
      } catch {
        // Ignore invalid keep-alive URL
      }
    }
  });

  const shutdown = () => {
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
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

startServer();
