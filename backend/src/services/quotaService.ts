import {
  SYSTEM_CONFIG,
  formatBytesToMB,
} from '../../../src/config/systemConfig';
import { getSupabaseAdmin } from '../lib/supabase';
import { TenantUsage } from '../types';

interface VersionSizeRow {
  storage_path: string;
  size_bytes: number;
  file_id: string;
}

/**
 * Authoritatively calculate a tenant's storage usage from all stored versions.
 *
 * Deduplication rule (Bonus #1):
 *   Identical files within the same tenant share one physical storage_path
 *   ({tenant_id}/blobs/{sha256}.{ext}). Distinct storage_paths are summed once
 *   so every unique stored version counts toward the 15 MB quota, while exact
 *   duplicate content inside the same tenant is stored once and counted once.
 */
export async function calculateTenantUsage(tenantId: string): Promise<TenantUsage> {
  const supabase = getSupabaseAdmin();

  const { data: versions, error } = await supabase
    .from('file_versions')
    .select('storage_path, size_bytes, file_id')
    .eq('tenant_id', tenantId);

  if (error) {
    throw new Error(`Failed to calculate tenant storage usage: ${error.message}`);
  }

  const rows = (versions ?? []) as VersionSizeRow[];
  const uniqueBlobs = new Map<string, number>();
  const uniqueFiles = new Set<string>();
  let logicalBytes = 0;

  for (const row of rows) {
    const size = Number(row.size_bytes) || 0;
    logicalBytes += size;
    uniqueFiles.add(row.file_id);
    if (!uniqueBlobs.has(row.storage_path)) {
      uniqueBlobs.set(row.storage_path, size);
    }
  }

  let usedBytes = 0;
  for (const size of uniqueBlobs.values()) {
    usedBytes += size;
  }

  const quotaBytes = SYSTEM_CONFIG.TENANT_QUOTA_BYTES;
  const remainingBytes = Math.max(0, quotaBytes - usedBytes);
  const dedupSavedBytes = Math.max(0, logicalBytes - usedBytes);
  const percentageUsed =
    quotaBytes > 0 ? Math.min(100, Number(((usedBytes / quotaBytes) * 100).toFixed(2))) : 0;

  return {
    tenant_id: tenantId,
    quota_bytes: quotaBytes,
    used_bytes: usedBytes,
    remaining_bytes: remainingBytes,
    logical_bytes: logicalBytes,
    dedup_saved_bytes: dedupSavedBytes,
    percentage_used: percentageUsed,
    file_count: uniqueFiles.size,
    version_count: rows.length,
    unique_blob_count: uniqueBlobs.size,
  };
}

/**
 * Check whether adding a file/version with `additionalBytes` fits within the
 * tenant's quota. Returns an exact human-readable rejection message if not.
 */
export function buildQuotaExceededMessage(
  usedBytes: number,
  requiredBytes: number,
  quotaBytes: number = SYSTEM_CONFIG.TENANT_QUOTA_BYTES
): string {
  return `Upload rejected: this tenant has ${formatBytesToMB(usedBytes)} used, the file requires ${formatBytesToMB(requiredBytes)}, and the quota is ${formatBytesToMB(quotaBytes)}.`;
}

/**
 * Record a point-in-time snapshot for the Bonus storage usage chart.
 * Best-effort: failure to record a snapshot does not break file operations.
 */
export async function recordUsageSnapshot(tenantId: string): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const usage = await calculateTenantUsage(tenantId);
    await supabase.from('usage_snapshots').insert({
      tenant_id: tenantId,
      used_bytes: usage.used_bytes,
      logical_bytes: usage.logical_bytes,
      file_count: usage.file_count,
      version_count: usage.version_count,
    });
  } catch (err) {
    console.warn('Warning: failed to record usage snapshot:', err);
  }
}
