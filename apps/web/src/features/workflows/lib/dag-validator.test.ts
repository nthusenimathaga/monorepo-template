import { describe, expect, test } from 'vitest';
import { validateDag } from './dag-validator';

describe('validateDag', () => {
    test('accepts a simple linear DAG', () => {
        const result = validateDag({
            steps: [
                { id: 'a', type: 'trigger', name: 'Start' },
                { id: 'b', type: 'delay', name: 'Wait', dependsOn: ['a'] },
            ],
        });
        expect(result.ok).toBe(true);
    });

    test('rejects non-object input', () => {
        expect(validateDag(null).ok).toBe(false);
        expect(validateDag([] as unknown).ok).toBe(false);
        expect(validateDag('oops' as unknown).ok).toBe(false);
    });

    test('rejects empty steps', () => {
        const result = validateDag({ steps: [] });
        expect(result.ok).toBe(false);
    });

    test('rejects a self-loop', () => {
        const result = validateDag({
            steps: [{ id: 'a', type: 'delay', name: 'A', dependsOn: ['a'] }],
        });
        expect(result.ok).toBe(false);
    });

    test('rejects a cycle', () => {
        const result = validateDag({
            steps: [
                { id: 'a', type: 'delay', name: 'A', dependsOn: ['b'] },
                { id: 'b', type: 'delay', name: 'B', dependsOn: ['a'] },
            ],
        });
        expect(result.ok).toBe(false);
    });

    test('rejects unknown step id in dependsOn', () => {
        const result = validateDag({
            steps: [{ id: 'a', type: 'delay', name: 'A', dependsOn: ['ghost'] }],
        });
        expect(result.ok).toBe(false);
    });

    test('rejects duplicate step ids', () => {
        const result = validateDag({
            steps: [
                { id: 'a', type: 'delay', name: 'A' },
                { id: 'a', type: 'delay', name: 'A2' },
            ],
        });
        expect(result.ok).toBe(false);
    });

    test('rejects an invalid step type', () => {
        const result = validateDag({
            steps: [{ id: 'a', type: 'not_a_real_type', name: 'A' }],
        });
        expect(result.ok).toBe(false);
    });
});
