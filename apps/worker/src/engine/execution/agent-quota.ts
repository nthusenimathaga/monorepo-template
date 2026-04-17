/**
 * AI agent quota guard.
 *
 * Sliding-window counters scoped per tenant. This implementation is in-process
 * memory only; for multi-worker deployments this should be backed by Redis
 * (INCR + EXPIRE on `ai_agent:{tenantId}:{bucket}` keys) so the limit is shared.
 * The public API deliberately mirrors what a Redis version would expose so the
 * call sites don't change.
 */

type Bucket = 'runs' | 'tool_calls';

interface WindowState {
    windowStart: number;
    count: number;
}

const WINDOW_MS = 60 * 60 * 1000; // 1 hour

const state = new Map<string, WindowState>();

function keyOf(tenantId: string, bucket: Bucket): string {
    return `${tenantId}:${bucket}`;
}

function increment(tenantId: string, bucket: Bucket, limit: number): { ok: true } | { ok: false; retryAfterMs: number } {
    if (limit <= 0) return { ok: true };
    const now = Date.now();
    const key = keyOf(tenantId, bucket);
    const existing = state.get(key);
    if (!existing || now - existing.windowStart >= WINDOW_MS) {
        state.set(key, { windowStart: now, count: 1 });
        return { ok: true };
    }
    if (existing.count >= limit) {
        return { ok: false, retryAfterMs: WINDOW_MS - (now - existing.windowStart) };
    }
    existing.count += 1;
    return { ok: true };
}

export function incrementAgentRun(tenantId: string, limit: number): { ok: true } | { ok: false; retryAfterMs: number } {
    return increment(tenantId, 'runs', limit);
}

export function incrementAgentToolCall(tenantId: string, limit: number): { ok: true } | { ok: false; retryAfterMs: number } {
    return increment(tenantId, 'tool_calls', limit);
}

// Exposed for tests.
export function _resetAgentQuotasForTesting(): void {
    state.clear();
}
