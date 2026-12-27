import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import {
  SYSTEM_CONFIG,
  formatBytesToMB,
} from '../../../src/config/systemConfig';
import { HttpErrorLike } from '../types';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(
  err: HttpErrorLike,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        success: false,
        error: `Upload rejected: file exceeds the maximum single-file limit of ${formatBytesToMB(SYSTEM_CONFIG.MAX_SINGLE_FILE_SIZE_BYTES)}.`,
      });
      return;
    }
    res.status(400).json({
      success: false,
      error: `Upload error: ${err.message}`,
    });
    return;
  }

  const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
  if (statusCode >= 500) {
    console.error('[CampusDrive API Error]', err);
  }

  res.status(statusCode).json({
    success: false,
    error: statusCode >= 500 ? 'Internal server error.' : err.message,
    ...(err.code ? { code: err.code } : {}),
    ...(err.details ? { details: err.details } : {}),
  });
}
