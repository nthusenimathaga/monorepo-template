import { describe, it, expect } from 'vitest';
import { redactForDisplay, formatJsonForDisplay } from './redact';

describe('redactForDisplay', () => {
    it('leaves non-sensitive keys untouched', () => {
        const input = { name: 'Alice', age: 30, active: true };
        expect(redactForDisplay(input)).toEqual(input);
    });

    it('redacts top-level sensitive keys', () => {
        const result = redactForDisplay({
            authorization: 'Bearer abc123',
            apiKey: 'sk-secret',
            token: 'tok_xyz',
            secret: 'hunter2',
            password: 'p@ssword',
        }) as Record<string, unknown>;

        expect(result.authorization).toBe('***REDACTED***');
        expect(result.apiKey).toBe('***REDACTED***');
        expect(result.token).toBe('***REDACTED***');
        expect(result.secret).toBe('***REDACTED***');
        expect(result.password).toBe('***REDACTED***');
    });

    it('redacts nested sensitive keys at any depth', () => {
        const input = {
            a: { Authorization: 'x' },
            b: [{ api_key: 'y' }],
            c: { d: { e: { cookie: 'session_val' } } },
        };
        const result = redactForDisplay(input) as {
            a: Record<string, unknown>;
            b: Array<Record<string, unknown>>;
            c: { d: { e: Record<string, unknown> } };
        };

        expect(result.a['Authorization']).toBe('***REDACTED***');
        expect(result.b[0]!['api_key']).toBe('***REDACTED***');
        expect(result.c.d.e['cookie']).toBe('***REDACTED***');
    });

    it('handles arrays at the top level', () => {
        const input = [{ apiKey: 'x' }, { name: 'Bob' }];
        const result = redactForDisplay(input) as Array<Record<string, unknown>>;
        expect(result[0]!['apiKey']).toBe('***REDACTED***');
        expect(result[1]!['name']).toBe('Bob');
    });

    it('returns primitives unchanged', () => {
        expect(redactForDisplay('hello')).toBe('hello');
        expect(redactForDisplay(42)).toBe(42);
        expect(redactForDisplay(null)).toBeNull();
        expect(redactForDisplay(undefined)).toBeUndefined();
    });

    it('handles circular references without throwing', () => {
        const obj: Record<string, unknown> = { a: 1 };
        obj['self'] = obj;
        expect(() => redactForDisplay(obj)).not.toThrow();
        const result = redactForDisplay(obj) as Record<string, unknown>;
        expect(result['self']).toBe('[circular]');
    });

    it('redacts keys matching hyphenated and underscored patterns', () => {
        const result = redactForDisplay({
            'api-key': 'val1',
            access_key: 'val2',
            private_key: 'val3',
        }) as Record<string, unknown>;

        expect(result['api-key']).toBe('***REDACTED***');
        expect(result['access_key']).toBe('***REDACTED***');
        expect(result['private_key']).toBe('***REDACTED***');
    });
});

describe('formatJsonForDisplay', () => {
    it('returns null for null input', () => {
        expect(formatJsonForDisplay(null)).toBeNull();
    });

    it('returns null for undefined input', () => {
        expect(formatJsonForDisplay(undefined)).toBeNull();
    });

    it('returns pretty-printed JSON for a plain object', () => {
        const result = formatJsonForDisplay({ key: 'value' });
        expect(result).toContain('"key"');
        expect(result).toContain('"value"');
    });

    it('redacts secrets inside the serialised JSON', () => {
        const result = formatJsonForDisplay({ authorization: 'Bearer secret' });
        expect(result).toContain('REDACTED');
        expect(result).not.toContain('Bearer secret');
    });
});
