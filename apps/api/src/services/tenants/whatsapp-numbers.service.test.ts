/**
 * Phase 7 — cache-invalidation tests for whatsapp-numbers service.
 *
 * We don't spin up a real tenant DB here — the service accepts any object
 * shaped like `ReturnType<typeof getTenantDb>` and only exercises the bits
 * relevant to cache correctness. The DB interactions themselves are
 * covered by the higher-level webhook integration tests.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { whatsappTenantCache } from '../whatsapp/tenant-cache.js';
import {
    addWhatsappNumber,
    deleteWhatsappNumber,
} from './whatsapp-numbers.service.js';

type FakeRow = {
    id: string;
    provider: 'cloud_api' | 'infobip';
    phoneNumberId: string;
    wabaId: string | null;
    displayNumber: string | null;
    verifiedName: string | null;
    qualityRating: string | null;
    status: 'pending' | 'active' | 'disabled' | 'failed';
    lastError: string | null;
    lastSyncAt: Date | null;
    metadata: unknown;
    createdAt: Date;
    updatedAt: Date;
};

/**
 * Minimal fluent builder mock for drizzle's `.insert(...).values(...).returning()`
 * and `.delete(...).where(...).returning()`. Only the shapes the service
 * actually calls are implemented.
 */
function fakeDb(opts: {
    insertReturns?: FakeRow[];
    deleteReturns?: FakeRow[];
}): unknown {
    return {
        insert() {
            return {
                values() {
                    return {
                        returning: async () => opts.insertReturns ?? [],
                    };
                },
            };
        },
        delete() {
            return {
                where() {
                    return {
                        returning: async () => opts.deleteReturns ?? [],
                    };
                },
            };
        },
    };
}

const row = (over: Partial<FakeRow> = {}): FakeRow => ({
    id: 'row-1',
    provider: 'cloud_api',
    phoneNumberId: 'pn_123',
    wabaId: null,
    displayNumber: null,
    verifiedName: null,
    qualityRating: null,
    status: 'pending',
    lastError: null,
    lastSyncAt: null,
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
});

describe('whatsapp-numbers.service — cache invalidation', () => {
    beforeEach(() => {
        whatsappTenantCache.clear();
    });

    it('addWhatsappNumber drops any stale negative cache entry', async () => {
        // Simulate a previous webhook that failed to resolve, leaving a
        // negative cache entry behind.
        whatsappTenantCache.setNegative('pn_123');
        assert.equal(whatsappTenantCache.get('pn_123'), null);

        const db = fakeDb({ insertReturns: [row({ phoneNumberId: 'pn_123' })] }) as Parameters<
            typeof addWhatsappNumber
        >[0];

        await addWhatsappNumber(db, { provider: 'cloud_api', phoneNumberId: 'pn_123' });
        assert.equal(
            whatsappTenantCache.get('pn_123'),
            undefined,
            'negative entry should be dropped so next webhook re-scans',
        );
    });

    it('deleteWhatsappNumber invalidates the positive cache entry', async () => {
        // Simulate a hot tenant with a cached mapping.
        whatsappTenantCache.set('pn_123', 'tenant_abc');
        assert.equal(whatsappTenantCache.get('pn_123'), 'tenant_abc');

        const db = fakeDb({ deleteReturns: [row({ phoneNumberId: 'pn_123' })] }) as Parameters<
            typeof deleteWhatsappNumber
        >[0];

        const deleted = await deleteWhatsappNumber(db, 'row-1');
        assert.ok(deleted, 'delete returned a row');
        assert.equal(whatsappTenantCache.get('pn_123'), undefined);
    });

    it('deleteWhatsappNumber returns null and does not touch cache when nothing matched', async () => {
        whatsappTenantCache.set('pn_other', 'tenant_keep');
        const db = fakeDb({ deleteReturns: [] }) as Parameters<typeof deleteWhatsappNumber>[0];

        const deleted = await deleteWhatsappNumber(db, 'row-missing');
        assert.equal(deleted, null);
        assert.equal(
            whatsappTenantCache.get('pn_other'),
            'tenant_keep',
            'unrelated cache entries remain',
        );
    });

    it('addWhatsappNumber also invalidates a stale positive entry (phone re-registration)', async () => {
        // Edge case: a number is re-registered after being deleted; if any
        // replica has the old (now-invalid) positive mapping still cached,
        // the next write should clear it.
        whatsappTenantCache.set('pn_123', 'tenant_old');
        const db = fakeDb({ insertReturns: [row({ phoneNumberId: 'pn_123' })] }) as Parameters<
            typeof addWhatsappNumber
        >[0];

        await addWhatsappNumber(db, { provider: 'cloud_api', phoneNumberId: 'pn_123' });
        assert.equal(whatsappTenantCache.get('pn_123'), undefined);
    });
});
