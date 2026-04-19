/**
 * Best-effort redaction of sensitive values for display in run traces.
 *
 * Walks a value and masks the contents of properties whose key matches common
 * sensitive patterns (password, token, secret, api key, authorization, etc.).
 * Strings are replaced with "***REDACTED***". Objects/arrays are walked
 * recursively. Circular references are broken.
 *
 * This is a *display* guard only — it is not a substitute for stripping
 * secrets before they reach persistent storage.
 */

const SENSITIVE_KEY_PATTERN =
    /(password|passwd|secret|token|api[_-]?key|access[_-]?key|auth(?:orization)?|cookie|session|credit[_-]?card|ssn|private[_-]?key)/i;

const REDACTED = '***REDACTED***';
const MAX_DEPTH = 10;

export function redactForDisplay(value: unknown): unknown {
    return walk(value, new WeakSet(), 0);
}

function walk(value: unknown, seen: WeakSet<object>, depth: number): unknown {
    if (depth > MAX_DEPTH) return '[max depth]';
    if (value === null || value === undefined) return value;
    if (typeof value !== 'object') return value;

    if (seen.has(value as object)) return '[circular]';
    seen.add(value as object);

    if (Array.isArray(value)) {
        return value.map((v) => walk(v, seen, depth + 1));
    }

    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
            out[key] = REDACTED;
            continue;
        }
        out[key] = walk(v, seen, depth + 1);
    }
    return out;
}

/**
 * Pretty-print a value for display, redacting sensitive fields first.
 * Returns null for null/undefined so callers can render a placeholder.
 */
export function formatJsonForDisplay(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    try {
        return JSON.stringify(redactForDisplay(value), null, 2);
    } catch {
        return '[unserializable]';
    }
}
