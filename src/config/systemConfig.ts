/**
 * CampusDrive — Central System Configuration
 * ABES Cloud Hackathon 2026 | Problem 3
 *
 * All fixed hackathon parameters live in this single file so they can be
 * audited or modified in one place (including during the live viva change).
 * Both the Express backend and the React frontend import from this file.
 */

export const SYSTEM_CONFIG = {
  /** Hackathon metadata */
  APP_NAME: 'CampusDrive',
  PROBLEM_NUMBER: 3,

  /** Per-tenant storage quota: 15 MB */
  TENANT_QUOTA_MB: 15,
  TENANT_QUOTA_BYTES: 15 * 1024 * 1024, // 15,728,640 bytes

  /** Expiring share link lifetime: 10 minutes */
  SHARE_LINK_EXPIRY_MINUTES: 10,
  SHARE_LINK_EXPIRY_MS: 10 * 60 * 1000, // 600,000 ms

  /** Maximum versions kept per file (older versions are pruned automatically) */
  MAX_VERSIONS_PER_FILE: 3,

  /** Allowed file types (everything else is rejected) */
  ALLOWED_FILE_TYPES_DISPLAY: ['PDF', 'PNG', 'JPG', 'DOCX'] as const,
  ALLOWED_EXTENSIONS: ['.pdf', '.png', '.jpg', '.jpeg', '.docx'] as const,
  ALLOWED_MIME_TYPES: [
    'application/pdf',
    'image/png',
    'image/jpeg',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ] as const,

  /** Upload constraints */
  MAX_SINGLE_FILE_SIZE_BYTES: 15 * 1024 * 1024, // Cannot exceed tenant quota

  /** Supabase Storage private bucket name */
  STORAGE_BUCKET: 'campusdrive-vault',

  /** Previewable MIME types (Bonus: in-browser preview) */
  PREVIEWABLE_MIME_TYPES: [
    'application/pdf',
    'image/png',
    'image/jpeg',
  ] as const,

  /** Signed URL TTL for authenticated downloads/previews (seconds) */
  SIGNED_URL_TTL_SECONDS: 60,

  /** Invite code configuration */
  INVITE_CODE_LENGTH: 8,
  DEFAULT_INVITE_EXPIRY_HOURS: 168, // 7 days
} as const;

export type AllowedExtension = (typeof SYSTEM_CONFIG.ALLOWED_EXTENSIONS)[number];
export type AllowedMimeType = (typeof SYSTEM_CONFIG.ALLOWED_MIME_TYPES)[number];
export type TenantRole = 'owner' | 'member';
export type ActivityAction =
  | 'upload'
  | 'download'
  | 'share'
  | 'restore'
  | 'delete'
  | 'revoke_share'
  | 'member_joined'
  | 'member_removed';

export function formatBytesToMB(bytes: number, decimals = 2): string {
  const mb = bytes / (1024 * 1024);
  if (Number.isInteger(mb)) return `${mb} MB`;
  return `${Number(mb.toFixed(decimals))} MB`;
}

export function isAllowedExtension(ext: string): boolean {
  return (SYSTEM_CONFIG.ALLOWED_EXTENSIONS as readonly string[]).includes(
    ext.toLowerCase()
  );
}

export function isAllowedMimeType(mime: string): boolean {
  return (SYSTEM_CONFIG.ALLOWED_MIME_TYPES as readonly string[]).includes(
    mime.toLowerCase()
  );
}
