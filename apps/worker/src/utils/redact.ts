/**
 * Deep-walk a value and mask any entries whose key matches known secret patterns.
 * Returns a new object; does not mutate the input.
 *
 * Intended for sanitising tool outputs and log metadata before persisting them.
 */

const SENSITIVE_KEY_REGEX = /(secret|token|password|auth|api[_-]?key|cookie|set-cookie|credential|bearer|private[_-]?key|client[_-]?secret)/i;
const REDACTED = '[REDACTED]';
const MAX_DEPTH = 20;

export function redactSensitive<T>(input: T): T {
    return walk(input, 0) as T;
}

function walk(value: unknown, depth: number): unknown {
    if (depth > MAX_DEPTH) return value;
    if (value === null || value === undefined) return value;
    if (Array.isArray(value)) {
        return value.map((entry) => walk(entry, depth + 1));
    }
    if (typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
            if (SENSITIVE_KEY_REGEX.test(key)) {
                out[key] = REDACTED;
                continue;
            }
            out[key] = walk(entry, depth + 1);
        }
        return out;
    }
    return value;
}
