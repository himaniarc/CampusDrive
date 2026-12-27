# CampusDrive — Test Cases & Verification Matrix

System parameters verified from `src/config/systemConfig.ts`:
- Quota per tenant: **15 MB** (`15,728,640` bytes)
- Share-link expiry: **10 minutes** (`600,000` ms)
- Versions retained per file: **3**
- Allowed file types: **PDF, PNG, JPG, DOCX**

## Automated API Test Suite (`backend/src/__tests__/campusdrive.test.ts`)

Run via:
```bash
npm test
```

| # | Category | Test Case | Expected Result | Status |
|---|---|---|---|---|
| 1 | Health | `GET /health` | HTTP `200`, JSON with `roll_no`, `problem: 3`, `commit` | Covered by automated test |
| 2 | Config | Fixed system parameters | 15 MB, 10 min, 3 versions, PDF/PNG/JPG/DOCX | Covered by automated test |
| 3 | Auth & Tenant | Signup creates tenant & becomes owner | HTTP `201`, role `'owner'`, starter invite code created | Covered by automated test |
| 4 | Auth & Tenant | Login returns session JWT | HTTP `200`, valid JWT + tenant context | Covered by automated test |
| 5 | Auth & Tenant | Join tenant with valid invite code | HTTP `201`, role `'member'`, same `tenant_id` | Covered by automated test |
| 6 | Auth & Tenant | Join tenant with invalid invite code | HTTP `400`, rejected cleanly | Covered by automated test |
| 7 | RBAC | Member tries to create invite code | HTTP `403` Forbidden | Covered by automated test |
| 8 | Security | Unauthenticated calls to `/api/files`, `/api/tenants/:id/usage` | HTTP `401` Unauthorized | Covered by automated test |
| 9 | Validation | Disallowed extension (`.txt`) & spoofed PDF magic bytes | HTTP `400` Rejected with allowed types list | Covered by automated test |
| 10 | Quota | Upload 14.2 MB, then attempt 2 MB upload | HTTP `413` with exact message: `Upload rejected: this tenant has 14.2 MB used, the file requires 2 MB, and the quota is 15 MB.` | Covered by automated test |
| 11 | Quota | Delete file and re-upload 2 MB | Used bytes drop to `0` immediately; 2 MB upload returns HTTP `201` | Covered by automated test |
| 12 | Versioning | Upload same filename 4 times | Only latest 3 versions (`v4, v3, v2`) retained; `v1` blob deleted | Covered by automated test |
| 13 | Versioning | Restore older version (`v2`) | New head version (`v5`) created; versions pruned to `[5, 4, 3]` | Covered by automated test |
| 14 | Deduplication | Upload identical PNG content under two filenames | Stored once, counted once (`used_bytes` = 1x, `dedup_saved_bytes` = 1x) | Covered by automated test |
| 15 | Share Link | Public `GET /s/:token` before 10 min | HTTP `200`, binary download with `attachment` header | Covered by automated test |
| 16 | Share Link | `GET /s/:token` after 10 min expiry | HTTP `410` Gone (`LINK_EXPIRED`) | Covered by automated test |
| 17 | Share Link | Revoke link via `DELETE /api/shares/:id` | HTTP `410` Gone (`LINK_REVOKED`) on subsequent download | Covered by automated test |
| 18 | Isolation | Tenant B uses Tenant A's file ID & tenant ID | HTTP `404` on file routes, HTTP `403` on tenant routes, empty file list | Covered by automated test |
| 19 | Activity Log | Upload, download, share, restore, delete | All 5 action types recorded and survive file deletion | Covered by automated test |

## Additional Live Deployment Checks (Run After Deploying to Vercel/Render/Supabase)

- [ ] Confirm `GET https://<render-url>/health` returns your real roll number and latest pre-deadline commit hash.
- [ ] Confirm files appear inside Supabase Dashboard -> Storage -> `campusdrive-vault` (private bucket, `public = false`), under `{tenant_id}/blobs/{sha256}.{ext}`.
- [ ] Confirm restarting/redeploying the Render Free backend loses zero files, versions, or activity logs.
- [ ] Confirm PDF and PNG/JPG in-browser previews work via short-lived signed URLs.
- [ ] Confirm Usage Analytics chart updates after uploading and deleting files.
- [ ] Verify Supabase SQL Editor confirms RLS is enabled on all 9 tables (`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';`).
