import crypto from 'crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { createApp } from '../app';
import { setSupabaseClientsForTesting } from '../lib/supabase';

/**
 * In-memory Supabase mock implementing the query builder, auth, and private
 * Storage APIs used by CampusDrive so every mandatory backend requirement can
 * be verified deterministically without needing live credentials in CI.
 */
type Row = Record<string, any>;

function createMockSupabase() {
  const tables: Record<string, Row[]> = {
    profiles: [],
    tenants: [],
    tenant_members: [],
    invite_codes: [],
    files: [],
    file_versions: [],
    share_links: [],
    activity_logs: [],
    usage_snapshots: [],
  };
  const authUsers: { id: string; email: string; password: string; user_metadata: Row }[] = [];
  const tokens = new Map<string, string>(); // access_token -> user_id
  const storage = new Map<string, Buffer>(); // storage_path -> Buffer

  const enrichRow = (table: string, row: Row): Row => {
    const out = { ...row };
    if (table === 'tenant_members') {
      out.tenants = tables.tenants.find((t) => t.id === row.tenant_id) || null;
      out.profiles = tables.profiles.find((p) => p.id === row.user_id) || null;
    }
    if (table === 'invite_codes') {
      out.tenants = tables.tenants.find((t) => t.id === row.tenant_id) || null;
      out.profiles = tables.profiles.find((p) => p.id === row.created_by) || null;
    }
    if (table === 'files') {
      out.profiles = tables.profiles.find((p) => p.id === row.owner_id) || null;
      out.file_versions = tables.file_versions.filter((v) => v.file_id === row.id);
    }
    if (table === 'file_versions') {
      out.profiles = tables.profiles.find((p) => p.id === row.uploaded_by) || null;
    }
    if (table === 'share_links') {
      out.files = tables.files.find((f) => f.id === row.file_id) || null;
      out.file_versions = tables.file_versions.find((v) => v.id === row.version_id) || null;
      out.profiles = tables.profiles.find((p) => p.id === row.created_by) || null;
    }
    if (table === 'activity_logs') {
      out.profiles = tables.profiles.find((p) => p.id === row.user_id) || null;
    }
    return out;
  };

  const applyCascades = (table: string, deletedRows: Row[]) => {
    const deletedIds = new Set(deletedRows.map((r) => r.id));
    if (table === 'files') {
      tables.file_versions = tables.file_versions.filter((v) => !deletedIds.has(v.file_id));
      tables.share_links = tables.share_links.filter((s) => !deletedIds.has(s.file_id));
      // NOTE: activity_logs deliberately NOT cascaded so delete audit logs persist!
    }
  };

  const makeQuery = (table: string) => {
    let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
    let insertPayload: Row | Row[] | null = null;
    let updatePayload: Row | null = null;
    let filters: ((r: Row) => boolean)[] = [];
    let sortCol: string | null = null;
    let sortAsc = true;
    let limitN: number | null = null;
    let countMode = false;
    let headMode = false;

    const execute = (singleMode: 'none' | 'single' | 'maybe' = 'none') => {
      const store = tables[table];
      if (!store) return { data: null, error: { message: `Unknown table ${table}` } };

      if (op === 'insert' && insertPayload) {
        const items = Array.isArray(insertPayload) ? insertPayload : [insertPayload];
        const inserted: Row[] = [];
        for (const raw of items) {
          const rec: Row = {
            id: raw.id || crypto.randomUUID(),
            created_at: raw.created_at || new Date().toISOString(),
            updated_at: raw.updated_at || new Date().toISOString(),
            joined_at: raw.joined_at || new Date().toISOString(),
            recorded_at: raw.recorded_at || new Date().toISOString(),
            uses_count: raw.uses_count ?? 0,
            download_count: raw.download_count ?? 0,
            ...raw,
          };
          store.push(rec);
          inserted.push(enrichRow(table, rec));
        }
        if (singleMode === 'single' || singleMode === 'maybe') {
          return { data: inserted[0] ?? null, error: null };
        }
        return { data: inserted, error: null };
      }

      if (op === 'upsert' && insertPayload) {
        const items = Array.isArray(insertPayload) ? insertPayload : [insertPayload];
        const out: Row[] = [];
        for (const raw of items) {
          const idx = store.findIndex((r) => r.id === raw.id);
          if (idx >= 0) {
            store[idx] = { ...store[idx], ...raw };
            out.push(enrichRow(table, store[idx]));
          } else {
            const rec = { id: raw.id || crypto.randomUUID(), created_at: new Date().toISOString(), ...raw };
            store.push(rec);
            out.push(enrichRow(table, rec));
          }
        }
        return { data: singleMode !== 'none' ? out[0] : out, error: null };
      }

      let matched = store.filter((r) => filters.every((fn) => fn(r)));

      if (op === 'update' && updatePayload) {
        const updated: Row[] = [];
        for (const row of matched) {
          Object.assign(row, updatePayload);
          updated.push(enrichRow(table, row));
        }
        if (singleMode === 'single') {
          return updated[0]
            ? { data: updated[0], error: null }
            : { data: null, error: { message: 'No rows found' } };
        }
        if (singleMode === 'maybe') {
          return { data: updated[0] ?? null, error: null };
        }
        return { data: updated, error: null };
      }

      if (op === 'delete') {
        const delIds = new Set(matched.map((r) => r.id));
        tables[table] = store.filter((r) => !delIds.has(r.id));
        applyCascades(table, matched);
        return { data: matched, error: null };
      }

      // SELECT
      if (sortCol) {
        const col = sortCol;
        matched = [...matched].sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av === bv) return 0;
          if (av === undefined || av === null) return 1;
          if (bv === undefined || bv === null) return -1;
          if (typeof av === 'number' && typeof bv === 'number') {
            return sortAsc ? av - bv : bv - av;
          }
          return sortAsc
            ? String(av).localeCompare(String(bv))
            : String(bv).localeCompare(String(av));
        });
      }

      const count = matched.length;
      if (limitN !== null) matched = matched.slice(0, limitN);

      if (headMode) {
        return { data: null, count, error: null };
      }

      const enriched = matched.map((r) => enrichRow(table, r));
      if (singleMode === 'single') {
        return enriched[0]
          ? { data: enriched[0], count, error: null }
          : { data: null, error: { message: 'Row not found' } };
      }
      if (singleMode === 'maybe') {
        return { data: enriched[0] ?? null, count, error: null };
      }
      return { data: enriched, count: countMode ? count : undefined, error: null };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.count === 'exact') countMode = true;
        if (opts?.head) headMode = true;
        return builder;
      },
      insert(payload: Row | Row[]) {
        op = 'insert';
        insertPayload = payload;
        return builder;
      },
      upsert(payload: Row | Row[]) {
        op = 'upsert';
        insertPayload = payload;
        return builder;
      },
      update(payload: Row) {
        op = 'update';
        updatePayload = payload;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: any[]) {
        const set = new Set(vals);
        filters.push((r) => set.has(r[col]));
        return builder;
      },
      ilike(col: string, pattern: string) {
        const needle = pattern.replace(/%/g, '').toLowerCase();
        filters.push((r) => String(r[col] || '').toLowerCase().includes(needle));
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        sortCol = col;
        sortAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        limitN = n;
        return builder;
      },
      single() {
        return Promise.resolve(execute('single'));
      },
      maybeSingle() {
        return Promise.resolve(execute('maybe'));
      },
      then(resolve: any, reject: any) {
        return Promise.resolve(execute('none')).then(resolve, reject);
      },
    };

    return builder;
  };

  const client: any = {
    from: (table: string) => makeQuery(table),
    auth: {
      admin: {
        createUser: async ({ email, password, user_metadata }: any) => {
          if (authUsers.some((u) => u.email === email)) {
            return { data: { user: null }, error: { message: 'User already registered', status: 422 } };
          }
          const user = {
            id: crypto.randomUUID(),
            email,
            password,
            user_metadata: user_metadata || {},
          };
          authUsers.push(user);
          return { data: { user }, error: null };
        },
        deleteUser: async (id: string) => {
          const idx = authUsers.findIndex((u) => u.id === id);
          if (idx >= 0) authUsers.splice(idx, 1);
          return { error: null };
        },
      },
      signInWithPassword: async ({ email, password }: any) => {
        const user = authUsers.find((u) => u.email === email && u.password === password);
        if (!user) {
          return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
        }
        const token = `mock-jwt-${crypto.randomBytes(12).toString('hex')}`;
        tokens.set(token, user.id);
        return {
          data: {
            user,
            session: {
              access_token: token,
              refresh_token: `refresh-${token}`,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
          error: null,
        };
      },
      getUser: async (token: string) => {
        const uid = tokens.get(token);
        const user = authUsers.find((u) => u.id === uid);
        if (!user) return { data: { user: null }, error: { message: 'Invalid JWT' } };
        return { data: { user }, error: null };
      },
    },
    storage: {
      from: (_bucket: string) => ({
        upload: async (objectPath: string, buffer: Buffer) => {
          if (storage.has(objectPath)) {
            return { error: { message: 'The resource already exists' } };
          }
          storage.set(objectPath, Buffer.from(buffer));
          return { data: { path: objectPath }, error: null };
        },
        download: async (objectPath: string) => {
          const buf = storage.get(objectPath);
          if (!buf) return { data: null, error: { message: 'Object not found' } };
          return {
            data: { arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) },
            error: null,
          };
        },
        createSignedUrl: async (objectPath: string, ttl: number) => {
          if (!storage.has(objectPath)) {
            return { data: null, error: { message: 'Object not found' } };
          }
          return {
            data: { signedUrl: `https://mock.supabase.co/storage/v1/sign/${encodeURIComponent(objectPath)}?exp=${ttl}` },
            error: null,
          };
        },
        remove: async (paths: string[]) => {
          for (const p of paths) storage.delete(p);
          return { data: paths, error: null };
        },
      }),
    },
    _debug: { tables, storage },
  };

  return client;
}

/** Helper generators producing valid magic-byte buffers of exact byte sizes */
function makePdf(tag: string, totalBytes = 1024): Buffer {
  const header = Buffer.from(`%PDF-1.4\n%${tag}\n`);
  if (totalBytes <= header.length) return header;
  return Buffer.concat([header, Buffer.alloc(totalBytes - header.length, 0x20)]);
}

function makePng(tag: string, totalBytes = 512): Buffer {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const tagBuf = Buffer.from(tag);
  const pad = Math.max(0, totalBytes - header.length - tagBuf.length);
  return Buffer.concat([header, tagBuf, Buffer.alloc(pad, 0x41)]);
}

describe('CampusDrive REST API — Complete Verification Suite', () => {
  let mockDb: ReturnType<typeof createMockSupabase>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    mockDb = createMockSupabase();
    setSupabaseClientsForTesting(mockDb, mockDb);
    app = createApp();
  });

  const signupTenantOwner = async (email: string, tenantName: string) => {
    const res = await request(app).post('/api/auth/signup').send({
      email,
      password: 'Password123!',
      full_name: email.split('@')[0],
      mode: 'create_tenant',
      tenant_name: tenantName,
    });
    expect(res.status).toBe(201);
    return {
      token: res.body.session.access_token as string,
      userId: res.body.user.id as string,
      tenantId: res.body.tenant.id as string,
      inviteCode: res.body.initial_invite_code as string,
    };
  };

  it('1. GET /health returns exact required JSON schema', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('roll_no');
    expect(res.body.problem).toBe(3);
    expect(res.body).toHaveProperty('commit');
  });

  it('2. System parameters match exact Problem 3 specification', () => {
    expect(SYSTEM_CONFIG.TENANT_QUOTA_MB).toBe(15);
    expect(SYSTEM_CONFIG.TENANT_QUOTA_BYTES).toBe(15 * 1024 * 1024);
    expect(SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES).toBe(10);
    expect(SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE).toBe(3);
    expect(SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY).toEqual(['PDF', 'PNG', 'JPG', 'DOCX']);
  });

  it('3. Signup creates tenant + owner, login succeeds, invite-code joining creates member', async () => {
    const owner = await signupTenantOwner('owner@abes.ac.in', 'GDG ABES');
    expect(owner.inviteCode).toHaveLength(SYSTEM_CONFIG.INVITE_CODE_LENGTH);

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'owner@abes.ac.in',
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.role).toBe('owner');

    const memberRes = await request(app).post('/api/auth/signup').send({
      email: 'member@abes.ac.in',
      password: 'Password123!',
      full_name: 'Club Member',
      mode: 'join_tenant',
      invite_code: owner.inviteCode,
    });
    expect(memberRes.status).toBe(201);
    expect(memberRes.body.role).toBe('member');
    expect(memberRes.body.tenant.id).toBe(owner.tenantId);

    // Invalid invite code must fail
    const badJoin = await request(app).post('/api/auth/signup').send({
      email: 'bad@abes.ac.in',
      password: 'Password123!',
      full_name: 'Intruder',
      mode: 'join_tenant',
      invite_code: 'INVALID9',
    });
    expect(badJoin.status).toBe(400);
  });

  it('4. Owner vs Member permissions are enforced on backend', async () => {
    const owner = await signupTenantOwner('owner.rob@abes.ac.in', 'Robotics Club');
    const memberRes = await request(app).post('/api/auth/signup').send({
      email: 'member.rob@abes.ac.in',
      password: 'Password123!',
      full_name: 'Member',
      mode: 'join_tenant',
      invite_code: owner.inviteCode,
    });
    const memberToken = memberRes.body.session.access_token;

    // Member CANNOT create invite codes
    const forbidden = await request(app)
      .post(`/api/tenants/${owner.tenantId}/invites`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({});
    expect(forbidden.status).toBe(403);

    // Owner CAN create invite codes
    const allowed = await request(app)
      .post(`/api/tenants/${owner.tenantId}/invites`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ max_uses: 5 });
    expect(allowed.status).toBe(201);
    expect(allowed.body.invite.code).toHaveLength(SYSTEM_CONFIG.INVITE_CODE_LENGTH);
  });

  it('5. Rejects unauthenticated access to protected APIs', async () => {
    expect((await request(app).get('/api/files')).status).toBe(401);
    expect((await request(app).post('/api/files')).status).toBe(401);
    expect((await request(app).get('/api/tenants/fake-id/usage')).status).toBe(401);
  });

  it('6. Rejects disallowed file types and spoofed magic bytes', async () => {
    const owner = await signupTenantOwner('val@abes.ac.in', 'Validation Club');

    // Disallowed extension (.txt)
    const txtRes = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', Buffer.from('hello world'), { filename: 'notes.txt', contentType: 'text/plain' });
    expect(txtRes.status).toBe(400);
    expect(txtRes.body.error).toContain('PDF, PNG, JPG, DOCX');

    // Spoofed PDF (wrong magic bytes)
    const fakePdf = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', Buffer.from('not a real pdf binary'), { filename: 'malware.pdf', contentType: 'application/pdf' });
    expect(fakePdf.status).toBe(400);
    expect(fakePdf.body.error).toContain('signature');
  });

  it('7. Enforces 15 MB quota with exact usage numbers and frees quota immediately on delete', async () => {
    const owner = await signupTenantOwner('quota@abes.ac.in', 'Quota Club');
    const MB = 1024 * 1024;

    // Upload 14.2 MB valid PDF
    const bigPdf = makePdf('first', Math.round(14.2 * MB));
    const up1 = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', bigPdf, { filename: 'deck.pdf', contentType: 'application/pdf' });
    expect(up1.status).toBe(201);

    // Try uploading 2 MB PDF -> MUST reject with exact numbers!
    const tooBig = makePdf('second', 2 * MB);
    const up2 = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', tooBig, { filename: 'brochure.pdf', contentType: 'application/pdf' });
    expect(up2.status).toBe(413);
    expect(up2.body.error).toBe(
      'Upload rejected: this tenant has 14.2 MB used, the file requires 2 MB, and the quota is 15 MB.'
    );

    // Delete first file -> quota freed immediately -> 2 MB upload now succeeds!
    const del = await request(app)
      .delete(`/api/files/${up1.body.file.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(del.status).toBe(200);
    expect(del.body.usage.used_bytes).toBe(0);

    const up3 = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', tooBig, { filename: 'brochure.pdf', contentType: 'application/pdf' });
    expect(up3.status).toBe(201);
  });

  it('8. Versioning creates new versions, retains ONLY latest 3, prunes older blobs, and supports restore', async () => {
    const owner = await signupTenantOwner('ver@abes.ac.in', 'Version Club');

    let fileId = '';
    for (let i = 1; i <= 4; i++) {
      const res = await request(app)
        .post('/api/files')
        .set('Authorization', `Bearer ${owner.token}`)
        .attach('file', makePdf(`version-${i}`, 1024 * i), {
          filename: 'handbook.pdf',
          contentType: 'application/pdf',
        });
      expect(res.status).toBe(i === 1 ? 201 : 200);
      fileId = res.body.file.id;
    }

    const verRes = await request(app)
      .get(`/api/files/${fileId}/versions`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(verRes.status).toBe(200);
    expect(verRes.body.versions).toHaveLength(3);
    expect(verRes.body.versions.map((v: any) => v.version_number)).toEqual([4, 3, 2]);
    // Physical storage only holds the 3 surviving blobs (v1 blob deleted!)
    expect(mockDb._debug.storage.size).toBe(3);

    // Restore version 2 -> creates version 5, prunes version 2's row (leaving 5, 4, 3)
    const v2 = verRes.body.versions.find((v: any) => v.version_number === 2);
    const restoreRes = await request(app)
      .post(`/api/files/${fileId}/versions/${v2.id}/restore`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(restoreRes.status).toBe(200);

    const afterRestore = await request(app)
      .get(`/api/files/${fileId}/versions`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(afterRestore.body.versions).toHaveLength(3);
    expect(afterRestore.body.versions.map((v: any) => v.version_number)).toEqual([5, 4, 3]);
  });

  it('9. Bonus: Per-tenant SHA-256 deduplication stores identical content once and counts it once', async () => {
    const owner = await signupTenantOwner('dedup@abes.ac.in', 'Dedup Club');
    const identical = makePng('same-poster-content', 200_000);

    const r1 = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', identical, { filename: 'poster-a.png', contentType: 'image/png' });
    expect(r1.status).toBe(201);
    expect(r1.body.is_deduplicated).toBe(false);

    const r2 = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', identical, { filename: 'poster-b.png', contentType: 'image/png' });
    expect(r2.status).toBe(201);
    expect(r2.body.is_deduplicated).toBe(true);
    expect(r2.body.usage.used_bytes).toBe(200_000);
    expect(r2.body.usage.logical_bytes).toBe(400_000);
    expect(r2.body.usage.dedup_saved_bytes).toBe(200_000);
    expect(mockDb._debug.storage.size).toBe(1);
  });

  it('10. Expiring share links work before expiry, return HTTP 410 after 10 min, and support revocation', async () => {
    const owner = await signupTenantOwner('share@abes.ac.in', 'Share Club');
    const pdfBuf = makePdf('share-doc', 2048);

    const up = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', pdfBuf, { filename: 'notice.pdf', contentType: 'application/pdf' });

    const shareRes = await request(app)
      .post(`/api/files/${up.body.file.id}/share`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(shareRes.status).toBe(201);
    const token = shareRes.body.share.token as string;
    const shareId = shareRes.body.share.id as string;

    // Public unauthenticated download succeeds before expiry
    const dl = await request(app).get(`/s/${token}`);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toContain('application/pdf');

    // Simulate expiry past 10 minutes
    const linkRow = mockDb._debug.tables.share_links.find((s: any) => s.id === shareId);
    linkRow!.expires_at = new Date(Date.now() - 1000).toISOString();
    const expiredRes = await request(app).get(`/s/${token}`);
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.body.code).toBe('LINK_EXPIRED');

    // Create a second link and revoke it
    const share2 = await request(app)
      .post(`/api/files/${up.body.file.id}/share`)
      .set('Authorization', `Bearer ${owner.token}`);
    const rev = await request(app)
      .delete(`/api/shares/${share2.body.share.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(rev.status).toBe(200);

    const afterRevoke = await request(app).get(`/s/${share2.body.share.token}`);
    expect(afterRevoke.status).toBe(410);
    expect(afterRevoke.body.code).toBe('LINK_REVOKED');
  });

  it('11. CRITICAL: Strict multi-tenant isolation blocks all cross-tenant ID tampering', async () => {
    const tenantA = await signupTenantOwner('alpha@abes.ac.in', 'Club Alpha');
    const tenantB = await signupTenantOwner('beta@abes.ac.in', 'Club Beta');

    const upA = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .attach('file', makePdf('secret-alpha', 2048), {
        filename: 'secret.pdf',
        contentType: 'application/pdf',
      });
    const fileAId = upA.body.file.id;

    // Tenant B attempts to list, inspect, download, preview, share, view versions, and delete Tenant A's file
    expect((await request(app).get(`/api/files/${fileAId}`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/files/${fileAId}/download`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/files/${fileAId}/preview`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/files/${fileAId}/versions`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(404);
    expect((await request(app).post(`/api/files/${fileAId}/share`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(404);
    expect((await request(app).delete(`/api/files/${fileAId}`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(404);

    // Tenant B attempts to read Tenant A's quota, activity, members, or invites
    expect((await request(app).get(`/api/tenants/${tenantA.tenantId}/usage`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(403);
    expect((await request(app).get(`/api/tenants/${tenantA.tenantId}/activity`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(403);
    expect((await request(app).get(`/api/tenants/${tenantA.tenantId}/members`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(403);
    expect((await request(app).get(`/api/tenants/${tenantA.tenantId}/invites`).set('Authorization', `Bearer ${tenantB.token}`)).status).toBe(403);

    // Tenant B's file list must NOT contain Tenant A's file
    const listB = await request(app).get('/api/files').set('Authorization', `Bearer ${tenantB.token}`);
    expect(listB.body.files).toHaveLength(0);
  });

  it('12. Activity log records upload, download, share, restore, and delete (surviving deletion)', async () => {
    const owner = await signupTenantOwner('log@abes.ac.in', 'Audit Club');

    const up1 = await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', makePdf('v1', 1024), { filename: 'audit.pdf', contentType: 'application/pdf' });
    const fileId = up1.body.file.id;
    const v1Id = up1.body.version.id;

    await request(app)
      .post('/api/files')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', makePdf('v2', 1200), { filename: 'audit.pdf', contentType: 'application/pdf' });

    await request(app).get(`/api/files/${fileId}/download`).set('Authorization', `Bearer ${owner.token}`);
    await request(app).post(`/api/files/${fileId}/share`).set('Authorization', `Bearer ${owner.token}`);
    await request(app).post(`/api/files/${fileId}/versions/${v1Id}/restore`).set('Authorization', `Bearer ${owner.token}`);
    await request(app).delete(`/api/files/${fileId}`).set('Authorization', `Bearer ${owner.token}`);

    const actRes = await request(app)
      .get(`/api/tenants/${owner.tenantId}/activity`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(actRes.status).toBe(200);

    const actions = actRes.body.activities.map((a: any) => a.action);
    expect(actions).toContain('upload');
    expect(actions).toContain('download');
    expect(actions).toContain('share');
    expect(actions).toContain('restore');
    expect(actions).toContain('delete');
  });
});
