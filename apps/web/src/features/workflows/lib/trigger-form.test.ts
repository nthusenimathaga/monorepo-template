import { describe, expect, it } from 'vitest';
import { createWorkflowTriggerSchema } from '@neon-monorepo/workflow-contracts';
import {
    buildWebhookUrl,
    describeTrigger,
    initialTriggerFormState,
    newFilterRule,
    serializeTriggerForm,
} from './trigger-form';

const WORKFLOW_ID = '00000000-0000-4000-8000-000000000001';

function withType(type: 'cron' | 'webhook' | 'record_created' | 'record_updated') {
    return { ...initialTriggerFormState(type) };
}

describe('serializeTriggerForm', () => {
    describe('cron', () => {
        it('rejects missing schedule expression', () => {
            const result = serializeTriggerForm(WORKFLOW_ID, withType('cron'));
            expect(result.ok).toBe(false);
            if (!result.ok) expect(result.field).toBe('scheduleExpression');
        });

        it('rejects a free-text schedule expression', () => {
            const state = { ...withType('cron'), scheduleExpression: 'every 5 min' };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(false);
        });

        it('serialises a rate() expression and passes the zod schema', () => {
            const state = { ...withType('cron'), scheduleExpression: 'rate(5 minutes)' };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(true);
            if (result.ok) {
                const parsed = createWorkflowTriggerSchema.safeParse(result.payload);
                expect(parsed.success).toBe(true);
            }
        });

        it('serialises a cron() expression', () => {
            const state = { ...withType('cron'), scheduleExpression: 'cron(0 9 * * ? *)' };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(true);
            if (result.ok) expect(result.payload.scheduleExpression).toBe('cron(0 9 * * ? *)');
        });
    });

    describe('webhook', () => {
        it('rejects missing path', () => {
            const result = serializeTriggerForm(WORKFLOW_ID, withType('webhook'));
            expect(result.ok).toBe(false);
            if (!result.ok) expect(result.field).toBe('webhookPath');
        });

        it('rejects invalid path characters', () => {
            const state = { ...withType('webhook'), webhookPath: 'Bad Path!' };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(false);
        });

        it('rejects leading dash or underscore', () => {
            const bad1 = serializeTriggerForm(WORKFLOW_ID, {
                ...withType('webhook'),
                webhookPath: '-foo',
            });
            const bad2 = serializeTriggerForm(WORKFLOW_ID, {
                ...withType('webhook'),
                webhookPath: '_foo',
            });
            expect(bad1.ok).toBe(false);
            expect(bad2.ok).toBe(false);
        });

        it('serialises a valid webhook path and optional secret ref', () => {
            const state = {
                ...withType('webhook'),
                webhookPath: 'stripe-events',
                secretKeyRef: 'STRIPE_WEBHOOK_SECRET',
            };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(true);
            if (result.ok) {
                expect(result.payload).toEqual({
                    workflowId: WORKFLOW_ID,
                    triggerType: 'webhook',
                    isEnabled: true,
                    webhookPath: 'stripe-events',
                    secretKeyRef: 'STRIPE_WEBHOOK_SECRET',
                });
                const parsed = createWorkflowTriggerSchema.safeParse(result.payload);
                expect(parsed.success).toBe(true);
            }
        });

        it('omits empty secretKeyRef', () => {
            const state = { ...withType('webhook'), webhookPath: 'evt', secretKeyRef: '   ' };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(true);
            if (result.ok) expect('secretKeyRef' in result.payload).toBe(false);
        });
    });

    describe('record_* triggers', () => {
        const COLLECTION_ID = '11111111-1111-4111-8111-111111111111';

        it('rejects missing collection', () => {
            const result = serializeTriggerForm(WORKFLOW_ID, withType('record_created'));
            expect(result.ok).toBe(false);
            if (!result.ok) expect(result.field).toBe('collectionId');
        });

        it('accepts a collection without filter rules', () => {
            const state = { ...withType('record_created'), collectionId: COLLECTION_ID };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(true);
            if (result.ok) {
                expect(result.payload.fieldFilter).toBeUndefined();
                expect(createWorkflowTriggerSchema.safeParse(result.payload).success).toBe(true);
            }
        });

        it('serialises filter rules with AND match and coerces values', () => {
            const state = {
                ...withType('record_updated'),
                collectionId: COLLECTION_ID,
                filterMatch: 'all' as const,
                filterRules: [
                    { field: 'status', op: 'eq' as const, valueText: 'active' },
                    { field: 'age', op: 'gte' as const, valueText: '18' },
                    { field: 'archived', op: 'eq' as const, valueText: 'false' },
                ],
            };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(true);
            if (result.ok) {
                expect(result.payload.fieldFilter).toEqual({
                    match: 'all',
                    rules: [
                        { field: 'status', op: 'eq', value: 'active' },
                        { field: 'age', op: 'gte', value: 18 },
                        { field: 'archived', op: 'eq', value: false },
                    ],
                });
                expect(createWorkflowTriggerSchema.safeParse(result.payload).success).toBe(true);
            }
        });

        it('serialises `in` as an array and `exists` without value', () => {
            const state = {
                ...withType('record_created'),
                collectionId: COLLECTION_ID,
                filterMatch: 'any' as const,
                filterRules: [
                    { field: 'tier', op: 'in' as const, valueText: 'gold, silver ,bronze' },
                    { field: 'email', op: 'exists' as const, valueText: '' },
                ],
            };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(true);
            if (result.ok) {
                expect(result.payload.fieldFilter).toEqual({
                    match: 'any',
                    rules: [
                        { field: 'tier', op: 'in', value: ['gold', 'silver', 'bronze'] },
                        { field: 'email', op: 'exists' },
                    ],
                });
                expect(createWorkflowTriggerSchema.safeParse(result.payload).success).toBe(true);
            }
        });

        it('rejects a rule with missing field name', () => {
            const state = {
                ...withType('record_created'),
                collectionId: COLLECTION_ID,
                filterRules: [{ ...newFilterRule(), valueText: 'x' }],
            };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(false);
        });

        it('rejects a non-exists rule with missing value', () => {
            const state = {
                ...withType('record_created'),
                collectionId: COLLECTION_ID,
                filterRules: [{ field: 'status', op: 'eq' as const, valueText: '' }],
            };
            const result = serializeTriggerForm(WORKFLOW_ID, state);
            expect(result.ok).toBe(false);
        });
    });
});

describe('describeTrigger', () => {
    it('describes a cron trigger by its schedule', () => {
        expect(
            describeTrigger({
                triggerType: 'cron',
                scheduleExpression: 'rate(1 hour)',
                webhookPath: null,
                collectionId: null,
                fieldFilter: null,
            }),
        ).toBe('rate(1 hour)');
    });

    it('describes a webhook trigger by path', () => {
        expect(
            describeTrigger({
                triggerType: 'webhook',
                scheduleExpression: null,
                webhookPath: 'evt',
                collectionId: null,
                fieldFilter: null,
            }),
        ).toBe('/webhooks/evt');
    });

    it('describes record_created with rule count', () => {
        expect(
            describeTrigger({
                triggerType: 'record_created',
                scheduleExpression: null,
                webhookPath: null,
                collectionId: 'abc',
                fieldFilter: {
                    match: 'any',
                    rules: [
                        { field: 'a', op: 'eq', value: 1 },
                        { field: 'b', op: 'eq', value: 2 },
                    ],
                },
            }),
        ).toBe('2 rules (OR)');
    });
});

describe('buildWebhookUrl', () => {
    it('combines base url with webhook path', () => {
        expect(buildWebhookUrl('https://api.example.com/', 'foo')).toBe(
            'https://api.example.com/webhooks/foo',
        );
    });
    it('returns null when path is null', () => {
        expect(buildWebhookUrl('https://api.example.com', null)).toBeNull();
    });
});
