import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    InMemoryMessagingRateLimiter,
    NoopMessagingRateLimiter,
    buildMessagingKey,
} from './messaging-rate-limit.js';

describe('buildMessagingKey', () => {
    it('joins tenant and channel', () => {
        assert.equal(buildMessagingKey('t1', 'email'), 't1:email');
    });
});

describe('InMemoryMessagingRateLimiter', () => {
    it('allows up to the configured limit inside a window', async () => {
        let t = 1_000;
        const lim = new InMemoryMessagingRateLimiter({ limit: 3, windowMs: 60_000 }, () => t);
        const a = await lim.consume('t1:sms');
        const b = await lim.consume('t1:sms');
        const c = await lim.consume('t1:sms');
        const d = await lim.consume('t1:sms');

        assert.equal(a.allowed, true);
        assert.equal(a.count, 1);
        assert.equal(a.remaining, 2);

        assert.equal(b.allowed, true);
        assert.equal(b.remaining, 1);

        assert.equal(c.allowed, true);
        assert.equal(c.remaining, 0);

        assert.equal(d.allowed, false);
        assert.equal(d.count, 3);
        assert.equal(d.remaining, 0);
        assert.ok(d.retryAfterMs > 0);
    });

    it('resets once the window elapses', async () => {
        let t = 0;
        const lim = new InMemoryMessagingRateLimiter({ limit: 1, windowMs: 1_000 }, () => t);

        assert.equal((await lim.consume('k')).allowed, true);
        assert.equal((await lim.consume('k')).allowed, false);

        t = 1_500;
        const after = await lim.consume('k');
        assert.equal(after.allowed, true);
        assert.equal(after.count, 1);
    });

    it('tracks keys independently', async () => {
        const lim = new InMemoryMessagingRateLimiter({ limit: 1, windowMs: 60_000 });
        assert.equal((await lim.consume('a')).allowed, true);
        assert.equal((await lim.consume('b')).allowed, true);
        assert.equal((await lim.consume('a')).allowed, false);
        assert.equal((await lim.consume('b')).allowed, false);
    });

    it('peek does not mutate the counter', async () => {
        const lim = new InMemoryMessagingRateLimiter({ limit: 2, windowMs: 60_000 });
        await lim.consume('k');
        const snap = lim.peek('k');
        assert.equal(snap.count, 1);
        assert.equal(snap.allowed, true);
        // peek twice — count must still be 1.
        assert.equal(lim.peek('k').count, 1);
    });

    it('rejects invalid config', () => {
        assert.throws(() => new InMemoryMessagingRateLimiter({ limit: 0, windowMs: 1000 }));
        assert.throws(() => new InMemoryMessagingRateLimiter({ limit: 1, windowMs: 0 }));
    });
});

describe('NoopMessagingRateLimiter', () => {
    it('always allows', async () => {
        const lim = new NoopMessagingRateLimiter();
        for (let i = 0; i < 100; i++) {
            const r = await lim.consume('k');
            assert.equal(r.allowed, true);
        }
    });
});
