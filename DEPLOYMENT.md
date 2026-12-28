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

### Option B: Render Free Tier (1-Click Blueprint via `render.yaml`)
1. Push this repository to GitHub (via AI Studio **GitHub** button or `git push`).
2. In **dashboard.render.com**, click **New → Blueprint** (or **New → Web Service** using Docker), select this repo, and Render reads `render.yaml` automatically (`region: singapore`, `healthCheckPath: /api/health`, `ENABLE_KEEP_ALIVE=false`, `--max-old-space-size=384` for Render's 512 MB RAM).
3. Add your permanent **PostgreSQL `DATABASE_URL`** (free **Neon.tech** or **Supabase** — never let Render free DB expire after 30 days) so all users, posts, chats, payments, and uploaded media stay safe across restarts/redeploys.
4. Keep **auto-ping / keep-alive OFF** and put **Cloudflare (Free)** in front of `vibetribeofficial.in` so static images/videos are cached and you stay comfortably within Render's 5 GB/month free bandwidth.
5. If shifting data from Back4App or an old backup, open **Owner Panel → Server & APK → Data Backup & Old Data Migration** and upload your `.db` backup or pull from your old Postgres URL.
*(Note: On Render Free Tier, monthly bandwidth resets automatically on the 1st of every month.)*

### Option C: Local Docker / Other Cloud Containers (Back4App, Zeabur, VPS Docker)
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
