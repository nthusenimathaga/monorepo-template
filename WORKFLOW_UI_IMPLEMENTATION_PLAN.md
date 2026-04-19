# Workflow UI Implementation Plan

Step-by-step plan to add Workflow + Secrets management UI to the web app, with the API client methods both apps need. Each step has a clear testable outcome so you can verify it before moving on.

---

## Step 1 — Add Workflow Contract Types (Web)

**File:** `apps/web/src/lib/api/types/contracts.ts`

Append the following interfaces:

```ts
// --- Workflow types ---

export type WorkflowStatus = 'draft' | 'active' | 'archived';
export type WorkflowVersionStatus = 'draft' | 'published';
export type RunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface Workflow {
  id: string;
  name: string;
  description?: string;
  status: WorkflowStatus;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowVersion {
  id: string;
  workflowId: string;
  version: number;
  dag: unknown; // DAG JSON — typed as unknown until you build the DAG editor
  status: WorkflowVersionStatus;
  publishedAt?: string;
  createdAt: string;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  versionId: string;
  status: RunStatus;
  triggeredBy?: string;
  triggerType: string;
  payload?: unknown;
  output?: unknown;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

export interface WorkflowRunStep {
  id: string;
  runId: string;
  stepId: string;
  stepType: string;
  status: RunStatus;
  input?: unknown;
  output?: unknown;
  error?: string;
  startedAt?: string;
  completedAt?: string;
  attempt: number;
}

export interface WorkflowRunLog {
  id: string;
  runId: string;
  stepId?: string;
  level: string;
  message: string;
  meta?: unknown;
  createdAt: string;
}

// --- Secrets types ---

export interface TenantSecret {
  id: string;
  key: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSecretInput {
  key: string;
  value: string;
  description?: string;
}
```

**How to test:** TypeScript compiler should accept the new types with no errors — run `pnpm --filter web tsc --noEmit`.

---

## Step 2 — Add a Workflow API Class (Web)

**New file:** `apps/web/src/lib/api/workflows/workflows-api.ts`

Model it after `apps/web/src/lib/api/auth/auth-api.ts`. It wraps `HttpClient` and exposes one method per backend endpoint.

```ts
import type { HttpClient } from '../core/http';
import type {
  Workflow,
  WorkflowVersion,
  WorkflowRun,
  WorkflowRunStep,
  WorkflowRunLog,
  TenantSecret,
  UpsertSecretInput,
} from '../types/contracts';

export class WorkflowsApi {
  constructor(private readonly http: HttpClient) {}

  // Workflows
  listWorkflows(opts?: { limit?: number; offset?: number }): Promise<{ workflows: Workflow[] }> {
    const params = new URLSearchParams();
    if (opts?.limit != null) params.set('limit', String(opts.limit));
    if (opts?.offset != null) params.set('offset', String(opts.offset));
    const qs = params.toString();
    return this.http.requestJson(`/workflows${qs ? `?${qs}` : ''}`);
  }

  getWorkflow(workflowId: string): Promise<{ workflow: Workflow; versions: WorkflowVersion[] }> {
    return this.http.requestJson(`/workflows/${workflowId}`);
  }

  createWorkflow(body: { name: string; description?: string }): Promise<{ workflow: Workflow }> {
    return this.http.requestJson('/workflows', { method: 'POST', body });
  }

  updateWorkflow(workflowId: string, body: { name?: string; description?: string; status?: string }): Promise<{ workflow: Workflow }> {
    return this.http.requestJson(`/workflows/${workflowId}`, { method: 'PUT', body });
  }

  deleteWorkflow(workflowId: string): Promise<{ workflow: Workflow }> {
    return this.http.requestJson(`/workflows/${workflowId}`, { method: 'DELETE' });
  }

  // Versions
  createVersion(workflowId: string, dag: unknown): Promise<{ version: WorkflowVersion }> {
    return this.http.requestJson(`/workflows/${workflowId}/versions`, { method: 'POST', body: { dag } });
  }

  publishVersion(versionId: string): Promise<{ version: WorkflowVersion }> {
    return this.http.requestJson(`/workflows/versions/${versionId}/publish`, { method: 'PUT' });
  }

  // Trigger
  triggerWorkflow(workflowId: string, body: { payload?: unknown; versionId?: string }): Promise<{ runId: string }> {
    return this.http.requestJson(`/workflows/${workflowId}/trigger`, { method: 'POST', body });
  }

  // Runs
  listRuns(workflowId: string, opts?: { limit?: number; offset?: number }): Promise<{ runs: WorkflowRun[] }> {
    const params = new URLSearchParams();
    if (opts?.limit != null) params.set('limit', String(opts.limit));
    if (opts?.offset != null) params.set('offset', String(opts.offset));
    const qs = params.toString();
    return this.http.requestJson(`/workflows/${workflowId}/runs${qs ? `?${qs}` : ''}`);
  }

  getRun(runId: string): Promise<{ run: WorkflowRun; steps: WorkflowRunStep[] }> {
    return this.http.requestJson(`/workflows/runs/${runId}`);
  }

  getRunLogs(runId: string): Promise<{ logs: WorkflowRunLog[] }> {
    return this.http.requestJson(`/workflows/runs/${runId}/logs`);
  }

  cancelRun(runId: string): Promise<{ run: WorkflowRun }> {
    return this.http.requestJson(`/workflows/runs/${runId}/cancel`, { method: 'POST' });
  }
}
```

**How to test:** `pnpm --filter web tsc --noEmit` — no errors.

---

## Step 3 — Add a Secrets API Class (Web)

**New file:** `apps/web/src/lib/api/secrets/secrets-api.ts`

```ts
import type { HttpClient } from '../core/http';
import type { TenantSecret, UpsertSecretInput, MessageResponse } from '../types/contracts';

export class SecretsApi {
  constructor(private readonly http: HttpClient) {}

  listSecrets(): Promise<{ secrets: TenantSecret[] }> {
    return this.http.requestJson('/secrets');
  }

  upsertSecret(body: UpsertSecretInput): Promise<{ secret: TenantSecret }> {
    return this.http.requestJson('/secrets', { method: 'POST', body });
  }

  deleteSecret(secretId: string): Promise<MessageResponse> {
    return this.http.requestJson(`/secrets/${secretId}`, { method: 'DELETE' });
  }
}
```

**How to test:** `pnpm --filter web tsc --noEmit` — no errors.

---

## Step 4 — Wire API Classes into `ApiClient` (Web)

**File:** `apps/web/src/lib/api/core/client.ts`

1. Import `WorkflowsApi` and `SecretsApi`.
2. Add them as private fields instantiated in the constructor.
3. Expose typed public methods that call `this.request<T>(...)` (which handles auth + token refresh automatically) and delegate the path/body to the API class methods.

Pattern to follow — mirror how `AuthApi` is wired today:

```ts
// add fields
private readonly workflowsApi: WorkflowsApi;
private readonly secretsApi: SecretsApi;

// in constructor
this.workflowsApi = new WorkflowsApi(this.http);
this.secretsApi = new SecretsApi(this.http);

// expose public methods using this.request<T>() for auth-required calls, e.g.:
async listWorkflows(opts?: { limit?: number; offset?: number }) {
  return this.request<{ workflows: Workflow[] }>(`/workflows${...qs...}`);
}
```

Add all twelve workflow methods and three secret methods.

**How to test:** `pnpm --filter web tsc --noEmit` — no errors. Then manually call `apiClient.listWorkflows()` from the browser console on the dashboard page to confirm a real network request goes out.

---

## Step 5 — Mirror Types and API Classes in Mobile Client

Repeat Steps 1–4 for the mobile app.

**Files to create/update:**
- `apps/mobile/src/lib/api/types/contracts.ts` — append the same workflow + secret interfaces
- `apps/mobile/src/lib/api/workflows/workflows-api.ts` — copy Step 2 verbatim
- `apps/mobile/src/lib/api/secrets/secrets-api.ts` — copy Step 3 verbatim
- `apps/mobile/src/lib/api/core/client.ts` — wire in the same way as Step 4

**How to test:** `pnpm --filter mobile tsc --noEmit` — no errors.

---

## Step 6 — Workflow List Page (Web)

**New files:**
- `apps/web/src/features/workflows/model/use-workflows.ts` — React hook that fetches `apiClient.listWorkflows()`, exposes `{ workflows, loading, error, refetch }`.
- `apps/web/src/features/workflows/ui/workflow-list.tsx` — table/card list of workflows with a "New workflow" button and a delete action per row.
- `apps/web/src/routes/workflows/index.tsx` — TanStack route that renders `WorkflowList`, protected with auth redirect same as dashboard.

**Route path:** `/workflows`

**How to test:**
1. Navigate to `/workflows` in the browser.
2. You should see an empty state or a list pulled from the API.
3. Click "New workflow", fill in the name, submit — new row appears.
4. Click delete on the row — row disappears.
5. All states (loading, empty, error) are visually handled.

---

## Step 7 — Workflow Detail Page (Web)

**New files:**
- `apps/web/src/features/workflows/model/use-workflow.ts` — hook that fetches `apiClient.getWorkflow(id)`, exposes `{ workflow, versions, loading, error, refetch }`.
- `apps/web/src/features/workflows/ui/workflow-detail.tsx` — shows workflow name/description, a versions list with status badges, and action buttons (trigger, publish latest version).
- `apps/web/src/routes/workflows/$workflowId/index.tsx`

**Route path:** `/workflows/$workflowId`

**How to test:**
1. Click a workflow from the list — navigates to detail page.
2. Detail page shows the workflow name, description, status, and version list.
3. "Trigger" button fires `apiClient.triggerWorkflow()` and shows the returned `runId` in a toast or redirects to the run page.
4. "Publish" button on a draft version calls `apiClient.publishVersion()` and status badge updates.

---

## Step 8 — Workflow Version Builder (Web)

**New files:**
- `apps/web/src/features/workflows/ui/version-builder.tsx` — a form that lets the user compose a DAG. Start simple: a JSON textarea for the raw DAG definition (you can upgrade to a visual builder later). Validates the DAG is valid JSON on submit.
- `apps/web/src/routes/workflows/$workflowId/versions/new.tsx`

**Route path:** `/workflows/$workflowId/versions/new`

**How to test:**
1. Navigate to `/workflows/$workflowId/versions/new`.
2. Paste a valid DAG JSON (an `ai_agent` step is a good smoke test).
3. Submit — new version appears in the detail page version list as `draft`.
4. Submitting invalid JSON shows an inline error — no network call made.

---

## Step 9 — Run History Page (Web)

**New files:**
- `apps/web/src/features/workflows/model/use-workflow-runs.ts` — hook for `apiClient.listRuns(workflowId)`.
- `apps/web/src/features/workflows/ui/run-list.tsx` — table with columns: run ID, status badge, trigger type, started at, duration. Each row links to the run detail page. "Cancel" button on running rows.
- `apps/web/src/routes/workflows/$workflowId/runs/index.tsx`

**Route path:** `/workflows/$workflowId/runs`

**How to test:**
1. Trigger a workflow (Step 7).
2. Navigate to the runs page for that workflow — the run appears.
3. Status badge shows `pending` → `running` → `completed` (you may need to refresh; polling or live updates are a later step).
4. Click a running run — "Cancel" fires `apiClient.cancelRun()` and status becomes `cancelled`.

---

## Step 10 — Run Trace / Detail Page (Web)

**New files:**
- `apps/web/src/features/workflows/model/use-workflow-run.ts` — hook for `apiClient.getRun(runId)` and `apiClient.getRunLogs(runId)`.
- `apps/web/src/features/workflows/ui/run-detail.tsx` — shows run metadata at the top, then a per-step accordion (step name, status, input/output JSON, error if any). Below the steps, a scrollable log output.
- `apps/web/src/routes/workflows/$workflowId/runs/$runId/index.tsx`

**Route path:** `/workflows/$workflowId/runs/$runId`

**How to test:**
1. From the run list, click a completed run.
2. Each step is visible with its status badge and output.
3. For `ai_agent` steps, the output includes the execution trace (tool calls + final text).
4. Logs panel shows timestamped log lines.
5. A failed run shows the error message on the relevant step in red.

---

## Step 11 — Secrets Management Page (Web)

**New files:**
- `apps/web/src/features/secrets/model/use-secrets.ts` — hook for `apiClient.listSecrets()`.
- `apps/web/src/features/secrets/ui/secrets-list.tsx` — table showing key + description + created date. "Add secret" button opens an inline form or modal. Values are never shown (server never returns them). Each row has a delete button.
- `apps/web/src/routes/secrets/index.tsx`

**Route path:** `/secrets`

**How to test:**
1. Navigate to `/secrets`.
2. Add a secret — it appears in the list (key and description only, no value).
3. Add the same key again — the value is rotated (row `updatedAt` changes, no duplicate row).
4. Delete a secret — it disappears from the list.

---

## Step 12 — Navigation / Dashboard Links

**File:** `apps/web/src/routes/dashboard.tsx`

Add navigation links / buttons to:
- `/workflows` — "Workflows"
- `/secrets` — "Secrets"

**How to test:** Authenticated user lands on dashboard and can reach both new sections in one click.

---

## Step 13 — Route Tree Regeneration

After adding all new route files, regenerate the TanStack Router route tree:

```bash
pnpm --filter web generate-routes
# or whatever the project's generate command is
```

Confirm `apps/web/src/routeTree.gen.ts` includes all new routes.

**How to test:** `pnpm --filter web tsc --noEmit` passes; navigating to each route URL in the browser does not 404.

---

## Step 14 (Optional) — Mobile Workflow Screens

If you need workflow access on mobile, follow the same domain structure as the web app:

- `apps/mobile/src/features/workflows/model/use-workflows.ts`
- `apps/mobile/src/features/workflows/ui/workflow-list.tsx`
- `apps/mobile/src/app/workflows/index.tsx`
- `apps/mobile/src/app/workflows/[workflowId]/runs/index.tsx`
- `apps/mobile/src/app/workflows/[workflowId]/runs/[runId]/index.tsx`

Minimum viable mobile scope: list workflows + trigger + view run status. The version builder can stay web-only for now.

---

## Summary Checklist

| Step | What | Files Created / Updated |
|------|------|------------------------|
| 1 | Workflow + secret contract types (web) | `apps/web/src/lib/api/types/contracts.ts` |
| 2 | `WorkflowsApi` class (web) | `apps/web/src/lib/api/workflows/workflows-api.ts` |
| 3 | `SecretsApi` class (web) | `apps/web/src/lib/api/secrets/secrets-api.ts` |
| 4 | Wire into `ApiClient` (web) | `apps/web/src/lib/api/core/client.ts` |
| 5 | Mirror all above in mobile | `apps/mobile/src/lib/api/**` |
| 6 | Workflow list UI + route | `apps/web/src/features/workflows/**`, `apps/web/src/routes/workflows/index.tsx` |
| 7 | Workflow detail UI + route | `apps/web/src/routes/workflows/$workflowId/index.tsx` |
| 8 | Version builder UI + route | `apps/web/src/routes/workflows/$workflowId/versions/new.tsx` |
| 9 | Run history UI + route | `apps/web/src/routes/workflows/$workflowId/runs/index.tsx` |
| 10 | Run trace UI + route | `apps/web/src/routes/workflows/$workflowId/runs/$runId/index.tsx` |
| 11 | Secrets management UI + route | `apps/web/src/features/secrets/**`, `apps/web/src/routes/secrets/index.tsx` |
| 12 | Dashboard navigation links | `apps/web/src/routes/dashboard.tsx` |
| 13 | Regenerate route tree | `apps/web/src/routeTree.gen.ts` |
| 14 | Mobile workflow screens (optional) | `apps/mobile/src/features/workflows/**` |
