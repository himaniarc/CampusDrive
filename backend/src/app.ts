import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import authRouter from './routes/auth';
import filesRouter from './routes/files';
import healthRouter from './routes/health';
import { apiShareRouter, publicShareRouter } from './routes/shares';
import tenantsRouter from './routes/tenants';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests with no Origin header (curl, evaluators, mobile, server-to-server)
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/$/, '');
        if (
          env.CORS_ALLOWED_ORIGINS.includes(normalized) ||
          env.CORS_ALLOWED_ORIGINS.includes('*') ||
          env.NODE_ENV === 'development'
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
      exposedHeaders: ['Content-Disposition', 'Content-Length'],
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Mandatory /health and non-sensitive /api/config
  app.use('/', healthRouter);

  // Public expiring share download route: GET /s/:token
  app.use('/s', publicShareRouter);

  // Protected REST API routes
  app.use('/api/auth', authRouter);
  app.use('/api/tenants', tenantsRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/shares', apiShareRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
