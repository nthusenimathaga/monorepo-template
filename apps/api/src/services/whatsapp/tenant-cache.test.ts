import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WhatsappTenantCache } from './tenant-cache.js';

describe('WhatsappTenantCache', () => {
    it('returns undefined on miss', () => {
        const cache = new WhatsappTenantCache();
        assert.equal(cache.get('pn_unknown'), undefined);
    });

    it('stores and returns a positive mapping', () => {
        const cache = new WhatsappTenantCache();
        cache.set('pn_1', 'tenant_a');
        assert.equal(cache.get('pn_1'), 'tenant_a');
    });

    it('stores and returns a negative mapping distinct from miss', () => {
        const cache = new WhatsappTenantCache();
        cache.setNegative('pn_orphan');
        assert.equal(cache.get('pn_orphan'), null);
        // still a miss for something not cached
        assert.equal(cache.get('pn_other'), undefined);
    });

    it('expires entries after the TTL', () => {
        let t = 1_000;
        const cache = new WhatsappTenantCache({ ttlMs: 1_000, now: () => t });
        cache.set('pn_1', 'tenant_a');
        assert.equal(cache.get('pn_1'), 'tenant_a');
        t = 2_500;
        assert.equal(cache.get('pn_1'), undefined);
    });

    it('invalidate drops an entry', () => {
        const cache = new WhatsappTenantCache();
        cache.set('pn_1', 'tenant_a');
        cache.invalidate('pn_1');
        assert.equal(cache.get('pn_1'), undefined);
    });

    it('evicts old entries once maxEntries is hit', () => {
        const cache = new WhatsappTenantCache({ maxEntries: 2 });
        cache.set('pn_1', 'tenant_a');
        cache.set('pn_2', 'tenant_b');
        cache.set('pn_3', 'tenant_c');
        // pn_1 was oldest — evicted.
        assert.equal(cache.get('pn_1'), undefined);
        assert.equal(cache.get('pn_2'), 'tenant_b');
        assert.equal(cache.get('pn_3'), 'tenant_c');
    });

    it('size() reflects active, non-expired entries', () => {
        let t = 0;
        const cache = new WhatsappTenantCache({ ttlMs: 100, now: () => t });
        cache.set('a', '1');
        cache.set('b', '2');
        assert.equal(cache.size(), 2);
        t = 150;
        assert.equal(cache.size(), 0);
    });
});
