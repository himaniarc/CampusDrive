import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { env } from '../config/env';
import { getSupabaseAdmin } from '../lib/supabase';
import { requireAuth } from '../middleware/auth';
import { uploadSingleFile } from '../middleware/upload';
import { logActivity } from '../services/activityService';
import {
  buildTenantBlobPath,
  isPreviewableMime,
  validateUploadedFile,
} from '../services/fileValidation';
import {
  buildQuotaExceededMessage,
  calculateTenantUsage,
  recordUsageSnapshot,
} from '../services/quotaService';
import {
  blobExistsInTenant,
  createSignedDownloadUrl,
  deleteOrphanedBlobs,
  downloadObject,
  uploadObject,
} from '../services/storageService';
import { pruneOldVersions } from '../services/versionService';

const router = Router();

// Every file endpoint requires authentication + tenant resolution
router.use(requireAuth);

function safeContentDispositionFilename(name: string): string {
  const cleaned = name.replace(/["\r\n]/g, '_');
  return `attachment; filename="${cleaned}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * GET /api/files
 * Lists all files belonging to the authenticated user's tenant.
 * Supports ?search=, ?sort=name|size|date, ?order=asc|desc, ?type=pdf|png|jpg|docx
 */
router.get(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const search =
        typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const sortParam =
        typeof req.query.sort === 'string' ? req.query.sort.toLowerCase() : 'date';
      const orderAsc =
        typeof req.query.order === 'string' &&
        req.query.order.toLowerCase() === 'asc';
      const typeFilter =
        typeof req.query.type === 'string'
          ? req.query.type.trim().toLowerCase()
          : '';

      const sortColumnMap: Record<string, string> = {
        name: 'name',
        size: 'size_bytes',
        date: 'updated_at',
      };
      const sortColumn = sortColumnMap[sortParam] || 'updated_at';

      let query = supabase
        .from('files')
        .select(
          `id, tenant_id, name, mime_type, extension, owner_id,
           current_version_id, current_version_number, size_bytes, content_hash,
           created_at, updated_at,
           profiles:owner_id(full_name, email),
           file_versions!file_versions_file_id_fkey(id, is_deduplicated)`
        )
        .eq('tenant_id', tenantId)
        .order(sortColumn, { ascending: orderAsc });

      if (search) {
        query = query.ilike('name', `%${search}%`);
      }

      if (typeFilter && typeFilter !== 'all') {
        if (typeFilter === 'jpg' || typeFilter === 'jpeg') {
          query = query.in('extension', ['.jpg', '.jpeg']);
        } else {
          const ext = typeFilter.startsWith('.') ? typeFilter : `.${typeFilter}`;
          query = query.eq('extension', ext);
        }
      }

      const { data: files, error } = await query;
      if (error) {
        throw new Error(`Failed to list files: ${error.message}`);
      }

      const formatted = (files ?? []).map((f) => {
        const owner = Array.isArray(f.profiles) ? f.profiles[0] : f.profiles;
        const versionsArr = Array.isArray(f.file_versions) ? f.file_versions : [];
        const currentVer = versionsArr.find((v) => v.id === f.current_version_id);
        return {
          id: f.id,
          tenant_id: f.tenant_id,
          name: f.name,
          mime_type: f.mime_type,
          extension: f.extension,
          owner_id: f.owner_id,
          owner_name: owner?.full_name || 'Member',
          owner_email: owner?.email || '',
          current_version_id: f.current_version_id,
          current_version_number: f.current_version_number,
          version_count: versionsArr.length,
          is_deduplicated: Boolean(currentVer?.is_deduplicated),
          is_previewable: isPreviewableMime(f.mime_type),
          size_bytes: Number(f.size_bytes),
          content_hash: f.content_hash,
          created_at: f.created_at,
          updated_at: f.updated_at,
        };
      });

      const usage = await calculateTenantUsage(tenantId);

      res.status(200).json({
        success: true,
        files: formatted,
        usage,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/files
 * Uploads a file directly from memory buffer to private Supabase Storage.
 * - Rejects disallowed types & spoofed magic bytes
 * - Deduplicates identical SHA-256 content within the same tenant
 * - Enforces strict 15 MB per-tenant quota with exact MB figures
 * - Creates a new version when filename already exists in the tenant
 * - Automatically prunes versions beyond MAX_VERSIONS_PER_FILE (3)
 */
router.post(
  '/',
  uploadSingleFile,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({
          success: false,
          error: 'No file uploaded. Attach a file in the "file" form field.',
        });
        return;
      }

      const validation = validateUploadedFile(
        req.file.originalname,
        req.file.mimetype,
        req.file.buffer
      );

      if (!validation.ok) {
        res.status(400).json({
          success: false,
          error: validation.error,
        });
        return;
      }

      const { sanitizedName, extension, canonicalMimeType, contentHash, sizeBytes } =
        validation.data;
      const tenantId = req.auth!.tenantId;
      const userId = req.auth!.userId;
      const supabase = getSupabaseAdmin();

      const storagePath = buildTenantBlobPath(tenantId, contentHash, extension);

      // Per-tenant deduplication check
      const isDuplicateBlob = await blobExistsInTenant(tenantId, storagePath);
      const additionalBytes = isDuplicateBlob ? 0 : sizeBytes;

      // Authoritative quota check against ALL stored versions (unique blobs)
      const currentUsage = await calculateTenantUsage(tenantId);
      if (currentUsage.used_bytes + additionalBytes > currentUsage.quota_bytes) {
        res.status(413).json({
          success: false,
          code: 'QUOTA_EXCEEDED',
          error: buildQuotaExceededMessage(
            currentUsage.used_bytes,
            additionalBytes,
            currentUsage.quota_bytes
          ),
          usage: {
            used_bytes: currentUsage.used_bytes,
            required_bytes: additionalBytes,
            quota_bytes: currentUsage.quota_bytes,
            remaining_bytes: currentUsage.remaining_bytes,
          },
        });
        return;
      }

      // Upload binary buffer directly to Supabase Storage (skipped if deduplicated!)
      if (!isDuplicateBlob) {
        await uploadObject(storagePath, req.file.buffer, canonicalMimeType);
      }

      // Check whether this filename already exists inside the same tenant
      const { data: existingFile, error: findErr } = await supabase
        .from('files')
        .select('id, name, current_version_number')
        .eq('tenant_id', tenantId)
        .eq('name', sanitizedName)
        .maybeSingle();

      if (findErr) {
        throw new Error(`Failed to check existing file: ${findErr.message}`);
      }

      let fileRecord: Record<string, unknown>;
      let versionRecord: Record<string, unknown>;
      let isNewVersion = false;
      let prunedCount = 0;

      if (existingFile) {
        isNewVersion = true;
        const { data: latestVer } = await supabase
          .from('file_versions')
          .select('version_number')
          .eq('tenant_id', tenantId)
          .eq('file_id', existingFile.id)
          .order('version_number', { ascending: false })
          .limit(1)
          .maybeSingle();

        const nextVersionNumber =
          Math.max(
            Number(existingFile.current_version_number) || 0,
            Number(latestVer?.version_number) || 0
          ) + 1;

        const { data: newVer, error: verErr } = await supabase
          .from('file_versions')
          .insert({
            file_id: existingFile.id,
            tenant_id: tenantId,
            version_number: nextVersionNumber,
            storage_path: storagePath,
            content_hash: contentHash,
            size_bytes: sizeBytes,
            mime_type: canonicalMimeType,
            uploaded_by: userId,
            is_deduplicated: isDuplicateBlob,
          })
          .select('*')
          .single();

        if (verErr || !newVer) {
          throw new Error(`Failed to create file version: ${verErr?.message}`);
        }

        const { data: updatedFile, error: updateErr } = await supabase
          .from('files')
          .update({
            mime_type: canonicalMimeType,
            extension,
            current_version_id: newVer.id,
            current_version_number: nextVersionNumber,
            size_bytes: sizeBytes,
            content_hash: contentHash,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingFile.id)
          .eq('tenant_id', tenantId)
          .select('*')
          .single();

        if (updateErr || !updatedFile) {
          throw new Error(`Failed to update file record: ${updateErr?.message}`);
        }

        // Automatically prune versions beyond MAX_VERSIONS_PER_FILE (3)
        const pruneResult = await pruneOldVersions(tenantId, existingFile.id);
        prunedCount = pruneResult.prunedCount;

        fileRecord = updatedFile;
        versionRecord = newVer;
      } else {
        const { data: newFile, error: fileErr } = await supabase
          .from('files')
          .insert({
            tenant_id: tenantId,
            name: sanitizedName,
            mime_type: canonicalMimeType,
            extension,
            owner_id: userId,
            current_version_number: 1,
            size_bytes: sizeBytes,
            content_hash: contentHash,
          })
          .select('*')
          .single();

        if (fileErr || !newFile) {
          if (!isDuplicateBlob) {
            await deleteOrphanedBlobs(tenantId, [storagePath]);
          }
          throw new Error(`Failed to create file record: ${fileErr?.message}`);
        }

        const { data: newVer, error: verErr } = await supabase
          .from('file_versions')
          .insert({
            file_id: newFile.id,
            tenant_id: tenantId,
            version_number: 1,
            storage_path: storagePath,
            content_hash: contentHash,
            size_bytes: sizeBytes,
            mime_type: canonicalMimeType,
            uploaded_by: userId,
            is_deduplicated: isDuplicateBlob,
          })
          .select('*')
          .single();

        if (verErr || !newVer) {
          await supabase.from('files').delete().eq('id', newFile.id);
          if (!isDuplicateBlob) {
            await deleteOrphanedBlobs(tenantId, [storagePath]);
          }
          throw new Error(`Failed to create initial file version: ${verErr?.message}`);
        }

        const { data: finalized } = await supabase
          .from('files')
          .update({ current_version_id: newVer.id })
          .eq('id', newFile.id)
          .eq('tenant_id', tenantId)
          .select('*')
          .single();

        fileRecord = finalized || newFile;
        versionRecord = newVer;
      }

      await logActivity({
        tenantId,
        userId,
        action: 'upload',
        fileId: fileRecord.id as string,
        fileName: sanitizedName,
        details: {
          version_number: versionRecord.version_number,
          size_bytes: sizeBytes,
          is_new_version: isNewVersion,
          is_deduplicated: isDuplicateBlob,
          pruned_versions: prunedCount,
        },
      });

      await recordUsageSnapshot(tenantId);
      const updatedUsage = await calculateTenantUsage(tenantId);

      res.status(isNewVersion ? 200 : 201).json({
        success: true,
        message: isNewVersion
          ? `Uploaded version ${versionRecord.version_number} of "${sanitizedName}".`
          : `Uploaded "${sanitizedName}".`,
        file: fileRecord,
        version: versionRecord,
        is_new_version: isNewVersion,
        is_deduplicated: isDuplicateBlob,
        pruned_versions: prunedCount,
        usage: updatedUsage,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/files/:id
 * Fetch metadata for a single file strictly scoped to the user's tenant.
 */
router.get(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const { data: file, error } = await supabase
        .from('files')
        .select('*, profiles:owner_id(full_name, email)')
        .eq('id', req.params.id)
        .eq('tenant_id', req.auth!.tenantId)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to fetch file: ${error.message}`);
      }
      if (!file) {
        res.status(404).json({
          success: false,
          error: 'File not found in your tenant vault.',
        });
        return;
      }

      res.status(200).json({ success: true, file });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/files/:id/download
 * Streams the current version directly from Supabase Storage and logs download.
 */
router.get(
  '/:id/download',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file, error } = await supabase
        .from('files')
        .select('id, name, mime_type, current_version_id, current_version_number')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to locate file: ${error.message}`);
      }
      if (!file || !file.current_version_id) {
        res.status(404).json({
          success: false,
          error: 'File not found in your tenant vault.',
        });
        return;
      }

      const { data: version, error: verErr } = await supabase
        .from('file_versions')
        .select('storage_path, size_bytes, mime_type')
        .eq('id', file.current_version_id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (verErr || !version) {
        res.status(404).json({
          success: false,
          error: 'File version not found.',
        });
        return;
      }

      const buffer = await downloadObject(version.storage_path);

      await logActivity({
        tenantId,
        userId: req.auth!.userId,
        action: 'download',
        fileId: file.id,
        fileName: file.name,
        details: { version_number: file.current_version_number },
      });

      res.setHeader('Content-Type', version.mime_type || file.mime_type);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader(
        'Content-Disposition',
        safeContentDispositionFilename(file.name)
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/files/:id/preview
 * Bonus feature: returns a short-lived signed URL for browser PDF/image preview.
 */
router.get(
  '/:id/preview',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file, error } = await supabase
        .from('files')
        .select('id, name, mime_type, current_version_id')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to fetch file for preview: ${error.message}`);
      }
      if (!file || !file.current_version_id) {
        res.status(404).json({
          success: false,
          error: 'File not found in your tenant vault.',
        });
        return;
      }

      if (!isPreviewableMime(file.mime_type)) {
        res.status(400).json({
          success: false,
          error: 'Browser preview is supported for PDF, PNG, and JPG files only.',
        });
        return;
      }

      const { data: version, error: verErr } = await supabase
        .from('file_versions')
        .select('storage_path, mime_type')
        .eq('id', file.current_version_id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (verErr || !version) {
        res.status(404).json({ success: false, error: 'File version not found.' });
        return;
      }

      const signedUrl = await createSignedDownloadUrl(version.storage_path, {
        expiresInSeconds: SYSTEM_CONFIG.SIGNED_URL_TTL_SECONDS,
      });

      res.status(200).json({
        success: true,
        preview_url: signedUrl,
        mime_type: version.mime_type,
        file_name: file.name,
        expires_in_seconds: SYSTEM_CONFIG.SIGNED_URL_TTL_SECONDS,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/files/:id
 * Deletes a file, all its versions, its share links, and unreferenced storage blobs.
 * Storage quota is freed immediately. Activity log survives deletion.
 */
router.delete(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file, error: findErr } = await supabase
        .from('files')
        .select('id, name, size_bytes')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (findErr) {
        throw new Error(`Failed to locate file: ${findErr.message}`);
      }
      if (!file) {
        res.status(404).json({
          success: false,
          error: 'File not found in your tenant vault.',
        });
        return;
      }

      const { data: versions } = await supabase
        .from('file_versions')
        .select('storage_path')
        .eq('tenant_id', tenantId)
        .eq('file_id', file.id);

      const candidatePaths = (versions ?? []).map((v) => v.storage_path as string);

      // Clear circular FK before delete
      await supabase
        .from('files')
        .update({ current_version_id: null })
        .eq('id', file.id)
        .eq('tenant_id', tenantId);

      // Deleting from files cascades to file_versions & share_links
      const { error: delErr } = await supabase
        .from('files')
        .delete()
        .eq('id', file.id)
        .eq('tenant_id', tenantId);

      if (delErr) {
        throw new Error(`Failed to delete file: ${delErr.message}`);
      }

      // Remove physical objects ONLY if no other file_versions row in this tenant uses them
      const deletedBlobs = await deleteOrphanedBlobs(tenantId, candidatePaths);

      await logActivity({
        tenantId,
        userId: req.auth!.userId,
        action: 'delete',
        fileId: file.id,
        fileName: file.name,
        details: {
          removed_version_count: candidatePaths.length,
          removed_blob_count: deletedBlobs.length,
        },
      });

      await recordUsageSnapshot(tenantId);
      const usage = await calculateTenantUsage(tenantId);

      res.status(200).json({
        success: true,
        message: `Deleted "${file.name}" and freed its storage immediately.`,
        usage,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/files/:id/versions
 * Lists retained versions (up to SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE = 3).
 */
router.get(
  '/:id/versions',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file, error: fileErr } = await supabase
        .from('files')
        .select('id, name, current_version_id, current_version_number')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (fileErr) {
        throw new Error(`Failed to verify file: ${fileErr.message}`);
      }
      if (!file) {
        res.status(404).json({
          success: false,
          error: 'File not found in your tenant vault.',
        });
        return;
      }

      const { data: versions, error } = await supabase
        .from('file_versions')
        .select(
          'id, file_id, version_number, content_hash, size_bytes, mime_type, uploaded_by, is_deduplicated, created_at, profiles:uploaded_by(full_name, email)'
        )
        .eq('tenant_id', tenantId)
        .eq('file_id', file.id)
        .order('version_number', { ascending: false });

      if (error) {
        throw new Error(`Failed to load versions: ${error.message}`);
      }

      const formatted = (versions ?? []).map((v) => {
        const uploader = Array.isArray(v.profiles) ? v.profiles[0] : v.profiles;
        return {
          id: v.id,
          file_id: v.file_id,
          version_number: v.version_number,
          is_current: v.id === file.current_version_id,
          content_hash: v.content_hash,
          size_bytes: Number(v.size_bytes),
          mime_type: v.mime_type,
          uploaded_by: v.uploaded_by,
          uploader_name: uploader?.full_name || 'Member',
          uploader_email: uploader?.email || '',
          is_deduplicated: Boolean(v.is_deduplicated),
          created_at: v.created_at,
        };
      });

      res.status(200).json({
        success: true,
        file: {
          id: file.id,
          name: file.name,
          current_version_id: file.current_version_id,
          current_version_number: file.current_version_number,
          max_versions_retained: SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE,
        },
        versions: formatted,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/files/:id/versions/:versionId/download
 * Downloads a specific older version belonging to the user's tenant.
 */
router.get(
  '/:id/versions/:versionId/download',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file } = await supabase
        .from('files')
        .select('id, name, mime_type')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (!file) {
        res.status(404).json({ success: false, error: 'File not found.' });
        return;
      }

      const { data: version } = await supabase
        .from('file_versions')
        .select('id, version_number, storage_path, mime_type')
        .eq('id', req.params.versionId)
        .eq('file_id', file.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (!version) {
        res.status(404).json({ success: false, error: 'Version not found.' });
        return;
      }

      const buffer = await downloadObject(version.storage_path);
      const downloadName = `v${version.version_number}-${file.name}`;

      await logActivity({
        tenantId,
        userId: req.auth!.userId,
        action: 'download',
        fileId: file.id,
        fileName: file.name,
        details: { version_number: version.version_number },
      });

      res.setHeader('Content-Type', version.mime_type || file.mime_type);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader(
        'Content-Disposition',
        safeContentDispositionFilename(downloadName)
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/files/:id/versions/:versionId/restore
 * Restores an older version by creating a new head version referencing its blob.
 * Prunes versions beyond MAX_VERSIONS_PER_FILE (3).
 */
router.post(
  '/:id/versions/:versionId/restore',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file } = await supabase
        .from('files')
        .select('id, name, current_version_id, current_version_number')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (!file) {
        res.status(404).json({ success: false, error: 'File not found.' });
        return;
      }

      const { data: sourceVersion } = await supabase
        .from('file_versions')
        .select('*')
        .eq('id', req.params.versionId)
        .eq('file_id', file.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (!sourceVersion) {
        res.status(404).json({ success: false, error: 'Version not found.' });
        return;
      }

      if (sourceVersion.id === file.current_version_id) {
        res.status(400).json({
          success: false,
          error: 'Selected version is already the current version.',
        });
        return;
      }

      const { data: latestVer } = await supabase
        .from('file_versions')
        .select('version_number')
        .eq('tenant_id', tenantId)
        .eq('file_id', file.id)
        .order('version_number', { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextVersionNumber =
        Math.max(
          Number(file.current_version_number) || 0,
          Number(latestVer?.version_number) || 0
        ) + 1;

      const { data: restoredVer, error: insErr } = await supabase
        .from('file_versions')
        .insert({
          file_id: file.id,
          tenant_id: tenantId,
          version_number: nextVersionNumber,
          storage_path: sourceVersion.storage_path,
          content_hash: sourceVersion.content_hash,
          size_bytes: sourceVersion.size_bytes,
          mime_type: sourceVersion.mime_type,
          uploaded_by: req.auth!.userId,
          is_deduplicated: true,
        })
        .select('*')
        .single();

      if (insErr || !restoredVer) {
        throw new Error(`Failed to restore version: ${insErr?.message}`);
      }

      await supabase
        .from('files')
        .update({
          current_version_id: restoredVer.id,
          current_version_number: nextVersionNumber,
          size_bytes: sourceVersion.size_bytes,
          content_hash: sourceVersion.content_hash,
          mime_type: sourceVersion.mime_type,
          updated_at: new Date().toISOString(),
        })
        .eq('id', file.id)
        .eq('tenant_id', tenantId);

      const pruneResult = await pruneOldVersions(tenantId, file.id);

      await logActivity({
        tenantId,
        userId: req.auth!.userId,
        action: 'restore',
        fileId: file.id,
        fileName: file.name,
        details: {
          restored_from_version: sourceVersion.version_number,
          new_version_number: nextVersionNumber,
          pruned_versions: pruneResult.prunedCount,
        },
      });

      await recordUsageSnapshot(tenantId);
      const usage = await calculateTenantUsage(tenantId);

      res.status(200).json({
        success: true,
        message: `Restored "${file.name}" from v${sourceVersion.version_number} as v${nextVersionNumber}.`,
        version: restoredVer,
        pruned_versions: pruneResult.prunedCount,
        usage,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/files/:id/share
 * Creates a cryptographically unpredictable expiring share link (10 minutes).
 */
router.post(
  '/:id/share',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file, error } = await supabase
        .from('files')
        .select('id, name, current_version_id, current_version_number')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to locate file for sharing: ${error.message}`);
      }
      if (!file || !file.current_version_id) {
        res.status(404).json({
          success: false,
          error: 'File not found in your tenant vault.',
        });
        return;
      }

      const token = crypto.randomBytes(32).toString('base64url');
      const expiresAt = new Date(
        Date.now() + SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MS
      ).toISOString();

      const { data: share, error: shareErr } = await supabase
        .from('share_links')
        .insert({
          tenant_id: tenantId,
          file_id: file.id,
          version_id: file.current_version_id,
          token,
          created_by: req.auth!.userId,
          expires_at: expiresAt,
        })
        .select('id, token, file_id, version_id, expires_at, revoked_at, download_count, created_at')
        .single();

      if (shareErr || !share) {
        throw new Error(`Failed to create share link: ${shareErr?.message}`);
      }

      const shareUrl = `${env.BACKEND_PUBLIC_URL}/s/${token}`;

      await logActivity({
        tenantId,
        userId: req.auth!.userId,
        action: 'share',
        fileId: file.id,
        fileName: file.name,
        details: {
          version_number: file.current_version_number,
          expires_at: expiresAt,
          expiry_minutes: SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES,
        },
      });

      res.status(201).json({
        success: true,
        share: {
          ...share,
          file_name: file.name,
          share_url: shareUrl,
          expiry_minutes: SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/files/:id/shares
 * Lists share links created for a specific file in this tenant.
 */
router.get(
  '/:id/shares',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const supabase = getSupabaseAdmin();
      const tenantId = req.auth!.tenantId;

      const { data: file } = await supabase
        .from('files')
        .select('id, name')
        .eq('id', req.params.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (!file) {
        res.status(404).json({ success: false, error: 'File not found.' });
        return;
      }

      const { data: shares, error } = await supabase
        .from('share_links')
        .select(
          'id, token, file_id, version_id, created_by, expires_at, revoked_at, download_count, created_at, profiles:created_by(full_name)'
        )
        .eq('tenant_id', tenantId)
        .eq('file_id', file.id)
        .order('created_at', { ascending: false });

      if (error) {
        throw new Error(`Failed to fetch share links: ${error.message}`);
      }

      const now = Date.now();
      const formatted = (shares ?? []).map((s) => {
        const creator = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
        const isRevoked = Boolean(s.revoked_at);
        const isExpired = new Date(s.expires_at).getTime() <= now;
        return {
          id: s.id,
          token: s.token,
          file_id: s.file_id,
          file_name: file.name,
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

export default router;
