import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { getSupabaseAdmin } from '../lib/supabase';
import { deleteOrphanedBlobs } from './storageService';

/**
 * Retain only the latest SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE (3) versions
 * for a given file. Older versions beyond the limit are deleted from
 * PostgreSQL and their orphaned objects are removed from Supabase Storage.
 */
export async function pruneOldVersions(
  tenantId: string,
  fileId: string
): Promise<{ prunedCount: number; deletedStoragePaths: string[] }> {
  const supabase = getSupabaseAdmin();

  const { data: versions, error } = await supabase
    .from('file_versions')
    .select('id, version_number, storage_path')
    .eq('tenant_id', tenantId)
    .eq('file_id', fileId)
    .order('version_number', { ascending: false });

  if (error) {
    throw new Error(`Failed to fetch versions for pruning: ${error.message}`);
  }

  const allVersions = versions ?? [];
  const maxKeep = SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE;

  if (allVersions.length <= maxKeep) {
    return { prunedCount: 0, deletedStoragePaths: [] };
  }

  const versionsToPrune = allVersions.slice(maxKeep);
  const idsToDelete = versionsToPrune.map((v) => v.id as string);
  const candidatePaths = versionsToPrune.map((v) => v.storage_path as string);

  const { error: deleteErr } = await supabase
    .from('file_versions')
    .delete()
    .eq('tenant_id', tenantId)
    .in('id', idsToDelete);

  if (deleteErr) {
    throw new Error(`Failed to delete old file versions: ${deleteErr.message}`);
  }

  const deletedStoragePaths = await deleteOrphanedBlobs(tenantId, candidatePaths);

  return {
    prunedCount: idsToDelete.length,
    deletedStoragePaths,
  };
}
