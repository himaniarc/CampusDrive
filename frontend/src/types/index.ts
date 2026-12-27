import { ActivityAction, TenantRole } from '../../../src/config/systemConfig';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
}

export interface TenantInfo {
  id: string;
  name: string;
  slug: string;
  description?: string;
}

export interface TenantUsage {
  tenant_id: string;
  quota_bytes: number;
  used_bytes: number;
  remaining_bytes: number;
  logical_bytes: number;
  dedup_saved_bytes: number;
  percentage_used: number;
  file_count: number;
  version_count: number;
  unique_blob_count: number;
}

export interface FileRecord {
  id: string;
  tenant_id: string;
  name: string;
  mime_type: string;
  extension: string;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  current_version_id: string;
  current_version_number: number;
  version_count: number;
  is_deduplicated: boolean;
  is_previewable: boolean;
  size_bytes: number;
  content_hash: string;
  created_at: string;
  updated_at: string;
}

export interface FileVersionRecord {
  id: string;
  file_id: string;
  version_number: number;
  is_current: boolean;
  content_hash: string;
  size_bytes: number;
  mime_type: string;
  uploaded_by: string;
  uploader_name: string;
  uploader_email: string;
  is_deduplicated: boolean;
  created_at: string;
}

export interface ShareLinkRecord {
  id: string;
  token: string;
  file_id: string;
  file_name: string;
  file_extension?: string;
  version_id: string;
  created_by: string;
  created_by_name: string;
  expires_at: string;
  revoked_at: string | null;
  download_count: number;
  created_at: string;
  share_url: string;
  status: 'active' | 'expired' | 'revoked';
}

export interface ActivityLogRecord {
  id: string;
  tenant_id: string;
  user_id: string | null;
  user_name: string;
  user_email: string;
  action: ActivityAction;
  file_id: string | null;
  file_name: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface MemberRecord {
  id: string;
  user_id: string;
  role: TenantRole;
  joined_at: string;
  email: string;
  full_name: string;
}

export interface InviteCodeRecord {
  id: string;
  code: string;
  role: TenantRole;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  created_by_name?: string;
}

export interface UsageSnapshot {
  id: string;
  used_bytes: number;
  logical_bytes: number;
  file_count: number;
  version_count: number;
  recorded_at: string;
}

export interface TypeBreakdownItem {
  type: string;
  bytes: number;
  count: number;
}
