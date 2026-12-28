# Render Free Plan 24×7 Pure Month Setup (VIBE TRIBE)

## Important Free Plan Math (Zero Stop Strategy)
- **Render Free Allowance:** `750 hours / month` (per workspace)
- **Full 31-day Month:** `31 × 24 = 744 hours`
- **Result:** **1 single** Render Free Web Service pura month (`24×7`) bina limit cross kiye chal sakta hai (`744 ≤ 750 hrs`) — bas neeche diye 4 rules follow karo:

1. **Sirf 1 Free Web Service Rakho**
   - Same Render account me agar 2nd free web service chalu karoge to 750 hrs aadhe month me khatam ho jayenge aur Render dono band kar dega.
2. **External Free Pinger Lagao (15-min Sleep Band)**
   - Render free plan 15 min idle hone par so jata hai.
   - **Best Free Option #1 — [cron-job.org](https://cron-job.org)** (100% Free, exact timer):
     - URL: `https://vibetribeofficial.in/api/ping` (ya aapka `https://<app>.onrender.com/api/ping`)
     - Method: `GET` ya `HEAD`
     - Schedule: **Every 10 minutes**
   - **Best Free Option #2 — [UptimeRobot](https://uptimerobot.com)** (100% Free):
     - Monitor Type: `HTTP(s)`
     - URL: `https://vibetribeofficial.in/api/ping`
     - Interval: **5 minutes**
   - `/api/ping` ultra-lightweight hai (no database query, tiny response, `HEAD` & `GET` dono supported), isliye bandwidth/RAM waste nahi hota.
   - Repo me `.github/workflows/render-keepalive.yml` bhi ready hai (sirf **public repo** ke liye `ENABLE_GH_KEEPALIVE=true` set karein; private repo par cron-job.org / UptimeRobot hi best hai).
3. **Zero Data Loss — Free PostgreSQL `DATABASE_URL` Connect Karo**
   - Render Free par local disk har redeploy/restart par reset ho jata hai.
   - Render Environment Variables me **Neon** ya **Supabase** (free tier) ka `DATABASE_URL` daal do.
   - Server startup par 4 retries ke saath sara data auto-restore hota hai.
   - **Data-Wipe Protection:** Agar startup par DB temporarily unreachable ho, to server kabhi bhi remote database ko empty DB se overwrite nahi karega.
   - **Rolling Backup:** Har 10 min me overwrite se pehle ek automatic `backup_prev` snapshot safe save hota hai.
   - Shutdown (`SIGTERM`/`SIGINT`) par pending writes turant flush hote hain.
4. **Bandwidth, DB Quota & Build Limit Protection (Already Configured)**
   - Built-in gzip compression (`>= 1 KB` JSON responses) Render outbound bandwidth ~70% bachata hai.
   - Hidden browser tabs par background polling pause hota hai (5 min interval sirf active tab par).
   - Remote DB snapshot sync batched hai (8s debounce / 30s max) taaki Neon/Supabase free quota pura month chale.
   - `render.yaml` me `NODE_OPTIONS=--max-old-space-size=384` (Render Free 512MB RAM safe) aur `healthCheckPath: /api/ping` (`HEAD`/`GET`, zero DB query) already set hai.
   - **Tip (Build Minutes):** Render Free 500 build minutes/month deta hai — chhote-chhote edits baar-baar push karne ki jagah ek saath push karo taaki build minutes khatam na hon.
   - **Dual-Layer Never-Sleep:** `render.yaml` me `ENABLE_KEEP_ALIVE=true` already ON hai (har 8 min zero-body `HEAD /api/ping` self-ping). Iske saath `cron-job.org` ya `UptimeRobot` lagane se agar Render kabhi restart bhi kare to server turant external ping se wapas jaag jayega.
