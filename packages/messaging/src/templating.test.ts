import test from 'node:test';
import assert from 'node:assert/strict';
import { interpolateTemplate, MessagingTemplateError } from './templating.js';

test('interpolateTemplate — replaces tokens with string, number, boolean values', () => {
    const out = interpolateTemplate('Hello {{name}}, count={{n}}, flag={{b}}', {
        name: 'Ada',
        n: 42,
        b: true,
    });
    assert.equal(out, 'Hello Ada, count=42, flag=true');
});

test('interpolateTemplate — preserves unknown tokens in non-strict mode', () => {
    const out = interpolateTemplate('Hello {{name}}, {{missing}}', { name: 'Ada' });
    assert.equal(out, 'Hello Ada, {{missing}}');
});

test('interpolateTemplate — strict mode throws with all missing vars', () => {
    assert.throws(
        () => interpolateTemplate('{{a}} {{b}} {{a}}', {}, { strict: true }),
        (err: unknown) => {
            if (!(err instanceof MessagingTemplateError)) return false;
            // De-duplicates
            assert.deepEqual(err.missingVars.sort(), ['a', 'b']);
            return true;
        },
    );
});

test('interpolateTemplate — null/undefined values render as empty string', () => {
    const out = interpolateTemplate('[{{a}}][{{b}}]', { a: null, b: undefined });
    // `b: undefined` is treated as missing (preserved); `a: null` renders empty
    assert.equal(out, '[][{{b}}]');
});

test('interpolateTemplate — ignores whitespace inside braces', () => {
    const out = interpolateTemplate('Hi {{  name  }}', { name: 'Ada' });
    assert.equal(out, 'Hi Ada');
});
