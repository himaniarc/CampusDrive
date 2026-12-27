import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { getSupabaseAdmin, getSupabaseAnon } from '../lib/supabase';
import { requireUser } from '../middleware/auth';
import { logActivity } from '../services/activityService';
import { recordUsageSnapshot } from '../services/quotaService';

const router = Router();

const signupSchema = z
  .object({
    email: z.string().email('Please provide a valid email address.'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.'),
    full_name: z.string().trim().min(2, 'Full name is required.').max(100),
    mode: z.enum(['create_tenant', 'join_tenant']),
    tenant_name: z.string().trim().min(2).max(80).optional(),
    tenant_description: z.string().trim().max(240).optional(),
    invite_code: z.string().trim().min(4).max(32).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === 'create_tenant' && !val.tenant_name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Tenant (club/department) name is required.',
        path: ['tenant_name'],
      });
    }
    if (val.mode === 'join_tenant' && !val.invite_code) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'An invite code is required to join an existing tenant.',
        path: ['invite_code'],
      });
    }
  });

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const setupTenantSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create_tenant'),
    tenant_name: z.string().trim().min(2).max(80),
    tenant_description: z.string().trim().max(240).optional(),
  }),
  z.object({
    mode: z.literal('join_tenant'),
    invite_code: z.string().trim().min(4).max(32),
  }),
]);

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'club'}-${suffix}`;
}

async function generateUniqueInviteCode(): Promise<string> {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(SYSTEM_CONFIG.INVITE_CODE_LENGTH);
  let code = '';
  for (let i = 0; i < SYSTEM_CONFIG.INVITE_CODE_LENGTH; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

async function validateInviteCode(rawCode: string) {
  const supabase = getSupabaseAdmin();
  const normalized = rawCode.trim().toUpperCase();

  const { data: invite, error } = await supabase
    .from('invite_codes')
    .select('id, tenant_id, code, role, max_uses, uses_count, expires_at, is_active, tenants(id, name, slug)')
    .eq('code', normalized)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to verify invite code: ${error.message}`);
  }
  if (!invite || !invite.is_active) {
    return { ok: false as const, error: 'Invalid or deactivated invite code.' };
  }
  if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) {
    return { ok: false as const, error: 'This invite code has expired.' };
  }
  if (invite.max_uses !== null && invite.uses_count >= invite.max_uses) {
    return { ok: false as const, error: 'This invite code has reached its maximum uses.' };
  }

  return { ok: true as const, invite };
}

/**
 * POST /api/auth/signup
 * Creates a Supabase Auth user, ensures a profile, and either:
 *  - creates a new tenant (user becomes 'owner') + initial invite code
 *  - joins an existing tenant using a valid invite code (user becomes 'member')
 */
router.post(
  '/signup',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid signup request.',
          details: { issues: parsed.error.issues },
        });
        return;
      }

      const payload = parsed.data;
      const supabaseAdmin = getSupabaseAdmin();
      const supabaseAnon = getSupabaseAnon();

      // Pre-validate invite code BEFORE creating the auth user so invalid codes fail cleanly
      let validatedInvite:
        | Awaited<ReturnType<typeof validateInviteCode>>
        | null = null;
      if (payload.mode === 'join_tenant' && payload.invite_code) {
        validatedInvite = await validateInviteCode(payload.invite_code);
        if (!validatedInvite.ok) {
          res.status(400).json({
            success: false,
            error: validatedInvite.error,
          });
          return;
        }
      }

      // Create user via admin API with email confirmed so hackathon evaluators/students
      // can sign in immediately without waiting for SMTP email verification.
      const { data: created, error: createErr } =
        await supabaseAdmin.auth.admin.createUser({
          email: payload.email.toLowerCase(),
          password: payload.password,
          email_confirm: true,
          user_metadata: { full_name: payload.full_name },
        });

      if (createErr || !created.user) {
        const isDuplicate =
          createErr?.message?.toLowerCase().includes('already') ||
          createErr?.status === 422;
        res.status(isDuplicate ? 409 : 400).json({
          success: false,
          error: isDuplicate
            ? 'An account with this email already exists.'
            : createErr?.message || 'Unable to create account.',
        });
        return;
      }

      const userId = created.user.id;

      // Ensure profile row exists even if auth trigger was delayed
      await supabaseAdmin.from('profiles').upsert({
        id: userId,
        email: payload.email.toLowerCase(),
        full_name: payload.full_name,
      });

      let tenant: { id: string; name: string; slug: string };
      let role: 'owner' | 'member';
      let initialInviteCode: string | null = null;

      if (payload.mode === 'create_tenant') {
        const slug = slugify(payload.tenant_name!);
        const { data: newTenant, error: tenantErr } = await supabaseAdmin
          .from('tenants')
          .insert({
            name: payload.tenant_name!,
            slug,
            description: payload.tenant_description || '',
            owner_id: userId,
          })
          .select('id, name, slug')
          .single();

        if (tenantErr || !newTenant) {
          await supabaseAdmin.auth.admin.deleteUser(userId);
          throw new Error(`Failed to create tenant: ${tenantErr?.message}`);
        }

        const { error: memberErr } = await supabaseAdmin
          .from('tenant_members')
          .insert({
            tenant_id: newTenant.id,
            user_id: userId,
            role: 'owner',
          });

        if (memberErr) {
          await supabaseAdmin.from('tenants').delete().eq('id', newTenant.id);
          await supabaseAdmin.auth.admin.deleteUser(userId);
          throw new Error(`Failed to assign tenant owner: ${memberErr.message}`);
        }

        // Seed one ready-to-share invite code for convenience
        initialInviteCode = await generateUniqueInviteCode();
        const expiresAt = new Date(
          Date.now() + SYSTEM_CONFIG.DEFAULT_INVITE_EXPIRY_HOURS * 60 * 60 * 1000
        ).toISOString();
        await supabaseAdmin.from('invite_codes').insert({
          tenant_id: newTenant.id,
          code: initialInviteCode,
          created_by: userId,
          role: 'member',
          expires_at: expiresAt,
          is_active: true,
        });

        await recordUsageSnapshot(newTenant.id);
        tenant = newTenant;
        role = 'owner';
      } else {
        const invite = validatedInvite!.ok ? validatedInvite!.invite : null;
        if (!invite) {
          await supabaseAdmin.auth.admin.deleteUser(userId);
          res.status(400).json({ success: false, error: 'Invalid invite code.' });
          return;
        }

        const { error: memberErr } = await supabaseAdmin
          .from('tenant_members')
          .insert({
            tenant_id: invite.tenant_id,
            user_id: userId,
            role: 'member',
          });

        if (memberErr) {
          await supabaseAdmin.auth.admin.deleteUser(userId);
          throw new Error(`Failed to join tenant: ${memberErr.message}`);
        }

        await supabaseAdmin
          .from('invite_codes')
          .update({ uses_count: (invite.uses_count || 0) + 1 })
          .eq('id', invite.id);

        const tenantObj = Array.isArray(invite.tenants)
          ? invite.tenants[0]
          : invite.tenants;

        tenant = {
          id: invite.tenant_id as string,
          name: tenantObj?.name || 'Workspace',
          slug: tenantObj?.slug || '',
        };
        role = 'member';

        await logActivity({
          tenantId: tenant.id,
          userId,
          action: 'member_joined',
          details: { full_name: payload.full_name, invite_code: invite.code },
        });
      }

      // Sign in to return a real Supabase session JWT
      const { data: signInData, error: signInErr } =
        await supabaseAnon.auth.signInWithPassword({
          email: payload.email.toLowerCase(),
          password: payload.password,
        });

      if (signInErr || !signInData.session) {
        res.status(201).json({
          success: true,
          message: 'Account created. Please sign in to continue.',
          user: { id: userId, email: payload.email.toLowerCase(), full_name: payload.full_name },
          tenant,
          role,
          initial_invite_code: initialInviteCode,
        });
        return;
      }

      res.status(201).json({
        success: true,
        session: {
          access_token: signInData.session.access_token,
          refresh_token: signInData.session.refresh_token,
          expires_at: signInData.session.expires_at,
        },
        user: {
          id: userId,
          email: payload.email.toLowerCase(),
          full_name: payload.full_name,
        },
        tenant,
        role,
        initial_invite_code: initialInviteCode,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/auth/login
 */
router.post(
  '/login',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'Valid email and password are required.',
        });
        return;
      }

      const supabaseAnon = getSupabaseAnon();
      const supabaseAdmin = getSupabaseAdmin();

      const { data, error } = await supabaseAnon.auth.signInWithPassword({
        email: parsed.data.email.toLowerCase(),
        password: parsed.data.password,
      });

      if (error || !data.session || !data.user) {
        res.status(401).json({
          success: false,
          error: 'Invalid email or password.',
        });
        return;
      }

      const user = data.user;
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('id, email, full_name')
        .eq('id', user.id)
        .maybeSingle();

      const { data: membership } = await supabaseAdmin
        .from('tenant_members')
        .select('tenant_id, role, tenants(id, name, slug, description)')
        .eq('user_id', user.id)
        .order('joined_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      const tenantObj = membership
        ? Array.isArray(membership.tenants)
          ? membership.tenants[0]
          : membership.tenants
        : null;

      res.status(200).json({
        success: true,
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at,
        },
        user: {
          id: user.id,
          email: profile?.email || user.email || '',
          full_name:
            profile?.full_name ||
            (user.user_metadata?.full_name as string | undefined) ||
            user.email?.split('@')[0] ||
            'User',
        },
        tenant: tenantObj
          ? {
              id: tenantObj.id,
              name: tenantObj.name,
              slug: tenantObj.slug,
              description: tenantObj.description || '',
            }
          : null,
        role: membership?.role || null,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/auth/me
 */
router.get(
  '/me',
  requireUser,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const userId = req.auth!.userId;

      const { data: membership } = await supabaseAdmin
        .from('tenant_members')
        .select('tenant_id, role, tenants(id, name, slug, description, owner_id, created_at)')
        .eq('user_id', userId)
        .order('joined_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      const tenantObj = membership
        ? Array.isArray(membership.tenants)
          ? membership.tenants[0]
          : membership.tenants
        : null;

      res.status(200).json({
        success: true,
        user: {
          id: userId,
          email: req.auth!.email,
          full_name: req.auth!.fullName,
        },
        tenant: tenantObj || null,
        role: membership?.role || null,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/auth/setup-tenant
 * Links an authenticated user with no tenant yet (creates or joins via invite code).
 */
router.post(
  '/setup-tenant',
  requireUser,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = setupTenantSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid tenant setup request.',
        });
        return;
      }

      const supabaseAdmin = getSupabaseAdmin();
      const userId = req.auth!.userId;

      const { data: existing } = await supabaseAdmin
        .from('tenant_members')
        .select('tenant_id')
        .eq('user_id', userId)
        .limit(1)
        .maybeSingle();

      if (existing) {
        res.status(409).json({
          success: false,
          error: 'User is already a member of a tenant.',
        });
        return;
      }

      const payload = parsed.data;
      if (payload.mode === 'create_tenant') {
        const slug = slugify(payload.tenant_name);
        const { data: newTenant, error } = await supabaseAdmin
          .from('tenants')
          .insert({
            name: payload.tenant_name,
            slug,
            description: payload.tenant_description || '',
            owner_id: userId,
          })
          .select('id, name, slug, description')
          .single();

        if (error || !newTenant) {
          throw new Error(`Failed to create tenant: ${error?.message}`);
        }

        await supabaseAdmin.from('tenant_members').insert({
          tenant_id: newTenant.id,
          user_id: userId,
          role: 'owner',
        });

        await recordUsageSnapshot(newTenant.id);

        res.status(201).json({
          success: true,
          tenant: newTenant,
          role: 'owner',
        });
        return;
      }

      const check = await validateInviteCode(payload.invite_code);
      if (!check.ok) {
        res.status(400).json({ success: false, error: check.error });
        return;
      }

      await supabaseAdmin.from('tenant_members').insert({
        tenant_id: check.invite.tenant_id,
        user_id: userId,
        role: 'member',
      });

      await supabaseAdmin
        .from('invite_codes')
        .update({ uses_count: (check.invite.uses_count || 0) + 1 })
        .eq('id', check.invite.id);

      const tenantObj = Array.isArray(check.invite.tenants)
        ? check.invite.tenants[0]
        : check.invite.tenants;

      await logActivity({
        tenantId: check.invite.tenant_id as string,
        userId,
        action: 'member_joined',
        details: { full_name: req.auth!.fullName, invite_code: check.invite.code },
      });

      res.status(201).json({
        success: true,
        tenant: {
          id: check.invite.tenant_id,
          name: tenantObj?.name || 'Workspace',
          slug: tenantObj?.slug || '',
        },
        role: 'member',
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/auth/logout
 */
router.post('/logout', (_req: Request, res: Response) => {
  res.status(200).json({ success: true, message: 'Signed out.' });
});

export default router;
