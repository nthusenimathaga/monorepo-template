/**
 * Client-side semantic validation of workflow DAGs.
 *
 * Delegates to the authoritative `dagSchema` exported from
 * `@neon-monorepo/workflow-contracts` so the web app, API and worker all
 * agree on what constitutes a well-formed DAG. The worker re-validates at
 * execution time; this exists to improve UX by catching obvious errors
 * before a round-trip to the API.
 */

import { dagSchema } from '@neon-monorepo/workflow-contracts';

export type DagValidationResult =
    | { ok: true }
    | { ok: false; error: string };

function formatIssue(issue: { path: ReadonlyArray<PropertyKey>; message: string }): string {
    if (issue.path.length === 0) return issue.message;
    return `${issue.path.map(String).join('.')}: ${issue.message}`;
}

export function validateDag(dag: unknown): DagValidationResult {
    const result = dagSchema.safeParse(dag);
    if (result.success) return { ok: true };

    const first = result.error.issues[0];
    if (!first) return { ok: false, error: 'Invalid DAG.' };
    return { ok: false, error: formatIssue(first) };
}
