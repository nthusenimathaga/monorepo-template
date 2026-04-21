import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

/**
 * Redis client dedicated to distributed quota counters.
 *
 * - Prod: AWS ElastiCache (QUOTA_REDIS_TLS=true).
 * - Dev: local docker redis (same instance as app cache, DB 1 to isolate keys).
 *
 * Never use this connection for anything other than quota keys — it is tuned
 * for short, idempotent INCR/EXPIRE ops and we track availability separately
 * so the AI agent can fall back to in-memory counting if Redis is unreachable.
 */

let client: Redis | null = null;
let available = false;

export function getQuotaRedis(): Redis {
    if (client) return client;

    client = new Redis({
        host: env.quotaRedis.host,
        port: env.quotaRedis.port,
        password: env.quotaRedis.password,
        db: env.quotaRedis.db,
        keyPrefix: env.quotaRedis.keyPrefix,
        tls: env.quotaRedis.tls ? {} : undefined,
        // Quota checks are on the hot path — cap retries so a dead Redis fails fast
        // rather than stalling every workflow step.
        maxRetriesPerRequest: 2,
        connectTimeout: 2000,
        commandTimeout: 1000,
        enableOfflineQueue: false,
        lazyConnect: false,
        retryStrategy(times) {
            // Cap reconnect backoff at 10s; return null to stop after several attempts.
            if (times > 20) return null;
            const delay = Math.min(times * 200, 10000);
            return delay;
        },
    });

    client.on('connect', () => {
        logger.info({ host: env.quotaRedis.host, db: env.quotaRedis.db }, 'Quota Redis connected');
    });

    client.on('ready', () => {
        available = true;
        logger.info('Quota Redis ready');
    });

    client.on('error', (err) => {
        // Don't log every reconnect error spam — log, but this is non-fatal.
        logger.warn({ err: err.message }, 'Quota Redis error');
    });

    client.on('close', () => {
        available = false;
        logger.warn('Quota Redis connection closed');
    });

    client.on('end', () => {
        available = false;
    });

    return client;
}

export function isQuotaRedisAvailable(): boolean {
    return available;
}

/**
 * Wait for the quota Redis client to become ready without issuing commands.
 *
 * This avoids early command failures when the socket is still connecting and
 * `enableOfflineQueue` is disabled.
 */
export async function waitForQuotaRedisReady(timeoutMs = 2500): Promise<boolean> {
    const redis = getQuotaRedis();
    if (available) return true;

    await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            redis.off('ready', onReady);
            redis.off('close', onCloseOrEnd);
            redis.off('end', onCloseOrEnd);
            resolve();
        };

        const onReady = () => finish();
        const onCloseOrEnd = () => finish();

        const timer = setTimeout(finish, timeoutMs);

        redis.on('ready', onReady);
        redis.on('close', onCloseOrEnd);
        redis.on('end', onCloseOrEnd);
    });

    return available;
}

export async function closeQuotaRedis(): Promise<void> {
    if (!client) return;
    try {
        await client.quit();
    } catch (err) {
        logger.warn({ err }, 'Error closing quota Redis');
    }
    client = null;
    available = false;
}
