/**
 * Pure in-memory evaluator for `triggerFilter` rules. Used by the trigger
 * dispatcher to decide whether a record.created/record.updated event should
 * activate a specific trigger row.
 *
 * Operators:
 *   eq / ne         — deep equality via JSON.stringify
 *   gt / gte / lt / lte
 *                   — numeric & string ordering
 *   in              — value ∈ array
 *   contains        — substring (strings) OR array contains (arrays)
 *   exists          — field is present AND non-null
 */

import type { TriggerFilter, TriggerFilterRule } from '@neon-monorepo/workflow-contracts';

export function evaluateTriggerFilter(
    filter: TriggerFilter | null | undefined,
    values: Record<string, unknown>,
): boolean {
    if (!filter) return true;
    if (!filter.rules || filter.rules.length === 0) return true;

    const results = filter.rules.map((r) => evaluateRule(r, values));
    return filter.match === 'any' ? results.some(Boolean) : results.every(Boolean);
}

function evaluateRule(rule: TriggerFilterRule, values: Record<string, unknown>): boolean {
    const actual = values[rule.field];

    switch (rule.op) {
        case 'exists':
            return actual !== undefined && actual !== null;

        case 'eq':
            return deepEqual(actual, rule.value);

        case 'ne':
            return !deepEqual(actual, rule.value);

        case 'in': {
            if (!Array.isArray(rule.value)) return false;
            return rule.value.some((v) => deepEqual(v, actual));
        }

        case 'contains': {
            if (typeof actual === 'string' && typeof rule.value === 'string') {
                return actual.includes(rule.value);
            }
            if (Array.isArray(actual)) {
                return actual.some((v) => deepEqual(v, rule.value));
            }
            return false;
        }

        case 'gt':
        case 'gte':
        case 'lt':
        case 'lte':
            return compare(actual, rule.value, rule.op);

        default:
            return false;
    }
}

function compare(a: unknown, b: unknown, op: 'gt' | 'gte' | 'lt' | 'lte'): boolean {
    if (a === null || a === undefined || b === null || b === undefined) return false;
    if (typeof a === 'number' && typeof b === 'number') {
        return applyOrdering(a, b, op);
    }
    if (typeof a === 'string' && typeof b === 'string') {
        return applyOrdering(a.localeCompare(b), 0, op);
    }
    return false;
}

function applyOrdering(a: number, b: number, op: 'gt' | 'gte' | 'lt' | 'lte'): boolean {
    switch (op) {
        case 'gt':
            return a > b;
        case 'gte':
            return a >= b;
        case 'lt':
            return a < b;
        case 'lte':
            return a <= b;
    }
}

function deepEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a === null || b === null || a === undefined || b === undefined) return false;
    if (typeof a !== typeof b) return false;
    if (typeof a === 'object') return JSON.stringify(a) === JSON.stringify(b);
    return false;
}
