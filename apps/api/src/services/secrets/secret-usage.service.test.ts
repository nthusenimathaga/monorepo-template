import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scanWorkflowForSecretRefs } from './secret-usage.service.js';
import type { WorkflowDAG } from '../../types/workflow.js';

const dag: WorkflowDAG = {
    steps: [
        {
            id: 'call_github',
            type: 'api_call',
            name: 'Call GitHub',
            config: {
                url: 'https://api.github.com',
                method: 'GET',
                secretHeaderName: 'Authorization',
                secretKeyRef: 'GITHUB_TOKEN',
            },
        },
        {
            id: 'call_stripe',
            type: 'api_call',
            name: 'Call Stripe',
            config: {
                url: 'https://api.stripe.com',
                method: 'GET',
                secretHeaderName: 'Authorization',
                secretKeyRef: 'STRIPE_KEY',
            },
        },
        {
            id: 'agent',
            type: 'ai_agent',
            name: 'Agent',
            config: {
                prompt: 'hi',
                toolConfigs: {
                    call_rest_api: { secretKeyRef: 'GITHUB_TOKEN' },
                },
            },
        },
        {
            id: 'plain_log',
            type: 'log_event',
            name: 'Plain Log',
            config: { level: 'info', message: 'hello' },
        },
    ],
};

describe('scanWorkflowForSecretRefs', () => {
    it('returns empty array when key is empty', () => {
        assert.deepEqual(scanWorkflowForSecretRefs(dag, ''), []);
    });

    it('finds api_call steps referencing the key', () => {
        const result = scanWorkflowForSecretRefs(dag, 'STRIPE_KEY');
        assert.equal(result.length, 1);
        assert.equal(result[0]!.stepId, 'call_stripe');
        assert.equal(result[0]!.stepType, 'api_call');
        assert.equal(result[0]!.reason, 'api_call.secretKeyRef');
    });

    it('finds both api_call and ai_agent tool refs', () => {
        const result = scanWorkflowForSecretRefs(dag, 'GITHUB_TOKEN');
        assert.equal(result.length, 2);
        const ids = result.map((r) => r.stepId).sort();
        assert.deepEqual(ids, ['agent', 'call_github']);
        const agentUsage = result.find((r) => r.stepId === 'agent');
        assert.ok(agentUsage);
        assert.equal(agentUsage!.reason, 'ai_agent.toolConfigs.call_rest_api.secretKeyRef');
    });

    it('returns empty array when key is not referenced', () => {
        assert.deepEqual(scanWorkflowForSecretRefs(dag, 'UNUSED_KEY'), []);
    });

    it('tolerates malformed dag shapes', () => {
        assert.deepEqual(
            scanWorkflowForSecretRefs({ steps: [] } as WorkflowDAG, 'anything'),
            [],
        );
        assert.deepEqual(
            scanWorkflowForSecretRefs({ steps: undefined as unknown as [] } as WorkflowDAG, 'anything'),
            [],
        );
    });
});
