// OpenTelemetry must be initialized first so auto-instrumentation can patch
// node core modules (http, express, ...) before the app imports them.
import { initOtel, shutdownOtel } from './config/otel.js';
initOtel();

// Sentry runs second \u2014 when Honeycomb owns OTel, Sentry is told to skip its
// own OTel setup so the two SDKs don't collide.
import { initSentry, Sentry } from './config/sentry.js';
initSentry();

import { createApp } from './app.js';
import { env, validateEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { getRedis, closeRedis } from './config/redis.js';
import type { Server } from 'node:http';

// Fail fast on missing critical secrets
validateEnv();

const FORCE_EXIT_TIMEOUT = 10_000;

async function main(): Promise<void> {
  // Initialize Redis
  const redis = getRedis();
  await redis.ping();
  logger.info('Redis ping successful');

  // Create and start Express server
  const app = createApp();
  const server: Server = app.listen(env.port, () => {
    logger.info({ port: env.port, env: env.nodeEnv }, `${env.appName} API listening`);
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutdown signal received');

    server.close(() => {
      logger.info('HTTP server closed');
    });

    try {
      await closeRedis();
    } catch (err) {
      logger.error({ err }, 'Error closing Redis during shutdown');
    }

    try {
      await Sentry.flush(2000);
    } catch (err) {
      logger.error({ err }, 'Error flushing Sentry during shutdown');
    }

    try {
      await shutdownOtel();
    } catch (err) {
      logger.error({ err }, 'Error shutting down OpenTelemetry during shutdown');
    }

    // Force exit after timeout
    setTimeout(() => {
      logger.error('Forced exit after timeout');
      process.exit(1);
    }, FORCE_EXIT_TIMEOUT).unref();

    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// Unhandled rejection / uncaught exception logging
process.on('unhandledRejection', (reason) => {
  Sentry.captureException(reason);
  logger.error({ reason }, 'Unhandled rejection');
});

process.on('uncaughtException', (err) => {
  Sentry.captureException(err);
  logger.fatal({ err }, 'Uncaught exception — shutting down');
  // Give Sentry a moment to flush before exit.
  void Sentry.flush(2000).finally(() => process.exit(1));
});

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
