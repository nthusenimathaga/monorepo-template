/**
 * agent-quota in-memory fallback.
 *
 * The quota module transparently falls back to a per-process map when Redis
 * is unavailable. Tests run without Redis, so these calls exercise the
 * fallback path directly (see `isQuotaRedisAvailable` gate in agent-quota.ts).
 *
 * We rely on the `_resetAgentQuotasForTesting` hook to start each test from
 * a clean counter.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    incrementAgentRun,
    incrementAgentToolCall,
    incrementAgentOutboundCall,
    tryAcquireConcurrentAgentSlot,
    releaseConcurrentAgentSlot,
    _resetAgentQuotasForTesting,
} from '../../engine/execution/agent-quota.js';

describe('agent-quota (in-memory fallback)', () => {
    beforeEach(() => {
        _resetAgentQuotasForTesting();
    });

    it('treats limit <= 0 as unlimited', async () => {
        const result = await incrementAgentRun('tenant-a', 0);
        assert.equal(result.ok, true);

        const second = await incrementAgentToolCall('tenant-a', -5);
        assert.equal(second.ok, true);
    });

    it('increments within limit and rejects when exhausted', async () => {
        for (let i = 0; i < 3; i++) {
            const res = await incrementAgentRun('tenant-b', 3);
            assert.equal(res.ok, true, `call ${i + 1} should succeed`);
        }
        const over = await incrementAgentRun('tenant-b', 3);
        assert.equal(over.ok, false);
        if (!over.ok) {
            assert.ok(over.retryAfterMs > 0, 'should surface retry-after for the client');
        }
    });

    it('tracks runs, tool_calls and outbound independently', async () => {
        const run1 = await incrementAgentRun('tenant-c', 1);
        assert.equal(run1.ok, true);
        const run2 = await incrementAgentRun('tenant-c', 1);
        assert.equal(run2.ok, false);

        // Separate bucket — hitting the run limit should not block tool calls.
        const tool1 = await incrementAgentToolCall('tenant-c', 1);
        assert.equal(tool1.ok, true);
        const out1 = await incrementAgentOutboundCall('tenant-c', 1);
        assert.equal(out1.ok, true);
    });

    it('isolates counters per tenant', async () => {
        const a1 = await incrementAgentRun('tenant-isolated-a', 1);
        assert.equal(a1.ok, true);
        const a2 = await incrementAgentRun('tenant-isolated-a', 1);
        assert.equal(a2.ok, false);

        // Different tenant — fresh counter.
        const b1 = await incrementAgentRun('tenant-isolated-b', 1);
        assert.equal(b1.ok, true);
    });

    it('acquires concurrent slots up to the limit', async () => {
        assert.equal(await tryAcquireConcurrentAgentSlot('tenant-cc', 2), true);
        assert.equal(await tryAcquireConcurrentAgentSlot('tenant-cc', 2), true);
        assert.equal(await tryAcquireConcurrentAgentSlot('tenant-cc', 2), false);

        await releaseConcurrentAgentSlot('tenant-cc');
        assert.equal(await tryAcquireConcurrentAgentSlot('tenant-cc', 2), true);
    });

    it('release never drives the gauge below zero', async () => {
        // Release without prior acquire should not throw or underflow. If it did,
        // a later acquire would succeed when it shouldn't.
        await releaseConcurrentAgentSlot('tenant-cc-neg');
        await releaseConcurrentAgentSlot('tenant-cc-neg');

        assert.equal(await tryAcquireConcurrentAgentSlot('tenant-cc-neg', 1), true);
        assert.equal(await tryAcquireConcurrentAgentSlot('tenant-cc-neg', 1), false);
    });
});
