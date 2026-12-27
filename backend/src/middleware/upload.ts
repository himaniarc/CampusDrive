import multer from 'multer';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';

/**
 * CRITICAL CLOUD REQUIREMENT:
 * Use multer.memoryStorage() ONLY so files are NEVER written to the server's
 * local disk (free PaaS containers wipe disk on restart).
 * Buffers are streamed directly into Supabase Storage.
 */
export const uploadSingleFile = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: SYSTEM_CONFIG.MAX_SINGLE_FILE_SIZE_BYTES,
    files: 1,
  },
}).single('file');
