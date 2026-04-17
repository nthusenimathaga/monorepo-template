import { Router } from 'express';
import { sql } from 'drizzle-orm';
import { getRedis } from '../config/redis.js';
import { createControlDb } from '@neon-monorepo/db';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

const router = Router();

// Reuse a single control DB connection for cheap readiness probes.
const controlDb = createControlDb(env.neon.controlDbUrl);

async function probeRedis(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    const redis = getRedis();
    const pong = await redis.ping();
    return { ok: pong === 'PONG', latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function probeControlDb(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    await controlDb.execute(sql`SELECT 1`);
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Liveness: the process is running. Used by orchestrators to decide whether
 * to restart the container. Never hits downstream systems.
 */
router.get('/live', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

/**
 * Readiness: the app can serve traffic right now. Checks Redis + control DB.
 * Returns 503 when any dependency is unhealthy so load balancers drain the pod.
 */
router.get('/ready', async (_req, res) => {
  const [redis, db] = await Promise.all([probeRedis(), probeControlDb()]);
  const ready = redis.ok && db.ok;

  if (!ready) {
    logger.warn({ redis, db }, 'Readiness probe failing');
  }

  res.status(ready ? 200 : 503).json({
    status: ready ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    checks: { redis, db },
  });
});

/**
 * Legacy top-level endpoint kept for backward compatibility. Now reflects
 * readiness semantics (503 on dependency failure).
 */
router.get('/', async (_req, res) => {
  const [redis, db] = await Promise.all([probeRedis(), probeControlDb()]);
  const ready = redis.ok && db.ok;
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    redis: redis.ok ? 'connected' : 'disconnected',
    db: db.ok ? 'connected' : 'disconnected',
  });
});

export const healthRouter: Router = router;
