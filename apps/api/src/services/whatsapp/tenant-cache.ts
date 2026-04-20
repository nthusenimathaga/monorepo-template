/**
 * WhatsApp tenant resolution cache (Phase 8 hardening).
 *
 * Cloud API webhooks arrive tagged only with a `phone_number_id` in the
 * payload. The naive resolver in `whatsapp-webhooks.ts` scans every active
 * tenant's DB looking for a matching `whatsapp_channel_state` row — O(n)
 * per webhook and a linear number of DB round-trips. At tenant counts of
 * even a few hundred this dominates webhook latency and can trip upstream
 * retry storms from Meta.
 *
 * This cache sits in front of the scan: a short-lived in-process TTL map
 * keyed by `phone_number_id`. Correctness invariants:
 *   - Miss → caller performs the scan and calls `set()` once the tenant is
 *     resolved (or `setNegative()` if nothing matched — negative entries
 *     prevent thundering herd retries for unknown numbers).
 *   - Hit → caller still validates the tenant is `active` (status can flip
 *     independently of the cache); on a 404 the entry is evicted.
 *   - Entries expire after `ttlMs`, defaulting to 5 minutes, so a tenant
 *     rewiring their phone-number assignment is picked up within the TTL
 *     without explicit invalidation.
 *
 * Note: the cache is process-local. Behind a load balancer each API
 * replica maintains its own map; that's fine because the source of truth
 * is the per-tenant DB and the worst case on cache miss is the pre-Phase-8
 * behaviour.
 */

export interface WhatsappTenantCacheEntry {
    /** Tenant id that owns this phone_number_id. `null` == verified-unknown. */
    tenantId: string | null;
    /** Epoch millis when this entry should be considered stale. */
    expiresAt: number;
}

export interface WhatsappTenantCacheOptions {
    /** How long a positive or negative entry remains valid. Default 5 min. */
    ttlMs?: number;
    /** Injected clock; real code should accept the default. */
    now?: () => number;
    /** Hard cap on entries to prevent unbounded growth. Default 10 000. */
    maxEntries?: number;
}

export class WhatsappTenantCache {
    private readonly entries = new Map<string, WhatsappTenantCacheEntry>();
    private readonly ttlMs: number;
    private readonly now: () => number;
    private readonly maxEntries: number;

    constructor(opts: WhatsappTenantCacheOptions = {}) {
        this.ttlMs = opts.ttlMs ?? 5 * 60 * 1000;
        this.now = opts.now ?? Date.now;
        this.maxEntries = opts.maxEntries ?? 10_000;
    }

    /**
     * Returns the cached tenant id (or `null` for negative entry) if a
     * fresh mapping exists, else `undefined` — the caller must scan.
     */
    get(phoneNumberId: string): string | null | undefined {
        const hit = this.entries.get(phoneNumberId);
        if (!hit) return undefined;
        if (hit.expiresAt <= this.now()) {
            this.entries.delete(phoneNumberId);
            return undefined;
        }
        return hit.tenantId;
    }

    /** Record a positive mapping. */
    set(phoneNumberId: string, tenantId: string): void {
        this.writeEntry(phoneNumberId, { tenantId, expiresAt: this.now() + this.ttlMs });
    }

    /**
     * Record a negative mapping so we don't hammer the DB scan on every
     * webhook for an unknown phone_number_id (e.g. a phone that was
     * provisioned in Meta but is not yet linked in our `whatsapp_channel_state`).
     */
    setNegative(phoneNumberId: string): void {
        this.writeEntry(phoneNumberId, { tenantId: null, expiresAt: this.now() + this.ttlMs });
    }

    /** Explicit invalidation — called when a tenant's state flips to disabled. */
    invalidate(phoneNumberId: string): void {
        this.entries.delete(phoneNumberId);
    }

    /** Drop everything. Used in tests and on manual ops intervention. */
    clear(): void {
        this.entries.clear();
    }

    /** Current live entry count (lazily excludes expired entries on read). */
    size(): number {
        const now = this.now();
        let live = 0;
        for (const [k, v] of this.entries) {
            if (v.expiresAt > now) live += 1;
            else this.entries.delete(k);
        }
        return live;
    }

    private writeEntry(phoneNumberId: string, entry: WhatsappTenantCacheEntry): void {
        if (this.entries.size >= this.maxEntries) {
            // Simple FIFO eviction. For modest tenant counts this is adequate;
            // if the cache becomes hot we can replace with an LRU.
            const oldest = this.entries.keys().next().value;
            if (oldest) this.entries.delete(oldest);
        }
        this.entries.set(phoneNumberId, entry);
    }
}

/**
 * Module-level singleton used by the webhook route. Tests instantiate
 * their own cache and pass it through the resolver under test — this
 * export exists solely so production code has a stable binding.
 */
export const whatsappTenantCache = new WhatsappTenantCache();
