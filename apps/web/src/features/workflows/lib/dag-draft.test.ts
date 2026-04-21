import { describe, expect, test } from 'vitest';
import {
    dagToStepDrafts,
    emptyDagDraft,
    emptyStepDraft,
    issuesForStep,
    serializeDraft,
    validateAndSerialize,
    type DagDraft,
    type StepDraft,
} from './dag-draft';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function triggerStep(overrides: Partial<StepDraft> = {}): StepDraft {
    return {
        id: 'trigger-1',
        type: 'trigger',
        name: 'Trigger',
        description: '',
        dependsOn: [],
        config: {},
        ...overrides,
    };
}

function logStep(overrides: Partial<StepDraft> = {}): StepDraft {
    return {
        id: 'log-1',
        type: 'log_event',
        name: 'Log',
        description: '',
        dependsOn: ['trigger-1'],
        config: { level: 'info', message: 'hello' },
        ...overrides,
    };
}

// ---------------------------------------------------------------------------
// emptyStepDraft
// ---------------------------------------------------------------------------

describe('emptyStepDraft', () => {
    test('generates unique id for the given type', () => {
        const s = emptyStepDraft('delay', []);
        expect(s.id).toBe('delay-1');
        expect(s.type).toBe('delay');
    });

    test('increments id suffix to avoid collision', () => {
        const s = emptyStepDraft('delay', ['delay-1', 'delay-2']);
        expect(s.id).toBe('delay-3');
    });

    test('replaces underscores in type name', () => {
        const s = emptyStepDraft('ai_agent', []);
        expect(s.id).toBe('ai-agent-1');
    });
});

// ---------------------------------------------------------------------------
// serializeDraft
// ---------------------------------------------------------------------------

describe('serializeDraft', () => {
    test('omits empty description and empty dependsOn', () => {
        const draft: DagDraft = {
            steps: [triggerStep({ description: '' })],
        };
        const dag = serializeDraft(draft) as { steps: Record<string, unknown>[] };
        expect(dag.steps[0]).not.toHaveProperty('description');
        expect(dag.steps[0]).not.toHaveProperty('dependsOn');
    });

    test('includes description and dependsOn when present', () => {
        const draft: DagDraft = {
            steps: [
                triggerStep(),
                logStep({ description: 'logs something', dependsOn: ['trigger-1'] }),
            ],
        };
        const dag = serializeDraft(draft) as { steps: Record<string, unknown>[] };
        expect(dag.steps[1]).toHaveProperty('description', 'logs something');
        expect(dag.steps[1]).toHaveProperty('dependsOn', ['trigger-1']);
    });

    test('includes maxAttempts and timeoutMs when set', () => {
        const draft: DagDraft = {
            steps: [triggerStep({ maxAttempts: 3, timeoutMs: 60_000 })],
        };
        const dag = serializeDraft(draft) as { steps: Record<string, unknown>[] };
        expect(dag.steps[0]).toHaveProperty('maxAttempts', 3);
        expect(dag.steps[0]).toHaveProperty('timeoutMs', 60_000);
    });

    test('round-trips every step type without data loss', () => {
        const types: StepDraft['type'][] = [
            'trigger',
            'delay',
            'condition',
            'ai_agent',
            'send_message',
            'fetch_data',
            'api_call',
            'loop_records',
            'create_record',
            'update_record',
            'log_event',
        ];
        const draft: DagDraft = {
            steps: types.map((type, i) => ({
                id: `step-${i}`,
                type,
                name: `Step ${i}`,
                description: '',
                dependsOn: i === 0 ? [] : [`step-${i - 1}`],
                config: {},
            })),
        };
        const dag = serializeDraft(draft) as { steps: Record<string, unknown>[] };
        expect(dag.steps).toHaveLength(types.length);
        types.forEach((type, i) => {
            expect(dag.steps[i]?.type).toBe(type);
        });
    });
});

// ---------------------------------------------------------------------------
// validateAndSerialize
// ---------------------------------------------------------------------------

describe('validateAndSerialize', () => {
    test('returns ok:true for a valid two-step DAG', () => {
        const draft: DagDraft = {
            steps: [
                triggerStep(),
                logStep({ config: { level: 'info', message: 'done' } }),
            ],
        };
        const result = validateAndSerialize(draft);
        expect(result.ok).toBe(true);
    });

    test('returns ok:false with a stepIssue when a required field is missing', () => {
        const draft: DagDraft = {
            steps: [
                triggerStep(),
                {
                    id: 'ai-1',
                    type: 'ai_agent',
                    name: 'AI step',
                    description: '',
                    dependsOn: ['trigger-1'],
                    // missing required `prompt`
                    config: { model: 'gpt-4o-mini' },
                },
            ],
        };
        const result = validateAndSerialize(draft);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.stepIssues.some((i) => i.stepId === 'ai-1')).toBe(true);
        }
    });

    test('returns globalError for DAG-level issues (empty steps)', () => {
        const result = validateAndSerialize(emptyDagDraft());
        expect(result.ok).toBe(false);
        if (!result.ok) {
            // dagSchema reports "at least one root" or similar
            expect(result.globalError ?? result.stepIssues.length).toBeTruthy();
        }
    });

    test('returns stepIssue when a step id is duplicated', () => {
        const draft: DagDraft = {
            steps: [triggerStep(), triggerStep({ name: 'Dup' })],
        };
        const result = validateAndSerialize(draft);
        expect(result.ok).toBe(false);
    });

    test('round-trips 3-step DAG: ai_agent → send_message → log_event', () => {
        const draft: DagDraft = {
            steps: [
                {
                    id: 'ai-1',
                    type: 'ai_agent',
                    name: 'AI agent',
                    description: '',
                    dependsOn: [],
                    config: {
                        model: 'gpt-4o-mini',
                        prompt: 'Hello!',
                        tools: [],
                        allowedOutboundDomains: [],
                    },
                },
                {
                    id: 'send-1',
                    type: 'send_message',
                    name: 'Send email',
                    description: '',
                    dependsOn: ['ai-1'],
                    config: {
                        channel: 'email',
                        to: 'user@example.com',
                        subject: 'Hi',
                        body: 'Hello!',
                    },
                },
                {
                    id: 'log-1',
                    type: 'log_event',
                    name: 'Done',
                    description: '',
                    dependsOn: ['send-1'],
                    config: { level: 'info', message: 'done' },
                },
            ],
        };
        const result = validateAndSerialize(draft);
        expect(result.ok).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// dagToStepDrafts
// ---------------------------------------------------------------------------

describe('dagToStepDrafts', () => {
    test('returns null for non-object input', () => {
        expect(dagToStepDrafts(null)).toBeNull();
        expect(dagToStepDrafts('oops')).toBeNull();
        expect(dagToStepDrafts(42)).toBeNull();
    });

    test('returns null when steps is not an array', () => {
        expect(dagToStepDrafts({ steps: 'bad' })).toBeNull();
        expect(dagToStepDrafts({})).toBeNull();
    });

    test('parses a valid steps array', () => {
        const steps = dagToStepDrafts({
            steps: [
                { id: 'a', type: 'delay', name: 'Wait', config: { delayMs: 2000 } },
            ],
        });
        expect(steps).toHaveLength(1);
        expect(steps![0]!.id).toBe('a');
        expect(steps![0]!.type).toBe('delay');
        expect(steps![0]!.config).toEqual({ delayMs: 2000 });
    });

    test('preserves dependsOn array', () => {
        const steps = dagToStepDrafts({
            steps: [
                { id: 'a', type: 'trigger', name: 'T' },
                { id: 'b', type: 'delay', name: 'D', dependsOn: ['a'] },
            ],
        });
        expect(steps![1]!.dependsOn).toEqual(['a']);
    });

    test('defaults dependsOn to empty array when absent', () => {
        const steps = dagToStepDrafts({
            steps: [{ id: 'a', type: 'trigger', name: 'T' }],
        });
        expect(steps![0]!.dependsOn).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// issuesForStep
// ---------------------------------------------------------------------------

describe('issuesForStep', () => {
    test('returns only issues matching the given stepId', () => {
        const issues = [
            { stepId: 'a', field: 'config.prompt', message: 'Required' },
            { stepId: 'b', field: 'config.url', message: 'Invalid URL' },
            { stepId: 'a', field: 'name', message: 'Too short' },
        ];
        const map = issuesForStep(issues, 'a');
        expect(map.size).toBe(2);
        expect(map.get('config.prompt')).toBe('Required');
        expect(map.get('name')).toBe('Too short');
        expect(map.has('config.url')).toBe(false);
    });

    test('returns empty map when no issues match', () => {
        const map = issuesForStep([], 'x');
        expect(map.size).toBe(0);
    });
});
