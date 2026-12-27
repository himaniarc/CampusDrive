import { Router, Request, Response } from 'express';
import { SYSTEM_CONFIG } from '../../../src/config/systemConfig';
import { env } from '../config/env';

const router = Router();

/**
 * Mandatory evaluation endpoint: GET /health
 * Returns roll_no, problem (3), and deployed git commit hash.
 */
router.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    roll_no: env.ROLL_NO,
    problem: SYSTEM_CONFIG.PROBLEM_NUMBER,
    commit: env.COMMIT_HASH,
  });
});

/**
 * Non-sensitive public configuration endpoint so the UI can display
 * the exact system parameters sourced from src/config/systemConfig.ts.
 */
router.get('/api/config', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    config: {
      app_name: SYSTEM_CONFIG.APP_NAME,
      problem_number: SYSTEM_CONFIG.PROBLEM_NUMBER,
      tenant_quota_mb: SYSTEM_CONFIG.TENANT_QUOTA_MB,
      tenant_quota_bytes: SYSTEM_CONFIG.TENANT_QUOTA_BYTES,
      share_link_expiry_minutes: SYSTEM_CONFIG.SHARE_LINK_EXPIRY_MINUTES,
      max_versions_per_file: SYSTEM_CONFIG.MAX_VERSIONS_PER_FILE,
      allowed_file_types: SYSTEM_CONFIG.ALLOWED_FILE_TYPES_DISPLAY,
      allowed_extensions: SYSTEM_CONFIG.ALLOWED_EXTENSIONS,
    },
  });
});

export default router;
