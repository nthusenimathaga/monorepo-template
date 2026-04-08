import { neon } from '@neondatabase/serverless';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { LRUCache } from 'lru-cache';
import * as tenantSchema from './schema.js';

export type TenantDb = NeonHttpDatabase<typeof tenantSchema>;

const cache = new LRUCache<string, TenantDb>({
    max: 500,
    ttl: 60 * 1000, // 60 seconds
});

export function getTenantDb(decryptedConnString: string, tenantId: string): TenantDb {
    const cached = cache.get(tenantId);
    if (cached) {
        return cached;
    }

    const sql = neon(decryptedConnString);
    const db = drizzle(sql, { schema: tenantSchema });
    cache.set(tenantId, db);

    return db;
}

export function invalidateTenantDb(tenantId: string): void {
    cache.delete(tenantId);
}
