/**
 * Per-tenant in-flight concurrency limiter.
 *
 * Ensures a single slow tenant cannot exhaust the worker's concurrency budget.
 * Each tenant is capped at `maxPerTenant` concurrent step executions.
 */
export class TenantConcurrencyLimiter {
    private readonly inFlight = new Map<string, number>();

    constructor(private readonly maxPerTenant: number = 3) { }

    canProcess(tenantId: string): boolean {
        return (this.inFlight.get(tenantId) ?? 0) < this.maxPerTenant;
    }

    acquire(tenantId: string): void {
        this.inFlight.set(tenantId, (this.inFlight.get(tenantId) ?? 0) + 1);
    }

    release(tenantId: string): void {
        const current = this.inFlight.get(tenantId) ?? 0;
        const next = current - 1;
        if (next <= 0) {
            this.inFlight.delete(tenantId);
        } else {
            this.inFlight.set(tenantId, next);
        }
    }

    getInFlight(tenantId: string): number {
        return this.inFlight.get(tenantId) ?? 0;
    }
}
