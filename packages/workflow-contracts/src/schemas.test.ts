import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
    aiAgentConfigSchema,
    dagSchema,
    workflowStepSchema,
    triggerTypeSchema,
    STEP_TYPES,
    TRIGGER_TYPES,
    createWorkflowTriggerSchema,
    updateWorkflowTriggerSchema,
    triggerFilterSchema,
} from './index.js';

describe('STEP_TYPES / TRIGGER_TYPES', () => {
    test('step types tuple is exactly the Phase 0 baseline set', () => {
        assert.deepEqual(
            [...STEP_TYPES].sort(),
            [
                'ai_agent',
                'api_call',
                'condition',
                'create_record',
                'delay',
                'fetch_data',
                'log_event',
                'loop_records',
                'send_message',
                'trigger',
                'update_record',
            ],
        );
    });

    test('trigger types tuple is exactly the Phase 0 baseline set', () => {
        assert.deepEqual([...TRIGGER_TYPES].sort(), ['api', 'cron', 'manual', 'record_created', 'record_updated', 'scheduled', 'webhook', 'whatsapp_message']);
    });

    test('http is not a step type (Phase 1 drift fix)', () => {
        assert.ok(!(STEP_TYPES as readonly string[]).includes('http'));
    });
});

describe('workflowStepSchema', () => {
    test('accepts a minimal delay step', () => {
        const result = workflowStepSchema.safeParse({
            id: 'step_1',
            type: 'delay',
            name: 'Wait 5 minutes',
        });
        assert.equal(result.success, true);
    });

    test('rejects unknown step type', () => {
        const result = workflowStepSchema.safeParse({
            id: 'step_1',
            type: 'http',
            name: 'legacy http step',
        });
        assert.equal(result.success, false);
    });

    test('rejects invalid step id characters', () => {
        const result = workflowStepSchema.safeParse({
            id: 'step 1!',
            type: 'delay',
            name: 'bad id',
        });
        assert.equal(result.success, false);
    });

    test('ai_agent step requires a prompt in config', () => {
        const result = workflowStepSchema.safeParse({
            id: 'agent',
            type: 'ai_agent',
            name: 'AI',
            config: {},
        });
        assert.equal(result.success, false);
        assert.ok(
            !result.success &&
            result.error.issues.some((i) => i.path.join('.') === 'config.prompt'),
        );
    });

    test('ai_agent step with network tool but no domains is rejected', () => {
        const result = workflowStepSchema.safeParse({
            id: 'agent',
            type: 'ai_agent',
            name: 'AI',
            config: {
                prompt: 'hi',
                tools: ['fetch_url'],
            },
        });
        assert.equal(result.success, false);
    });

    test('ai_agent step config is populated with defaults on parse', () => {
        const result = workflowStepSchema.safeParse({
            id: 'agent',
            type: 'ai_agent',
            name: 'AI',
            config: { prompt: 'hello' },
        });
        assert.equal(result.success, true);
        if (result.success) {
            const cfg = result.data.config as Record<string, unknown>;
            assert.equal(cfg.provider, 'openai');
            assert.equal(cfg.model, 'gpt-4o-mini');
            assert.deepEqual(cfg.tools, []);
        }
    });
});

describe('aiAgentConfigSchema', () => {
    test('rejects duplicate tools', () => {
        const result = aiAgentConfigSchema.safeParse({
            prompt: 'hi',
            tools: ['get_run_context', 'get_run_context'],
        });
        assert.equal(result.success, false);
    });

    test('rejects unknown fields (strict)', () => {
        const result = aiAgentConfigSchema.safeParse({
            prompt: 'hi',
            bogus: true,
        });
        assert.equal(result.success, false);
    });
});

describe('dagSchema', () => {
    test('accepts a simple linear DAG', () => {
        const result = dagSchema.safeParse({
            steps: [
                { id: 'a', type: 'trigger', name: 'Start' },
                { id: 'b', type: 'delay', name: 'Wait', dependsOn: ['a'] },
            ],
        });
        assert.equal(result.success, true);
    });

    test('rejects self-loop', () => {
        const result = dagSchema.safeParse({
            steps: [{ id: 'a', type: 'delay', name: 'A', dependsOn: ['a'] }],
        });
        assert.equal(result.success, false);
    });

    test('rejects cycles', () => {
        const result = dagSchema.safeParse({
            steps: [
                { id: 'a', type: 'delay', name: 'A', dependsOn: ['b'] },
                { id: 'b', type: 'delay', name: 'B', dependsOn: ['a'] },
            ],
        });
        assert.equal(result.success, false);
    });

    test('rejects dependsOn pointing at unknown step', () => {
        const result = dagSchema.safeParse({
            steps: [{ id: 'a', type: 'delay', name: 'A', dependsOn: ['ghost'] }],
        });
        assert.equal(result.success, false);
    });

    test('rejects duplicate step ids', () => {
        const result = dagSchema.safeParse({
            steps: [
                { id: 'a', type: 'delay', name: 'A' },
                { id: 'a', type: 'delay', name: 'A2' },
            ],
        });
        assert.equal(result.success, false);
    });

    test('rejects DAG with no root step', () => {
        // Every step declares a dep; combined with cycle check one of these
        // will also fail cycle, but ensure the error surface exists.
        const result = dagSchema.safeParse({
            steps: [
                { id: 'a', type: 'delay', name: 'A', dependsOn: ['b'] },
                { id: 'b', type: 'delay', name: 'B', dependsOn: ['a'] },
            ],
        });
        assert.equal(result.success, false);
    });

    test('rejects explicit edge without matching dependsOn', () => {
        const result = dagSchema.safeParse({
            steps: [
                { id: 'a', type: 'trigger', name: 'A' },
                { id: 'b', type: 'delay', name: 'B' },
            ],
            edges: [{ from: 'a', to: 'b' }],
        });
        assert.equal(result.success, false);
    });

    test('accepts matching explicit edge', () => {
        const result = dagSchema.safeParse({
            steps: [
                { id: 'a', type: 'trigger', name: 'A' },
                { id: 'b', type: 'delay', name: 'B', dependsOn: ['a'] },
            ],
            edges: [{ from: 'a', to: 'b' }],
        });
        assert.equal(result.success, true);
    });
});

describe('triggerTypeSchema', () => {
    test('accepts all baseline trigger types', () => {
        for (const t of TRIGGER_TYPES) {
            assert.equal(triggerTypeSchema.safeParse(t).success, true);
        }
    });

    test('rejects non-baseline types', () => {
        assert.equal(triggerTypeSchema.safeParse('not_a_type').success, false);
    });
});

describe('workflowStepSchema — send_message (Phase 4)', () => {
    test('accepts email send with inline body + subject', () => {
        const result = workflowStepSchema.safeParse({
            id: 'send_1',
            type: 'send_message',
            name: 'Send welcome',
            config: {
                channel: 'email',
                to: '{{trigger.email}}',
                subject: 'Welcome',
                body: 'Hello {{name}}',
            },
        });
        assert.equal(result.success, true);
    });

    test('accepts sms send with templateKey', () => {
        const result = workflowStepSchema.safeParse({
            id: 'send_1',
            type: 'send_message',
            name: 'Send otp',
            config: {
                channel: 'sms',
                to: '+15551234567',
                templateKey: 'otp',
                locale: 'en',
            },
        });
        assert.equal(result.success, true);
    });

    test('rejects both templateId AND body (XOR)', () => {
        const result = workflowStepSchema.safeParse({
            id: 'send_1',
            type: 'send_message',
            name: 'bad',
            config: {
                channel: 'email',
                to: 'a@b.co',
                templateId: '00000000-0000-0000-0000-000000000000',
                subject: 's',
                body: 'b',
            },
        });
        assert.equal(result.success, false);
    });

    test('rejects both templateId AND templateKey', () => {
        const result = workflowStepSchema.safeParse({
            id: 'send_1',
            type: 'send_message',
            name: 'bad',
            config: {
                channel: 'email',
                to: 'a@b.co',
                templateId: '00000000-0000-0000-0000-000000000000',
                templateKey: 'welcome',
            },
        });
        assert.equal(result.success, false);
    });

    test('rejects email send with body but no subject', () => {
        const result = workflowStepSchema.safeParse({
            id: 'send_1',
            type: 'send_message',
            name: 'bad',
            config: {
                channel: 'email',
                to: 'a@b.co',
                body: 'hi',
            },
        });
        assert.equal(result.success, false);
    });

    test('rejects invalid channel', () => {
        const result = workflowStepSchema.safeParse({
            id: 'send_1',
            type: 'send_message',
            name: 'bad',
            config: {
                channel: 'pigeon',
                to: 'a@b.co',
                body: 'hi',
            },
        });
        assert.equal(result.success, false);
    });
});

describe('workflowTriggers (Phase 5)', () => {
    const wfId = '11111111-1111-4111-8111-111111111111';
    const colId = '22222222-2222-4222-8222-222222222222';

    test('cron trigger accepts rate() expression', () => {
        const r = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'cron',
            scheduleExpression: 'rate(5 minutes)',
        });
        assert.equal(r.success, true);
    });

    test('cron trigger rejects missing scheduleExpression', () => {
        const r = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'cron',
        });
        assert.equal(r.success, false);
    });

    test('cron trigger rejects bogus schedule string', () => {
        const r = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'cron',
            scheduleExpression: 'every 5 minutes',
        });
        assert.equal(r.success, false);
    });

    test('webhook trigger requires webhookPath', () => {
        const bad = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'webhook',
        });
        assert.equal(bad.success, false);

        const ok = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'webhook',
            webhookPath: 'github-pr',
            secretKeyRef: 'github.webhook_secret',
        });
        assert.equal(ok.success, true);
    });

    test('webhook path allows only [a-z0-9_-]', () => {
        const r = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'webhook',
            webhookPath: 'Not Valid Path!',
        });
        assert.equal(r.success, false);
    });

    test('record triggers require collectionId', () => {
        const bad = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'record_created',
        });
        assert.equal(bad.success, false);

        const ok = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'record_updated',
            collectionId: colId,
        });
        assert.equal(ok.success, true);
    });

    test('record trigger accepts fieldFilter', () => {
        const r = createWorkflowTriggerSchema.safeParse({
            workflowId: wfId,
            triggerType: 'record_created',
            collectionId: colId,
            fieldFilter: {
                match: 'all',
                rules: [
                    { field: 'status', op: 'eq', value: 'active' },
                    { field: 'priority', op: 'in', value: ['high', 'urgent'] },
                ],
            },
        });
        assert.equal(r.success, true);
    });

    test('filter rule with invalid operator is rejected', () => {
        const r = triggerFilterSchema.safeParse({
            match: 'all',
            rules: [{ field: 'x', op: 'ends_with', value: 'y' }],
        });
        assert.equal(r.success, false);
    });

    test('updateWorkflowTrigger rejects unknown fields', () => {
        const r = updateWorkflowTriggerSchema.safeParse({
            isEnabled: false,
            triggerType: 'cron',
        } as unknown as Record<string, unknown>);
        assert.equal(r.success, false);
    });

    test('updateWorkflowTrigger accepts null to clear optional refs', () => {
        const r = updateWorkflowTriggerSchema.safeParse({
            secretKeyRef: null,
            fieldFilter: null,
        });
        assert.equal(r.success, true);
    });
});
