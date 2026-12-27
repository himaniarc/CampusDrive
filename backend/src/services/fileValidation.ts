import crypto from 'crypto';
import path from 'path';
import {
  SYSTEM_CONFIG,
  AllowedExtension,
  AllowedMimeType,
  isAllowedExtension,
  isAllowedMimeType,
} from '../../../src/config/systemConfig';

export interface ValidatedFileInfo {
  sanitizedName: string;
  extension: AllowedExtension;
  canonicalMimeType: AllowedMimeType;
  contentHash: string;
  sizeBytes: number;
}

const EXTENSION_TO_MIME: Record<string, AllowedMimeType> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * Strip path traversal segments, null bytes, and unsafe control characters
 * while preserving readable club/student filenames.
 */
export function sanitizeFilename(originalName: string): string {
  const base = path.basename(originalName || 'file');
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'untitled';
  }
  return cleaned.length > 180 ? cleaned.slice(cleaned.length - 180) : cleaned;
}

/**
 * Validate binary magic bytes so renamed files (e.g. script.sh -> notes.pdf)
 * are rejected even if the extension and Content-Type header are spoofed.
 */
function matchesMagicBytes(ext: string, buffer: Buffer): boolean {
  if (buffer.length < 4) return false;

  switch (ext) {
    case '.pdf':
      // %PDF-
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case '.png':
      // 89 50 4E 47 0D 0A 1A 0A
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case '.jpg':
    case '.jpeg':
      // FF D8 FF
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case '.docx':
      // DOCX is an OpenXML ZIP archive (PK\x03\x04)
      return (
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        (buffer[2] === 0x03 || buffer[2] === 0x05) &&
        (buffer[3] === 0x04 || buffer[3] === 0x06)
      );
    default:
      return false;
  }
}

export function validateUploadedFile(
  originalName: string,
  declaredMime: string,
  buffer: Buffer
): { ok: true; data: ValidatedFileInfo } | { ok: false; error: string } {
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: 'Upload rejected: file is empty.' };
  }

  const sanitizedName = sanitizeFilename(originalName);
  const ext = path.extname(sanitizedName).toLowerCase();
  const allowedList = SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY.join(', ');

  if (!ext || !isAllowedExtension(ext)) {
    return {
      ok: false,
      error: `Upload rejected: file type "${ext || 'unknown'}" is not allowed. Allowed types: ${allowedList}.`,
    };
  }

  const normalizedMime = (declaredMime || '').toLowerCase().trim();
  const canonicalMime = EXTENSION_TO_MIME[ext];

  // Some browsers send application/octet-stream; if provided as a specific
  // non-allowed MIME type, reject immediately.
  if (
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    !isAllowedMimeType(normalizedMime)
  ) {
    return {
      ok: false,
      error: `Upload rejected: MIME type "${declaredMime}" is not allowed. Allowed types: ${allowedList}.`,
    };
  }

  if (!matchesMagicBytes(ext, buffer)) {
    return {
      ok: false,
      error: `Upload rejected: file content does not match a valid ${ext.replace('.', '').toUpperCase()} signature. Allowed types: ${allowedList}.`,
    };
  }

  const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    ok: true,
    data: {
      sanitizedName,
      extension: ext as AllowedExtension,
      canonicalMimeType: canonicalMime,
      contentHash,
      sizeBytes: buffer.length,
    },
  };
}

export function buildTenantBlobPath(
  tenantId: string,
  contentHash: string,
  extension: string
): string {
  const safeExt = extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
  return `${tenantId}/blobs/${contentHash}${safeExt}`;
}

export function isPreviewableMime(mime: string): boolean {
  return (SYSTEM_CONFIG.PREVIEWABLE_MIME_TYPES as readonly string[]).includes(
    mime.toLowerCase()
  );
}
