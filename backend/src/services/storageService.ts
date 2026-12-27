import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { getSupabaseAdmin } from '../lib/supabase';

/**
 * Check if a physical object already exists in this tenant's file_versions.
 * Ensures deduplication stays strictly inside the tenant boundary.
 */
export async function blobExistsInTenant(
  tenantId: string,
  storagePath: string
): Promise<boolean> {
  const supabase = getSupabaseAdmin();
  const { count, error } = await supabase
    .from('file_versions')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('storage_path', storagePath);

  if (error) {
    throw new Error(`Failed to check existing blob reference: ${error.message}`);
  }
  return (count ?? 0) > 0;
}

/**
 * Upload binary content directly from memory buffer to Supabase Storage.
 * No temporary file is EVER written to the server's local disk.
 */
export async function uploadObject(
  storagePath: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.storage
    .from(SYSTEM_CONFIG.STORAGE_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      upsert: false,
      cacheControl: '3600',
    });

  // If object already existed (e.g. concurrent identical upload inside same tenant),
  // treat Duplicate/Already exists as idempotent success.
  if (error) {
    const msg = error.message.toLowerCase();
    if (!msg.includes('already exists') && !msg.includes('duplicate')) {
      throw new Error(`Object storage upload failed: ${error.message}`);
    }
  }
}

/**
 * Download an object directly from Supabase Storage into a Buffer.
 */
export async function downloadObject(storagePath: string): Promise<Buffer> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage
    .from(SYSTEM_CONFIG.STORAGE_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new Error(
      `Object storage download failed: ${error?.message || 'file not found'}`
    );
  }

  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Create a short-lived signed URL for authenticated preview or download.
 * Private files are NEVER exposed via permanently public URLs.
 */
export async function createSignedDownloadUrl(
  storagePath: string,
  options?: { downloadFilename?: string; expiresInSeconds?: number }
): Promise<string> {
  const supabase = getSupabaseAdmin();
  const ttl = options?.expiresInSeconds ?? SYSTEM_CONFIG.SIGNED_URL_TTL_SECONDS;
  const { data, error } = await supabase.storage
    .from(SYSTEM_CONFIG.STORAGE_BUCKET)
    .createSignedUrl(
      storagePath,
      ttl,
      options?.downloadFilename ? { download: options.downloadFilename } : undefined
    );

  if (error || !data?.signedUrl) {
    throw new Error(
      `Failed to generate signed URL: ${error?.message || 'unknown error'}`
    );
  }
  return data.signedUrl;
}

/**
 * Delete physical objects ONLY when no remaining file_versions row in the
 * same tenant references them. Protects deduplicated blobs safely!
 */
export async function deleteOrphanedBlobs(
  tenantId: string,
  candidatePaths: string[]
): Promise<string[]> {
  const uniquePaths = Array.from(new Set(candidatePaths.filter(Boolean)));
  if (uniquePaths.length === 0) return [];

  const supabase = getSupabaseAdmin();
  const toDelete: string[] = [];

  for (const objectPath of uniquePaths) {
    const { count, error } = await supabase
      .from('file_versions')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('storage_path', objectPath);

    if (error) {
      throw new Error(`Failed checking blob references: ${error.message}`);
    }

    if ((count ?? 0) === 0) {
      toDelete.push(objectPath);
    }
  }

  if (toDelete.length > 0) {
    const { error } = await supabase.storage
      .from(SYSTEM_CONFIG.STORAGE_BUCKET)
      .remove(toDelete);

    if (error) {
      console.warn('Warning: failed to remove object(s) from Supabase Storage:', error.message);
    }
  }

  return toDelete;
}
