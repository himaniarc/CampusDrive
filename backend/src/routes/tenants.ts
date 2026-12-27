import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { getSupabaseAdmin } from '../lib/supabase';
import {
  requireAuth,
  requireOwner,
  requireSameTenantParam,
} from '../middleware/auth';
import { logActivity } from '../services/activityService';
import { calculateTenantUsage } from '../services/quotaService';

const router = Router();

// Every route here requires authentication + tenant match on :id
router.use(requireAuth);

const createInviteSchema = z.object({
  max_uses: z.number().int().positive().max(500).nullable().optional(),
  expires_in_hours: z.number().int().min(1).max(720).optional(),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(['owner', 'member']),
});

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(SYSTEM_CONFIG.INVITE_CODE_LENGTH);
  let code = '';
  for (let i = 0; i < SYSTEM_CONFIG.INVITE_CODE_LENGTH; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

/**
 * GET /api/tenants/:id/usage
 * Mandatory endpoint returning exact storage usage and quota numbers.
 */
router.get(
  '/:id/usage',
  requireSameTenantParam('id'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const usage = await calculateTenantUsage(req.auth!.tenantId);
      res.status(200).json({
        success: true,
        usage,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/tenants/:id/usage/history
 * Bonus feature: time-series storage usage chart + breakdown by file type.
 */
router.get(
  '/:id/usage/history',
  requireSameTenantParam('id'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: snapshots, error } = await supabase
        .from('usage_snapshots')
        .select('id, used_bytes, logical_bytes, file_count, version_count, recorded_at')
        .eq('tenant_id', tenantId)
        .order('recorded_at', { ascending: true })
        .limit(100);

      if (error) {
        throw new Error(`Failed to fetch usage history: ${error.message}`);
      }

      // Compute file-type breakdown from all stored versions in this tenant
      const { data: versions, error: verErr } = await supabase
        .from('file_versions')
        .select('storage_path, size_bytes, mime_type')
        .eq('tenant_id', tenantId);

      if (verErr) {
        throw new Error(`Failed to compute type breakdown: ${verErr.message}`);
      }

      const seenPaths = new Set<string>();
      const typeMap: Record<string, { type: string; bytes: number; count: number }> = {};

      for (const v of versions ?? []) {
        if (seenPaths.has(v.storage_path as string)) continue;
        seenPaths.add(v.storage_path as string);

        const mime = String(v.mime_type || '').toLowerCase();
        let label = 'OTHER';
        if (mime.includes('pdf')) label = 'PDF';
        else if (mime.includes('png')) label = 'PNG';
        else if (mime.includes('jpeg') || mime.includes('jpg')) label = 'JPG';
        else if (mime.includes('wordprocessingml')) label = 'DOCX';

        if (!typeMap[label]) {
          typeMap[label] = { type: label, bytes: 0, count: 0 };
        }
        typeMap[label].bytes += Number(v.size_bytes) || 0;
        typeMap[label].count += 1;
      }

      const currentUsage = await calculateTenantUsage(tenantId);

      res.status(200).json({
        success: true,
        current: currentUsage,
        history: snapshots ?? [],
        breakdown: Object.values(typeMap),
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/tenants/:id/members
 */
router.get(
  '/:id/members',
  requireSameTenantParam('id'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const { data: members, error } = await supabase
        .from('tenant_members')
        .select('id, user_id, role, joined_at, profiles(id, email, full_name)')
        .eq('tenant_id', req.auth!.tenantId)
        .order('joined_at', { ascending: true });

      if (error) {
        throw new Error(`Failed to load tenant members: ${error.message}`);
      }

      const formatted = (members ?? []).map((m) => {
        const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
        return {
          id: m.id,
          user_id: m.user_id,
          role: m.role,
          joined_at: m.joined_at,
          email: profile?.email || '',
          full_name: profile?.full_name || 'Unknown User',
        };
      });

      res.status(200).json({
        success: true,
        members: formatted,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/tenants/:id/members/:userId
 * Owner only: update a member's role.
 */
router.patch(
  '/:id/members/:userId',
  requireSameTenantParam('id'),
  requireOwner,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = updateMemberRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: 'Invalid role value.' });
        return;
      }

      const targetUserId = req.params.userId;
      if (targetUserId === req.auth!.userId && parsed.data.role !== 'owner') {
        res.status(400).json({
          success: false,
          error: 'Owners cannot demote themselves.',
        });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data: updated, error } = await supabase
        .from('tenant_members')
        .update({ role: parsed.data.role })
        .eq('tenant_id', req.auth!.tenantId)
        .eq('user_id', targetUserId)
        .select('id, user_id, role, joined_at')
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to update member role: ${error.message}`);
      }
      if (!updated) {
        res.status(404).json({ success: false, error: 'Member not found in tenant.' });
        return;
      }

      res.status(200).json({ success: true, member: updated });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/tenants/:id/members/:userId
 * Owner can remove any non-owner member (prevents orphan tenant).
 */
router.delete(
  '/:id/members/:userId',
  requireSameTenantParam('id'),
  requireOwner,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const targetUserId = req.params.userId;
      if (targetUserId === req.auth!.userId) {
        res.status(400).json({
          success: false,
          error: 'Tenant owner cannot remove themselves.',
        });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data: target, error: findErr } = await supabase
        .from('tenant_members')
        .select('id, user_id, role, profiles(full_name)')
        .eq('tenant_id', req.auth!.tenantId)
        .eq('user_id', targetUserId)
        .maybeSingle();

      if (findErr) {
        throw new Error(`Failed to locate member: ${findErr.message}`);
      }
      if (!target) {
        res.status(404).json({ success: false, error: 'Member not found in tenant.' });
        return;
      }

      const { error: delErr } = await supabase
        .from('tenant_members')
        .delete()
        .eq('id', target.id)
        .eq('tenant_id', req.auth!.tenantId);

      if (delErr) {
        throw new Error(`Failed to remove member: ${delErr.message}`);
      }

      const profile = Array.isArray(target.profiles)
        ? target.profiles[0]
        : target.profiles;

      await logActivity({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'member_removed',
        details: { removed_user_id: targetUserId, full_name: profile?.full_name || 'User' },
      });

      res.status(200).json({ success: true, message: 'Member removed from tenant.' });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/tenants/:id/invites
 * Owner only: list tenant invite codes.
 */
router.get(
  '/:id/invites',
  requireSameTenantParam('id'),
  requireOwner,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const { data: invites, error } = await supabase
        .from('invite_codes')
        .select('id, code, role, max_uses, uses_count, expires_at, is_active, created_at, profiles(full_name)')
        .eq('tenant_id', req.auth!.tenantId)
        .order('created_at', { ascending: false });

      if (error) {
        throw new Error(`Failed to fetch invite codes: ${error.message}`);
      }

      const formatted = (invites ?? []).map((inv) => {
        const profile = Array.isArray(inv.profiles) ? inv.profiles[0] : inv.profiles;
        return {
          id: inv.id,
          code: inv.code,
          role: inv.role,
          max_uses: inv.max_uses,
          uses_count: inv.uses_count,
          expires_at: inv.expires_at,
          is_active: inv.is_active,
          created_at: inv.created_at,
          created_by_name: profile?.full_name || 'Owner',
        };
      });

      res.status(200).json({ success: true, invites: formatted });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/tenants/:id/invites
 * Owner only: generate a new invite code.
 */
router.post(
  '/:id/invites',
  requireSameTenantParam('id'),
  requireOwner,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = createInviteSchema.safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid invite code options.',
        });
        return;
      }

      const hours =
        parsed.data.expires_in_hours ?? SYSTEM_CONFIG.DEFAULT_INVITE_EXPIRY_HOURS;
      const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
      const code = generateInviteCode();

      const supabase = getSupabaseAdmin();
      const { data: invite, error } = await supabase
        .from('invite_codes')
        .insert({
          tenant_id: req.auth!.tenantId,
          code,
          created_by: req.auth!.userId,
          role: 'member',
          max_uses: parsed.data.max_uses ?? null,
          expires_at: expiresAt,
          is_active: true,
        })
        .select('id, code, role, max_uses, uses_count, expires_at, is_active, created_at')
        .single();

      if (error || !invite) {
        throw new Error(`Failed to create invite code: ${error?.message}`);
      }

      res.status(201).json({ success: true, invite });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/tenants/:id/invites/:inviteId
 * Owner only: deactivate/revoke an invite code.
 */
router.delete(
  '/:id/invites/:inviteId',
  requireSameTenantParam('id'),
  requireOwner,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const { data: updated, error } = await supabase
        .from('invite_codes')
        .update({ is_active: false })
        .eq('id', req.params.inviteId)
        .eq('tenant_id', req.auth!.tenantId)
        .select('id')
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to revoke invite code: ${error.message}`);
      }
      if (!updated) {
        res.status(404).json({ success: false, error: 'Invite code not found.' });
        return;
      }

      res.status(200).json({ success: true, message: 'Invite code deactivated.' });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/tenants/:id/activity
 * Tenant-specific activity log timeline (filterable by action).
 */
router.get(
  '/:id/activity',
  requireSameTenantParam('id'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const actionFilter =
        typeof req.query.action === 'string' && req.query.action.trim() !== ''
          ? req.query.action.trim()
          : null;

      let query = supabase
        .from('activity_logs')
        .select('id, tenant_id, user_id, action, file_id, file_name, details, created_at, profiles(full_name, email)')
        .eq('tenant_id', req.auth!.tenantId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (actionFilter && actionFilter !== 'all') {
        query = query.eq('action', actionFilter);
      }

      const { data: logs, error } = await query;
      if (error) {
        throw new Error(`Failed to load activity log: ${error.message}`);
      }

      const formatted = (logs ?? []).map((entry) => {
        const profile = Array.isArray(entry.profiles)
          ? entry.profiles[0]
          : entry.profiles;
        return {
          id: entry.id,
          tenant_id: entry.tenant_id,
          user_id: entry.user_id,
          user_name: profile?.full_name || 'System',
          user_email: profile?.email || '',
          action: entry.action,
          file_id: entry.file_id,
          file_name: entry.file_name,
          details: entry.details || {},
          created_at: entry.created_at,
        };
      });

      res.status(200).json({
        success: true,
        activities: formatted,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
