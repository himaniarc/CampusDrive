import { Router, Request, Response, NextFunction } from 'express';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { env } from '../config/env';
import { getSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import { logActivity } from '../services/activityService';
import { downloadObject } from '../services/storageService';

export const publicShareRouter = Router();
export const apiShareRouter = Router();

/**
 * PUBLIC ROUTE: GET /s/:token
 * Allows anyone with a valid, unexpired, unrevoked token to download the file.
 * Returns HTTP 410 Gone after expiry (10 minutes) or revocation.
 * Does NOT expose any private APIs or permanent storage URLs.
 */
publicShareRouter.get(
  '/:token',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawToken = req.params.token;
      const token = (Array.isArray(rawToken) ? rawToken[0] : rawToken || '').trim();
      if (!token || token.length < 16) {
        res.status(404).json({
          success: false,
          error: 'Share link not found.',
        });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { data: share, error } = await supabase
        .from('share_links')
        .select(
          'id, tenant_id, file_id, version_id, expires_at, revoked_at, download_count, files(name, mime_type), file_versions(storage_path, mime_type, version_number)'
        )
        .eq('token', token)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to look up share link: ${error.message}`);
      }

      if (!share) {
        res.status(404).json({
          success: false,
          error: 'This share link does not exist or has been deleted.',
        });
        return;
      }

      if (share.revoked_at) {
        res.status(410).json({
          success: false,
          code: 'LINK_REVOKED',
          error: 'This share link has been revoked and can no longer be used.',
        });
        return;
      }

      const expiresMs = new Date(share.expires_at).getTime();
      if (Date.now() > expiresMs) {
        res.status(410).json({
          success: false,
          code: 'LINK_EXPIRED',
          error: `This share link expired after ${SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES} minutes and can no longer be used.`,
          expired_at: share.expires_at,
        });
        return;
      }

      const fileObj = Array.isArray(share.files) ? share.files[0] : share.files;
      const versionObj = Array.isArray(share.file_versions)
        ? share.file_versions[0]
        : share.file_versions;

      if (!fileObj || !versionObj?.storage_path) {
        res.status(404).json({
          success: false,
          error: 'The shared file is no longer available.',
        });
        return;
      }

      const buffer = await downloadObject(versionObj.storage_path);

      // Increment download counter (best effort)
      await supabase
        .from('share_links')
        .update({ download_count: (Number(share.download_count) || 0) + 1 })
        .eq('id', share.id);

      await logActivity({
        tenantId: share.tenant_id,
        userId: null,
        action: 'download',
        fileId: share.file_id,
        fileName: fileObj.name,
        details: {
          via_share_link: true,
          share_id: share.id,
          version_number: versionObj.version_number,
        },
      });

      const safeName = fileObj.name.replace(/["\r\n]/g, '_');
      res.setHeader('Content-Type', versionObj.mime_type || fileObj.mime_type);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(fileObj.name)}`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

// Protected share management APIs
apiShareRouter.use(requireAuth);

/**
 * GET /api/shares
 * Lists all share links belonging to the authenticated user's tenant.
 */
apiShareRouter.get(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: shares, error } = await supabase
        .from('share_links')
        .select(
          'id, token, file_id, version_id, created_by, expires_at, revoked_at, download_count, created_at, files(name, extension, size_bytes), profiles:created_by(full_name, email)'
        )
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false });

      if (error) {
        throw new Error(`Failed to fetch share links: ${error.message}`);
      }

      const now = Date.now();
      const formatted = (shares ?? []).map((s) => {
        const fileObj = Array.isArray(s.files) ? s.files[0] : s.files;
        const creator = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
        const isRevoked = Boolean(s.revoked_at);
        const isExpired = new Date(s.expires_at).getTime() <= now;
        return {
          id: s.id,
          token: s.token,
          file_id: s.file_id,
          file_name: fileObj?.name || 'Deleted file',
          file_extension: fileObj?.extension || '',
          version_id: s.version_id,
          created_by: s.created_by,
          created_by_name: creator?.full_name || 'Member',
          expires_at: s.expires_at,
          revoked_at: s.revoked_at,
          download_count: s.download_count,
          created_at: s.created_at,
          share_url: `${env.BACKEND_PUBLIC_URL}/s/${s.token}`,
          status: isRevoked ? 'revoked' : isExpired ? 'expired' : 'active',
        };
      });

      res.status(200).json({ success: true, shares: formatted });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/shares/:id
 * Revokes an active share link. Allowed for the link creator or the tenant owner.
 */
apiShareRouter.delete(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: share, error: findErr } = await supabase
        .from('share_links')
        .select('id, file_id, created_by, revoked_at, files(name)')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (findErr) {
        throw new Error(`Failed to locate share link: ${findErr.message}`);
      }
      if (!share) {
        res.status(404).json({
          success: false,
          error: 'Share link not found in your tenant.',
        });
        return;
      }

      if (
        share.created_by !== req.auth!.userId &&
        req.auth!.role !== 'owner'
      ) {
        res.status(403).json({
          success: false,
          error: 'Only the link creator or tenant owner can revoke this share link.',
        });
        return;
      }

      if (share.revoked_at) {
        res.status(200).json({
          success: true,
          message: 'Share link was already revoked.',
        });
        return;
      }

      const { error: updateErr } = await supabase
        .from('share_links')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', share.id)
        .eq('tenant_id', tenantId);

      if (updateErr) {
        throw new Error(`Failed to revoke share link: ${updateErr.message}`);
      }

      const fileObj = Array.isArray(share.files) ? share.files[0] : share.files;
      await logActivity({
        tenantId,
        userId: req.auth!.userId,
        action: 'revoke_share',
        fileId: share.file_id,
        fileName: fileObj?.name || null,
        details: { share_id: share.id },
      });

      res.status(200).json({
        success: true,
        message: 'Share link revoked immediately.',
      });
    } catch (err) {
      next(err);
    }
  }
);
