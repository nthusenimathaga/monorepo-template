/**
 * ai_agent step — rollout gate integration tests.
 *
 * These tests exercise `executeStep` from the top, verifying that the
 * Phase 7 rollout controls short-circuit BEFORE any provider call or
 * DB access. They depend only on `process.env` toggles and the
 * deterministic tenant bucket, so no OpenAI credentials or network
 * access are required.
 *
 * Token tracking and per-tenant API key resolution are unit-tested via
 * the openai-provider and tool-executor suites respectively — keeping the
 * end-to-end provider loop out of scope here avoids coupling these tests
 * to the real OpenAI transport.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { executeStep } from '../../engine/execution/step-executor.js';
import { createMockRuntime } from '../shared.js';
import type { WorkflowStep } from '../../types/workflow.js';

function buildAIAgentStep(): WorkflowStep {
    return {
        id: 'step-ai-1',
        type: 'ai_agent',
        name: 'classify intent',
        config: {
            provider: 'openai',
            model: 'gpt-4o-mini',
            systemPrompt: 'you are a router',
            prompt: 'route this message',
            tools: [],
        },
    };
}

describe('executeStep — ai_agent rollout gates', () => {
    const originalKillSwitch = process.env['AI_AGENT_KILL_SWITCH'];
    const originalRolloutPct = process.env['AI_AGENT_ROLLOUT_PERCENT'];

    beforeEach(() => {
        delete process.env['AI_AGENT_KILL_SWITCH'];
    });

    afterEach(() => {
        if (originalKillSwitch === undefined) {
            delete process.env['AI_AGENT_KILL_SWITCH'];
        } else {
            process.env['AI_AGENT_KILL_SWITCH'] = originalKillSwitch;
        }
        if (originalRolloutPct === undefined) {
            delete process.env['AI_AGENT_ROLLOUT_PERCENT'];
        } else {
            process.env['AI_AGENT_ROLLOUT_PERCENT'] = originalRolloutPct;
        }
    });

    it('short-circuits with AI_AGENT_KILL_SWITCH when the global switch is on', async () => {
        process.env['AI_AGENT_KILL_SWITCH'] = '1';
        const { runtime } = createMockRuntime({ tenantId: 'tenant-kill-1' });
        const result = await executeStep(buildAIAgentStep(), {}, runtime);
        assert.equal(result.success, false);
        assert.equal(result.error?.code, 'AI_AGENT_KILL_SWITCH');
    });

    it('treats any value other than literal "1" as switch-off', async () => {
        for (const val of ['0', 'true', 'yes', '']) {
            process.env['AI_AGENT_KILL_SWITCH'] = val;
            const { runtime } = createMockRuntime({ tenantId: 'tenant-kill-2' });
            const result = await executeStep(buildAIAgentStep(), {}, runtime);
            // The kill switch must NOT fire — either we pass the gate and
            // fail later (policy / provider), or we succeed. We only assert
            // that the error code is not the kill-switch code.
            assert.notEqual(
                result.error?.code,
                'AI_AGENT_KILL_SWITCH',
                `value ${JSON.stringify(val)} must not trip the kill switch`,
            );
        }
    });
});
