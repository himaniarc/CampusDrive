import { TenantRole } from '../../../src/config/systemConfig';

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  role: TenantRole;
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

export interface HttpErrorLike extends Error {
  statusCode?: number;
  code?: string;
  details?: Record<string, unknown>;
}
