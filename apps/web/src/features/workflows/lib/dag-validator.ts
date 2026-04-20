/**
 * Client-side semantic validation of workflow DAGs.
 *
 * This mirrors the shape expected by the worker (`apps/worker/src/types/workflow.ts`)
 * so that obviously malformed DAGs can be caught at save time rather than
 * failing at execution. The authoritative validation still happens server-side
 * in the worker; this exists to improve UX and reduce round-trips.
 *
 * Step type list is imported from the shared contracts package to keep
 * the web validator in lockstep with API + worker.
 */

import { STEP_TYPES } from '@neon-monorepo/workflow-contracts';

const ALLOWED_STEP_TYPES = new Set<string>(STEP_TYPES);

export type DagValidationResult =
    | { ok: true }
    | { ok: false; error: string };

export function validateDag(dag: unknown): DagValidationResult {
    if (dag === null || typeof dag !== 'object' || Array.isArray(dag)) {
        return { ok: false, error: 'DAG must be a JSON object.' };
    }

    const obj = dag as Record<string, unknown>;
    const steps = obj.steps;
    if (!Array.isArray(steps)) {
        return { ok: false, error: 'DAG is missing a "steps" array.' };
    }
    if (steps.length === 0) {
        return { ok: false, error: 'DAG must contain at least one step.' };
    }

    const ids = new Set<string>();
    const stepsById = new Map<string, Record<string, unknown>>();

    for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        if (!step || typeof step !== 'object' || Array.isArray(step)) {
            return { ok: false, error: `Step at index ${i} is not an object.` };
        }
        const s = step as Record<string, unknown>;

        if (typeof s.id !== 'string' || s.id.trim() === '') {
            return { ok: false, error: `Step at index ${i} is missing a string "id".` };
        }
        if (ids.has(s.id)) {
            return { ok: false, error: `Duplicate step id: "${s.id}".` };
        }
        ids.add(s.id);
        stepsById.set(s.id, s);

        if (typeof s.type !== 'string' || !ALLOWED_STEP_TYPES.has(s.type)) {
            return {
                ok: false,
                error: `Step "${s.id}" has invalid type "${String(s.type)}". Allowed: ${[
                    ...ALLOWED_STEP_TYPES,
                ].join(', ')}.`,
            };
        }

        if (s.dependsOn !== undefined) {
            if (!Array.isArray(s.dependsOn)) {
                return {
                    ok: false,
                    error: `Step "${s.id}" has a "dependsOn" that is not an array.`,
                };
            }
            for (const dep of s.dependsOn) {
                if (typeof dep !== 'string') {
                    return {
                        ok: false,
                        error: `Step "${s.id}" has a non-string value in "dependsOn".`,
                    };
                }
            }
        }
    }

    // Validate dependsOn references point at known step ids
    for (const step of steps as Array<Record<string, unknown>>) {
        const deps = (step.dependsOn as string[] | undefined) ?? [];
        for (const dep of deps) {
            if (!ids.has(dep)) {
                return {
                    ok: false,
                    error: `Step "${String(step.id)}" depends on unknown step "${dep}".`,
                };
            }
            if (dep === step.id) {
                return {
                    ok: false,
                    error: `Step "${String(step.id)}" cannot depend on itself.`,
                };
            }
        }
    }

    // Cycle detection via DFS with color marking.
    const WHITE = 0;
    const GRAY = 1;
    const BLACK = 2;
    const color = new Map<string, number>();
    for (const id of ids) color.set(id, WHITE);

    function visit(id: string, path: string[]): string | null {
        const c = color.get(id);
        if (c === GRAY) {
            return `Cycle detected: ${[...path, id].join(' -> ')}`;
        }
        if (c === BLACK) return null;
        color.set(id, GRAY);
        const step = stepsById.get(id);
        const deps = (step?.dependsOn as string[] | undefined) ?? [];
        for (const dep of deps) {
            const err = visit(dep, [...path, id]);
            if (err) return err;
        }
        color.set(id, BLACK);
        return null;
    }

    for (const id of ids) {
        const err = visit(id, []);
        if (err) return { ok: false, error: err };
    }

    return { ok: true };
}
