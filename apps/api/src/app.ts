import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { rateLimit } from 'express-rate-limit';
import * as Sentry from '@sentry/node';
import { logger } from './config/logger.js';
import { env } from './config/env.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { tenantsRouter } from './routes/tenants.js';
import { authMiddleware } from './middleware/auth.middleware.js';
import { tenantMiddleware } from './middleware/tenant.middleware.js';
import { workflowsRouter } from './routes/workflows.js';
import { secretsRouter } from './routes/secrets.js';
import { collectionsRouter } from './routes/collections.js';
import { workflowTriggersRouter } from './routes/workflow-triggers.js';
import { webhooksRouter } from './routes/webhooks.js';
import { whatsappWebhooksRouter } from './routes/whatsapp-webhooks.js';
import { opsRouter } from './routes/ops.js';
import { tenantSettingsRouter } from './routes/tenant-settings.js';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';

export function createApp(): express.Express {
  const app = express();

  // Security
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    }),
  );

  // Body parsing + cookies
  app.use(express.json());
  app.use(cookieParser());

  // Rate limiters (env-configurable — raise limits in dev/test via *_RATE_LIMIT_MAX env vars)
  const authLimiter = rateLimit({
    windowMs: env.rateLimit.authWindowMs,
    limit: env.rateLimit.authMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later' },
  });

  const apiLimiter = rateLimit({
    windowMs: env.rateLimit.apiWindowMs,
    limit: env.rateLimit.apiMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later' },
  });

  // HTTP logging
  app.use(
    pinoHttp({
      logger,
      genReqId(req, res) {
        const incomingId = req.headers['x-request-id'];
        const requestId =
          typeof incomingId === 'string' && incomingId.trim().length > 0
            ? incomingId
            : crypto.randomUUID();
        res.setHeader('x-request-id', requestId);
        return requestId;
      },
      customLogLevel(_req, res, err) {
        if (err || (res.statusCode >= 500 && res.statusCode < 600)) {
          return 'error';
        }
        if (res.statusCode >= 400 && res.statusCode < 500) {
          return 'warn';
        }
        return 'info';
      },
      customSuccessMessage(_req, res) {
        return `${res.statusCode} ${res.statusMessage}`;
      },
      customErrorMessage(_req, res) {
        return `${res.statusCode} ${res.statusMessage}`;
      },
    }),
  );

  // --- Routes ---

  // Health check
  app.use('/health', healthRouter);

  // Auth routes
  app.use('/auth', authLimiter, authRouter);

  // Tenant management routes (auth required; individual routes add tenantMiddleware where needed)
  app.use('/tenants', apiLimiter, authMiddleware, tenantsRouter);

  // Public webhook endpoint — Phase 5. Mounted before `/api` so it bypasses
  // auth/tenant middleware. Authorisation is per-request via path lookup +
  // HMAC signature + idempotency key (see `routes/webhooks.ts`).
  app.use('/webhooks', webhooksRouter);

  // WhatsApp integration endpoints — Phase 7. Gated by feature flags in
  // env.whatsapp.* (all default false). Mounted before `/api` so webhook
  // handlers can use their own express.raw() parsers for signature
  // verification.
  app.use('/integrations/whatsapp', whatsappWebhooksRouter);

  // Tenant-scoped API routes (requires active tenant).
  // Middleware is applied once at `/api` so each request passes through the
  // rate limiter, auth, and tenant lookup a single time. Specific routers
  // mounted below inherit it via Express's chain.
  app.use('/api', apiLimiter, authMiddleware, tenantMiddleware);
  app.use('/api/workflows', workflowsRouter);
  app.use('/api/secrets', secretsRouter);
  app.use('/api/collections', collectionsRouter);
  app.use('/api/workflow-triggers', workflowTriggersRouter);
  app.use('/api/ops', opsRouter);
  app.use('/api/tenants/me', tenantSettingsRouter);

  // 404 handler
  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: 'Not Found',
      requestId: req.id,
    });
  });

  // Sentry Express error handler — must sit before any other error middleware
  // so it captures unhandled exceptions from route handlers. No-op when Sentry
  // is not configured (SENTRY_DSN unset).
  if (env.observability.sentryDsn) {
    Sentry.setupExpressErrorHandler(app);
  }

  // Global error handler
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err, requestId: req.id }, 'Unhandled error');
    res.status(500).json({
      error: 'Internal Server Error',
      requestId: req.id,
    });
  });

  return app;
}
