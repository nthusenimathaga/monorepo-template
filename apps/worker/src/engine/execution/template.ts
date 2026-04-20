/**
 * Tiny helpers shared across workflow step handlers.
 */

export function readPath(source: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.').filter(Boolean);
    let cursor: unknown = source;
    for (const part of parts) {
        if (!cursor || typeof cursor !== 'object' || !(part in cursor)) {
            return undefined;
        }
        cursor = (cursor as Record<string, unknown>)[part];
    }
    return cursor;
}

export function interpolateTemplate(template: string, context: Record<string, unknown>): string {
    return template.replace(/{{\s*([\w.]+)\s*}}/g, (_match, key: string) => {
        const value = readPath(context, key);
        if (value === undefined || value === null) return '';
        if (typeof value === 'string') return value;
        return JSON.stringify(value);
    });
}

/**
 * Recursively interpolate `{{path}}` templates inside a values object. Only
 * string leaves are interpolated; numbers/booleans/null/objects are left
 * untouched. When a string equals `"{{path}}"` (nothing else), the raw
 * resolved value is returned — preserving its type so number/boolean/json
 * fields can be templated without coercion to string.
 */
export function interpolateValues(
    values: Record<string, unknown>,
    context: Record<string, unknown>,
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) {
        out[k] = interpolateValue(v, context);
    }
    return out;
}

function interpolateValue(value: unknown, context: Record<string, unknown>): unknown {
    if (typeof value !== 'string') return value;
    const pure = value.match(/^{{\s*([\w.]+)\s*}}$/);
    if (pure) {
        return readPath(context, pure[1]!);
    }
    return interpolateTemplate(value, context);
}
