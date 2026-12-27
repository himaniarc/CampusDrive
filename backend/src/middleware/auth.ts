import { Request, Response, NextFunction } from 'express';
import { TenantRole } from '../../../src/config/systemConfig';
import { getSupabaseAdmin } from '../lib/supabase';
import { AuthContext } from '../types';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      accessToken?: string;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

/**
 * Verifies the Supabase JWT access token ONLY (does not require tenant membership yet).
 * Used for /api/auth/setup-tenant and /api/auth/me.
 */
export async function requireUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        success: false,
        error: 'Authentication required. Missing Bearer token.',
      });
      return;
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      res.status(401).json({
        success: false,
        error: 'Invalid or expired authentication token.',
      });
      return;
    }

    req.accessToken = token;
    const user = data.user;

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, email, full_name')
      .eq('id', user.id)
      .maybeSingle();

    const fullName =
      profile?.full_name ||
      (user.user_metadata?.full_name as string | undefined) ||
      user.email?.split('@')[0] ||
      'User';

    req.auth = {
      userId: user.id,
      email: profile?.email || user.email || '',
      fullName,
      tenantId: '',
      tenantName: '',
      tenantSlug: '',
      role: 'member',
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Verifies the Supabase JWT AND loads the user's authoritative tenant membership
 * from PostgreSQL. We NEVER trust tenant_id from request headers, query params, or body.
 */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        success: false,
        error: 'Authentication required. Missing Bearer token.',
      });
      return;
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      res.status(401).json({
        success: false,
        error: 'Invalid or expired authentication token.',
      });
      return;
    }

    const user = data.user;

    const { data: membership, error: memberErr } = await supabase
      .from('tenant_members')
      .select('tenant_id, role, tenants(id, name, slug)')
      .eq('user_id', user.id)
      .order('joined_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (memberErr) {
      throw new Error(`Failed to resolve tenant membership: ${memberErr.message}`);
    }

    if (!membership || !membership.tenant_id) {
      res.status(403).json({
        success: false,
        code: 'NO_TENANT',
        error: 'Account is not linked to any tenant yet. Create a tenant or join with an invite code.',
      });
      return;
    }

    const tenantRecord = Array.isArray(membership.tenants)
      ? membership.tenants[0]
      : membership.tenants;

    const { data: profile } = await supabase
      .from('profiles')
      .select('email, full_name')
      .eq('id', user.id)
      .maybeSingle();

    req.accessToken = token;
    req.auth = {
      userId: user.id,
      email: profile?.email || user.email || '',
      fullName:
        profile?.full_name ||
        (user.user_metadata?.full_name as string | undefined) ||
        user.email?.split('@')[0] ||
        'User',
      tenantId: membership.tenant_id as string,
      tenantName: tenantRecord?.name || 'Workspace',
      tenantSlug: tenantRecord?.slug || '',
      role: membership.role as TenantRole,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Ensures the authenticated user belongs to the tenant referenced by :id param.
 * Prevents cross-tenant IDOR attacks (e.g., GET /api/tenants/<other-id>/usage).
 */
export function requireSameTenantParam(paramName = 'id') {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ success: false, error: 'Authentication required.' });
      return;
    }
    const requestedTenantId = req.params[paramName];
    if (!requestedTenantId || requestedTenantId !== req.auth.tenantId) {
      res.status(403).json({
        success: false,
        error: 'Forbidden: you cannot access resources belonging to another tenant.',
      });
      return;
    }
    next();
  };
}

/**
 * Ensures the authenticated user holds the 'owner' role inside their tenant.
 */
export function requireOwner(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.auth) {
    res.status(401).json({ success: false, error: 'Authentication required.' });
    return;
  }
  if (req.auth.role !== 'owner') {
    res.status(403).json({
      success: false,
      error: 'Forbidden: only the tenant owner can perform this action.',
    });
    return;
  }
  next();
}
