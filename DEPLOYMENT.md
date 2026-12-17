# VIBE TRIBE — Standalone Custom-Domain Server & Android APK Guide

This codebase runs **100% independently** on your own domain and server without any dependency on Google AI Studio.

---

## 1. Run Your Own Separate Server + Custom Domain (Automatic 24/7)

### Option A: One-Command Ubuntu/Debian VPS Setup (with Free HTTPS SSL)
1. Point your domain's DNS (`A` record for `@` and `www`) to your VPS IP address.
2. Upload/clone this project to `/opt/vibetribe` on your VPS.
3. Run:
   ```bash
   sudo bash deploy/setup-vps.sh vibetribeofficial.in gtsudip937@gmail.com
   ```
   This automatically installs Node.js 22, builds the standalone frontend (`dist/`) + backend (`dist-server/server.mjs`), configures **Nginx** (including `/ws` WebSocket chat/calls and 50 MB uploads), issues a free **HTTPS SSL certificate**, and enables a **systemd service** so your server runs 24/7 and auto-restarts on reboot.
4. Edit `/opt/vibetribe/.env` anytime if you want to add `SMTP_HOST` / `RESEND_API_KEY` or `RAZORPAY_KEY_ID`, then restart:
   ```bash
   sudo systemctl restart vibetribe
   ```

### Option B: Zeabur Free Plan (Zero Credit Card — Recommended Free Host)
1. Push this repository to GitHub (via AI Studio **GitHub** button or `git push`).
2. Create a free PostgreSQL database on **Neon.tech** or **Supabase** (no credit card required) and copy its `DATABASE_URL` connection string so user accounts, chats, payments, and media persist permanently across Zeabur container restarts/redeploys.
3. Log into **zeabur.com** with GitHub → **Create Project** → **Deploy New Service** → **Git** → select this repository. Zeabur automatically detects the root `Dockerfile` on port `3000`.
4. Add these **Environment Variables** in the Zeabur service:
   - `NODE_ENV=production`
   - `PORT=3000`
   - `HOST=0.0.0.0`
   - `DATA_DIR=/app/data`
   - `APP_URL=https://vibetribeofficial.in`
   - `PUBLIC_URL=https://vibetribeofficial.in`
   - `CUSTOM_DOMAIN=vibetribeofficial.in`
   - `ALLOWED_ORIGINS=https://vibetribeofficial.in,https://www.vibetribeofficial.in`
   - `OWNER_EMAIL=gtsudip937@gmail.com`
   - `DATABASE_URL=<your-neon-or-supabase-postgres-url>`
5. In Zeabur **Domains**, generate a `.zeabur.app` domain first to test, then add `vibetribeofficial.in` and update your DNS CNAME/A records (if using **Cloudflare**, keep SSL/TLS mode on **Full** — not Full Strict — and proxy enabled to save server bandwidth).

### Option C: Local Docker / Other Cloud Containers (Back4App, Render, VPS Docker)
```bash
cp .env.example .env
# Edit .env with your APP_URL=https://vibetribeofficial.in and CUSTOM_DOMAIN=vibetribeofficial.in
docker compose up -d --build
```
All user data, SQLite DB (`vibe-tribe.db`), and uploads persist inside the `/app/data` Docker volume.
On free ephemeral hosts, always set `DATABASE_URL` (from Neon or Supabase PostgreSQL) so accounts, chats, settings, and uploaded media automatically restore across restarts and redeploys.

### Option D: Local / Manual Standalone Production Start
```bash
npm ci
npm run build:standalone
NODE_ENV=production PORT=3000 node dist-server/server.mjs
```

---

## 2. Build the VIBE TRIBE Android `.apk` (`android-apk/`, Package Name: `VibeTribeOfficial`)

A complete native Android project is included in `android-apk/` with:
- VIBE TRIBE app icon & dark launch theme
- Full-screen Reels, Camera & Microphone permissions (WebRTC calls + Snap Studio)
- File picker (Photo, Video, PDF, Document uploads in Chats & Posts)
- Native UPI intent support (`upi://`, Paytm, GPay, PhonePe)

### Easiest Way (Zero Android Studio Install — GitHub Actions)
1. Push this repo to GitHub.
2. Open the **Actions** tab -> **Build VIBE TRIBE Android APK** -> **Run workflow**.
3. Enter your custom domain URL (`https://vibetribeofficial.in/?autostart=1`) and package ID (`com.VibeTribeOfficial.app`).
4. Download the compiled `VIBE-TRIBE-android-apk` `.apk` artifact directly!

### Build Locally with Android Studio / Gradle
1. Update `VIBE_TRIBE_URL` in `android-apk/gradle.properties` to `https://vibetribeofficial.in/?autostart=1` and `VIBE_TRIBE_APP_ID=com.VibeTribeOfficial.app`.
2. Open `android-apk/` in Android Studio **or** run:
   ```bash
   cd android-apk
   gradle assembleDebug
   ```
   The output `.apk` is generated at `android-apk/app/build/outputs/apk/debug/VibeTribeOfficial-debug.apk`.
   For Play Store / signed release `.apk`, run `Build -> Generate Signed Bundle / APK` in Android Studio and paste your signing SHA-256 fingerprint into **Owner Dashboard -> Server & APK**.
