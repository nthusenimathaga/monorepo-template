/**
 * Phase 7 rollout controls.
 *
 * We exercise the two independent guardrails:
 *   - the global kill switch (live read from AI_AGENT_KILL_SWITCH)
 *   - the deterministic percentage rollout bucket
 *
 * Note: `isTenantInRollout` reads the runtime default from `env.aiAgent.rolloutPercent`
 * which is captured at module load. Tests pass an explicit `rolloutPercent` arg
 * to stay hermetic — we never mutate process.env mid-test for that field.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    isAIAgentKillSwitchActive,
    isTenantInRollout,
    tenantRolloutBucket,
} from '../../engine/execution/rollout.js';

describe('rollout.isAIAgentKillSwitchActive', () => {
    const originalValue = process.env['AI_AGENT_KILL_SWITCH'];

    beforeEach(() => {
        delete process.env['AI_AGENT_KILL_SWITCH'];
    });

    afterEach(() => {
        if (originalValue === undefined) {
            delete process.env['AI_AGENT_KILL_SWITCH'];
        } else {
            process.env['AI_AGENT_KILL_SWITCH'] = originalValue;
        }
    });

    it('is inactive when env var is unset', () => {
        assert.equal(isAIAgentKillSwitchActive(), false);
    });

    it('is active only for the literal string "1"', () => {
        process.env['AI_AGENT_KILL_SWITCH'] = '1';
        assert.equal(isAIAgentKillSwitchActive(), true);
    });

    it('does NOT activate on truthy-looking values like "true" or "0"', () => {
        // This is deliberate — "1" is the canonical flag. Avoids false positives
        // from misconfigured orchestration.
        process.env['AI_AGENT_KILL_SWITCH'] = 'true';
        assert.equal(isAIAgentKillSwitchActive(), false);
        process.env['AI_AGENT_KILL_SWITCH'] = '0';
        assert.equal(isAIAgentKillSwitchActive(), false);
    });
});

describe('rollout.tenantRolloutBucket', () => {
    it('maps the same tenant id to the same bucket every time (determinism)', () => {
        const tenantId = 'tenant-abc-123';
        const first = tenantRolloutBucket(tenantId);
        const second = tenantRolloutBucket(tenantId);
        assert.equal(first, second);
    });

    it('always returns an integer in [0, 100)', () => {
        for (let i = 0; i < 200; i++) {
            const bucket = tenantRolloutBucket(`tenant-${i}`);
            assert.ok(Number.isInteger(bucket));
            assert.ok(bucket >= 0 && bucket < 100, `bucket ${bucket} out of range for tenant-${i}`);
        }
    });

    it('spreads tenants across buckets (rough sanity check)', () => {
        const buckets = new Set<number>();
        for (let i = 0; i < 50; i++) {
            buckets.add(tenantRolloutBucket(`tenant-${i}-${Math.random()}`));
        }
        // We expect reasonable dispersion, not a bimodal clump.
        assert.ok(buckets.size > 20, `unexpectedly low dispersion: ${buckets.size} unique buckets`);
    });
});

describe('rollout.isTenantInRollout', () => {
    it('admits every tenant at 100% rollout', () => {
        for (let i = 0; i < 20; i++) {
            assert.equal(isTenantInRollout(`tenant-${i}`, 100), true);
        }
    });

    it('rejects every tenant at 0% rollout', () => {
        for (let i = 0; i < 20; i++) {
            assert.equal(isTenantInRollout(`tenant-${i}`, 0), false);
        }
    });

    it('is stable for the same tenant at a given rollout percent', () => {
        const tenantId = 'tenant-stable-0001';
        const first = isTenantInRollout(tenantId, 50);
        const second = isTenantInRollout(tenantId, 50);
        assert.equal(first, second);
    });

    it('admits roughly the right fraction of tenants across a sample', () => {
        const total = 500;
        let admitted = 0;
        for (let i = 0; i < total; i++) {
            if (isTenantInRollout(`tenant-sample-${i}`, 25)) admitted++;
        }
        // 25% target with a +/- 10% tolerance — loose enough not to flake.
        const ratio = admitted / total;
        assert.ok(ratio > 0.15 && ratio < 0.35, `admitted ratio ${ratio} outside tolerance`);
    });
});
