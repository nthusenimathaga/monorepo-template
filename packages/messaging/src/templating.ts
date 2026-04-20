import type { TemplateVars } from './types.js';

/**
 * Thrown by `interpolateTemplate` when the template references a variable
 * that was not provided AND `strict` was true.
 */
export class MessagingTemplateError extends Error {
    readonly missingVars: string[];
    constructor(missingVars: string[]) {
        super(`Missing template variable(s): ${missingVars.join(', ')}`);
        this.name = 'MessagingTemplateError';
        this.missingVars = missingVars;
    }
}

const VAR_TOKEN_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

function stringify(value: TemplateVars[string]): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    return String(value);
}

/**
 * Replace `{{var}}` tokens in `input` with values from `vars`.
 *
 * When `strict` is true and any referenced variable is missing a
 * `MessagingTemplateError` is thrown enumerating all missing vars (so the
 * caller can surface a single actionable error rather than failing on the
 * first token). When `strict` is false (default), unresolved tokens are
 * preserved untouched.
 */
export function interpolateTemplate(
    input: string,
    vars: TemplateVars,
    options?: { strict?: boolean },
): string {
    const missing: string[] = [];
    const rendered = input.replace(VAR_TOKEN_REGEX, (match, name: string) => {
        const value = vars[name];
        if (value === undefined) {
            if (options?.strict) missing.push(name);
            return match;
        }
        return stringify(value);
    });

    if (options?.strict && missing.length > 0) {
        throw new MessagingTemplateError(Array.from(new Set(missing)));
    }
    return rendered;
}
