/**
 * Import/export helpers for workflow DAG JSON.
 *
 * `exportDagToJson` produces a pretty-printed JSON string that callers can
 * drop into an `<a download>` or clipboard write.
 *
 * `importDagFromJson` parses a user-supplied string and re-validates it
 * against `dagSchema` (via `validateDag`) so malformed or tampered files are
 * rejected at the boundary. Zod issues are surfaced with stable
 * `path: message` formatting via `validateDag`.
 */

import { dagSchema } from '@neon-monorepo/workflow-contracts';
import { validateDag } from './dag-validator';

export type ImportDagResult =
    | { ok: true; dag: unknown }
    | { ok: false; error: string };

export function exportDagToJson(dag: unknown): string {
    return JSON.stringify(dag, null, 2);
}

export function importDagFromJson(text: string): ImportDagResult {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
        return { ok: false, error: 'File is empty.' };
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(trimmed);
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid JSON.';
        return { ok: false, error: `Invalid JSON: ${message}` };
    }

    const validation = validateDag(parsed);
    if (!validation.ok) {
        return { ok: false, error: validation.error };
    }

    // `validateDag` only surfaces the first issue. Re-parse to get the
    // normalised shape (e.g. `dagSchema` may apply defaults).
    const normalised = dagSchema.safeParse(parsed);
    if (!normalised.success) {
        return { ok: false, error: 'DAG failed validation.' };
    }
    return { ok: true, dag: normalised.data };
}
