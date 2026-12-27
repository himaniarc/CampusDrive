import { ActivityAction } from '../../../src/config/systemConfig';
import { getSupabaseAdmin } from '../lib/supabase';

export interface ActivityEntryInput {
  tenantId: string;
  userId: string | null;
  action: ActivityAction;
  fileId?: string | null;
  fileName?: string | null;
  details?: Record<string, unknown>;
}

/**
 * Append a tenant-scoped audit record to activity_logs.
 */
export async function logActivity(entry: ActivityEntryInput): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('activity_logs').insert({
      tenant_id: entry.tenantId,
      user_id: entry.userId,
      action: entry.action,
      file_id: entry.fileId ?? null,
      file_name: entry.fileName ?? null,
      details: entry.details ?? {},
    });

    if (error) {
      console.warn('Warning: failed to write activity log:', error.message);
    }
  } catch (err) {
    console.warn('Warning: activity log error:', err);
  }
}
