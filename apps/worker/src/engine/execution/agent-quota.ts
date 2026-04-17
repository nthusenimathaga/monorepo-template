/**
 * AI agent quota guard.
 *
 * Distributed sliding-window counters scoped per tenant, backed by Redis
 * (ElastiCache in prod, docker redis in dev). A Lua script performs an atomic
 * check-and-increment so concurrent workers never exceed the tenant's limit.
 *
 * If Redis is unreachable we fail open to in-memory counting rather than
 * blocking the entire workflow pipeline — quota is a guardrail, not a
 * correctness invariant. The in-memory fallback still prevents a single rogue
 * worker from running unbounded; it just won't be shared across the fleet.
 *
 * Key layout (via keyPrefix "quota:"):
 *   quota:{tenantId}:runs:h         — AI agent run count, 1h TTL
 *   quota:{tenantId}:tool_calls:h   — tool call count, 1h TTL
 *   quota:{tenantId}:outbound:h     — outbound HTTP call count, 1h TTL
 *   quota:{tenantId}:concurrent_ai  — in-flight AI agent steps gauge (no TTL)
 */

import type Redis from 'ioredis';
import { getQuotaRedis, isQuotaRedisAvailable } from '../../config/quota-redis.js';
import { logger } from '../../config/logger.js';

type Bucket = 'runs' | 'tool_calls' | 'outbound';

interface WindowState {
    windowStart: number;
    count: number;
}

const WINDOW_MS = 60 * 60 * 1000; // 1 hour
const WINDOW_SEC = 3600;

// ---------- Fallback (in-process) ----------
const fallbackState = new Map<string, WindowState>();
const fallbackConcurrent = new Map<string, number>();

function fallbackIncrement(
    tenantId: string,
    bucket: Bucket,
    limit: number,
): { ok: true } | { ok: false; retryAfterMs: number } {
    const now = Date.now();
    const key = `${tenantId}:${bucket}`;
    const existing = fallbackState.get(key);
    if (!existing || now - existing.windowStart >= WINDOW_MS) {
        fallbackState.set(key, { windowStart: now, count: 1 });
        return { ok: true };
    }
    if (existing.count >= limit) {
        return { ok: false, retryAfterMs: WINDOW_MS - (now - existing.windowStart) };
    }
    existing.count += 1;
    return { ok: true };
}

function fallbackAcquireConcurrent(tenantId: string, limit: number): boolean {
    const current = fallbackConcurrent.get(tenantId) ?? 0;
    if (current >= limit) return false;
    fallbackConcurrent.set(tenantId, current + 1);
    return true;
}

function fallbackReleaseConcurrent(tenantId: string): void {
    const current = fallbackConcurrent.get(tenantId) ?? 0;
    if (current <= 1) {
        fallbackConcurrent.delete(tenantId);
    } else {
        fallbackConcurrent.set(tenantId, current - 1);
    }
}

// ---------- Redis ----------
/**
 * Atomic check-and-increment for windowed counters.
 *
 * KEYS[1] — quota key
 * ARGV[1] — limit (integer). 0 or negative means "disabled / unlimited".
 * ARGV[2] — window seconds (TTL refresh target).
 *
 * Returns:
 *   { 1, <new count> }           on success
 *   { 0, <ms until reset> }      when over limit
 */
const CHECK_AND_INCR_LUA = `
local limit = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
if limit <= 0 then
  return {1, 0}
end
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current >= limit then
  local pttl = redis.call('PTTL', KEYS[1])
  if pttl < 0 then pttl = ttl * 1000 end
  return {0, pttl}
end
local new_count = redis.call('INCR', KEYS[1])
if new_count == 1 then
  redis.call('EXPIRE', KEYS[1], ttl)
end
return {1, new_count}
`;

/**
 * Atomic try-acquire for concurrent-step gauge. INCRs and rolls back if over limit.
 *
 * KEYS[1] — gauge key
 * ARGV[1] — limit (integer). 0 or negative means "disabled / unlimited".
 *
 * Returns:
 *   { 1, <new count> }   on success
 *   { 0, <current> }     when at/over limit
 */
const ACQUIRE_CONCURRENT_LUA = `
local limit = tonumber(ARGV[1])
if limit <= 0 then
  return {1, 0}
end
local new_count = redis.call('INCR', KEYS[1])
if new_count > limit then
  redis.call('DECR', KEYS[1])
  return {0, new_count - 1}
end
-- Safety TTL so stale gauges eventually self-heal if a worker crashes mid-step.
redis.call('EXPIRE', KEYS[1], 3600)
return {1, new_count}
`;

let checkAndIncrShaPromise: Promise<string> | null = null;
let acquireConcurrentShaPromise: Promise<string> | null = null;

async function loadCheckAndIncrScript(client: Redis): Promise<string> {
    if (!checkAndIncrShaPromise) {
        checkAndIncrShaPromise = client.script('LOAD', CHECK_AND_INCR_LUA) as Promise<string>;
        checkAndIncrShaPromise.catch(() => {
            checkAndIncrShaPromise = null;
        });
    }
    return checkAndIncrShaPromise;
}

async function loadAcquireConcurrentScript(client: Redis): Promise<string> {
    if (!acquireConcurrentShaPromise) {
        acquireConcurrentShaPromise = client.script('LOAD', ACQUIRE_CONCURRENT_LUA) as Promise<string>;
        acquireConcurrentShaPromise.catch(() => {
            acquireConcurrentShaPromise = null;
        });
    }
    return acquireConcurrentShaPromise;
}

function keyFor(tenantId: string, bucket: Bucket): string {
    // ioredis prepends keyPrefix automatically.
    return `${tenantId}:${bucket}`;
}

async function redisIncrement(
    tenantId: string,
    bucket: Bucket,
    limit: number,
): Promise<{ ok: true } | { ok: false; retryAfterMs: number }> {
    const client = getQuotaRedis();
    const key = keyFor(tenantId, bucket);

    let result: [number, number];
    try {
        const sha = await loadCheckAndIncrScript(client);
        result = (await client.evalsha(sha, 1, key, String(limit), String(WINDOW_SEC))) as [number, number];
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('NOSCRIPT')) {
            checkAndIncrShaPromise = null;
            result = (await client.eval(
                CHECK_AND_INCR_LUA,
                1,
                key,
                String(limit),
                String(WINDOW_SEC),
            )) as [number, number];
        } else {
            throw err;
        }
    }

    const [ok, value] = result;
    if (ok === 1) return { ok: true };
    return { ok: false, retryAfterMs: Math.max(value, 1000) };
}

async function redisAcquireConcurrent(
    tenantId: string,
    limit: number,
): Promise<boolean> {
    const client = getQuotaRedis();
    const key = `${tenantId}:concurrent_ai`;

    let result: [number, number];
    try {
        const sha = await loadAcquireConcurrentScript(client);
        result = (await client.evalsha(sha, 1, key, String(limit))) as [number, number];
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('NOSCRIPT')) {
            acquireConcurrentShaPromise = null;
            result = (await client.eval(
                ACQUIRE_CONCURRENT_LUA,
                1,
                key,
                String(limit),
            )) as [number, number];
        } else {
            throw err;
        }
    }

    return result[0] === 1;
}

async function redisReleaseConcurrent(tenantId: string): Promise<void> {
    const client = getQuotaRedis();
    const key = `${tenantId}:concurrent_ai`;
    // DECR but never below zero; if something drifts we just reset.
    const next = await client.decr(key);
    if (next < 0) {
        await client.set(key, '0');
    }
}

// ---------- Public API ----------
async function increment(
    tenantId: string,
    bucket: Bucket,
    limit: number,
): Promise<{ ok: true } | { ok: false; retryAfterMs: number }> {
    if (limit <= 0) return { ok: true };

    if (isQuotaRedisAvailable()) {
        try {
            return await redisIncrement(tenantId, bucket, limit);
        } catch (err) {
            logger.warn({ err, tenantId, bucket }, 'Quota Redis check failed — falling back to in-memory');
            return fallbackIncrement(tenantId, bucket, limit);
        }
    }

    return fallbackIncrement(tenantId, bucket, limit);
}

export async function incrementAgentRun(
    tenantId: string,
    limit: number,
): Promise<{ ok: true } | { ok: false; retryAfterMs: number }> {
    return increment(tenantId, 'runs', limit);
}

export async function incrementAgentToolCall(
    tenantId: string,
    limit: number,
): Promise<{ ok: true } | { ok: false; retryAfterMs: number }> {
    return increment(tenantId, 'tool_calls', limit);
}

export async function incrementAgentOutboundCall(
    tenantId: string,
    limit: number,
): Promise<{ ok: true } | { ok: false; retryAfterMs: number }> {
    return increment(tenantId, 'outbound', limit);
}

/**
 * Try to acquire a concurrent AI agent step slot. Returns `true` if acquired,
 * `false` if the tenant is at/over `limit`. Callers MUST invoke
 * `releaseConcurrentAgentSlot` in a try/finally to avoid leaking slots.
 *
 * Limit <= 0 disables the check (always acquires).
 */
export async function tryAcquireConcurrentAgentSlot(
    tenantId: string,
    limit: number,
): Promise<boolean> {
    if (limit <= 0) return true;

    if (isQuotaRedisAvailable()) {
        try {
            return await redisAcquireConcurrent(tenantId, limit);
        } catch (err) {
            logger.warn({ err, tenantId }, 'Concurrent slot acquire failed — falling back to in-memory');
            return fallbackAcquireConcurrent(tenantId, limit);
        }
    }
    return fallbackAcquireConcurrent(tenantId, limit);
}

export async function releaseConcurrentAgentSlot(tenantId: string): Promise<void> {
    if (isQuotaRedisAvailable()) {
        try {
            await redisReleaseConcurrent(tenantId);
            return;
        } catch (err) {
            logger.warn({ err, tenantId }, 'Concurrent slot release failed — decrementing in-memory');
        }
    }
    fallbackReleaseConcurrent(tenantId);
}

// Exposed for tests.
export function _resetAgentQuotasForTesting(): void {
    fallbackState.clear();
    fallbackConcurrent.clear();
    checkAndIncrShaPromise = null;
    acquireConcurrentShaPromise = null;
}
