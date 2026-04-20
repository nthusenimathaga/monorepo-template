/**
 * Per-tenant messaging rate limiter (Phase 8 hardening).
 *
 * Guards the worker `send_message` handler against runaway workflows that
 * would otherwise spam provider APIs on behalf of a single tenant. Uses a
 * fixed-window counter keyed on `${tenantId}:${channel}` — simple, bounded
 * memory, and cheap to evaluate in the hot path.
 *
 * The interface is deliberately minimal so we can swap in a Redis-backed
 * implementation later (the env flag `MESSAGING_RATE_LIMITER` selects the
 * implementation; only `memory` and `noop` are wired today).
 */

export interface RateLimitCheck {
    /** True when the caller is within quota and may proceed. */
    allowed: boolean;
    /** Current count in the active window (after increment, if allowed). */
    count: number;
    /** Requests still available in the current window. */
    remaining: number;
    /** Milliseconds until the window resets. */
    retryAfterMs: number;
}

export interface MessagingRateLimiter {
    /**
     * Attempt to consume a single request against the key's quota. When
     * `allowed` is false the caller MUST NOT perform the send.
     */
    consume(key: string): Promise<RateLimitCheck>;
}

export interface RateLimitConfig {
    /** Maximum sends permitted within `windowMs` for a single key. */
    limit: number;
    /** Window size in milliseconds. */
    windowMs: number;
}

/**
 * Build a stable limiter key from a tenant and channel. Channels have
 * independent quotas so a noisy SMS campaign cannot starve transactional
 * email traffic.
 */
export function buildMessagingKey(tenantId: string, channel: string): string {
    return `${tenantId}:${channel}`;
}

/**
 * In-memory fixed-window limiter. Safe for a single worker process; not
 * safe across multiple processes (use the Redis variant when scaling out).
 */
export class InMemoryMessagingRateLimiter implements MessagingRateLimiter {
    private readonly windows = new Map<string, { resetAt: number; count: number }>();

    constructor(
        private readonly config: RateLimitConfig,
        private readonly now: () => number = Date.now,
    ) {
        if (config.limit < 1) {
            throw new Error('RateLimitConfig.limit must be >= 1');
        }
        if (config.windowMs < 1) {
            throw new Error('RateLimitConfig.windowMs must be >= 1');
        }
    }

    async consume(key: string): Promise<RateLimitCheck> {
        const nowMs = this.now();
        const current = this.windows.get(key);
        if (!current || current.resetAt <= nowMs) {
            const next = { resetAt: nowMs + this.config.windowMs, count: 1 };
            this.windows.set(key, next);
            return {
                allowed: true,
                count: 1,
                remaining: this.config.limit - 1,
                retryAfterMs: this.config.windowMs,
            };
        }
        if (current.count >= this.config.limit) {
            return {
                allowed: false,
                count: current.count,
                remaining: 0,
                retryAfterMs: Math.max(0, current.resetAt - nowMs),
            };
        }
        current.count += 1;
        return {
            allowed: true,
            count: current.count,
            remaining: this.config.limit - current.count,
            retryAfterMs: Math.max(0, current.resetAt - nowMs),
        };
    }

    /**
     * Test/operations helper: read-only peek that does NOT mutate state.
     */
    peek(key: string): RateLimitCheck {
        const nowMs = this.now();
        const current = this.windows.get(key);
        if (!current || current.resetAt <= nowMs) {
            return { allowed: true, count: 0, remaining: this.config.limit, retryAfterMs: 0 };
        }
        return {
            allowed: current.count < this.config.limit,
            count: current.count,
            remaining: Math.max(0, this.config.limit - current.count),
            retryAfterMs: Math.max(0, current.resetAt - nowMs),
        };
    }
}

/**
 * Null-object limiter. Used when rate limiting is disabled; keeps the hot
 * path branch-free.
 */
export class NoopMessagingRateLimiter implements MessagingRateLimiter {
    async consume(): Promise<RateLimitCheck> {
        return { allowed: true, count: 0, remaining: Number.POSITIVE_INFINITY, retryAfterMs: 0 };
    }
}
