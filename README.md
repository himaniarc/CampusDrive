# CampusDrive

## 1. Project Overview

- **Project Name:** CampusDrive
- **Student Name:** Himani Rishi
- **University Roll Number:** `YOUR_ROLL_NUMBER`
- **Section:** `YOUR_SECTION` (e.g., CSE 1 / CSE 2 / CSE 3 / CSE AIML / CSE DS)
- **Problem Chosen:** 3 – CampusDrive (ABES Cloud Hackathon 2026 · Fundamental Cloud Computing, 25VA302)
- **Summary (13 words):** Multi-tenant cloud file vault for ABES clubs with quotas, versioning, and expiring links.

---

## 2. System Parameters

All fixed hackathon parameters are defined in a single configuration file so they can be inspected or modified in one place (including during the viva live-change check):

**Configuration File:** [`src/config/systemConfig.ts`](./src/config/systemConfig.ts)

Both the Express backend (`backend/src/*`) and the React frontend (`frontend/src/*`) import directly from `src/config/systemConfig.ts`. Nothing is hardcoded across routes or components.

| Parameter | Value | Enforcement |
|---|---|---|
| Storage quota per tenant | **15 MB** (`15,728,640` bytes) | Calculated authoritatively from all stored unique version blobs in PostgreSQL; rejects uploads exceeding quota with exact MB figures (`HTTP 413`). |
| Share-link expiry | **10 minutes** (`600,000` ms) | Validated server-side on `GET /s/:token`; returns `HTTP 410 Gone` after expiry or revocation. |
| Versions kept per file | **3** | Uploading an existing filename creates a new version; older versions beyond the latest 3 are automatically deleted along with orphaned storage blobs. |
| Allowed file types | **PDF, PNG, JPG, DOCX** | Validated by extension, MIME type, **and** binary magic-byte header (`%PDF-`, PNG signature, JPEG `FF D8 FF`, DOCX ZIP `PK`). Everything else is rejected (`HTTP 400`). |

---

## 3. Technical Architecture

![CampusDrive Technical Cloud Architecture](./docs/architecture.png)

*(Also available as a printable PDF: [`docs/architecture.pdf`](./docs/architecture.pdf))*

### Stack Layers, Hosting & Cloud Service Models

| Layer | Technology | Where It Runs | Cloud Service Model | Why This Model |
|---|---|---|---|---|
| **Overall Application** | CampusDrive Web App | Browser over HTTPS | **SaaS** | Multiple ABES clubs/departments (tenants) share one deployment with isolated data, quotas, and roles—no installation needed. |
| **Frontend (UI)** | React 19 + Vite + TypeScript + Tailwind CSS | **Vercel Hobby** (Global Edge CDN) | **PaaS** | Managed build pipeline, automatic HTTPS, and CDN hosting with zero server patching or VM administration. |
| **Backend (REST API)** | Node.js 22 + Express + TypeScript | **Render Free** (Stateless Web Service) | **PaaS** | Deploys directly from GitHub. Because uploads use `multer.memoryStorage()` and stream straight to Supabase Storage, container restarts lose zero data. |
| **Database & Auth** | PostgreSQL 15 + Row Level Security + Auth | **Supabase Free** | **BaaS / DBaaS** (managed SaaS database) | Managed relational schema, UUID keys, Auth JWTs, and Row Level Security policies enforce tenant isolation at the database layer without managing Postgres VMs. |
| **Object Storage** | Private Bucket (`campusdrive-vault`, `public = false`) | **Supabase Storage Free** | **Object Storage (Cloud Storage / BaaS)** | Files are stored as immutable objects at `{tenant_id}/blobs/{sha256_hash}.{ext}`, never on the backend's ephemeral local disk. |
| **Version Control** | Git Repository | **GitHub** (Public repo) | **SaaS** | Hosts source code, tracks commit history, and triggers automated Render/Vercel builds. |

### Row Level Security (RLS) Summary

SQL migrations live in [`supabase/migrations/`](./supabase/migrations/):

- `001_initial_schema.sql` — Creates `profiles`, `tenants`, `tenant_members`, `invite_codes`, `files`, `file_versions`, `share_links`, `activity_logs`, and `usage_snapshots`.
- `002_rls_and_storage.sql` — Enables RLS on **all 9 tables** and configures the private `campusdrive-vault` bucket (`public = false`, 15 MB ceiling, restricted MIME types).

Key security design:
1. `SECURITY DEFINER` helper functions `public.is_tenant_member(tenant_id)` and `public.is_tenant_owner(tenant_id)` prevent recursive RLS errors while verifying membership against `auth.uid()`.
2. The Express backend resolves `tenant_id` and `role` **exclusively from PostgreSQL** using the authenticated user's Supabase JWT—client-supplied `tenant_id` values are never trusted.
3. Cross-tenant file ID probes return `HTTP 404` (avoiding resource existence leaks) and cross-tenant tenant ID probes return `HTTP 403`.
4. `SUPABASE_SERVICE_ROLE_KEY` lives **only** in backend environment variables and is never bundled into the React frontend.
5. Storage policies restrict direct reads/writes to `{tenant_id}/...` folder prefixes matching the authenticated user's tenant. Private files are never served via permanent public URLs; browser previews use 60-second signed URLs.

---

## 4. Proof of Zero Cost

Every service used in CampusDrive runs strictly on a permanently free tier:

| Service | Plan Used | Free-Tier Allowance | Cost |
|---|---|---|---|
| **Vercel** (Frontend) | Hobby | Personal/non-commercial projects; ~100 GB bandwidth/month | ₹0 / $0 |
| **Render** (Backend API) | Free Web Service | 750 free instance hours/month (sleeps after 15 min idle) | ₹0 / $0 |
| **Supabase** (Postgres + Auth + Storage) | Free | 2 projects, 500 MB PostgreSQL, 1 GB Storage, 5 GB egress | ₹0 / $0 |
| **GitHub** (Source Code) | Free Public Repo | Unlimited public repositories and commits | ₹0 / $0 |

> **Zero-Cost Declaration:** No credit card or debit card was entered on any platform, and no paid plan, free trial requiring payment details, or pay-as-you-go billing account was started for this project.

---

## 5. Scaling to 800 Users

If **800 ABES students** open and use CampusDrive simultaneously (e.g., during fest registration or an exam notice release):

1. **What happens first / first bottleneck:**
   - **Render Free backend instance** (single shared CPU / 512 MB RAM container, cold-start wake time ~30–60s after idle) will saturate first—especially because file uploads and downloads currently buffer bytes through Express memory (`multer.memoryStorage()`), and concurrent 5–15 MB uploads would exhaust RAM quickly.
   - **Second bottleneck:** **Supabase Free PostgreSQL direct connection limits** (~60 direct connections on the free nano tier) under bursts of authenticated requests and metadata queries.
   - **Third bottleneck:** **Supabase Storage free quota & egress** (1 GB total storage / 5 GB monthly egress): if 800 students represent 70+ active clubs all hitting their 15 MB quota, total storage would reach `70 × 15 MB = 1.05 GB`, surpassing the free 1 GB tier.
2. **How elasticity & architectural changes handle 800+ concurrent users:**
   - **Horizontal scaling / auto-scaling compute:** Because the Express API is **completely stateless** (no sessions in RAM, no files on disk), we can scale out behind a load balancer from 1 container to *N* replicas automatically on CPU/memory thresholds—or deploy the API routes as **serverless functions** (auto-scaling to zero when idle and bursting on demand).
   - **Direct-to-Storage presigned uploads:** For high upload concurrency, switch from proxying binary bytes through Node.js RAM to issuing short-lived presigned upload URLs so clients transfer files directly to object storage while Express validates metadata and updates quota atomically.
   - **Database connection pooling:** Route backend queries through **PgBouncer / Supabase Transaction Pooler (port 6543)** so hundreds of stateless API workers multiplex over a small pool of PostgreSQL connections.
   - **Caching & read replicas:** Place a CDN in front of public/signed reads and add Redis for rate limiting, short-TTL quota caching, and token validation.
   - **Object storage elasticity:** Object storage scales horizontally by design—upgrading storage capacity does not require migrating application code or disk volumes.

---

## 6. Setup and API

### Local Installation Steps

**Prerequisites:** Node.js `>= 20`, a free [Supabase](https://supabase.com) project.

1. **Clone the repository**
   ```bash
   git clone https://github.com/himaniarc/CampusDrive.git
   cd CampusDrive
   ```

2. **Initialize Supabase Database & Storage**
   - Create a free project in Supabase (no card required).
   - Open **SQL Editor** and run [`supabase/migrations/001_initial_schema.sql`](./supabase/migrations/001_initial_schema.sql), then [`supabase/migrations/002_rls_and_storage.sql`](./supabase/migrations/002_rls_and_storage.sql).
   - Confirm the private bucket `campusdrive-vault` (`public = false`) appears under **Storage**.

3. **Install dependencies**
   ```bash
   npm run install:all
   ```

4. **Configure environment variables**
   - Copy `backend/.env.example` to `backend/.env` and fill in your Supabase keys and `ROLL_NO`.
   - Copy `frontend/.env.example` to `frontend/.env` and fill in `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.

5. **Run locally**
   ```bash
   # Terminal 1 (Backend on http://localhost:4000)
   npm run dev:backend

   # Terminal 2 (Frontend on http://localhost:5173)
   npm run dev:frontend
   ```

6. **Run automated tests & production build**
   ```bash
   npm test
   npm run build
   ```

### Environment Variables (from `.env.example`)

| Scope | Variable Name | Purpose |
|---|---|---|
| Backend | `PORT` | HTTP port (`4000` locally; Render sets automatically) |
| Backend | `NODE_ENV` | `development` or `production` |
| Backend | `ROLL_NO` | Returned in `GET /health` |
| Backend | `COMMIT_HASH` | Optional override; Render auto-populates `RENDER_GIT_COMMIT` |
| Backend | `FRONTEND_URL` | Deployed Vercel frontend origin |
| Backend | `CORS_ALLOWED_ORIGINS` | Comma-separated allowed browser origins |
| Backend | `BACKEND_PUBLIC_URL` | Public URL of backend used when building `/s/:token` share links |
| Backend | `SUPABASE_URL` | Supabase project URL |
| Backend | `SUPABASE_ANON_KEY` | Supabase public anon key (used for password sign-in) |
| Backend | `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** key for authoritative quota/storage/share operations |
| Frontend | `VITE_API_BASE_URL` | Deployed Render backend base URL |
| Frontend | `VITE_SUPABASE_URL` | Supabase project URL (public) |
| Frontend | `VITE_SUPABASE_ANON_KEY` | Supabase public anon key (never service role!) |

### REST API Endpoints

All private endpoints require `Authorization: Bearer <supabase_access_token>`.

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Mandatory health check returning `{ roll_no, problem: 3, commit }`. |
| `GET` | `/api/config` | Public | Returns non-sensitive system parameters from `systemConfig.ts`. |
| `POST` | `/api/auth/signup` | Public | Creates account; either creates a new tenant (`owner`) or joins via `invite_code` (`member`). |
| `POST` | `/api/auth/login` | Public | Authenticates user and returns Supabase JWT session + tenant info. |
| `GET` | `/api/auth/me` | User JWT | Returns current user profile, tenant, and role. |
| `POST` | `/api/auth/setup-tenant` | User JWT | Links an authenticated account without a tenant yet. |
| `POST` | `/api/auth/logout` | Public | Confirms client sign-out. |
| `GET` | `/api/tenants/:id/usage` | Tenant Auth | Exact storage usage, remaining quota, file/version counts, and dedup savings. |
| `GET` | `/api/tenants/:id/usage/history` | Tenant Auth | Time-series snapshots + file-type breakdown (Bonus chart). |
| `GET` | `/api/tenants/:id/members` | Tenant Auth | Lists tenant members and roles. |
| `PATCH` | `/api/tenants/:id/members/:userId` | Owner only | Updates a member's role. |
| `DELETE` | `/api/tenants/:id/members/:userId` | Owner only | Removes a non-owner member from the tenant. |
| `GET` | `/api/tenants/:id/invites` | Owner only | Lists tenant invite codes. |
| `POST` | `/api/tenants/:id/invites` | Owner only | Generates a new invite code (optional `max_uses` and `expires_in_hours`). |
| `DELETE` | `/api/tenants/:id/invites/:inviteId` | Owner only | Deactivates an invite code. |
| `GET` | `/api/tenants/:id/activity` | Tenant Auth | Tenant activity log timeline (filterable via `?action=` and `?limit=`). |
| `GET` | `/api/files` | Tenant Auth | Lists tenant files with `?search=`, `?type=`, `?sort=name|size|date`, `?order=asc|desc`. |
| `POST` | `/api/files` | Tenant Auth | Multipart upload (`file` field) into Supabase Storage; validates type & magic bytes, deduplicates by SHA-256, checks 15 MB quota, versions duplicate filenames, prunes > 3 versions. |
| `GET` | `/api/files/:id` | Tenant Auth | Returns metadata for a file strictly within the user's tenant. |
| `GET` | `/api/files/:id/download` | Tenant Auth | Streams the current version from Supabase Storage and logs `download`. |
| `GET` | `/api/files/:id/preview` | Tenant Auth | Bonus: returns a 60-second signed URL for PDF/PNG/JPG browser preview. |
| `DELETE` | `/api/files/:id` | Tenant Auth | Deletes file, versions, share links, and orphaned blobs; frees quota immediately; preserves audit log. |
| `GET` | `/api/files/:id/versions` | Tenant Auth | Lists up to 3 retained versions for a file. |
| `GET` | `/api/files/:id/versions/:versionId/download` | Tenant Auth | Downloads a specific retained version. |
| `POST` | `/api/files/:id/versions/:versionId/restore` | Tenant Auth | Restores an older version as the new head version and prunes > 3 versions. |
| `POST` | `/api/files/:id/share` | Tenant Auth | Generates a 256-bit token expiring in exactly 10 minutes. |
| `GET` | `/api/files/:id/shares` | Tenant Auth | Lists share links created for a specific file. |
| `GET` | `/api/shares` | Tenant Auth | Lists all share links across the tenant. |
| `DELETE` | `/api/shares/:id` | Creator / Owner | Revokes an active share link immediately. |
| `GET` | `/s/:token` | Public | Downloads the shared file while valid; returns `HTTP 410 Gone` after 10-minute expiry or revocation. |

### Bonus Features Included
1. **Per-tenant SHA-256 content-hash deduplication** — identical content inside the same tenant is stored once and counted once without breaking tenant isolation.
2. **Usage analytics charts** — Recharts area chart of physical vs. logical storage over time against the 15 MB quota line + file-type breakdown bar chart.
3. **In-browser file previews** — PDF and PNG/JPG previews served via short-lived 60-second signed URLs.

---

## 7. Important Links

*(Replace placeholders after deploying with your own free-tier accounts.)*

- **Live Demo (Frontend — Vercel):** `https://YOUR_VERCEL_APP.vercel.app`
- **Backend `/health` (Render Free):** `https://YOUR_RENDER_SERVICE.onrender.com/health`
- **Public GitHub Repository:** `https://github.com/YOUR_USERNAME/CampusDrive`
- **Demo Video (2–3 min, unlisted):** `https://YOUR_VIDEO_LINK`
- **Architecture Diagram:** [`docs/architecture.png`](./docs/architecture.png) | [`docs/architecture.pdf`](./docs/architecture.pdf)

---

## 8. Declaration

- This submission is prepared for the **individual** ABES Engineering College Cloud Hackathon 2026 (Fundamental Cloud Computing, 25VA302). I have reviewed the codebase, architecture, security model, and configuration so I can explain any file and perform a live modification during the viva.
- **AI Tools Used:** `Antigravity` (Google Deepmind coding assistant) — used for initial project scaffolding, TypeScript/React/Express implementation assistance, SQL migration & RLS drafting, automated Vitest test scaffolding, architecture diagram script generation, and README formatting.
- *(Update this section before submission if you used any additional AI tools or made manual changes.)*
