/**
 * Minimal HTTP health server for the worker.
 *
 * Uses node's built-in `http` module (no express) so the worker stays a thin
 * long-running process. Orchestrators (ECS / k8s / docker-compose) probe
 * /health/live for restart decisions and /health/ready for traffic-drain
 * decisions.
 */

import { createServer, type Server } from 'node:http';
import { sql } from 'drizzle-orm';
import type { createControlDb } from '@neon-monorepo/db';
import { getQuotaRedis, isQuotaRedisAvailable } from './quota-redis.js';
import { env } from './env.js';
import { logger } from './logger.js';

type ControlDb = ReturnType<typeof createControlDb>;

interface ProbeResult {
    ok: boolean;
    latencyMs: number;
    error?: string;
}

async function probeControlDb(controlDb: ControlDb): Promise<ProbeResult> {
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

async function probeQuotaRedis(): Promise<ProbeResult> {
    const start = Date.now();
    // Fast-fail if the client has already flagged the connection as closed —
    // avoids piling up readiness probe latency during an outage.
    if (!isQuotaRedisAvailable()) {
        return { ok: false, latencyMs: 0, error: 'quota redis not connected' };
    }
    try {
        const pong = await getQuotaRedis().ping();
        return { ok: pong === 'PONG', latencyMs: Date.now() - start };
    } catch (err) {
        return {
            ok: false,
            latencyMs: Date.now() - start,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

export function startWorkerHealthServer(controlDb: ControlDb): Server {
    const server = createServer(async (req, res) => {
        const url = req.url ?? '/';

        if (url === '/health/live' || url === '/live') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(
                JSON.stringify({
                    status: 'ok',
                    timestamp: new Date().toISOString(),
                    uptime: process.uptime(),
                }),
            );
            return;
        }

        if (url === '/health/ready' || url === '/ready' || url === '/health' || url === '/') {
            const [db, redis] = await Promise.all([probeControlDb(controlDb), probeQuotaRedis()]);
            // Quota Redis failure is NOT fatal for readiness — the quota
            // module falls back to in-memory counting. We still expose it so
            // operators see the degradation. Only control DB failure drains
            // traffic, since without it the worker cannot resolve tenants.
            const ready = db.ok;
            res.writeHead(ready ? 200 : 503, { 'content-type': 'application/json' });
            res.end(
                JSON.stringify({
                    status: ready ? 'ok' : 'degraded',
                    timestamp: new Date().toISOString(),
                    uptime: process.uptime(),
                    checks: { db, quotaRedis: redis },
                }),
            );
            return;
        }

        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not Found' }));
    });

    server.listen(env.worker.healthPort, () => {
        logger.info({ port: env.worker.healthPort }, 'Worker health server listening');
    });

    server.on('error', (err) => {
        logger.error({ err }, 'Worker health server error');
    });

    return server;
}

export function stopWorkerHealthServer(server: Server | null): Promise<void> {
    return new Promise((resolve) => {
        if (!server) {
            resolve();
            return;
        }
        server.close(() => resolve());
    });
}
