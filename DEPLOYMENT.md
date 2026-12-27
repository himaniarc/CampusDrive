# CampusDrive — Free-Tier Deployment Guide

Follow these steps using **your own accounts** (no credit/debit card required on any platform).

---

## Step 1: Supabase Free (Database, Auth & Private Storage)

1. Sign up at [supabase.com](https://supabase.com) with your college email (no card required).
2. Create a new project (choose **Free** plan, region **South Asia / Mumbai** or **Singapore**).
3. Open **SQL Editor** → **New query** and execute:
   - First: [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql)
   - Second: [`supabase/migrations/002_rls_and_storage.sql`](./supabase/migrations/002_rls_and_storage.sql)
4. Verify in **Storage** that the bucket `campusdrive-vault` exists and shows **Private** (`public = false`).
5. Copy these values from **Project Settings → API**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY` (publishable/anon key)
   - `SUPABASE_SERVICE_ROLE_KEY` (**SECRET — backend only!**)

---

## Step 2: Public GitHub Repository

1. Create a **public** repository named `CampusDrive` under your own GitHub account.
2. Push your code (never commit `.env` files — `.gitignore` already excludes them):
   ```bash
   cd CampusDrive
   git init
   git branch -M main
   git add .
   git commit -m "feat: initial CampusDrive multi-tenant SaaS vault"
   git remote add origin https://github.com/YOUR_USERNAME/CampusDrive.git
   git push -u origin main
   ```
   > Tip: For steady commit history marks, commit incrementally as you test/customize!

---

## Step 3: Render Free (Backend Express API)

1. Sign up at [render.com](https://render.com) with GitHub (no card required).
2. Click **New → Blueprint** (uses `render.yaml`) or **New → Web Service** connected to your public `CampusDrive` repo:
   - **Plan:** `Free`
   - **Build Command:** `npm --prefix backend install && npm --prefix backend run build`
   - **Start Command:** `npm --prefix backend run start`
   - **Health Check Path:** `/health`
3. Add these **Environment Variables** in Render:
   - `NODE_ENV` = `production`
   - `ROLL_NO` = `YOUR_ACTUAL_ROLL_NUMBER`
   - `SUPABASE_URL` = *(from Step 1)*
   - `SUPABASE_ANON_KEY` = *(from Step 1)*
   - `SUPABASE_SERVICE_ROLE_KEY` = *(from Step 1)*
   - `BACKEND_PUBLIC_URL` = `https://<your-render-service>.onrender.com`
   - `FRONTEND_URL` = `https://<your-vercel-app>.vercel.app` *(update after Step 4)*
   - `CORS_ALLOWED_ORIGINS` = `https://<your-vercel-app>.vercel.app` *(update after Step 4)*
   - Note: Render automatically sets `RENDER_GIT_COMMIT`, so `GET /health` returns your exact deployed commit hash!
4. Deploy and verify `https://<your-render-service>.onrender.com/health` returns JSON with your real `roll_no`, `"problem": 3`, and 7-char `commit` hash.

---

## Step 4: Vercel Hobby (Frontend React App)

1. Sign up at [vercel.com](https://vercel.com) with GitHub (Hobby free plan, no card required).
2. Import your `CampusDrive` repository:
   - **Root Directory:** `frontend` *(Wait: because `frontend/` imports `../../src/config/systemConfig.ts`, leave Root Directory as `.` repo root!)*
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm --prefix frontend install && npm --prefix frontend run build`
   - **Output Directory:** `frontend/dist`
3. Add these **Environment Variables** (NO service-role key!):
   - `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com`
   - `VITE_SUPABASE_URL` = *(from Step 1)*
   - `VITE_SUPABASE_ANON_KEY` = *(from Step 1)*
4. Deploy! Copy your live Vercel URL and paste it into Render's `FRONTEND_URL` and `CORS_ALLOWED_ORIGINS`, then trigger one quick redeploy on Render.

---

## Step 5: Final Pre-Submission Checklist

- [ ] Test signup (Tenant A owner + Tenant B owner + Member joining via invite code).
- [ ] Test uploading PDF/PNG/JPG/DOCX and confirm rejection of `.txt` / fake PDF.
- [ ] Test 15 MB quota rejection message with exact MB numbers and immediate free-up on delete.
- [ ] Test uploading same filename 4 times → only 3 latest versions kept → restore old version.
- [ ] Test expiring share link `GET /s/:token` (works before 10 min; returns HTTP 410 after expiry or revoke).
- [ ] Test cross-tenant isolation using two browser profiles or curl with swapped file/tenant IDs.
- [ ] Update `README.md` Section 1 (name/roll no/section), Section 7 (live URLs + unlisted demo video), and Section 8 (declaration).
- [ ] Stop pushing/redeploying after the hackathon deadline so `/health` commit stays before the deadline!
- [ ] Open the app once a day for 7 days after submission so Render Free / Supabase Free do not pause.
