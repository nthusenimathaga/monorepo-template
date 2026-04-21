import { describe, expect, test } from 'vitest';
import { exportDagToJson, importDagFromJson } from './dag-io';

const VALID_DAG = {
    steps: [
        { id: 'a', type: 'trigger', name: 'Start' },
        { id: 'b', type: 'log_event', name: 'Log', dependsOn: ['a'], config: { level: 'info', message: 'hi' } },
    ],
};

describe('exportDagToJson', () => {
    test('produces pretty-printed JSON', () => {
        const out = exportDagToJson(VALID_DAG);
        expect(out).toContain('\n');
        expect(JSON.parse(out)).toEqual(VALID_DAG);
    });
});

describe('importDagFromJson', () => {
    test('accepts a valid DAG', () => {
        const result = importDagFromJson(JSON.stringify(VALID_DAG));
        expect(result.ok).toBe(true);
    });

    test('rejects empty input', () => {
        const result = importDagFromJson('   ');
        expect(result).toEqual({ ok: false, error: 'File is empty.' });
    });

    test('rejects malformed JSON', () => {
        const result = importDagFromJson('{ this is not json }');
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error).toMatch(/invalid json/i);
    });

    test('surfaces zod issues for an invalid DAG', () => {
        const result = importDagFromJson(JSON.stringify({ steps: [] }));
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
    });

    test('rejects a self-loop', () => {
        const result = importDagFromJson(
            JSON.stringify({
                steps: [{ id: 'a', type: 'log_event', name: 'Log', dependsOn: ['a'], config: { level: 'info', message: 'hi' } }],
            }),
        );
        expect(result.ok).toBe(false);
    });
});
