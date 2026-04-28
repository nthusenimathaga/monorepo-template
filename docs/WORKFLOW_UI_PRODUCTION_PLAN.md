# Workflow UI — Production Readiness Implementation Plan

A phased, testable plan to close the gap between the current workflow UI
(web app) and what is needed to operate the full workflow engine in
production (Phases 5–8 backend features: triggers, collections, secrets,
messaging, WhatsApp, hardening).

Each phase:
- Has a **scope** (what changes).
- Has **deliverables** (files added / modified).
- Has **explicit test criteria** that can be verified before moving on.
- Can be shipped independently behind a feature flag if desired.

Ordering prioritises unblocking operators (triggers + collections) first,
then authoring quality (builder UX, RBAC), then observability, then polish.

---

## Phase 0 — Baseline Hygiene (½ day)

**Goal:** fix small drift + unblock later phases.

### Scope
1. Rename `deleteSecret(secretId)` → `deleteSecret(secretKey)` on web + mobile
   `ApiClient` and in `SecretsApi`. Update contract type `UpsertSecretInput`
   docstring if needed.
2. Replace the local `dag-validator.ts` implementation with the `dagSchema`
   exported from `@neon-monorepo/workflow-contracts` (keep the same
   `validateDag(dag) -> { ok, error }` signature).
3. Guard **Cancel** button in `run-list.tsx` behind
   `ACTIVE_STATUSES.has(run.status)`.
4. Hide the stub sidebar items (Analytics/Team/Billing/Compliance/Settings/
   Support) behind a `VITE_ENABLE_STUB_NAV=false` flag (default off in prod).

### Deliverables
- `apps/web/src/lib/api/secrets/secrets-api.ts`
- `apps/web/src/lib/api/core/client.ts`
- `apps/mobile/src/lib/api/secrets/secrets-api.ts`
- `apps/mobile/src/lib/api/core/client.ts`
- `apps/web/src/features/workflows/lib/dag-validator.ts`
- `apps/web/src/features/workflows/ui/run-list.tsx`
- `apps/web/src/components/dashboard/sidebar.tsx`
- `apps/web/src/config/env.ts` (new flag)

### Tests
- `pnpm --filter web typecheck` passes.
- `pnpm --filter mobile typecheck` passes.
- Unit test for `validateDag` against the same fixtures
  `workflow-contracts/src/schemas.test.ts` uses — imported/duplicated as a
  smoke in `apps/web/src/features/workflows/lib/dag-validator.test.ts`.
- Manual: terminal / completed / cancelled runs show no Cancel button in the
  list.
- With flag off, only Platform group is visible in sidebar.

---

## Phase 1 — Client-side RBAC Plumbing (1 day)

**Goal:** stop rendering actions the user cannot perform.

### Scope
1. Extend `AuthUser` / `TenantContext` contract to include `permissions:
   string[]` (already known server-side per `requirePermission` middleware).
   Coordinate with `apps/api/src/services/auth` so `/auth/me`, `/auth/login`,
   `/auth/register` return the permission set for the authenticated user.
2. Add a `usePermissions()` hook + `<RequirePermission perm="...">` guard
   component under `apps/web/src/features/auth/`.
3. Gate every action button and route in:
   - `workflow-list.tsx` (create, delete)
   - `workflow-detail.tsx` (create version, trigger, publish)
   - `version-builder.tsx` (save)
   - `run-list.tsx` / `run-detail.tsx` (cancel)
   - `secrets-list.tsx` (add, delete)
4. Route-level guard: redirect unauthenticated users, show 403 page for
   authenticated-but-unauthorised routes.

### Deliverables
- `apps/api/src/services/auth/*` — return `permissions` on session/me.
- `apps/api/src/routes/auth.ts` — include permissions in response bodies.
- `apps/web/src/lib/api/types/contracts.ts` — `AuthUser.permissions`.
- `apps/web/src/features/auth/use-permissions.ts`
- `apps/web/src/features/auth/ui/require-permission.tsx`
- `apps/web/src/features/auth/ui/forbidden.tsx`
- Same mirrored files under `apps/mobile/src/features/auth/`.

### Tests
- Unit: `usePermissions` returns `false` for missing perms, `true` for
  present perms, `false` when `status !== 'authenticated'`.
- Unit: `<RequirePermission>` renders children only when perm is present.
- E2E (manual or Playwright smoke): log in as a user without
  `workflows:create` → "New workflow" button is not rendered; direct POST
  to `/workflows` returns 403 (control).
- Existing API permission tests still pass.

---

## Phase 2 — Collections / Data Model Admin (2–3 days)

**Goal:** let operators manage collections + fields so triggers,
`fetch_data`, `create_record`, `update_record`, `loop_records` can target
them. Defer record CRUD UI to a later phase (records are primarily created
by the workflow engine, ingestion, or user-facing apps).

### Scope
1. Web `CollectionsApi` wrapper for:
   - `GET/POST /collections`, `GET/PUT/DELETE /collections/:id`
   - `GET/POST /collections/:id/fields`, `PUT/DELETE /collections/:id/fields/:fieldId`
   - `GET /collections/:id/records` (read-only list for preview)
2. Routes:
   - `/collections` — list + create
   - `/collections/$collectionId` — edit name/description + field list
   - `/collections/$collectionId/fields/new` — create field (typed form)
3. UI: list, detail, create, edit, delete, reorder fields. Field type form
   matches the `createFieldSchema` (text, number, boolean, date, enum,
   json, relation) including validation rules.
4. Navigation: add Sidebar link **"Collections"** (gated by
   `collections:read`).

### Deliverables
- `apps/web/src/lib/api/collections/collections-api.ts`
- `apps/web/src/lib/api/core/client.ts` — wire methods.
- `apps/web/src/features/collections/{model,ui,lib}/**`
- `apps/web/src/routes/collections/{index,$collectionId/index,$collectionId/fields/new}.tsx`
- Mobile parity deferred.

### Tests
- Unit: form → payload serialisation for each field type.
- Integration (MSW or dev-server): create collection → add field → reload
  page → collection+field persist.
- Manual: delete collection that has records requires confirmation and
  propagates server validation errors.
- `pnpm --filter web typecheck` + `pnpm --filter web build` pass.

---

## Phase 3 — Workflow Triggers Admin (2–3 days)

**Goal:** expose the full trigger surface (manual, scheduled, webhook,
record_created, record_updated) so workflows can actually run without a
human pressing a button.

### Scope
1. `TriggersApi` wrapper for `/api/workflow-triggers` (list, create,
   update, delete), typed by
   `createWorkflowTriggerSchema` / `updateWorkflowTriggerSchema` from
   `@neon-monorepo/workflow-contracts`.
2. Triggers-tab on the workflow detail page (`/workflows/$workflowId`):
   - Lists existing triggers with kind badge, status, schedule/webhook/filter summary.
   - "New trigger" drawer or route, rendering a **discriminated-union form** per `triggerType`:
     - `manual` — just name/enabled.
     - `scheduled` — `scheduleExpression` input with cron/rate/at preview.
     - `webhook` — `webhookPath` with duplicate-path server error surfaced; shows resolved public URL.
     - `record_created` / `record_updated` — collection picker (uses Phase 2 API) + rule builder (field + operator + value); match=all/any selector.
3. Copy-to-clipboard helper for webhook URL.
4. "Test trigger" affordance for scheduled/manual (calls `/workflows/:id/trigger` with optional payload).
5. Sidebar remains the same; triggers live inside workflow scope.

### Deliverables
- `apps/web/src/lib/api/triggers/triggers-api.ts`
- `apps/web/src/features/workflows/ui/triggers-list.tsx`
- `apps/web/src/features/workflows/ui/trigger-form.tsx` (discriminated union)
- `apps/web/src/features/workflows/ui/rule-builder.tsx`
- Route: `/workflows/$workflowId/triggers/new`
- Route: `/workflows/$workflowId/triggers/$triggerId/edit`

### Tests
- Unit: Zod-driven form validation — invalid cron, empty rules, missing
  webhookPath, collection filter requires a collection.
- Unit: rule-builder serialises to `triggerFilterSchema` exactly.
- Integration: create scheduled trigger → appears on list → backend
  returns `eventbridgeScheduleName` → UI shows "scheduled".
- Integration: create webhook trigger → POST to `/webhooks/:path`
  produces a new run (visible on runs page).
- Integration: create `record_created` trigger on a collection → insert a
  record via data-model API → run appears in that workflow's run list.
- Manual: delete scheduled trigger removes EventBridge schedule (verify
  via `/api/ops/scheduler-drift` endpoint from Phase 6 or logs).

---

## Phase 4 — Step-Form-based Version Builder (3–4 days)

**Goal:** replace the JSON textarea with a typed, per-step-type form that
matches `workflow-contracts` schemas. Visual DAG editor is out of scope;
target is a linear list-with-dependsOn picker and strong validation.

### Scope
1. Introduce a `DagDraft` state model: `{ steps: StepDraft[] }` where each
   `StepDraft` carries a `type` and a typed `config`.
2. Per-step-type config forms:
   - `ai_agent` — prompt, model select, tools multi-select, outbound-domain allowlist input, secret refs.
   - `send_message` — channel tabs (email / sms / whatsapp). Each tab wires the XOR rules (template vs body, WhatsApp message-type discriminator, media fields).
   - `fetch_data` / `loop_records` — collection picker (Phase 2), filter rules (Phase 3 component), order/limit.
   - `api_call` — URL, method, headers, body, `secretHeaderName` + `secretKeyRef` (with secret-key picker from Phase 0 `/secrets` list), domain allowlist.
   - `create_record` / `update_record` — collection picker + dynamic field inputs from Phase 2 schema.
   - `log_event` — level, message, optional data.
   - `condition` / `wait` — small forms.
3. `dependsOn` picker (multi-select of other step ids).
4. "Preview JSON" and "Import JSON" affordances (for power users).
5. Validate on submit with the real `dagSchema`. Map zod issues back to
   step/field paths.
6. Keep existing draft → publish flow untouched.

### Deliverables
- `apps/web/src/features/workflows/ui/version-builder/` (new folder, split
  per step type).
- `apps/web/src/features/workflows/ui/version-builder/index.tsx`
- `apps/web/src/features/workflows/ui/version-builder/step-form-<type>.tsx`
  (×10 step types).
- `apps/web/src/features/workflows/ui/version-builder/depends-on-picker.tsx`
- `apps/web/src/features/workflows/lib/dag-draft.ts` — draft→DAG
  serialisation + issue-mapping helpers.

### Tests
- Unit per step form: empty form shows required-field errors matching the
  zod schema.
- Unit: `serializeDraft(draft)` then `dagSchema.safeParse(...)` is
  structurally equal for round-trip fixtures covering every step type.
- Integration: build a 3-step DAG (ai_agent → send_message → log_event)
  via forms, publish, trigger — run completes.
- Integration: breaking a `dependsOn` (removing the referenced step)
  shows an inline error at the dependent step, not a submission toast.
- Existing `workflow-contracts/schemas.test.ts` fixtures reused as
  parameterised tests.

---

## Phase 5 — Run Trace Quality + Live Updates (2 days)

**Goal:** make run inspection production-grade.

### Scope
1. Typed rendering of step outputs per `stepType`:
   - `ai_agent` — render execution trace (tool-call list, final text) not
     raw JSON.
   - `send_message` — show recipient, provider message id, delivery
     status, rate-limit/retry reason if `stage=rate_limit`.
   - `api_call` — status, response headers (redacted), body (truncated).
2. Deep-redaction pass: walk nested objects in `formatJsonForDisplay` and
   mask keys matching `/(authorization|api[-_]?key|token|secret|cookie)/i`
   at any depth.
3. Add run-list polling for `pending`/`running` rows (mirror
   `useWorkflowRun`).
4. Filters on run list: status (multi), trigger type, date range.
5. Copy-run-as-JSON + download-logs-as-JSON buttons on run detail.
6. Auto-navigate to `/workflows/$workflowId/runs/$runId` on trigger
   success (optional "Go to run" is kept).

### Deliverables
- `apps/web/src/features/workflows/ui/run-detail/` split into
  `step-output-<type>.tsx` renderers.
- `apps/web/src/features/workflows/lib/redact.ts` — deep recursive
  redaction + unit tests.
- `apps/web/src/features/workflows/model/use-workflow-runs.ts` — add
  polling + filters.

### Tests
- Unit: `redactDeep({a: { Authorization: "x" }, b: [{apiKey: "y"}]})`
  returns `[REDACTED]` at every secret-ish key.
- Unit: `ai_agent` renderer extracts tool-call names + final message
  from a known fixture.
- Integration: a running workflow's list row transitions `pending →
  running → completed` without a manual refresh.
- Manual: triggering from detail page lands on run trace within 1s.

---

## Phase 6 — Dashboard + Ops Visibility (2 days)

**Goal:** make `/dashboard` useful and expose the Phase-8 hardening signals.

### Scope
1. Replace `<div />` on dashboard with a metric grid:
   - Total workflows, active workflows, archived.
   - Runs today / 7d: total, succeeded, failed, cancelled.
   - Top 5 failing workflows (last 7d).
   - Queue depth (primary + DLQ) via new `/api/ops/queue-depth`.
   - Scheduler drift summary via new `/api/ops/scheduler-drift`.
   - Rate-limit hits last 24h (from `communication_logs` where
     `stage=rate_limit`).
2. New API endpoints (all under `requirePermission('ops:read')`):
   - `GET /api/ops/queue-depth` — wraps `getQueueDepth(...)` from
     `packages/sqs`.
   - `GET /api/ops/scheduler-drift` — wraps `reconcileSchedules(...)` when
     the adapter supports `listSchedules`; returns 501 otherwise.
   - `GET /api/ops/run-stats?window=24h|7d|30d`.
3. Alert banner on dashboard when drift is non-empty or DLQ > 0.

### Deliverables
- `apps/api/src/routes/ops.ts`
- `apps/api/src/services/ops/*` (thin wrappers).
- `apps/web/src/features/dashboard/{model,ui}/**`
- `apps/web/src/routes/dashboard.tsx` — render dashboard content.

### Tests
- Unit: `GET /api/ops/queue-depth` returns shape `{primary: {...}, dlq: {...}}`; 500 on primary failure, null DLQ on DLQ-only failure.
- Unit: `GET /api/ops/scheduler-drift` 501 when adapter cannot list.
- Integration: inject a known reconciler result → UI shows red banner
  + list of drifted schedules.
- Manual: stat cards render without errors when there are zero workflows.

---

## Phase 7 — WhatsApp & Tenant Settings (1–2 days)

**Goal:** finish the WhatsApp Phase-7 integration from the admin side and
give operators a place for tenant-level knobs.

### Scope
1. Tenant Settings page `/settings` (sidebar link, gated by
   `tenant:settings:read`/`write`):
   - WhatsApp phone-number → tenant registrations: list, add, delete.
   - Messaging rate-limit overrides per channel (display current env
     defaults, allow override where supported).
   - Webhook base URL / derived Data API URL (read-only).
2. API endpoints:
   - `GET/POST/DELETE /api/tenants/me/whatsapp-numbers`
   - `GET/PUT /api/tenants/me/rate-limits`
3. When a WABA number is deleted, the Phase-8 cache entry should be
   invalidated (positive + negative).

### Deliverables
- `apps/api/src/routes/tenant-settings.ts`
- `apps/api/src/services/tenants/whatsapp-numbers.service.ts`
- `apps/web/src/features/settings/**`
- `apps/web/src/routes/settings/index.tsx`

### Tests
- Unit: cache invalidation on delete (use existing
  `whatsappTenantCache.test.ts` patterns).
- Integration: add number → inbound WhatsApp webhook for that number
  resolves to this tenant; delete number → resolves to 404 / no route.
- `tenant-settings` routes enforce permission.

---

## Phase 8 — Secrets UX + Usage Insights (1 day)

### Scope
1. Rotate-vs-create labelling: if key already exists in list, form header
   swaps to "Rotate secret" and submit button becomes "Rotate".
2. Show-value toggle on the value input during entry.
3. Server already enforces regex + length; surface those rules as helper
   text.
4. **Usage indicator**: compute where each secret key is referenced —
   scan the latest published version of each workflow for `api_call` steps
   with matching `secretKeyRef`, plus `ai_agent` tool configs. Expose via
   `GET /api/secrets/:key/usages`.
5. Warn on delete if usages > 0.

### Deliverables
- `apps/api/src/routes/secrets.ts` — add `GET /secrets/:key/usages`.
- `apps/api/src/services/secrets/secret-usage.service.ts`
- `apps/web/src/features/secrets/ui/secrets-list.tsx` — rotation + usage
  + delete confirmation.

### Tests
- Unit: `scanWorkflowForSecretRefs(dag, key)` returns correct step refs.
- Integration: create a workflow using `api_call.secretKeyRef = "FOO"`,
  list secret usages for `FOO` → returns workflow + step id.
- Manual: attempting to delete a secret with usages surfaces a warning +
  list of workflows.

---

## Phase 9 — Navigation, Routing & Regen Safety (½ day)

### Scope
1. Breadcrumb component used on workflow detail / runs / run detail /
   triggers / collections.
2. CI check: run `pnpm --filter web generate-routes` and fail if
   `routeTree.gen.ts` changes.
3. Add "archived workflows" toggle to the workflow list.
4. Add export/import JSON affordances on the workflow detail page (uses
   `dagSchema.safeParse` on import).

### Deliverables
- `apps/web/src/components/breadcrumbs.tsx`
- `.github/workflows/routes-uptodate.yml`
- Updates to `workflow-list.tsx`, `workflow-detail.tsx`.

### Tests
- CI: pipeline fails when route tree is stale.
- Unit: `importDagFromJson(text)` surfaces zod issues correctly.
- Manual: archived filter toggles visibility.

---

## Phase 10 — Mobile Parity (scoped) (2 days, optional)

**Goal:** mobile parity for the **minimum** operational scope only —
triggering runs and viewing status. Authoring stays web-only.

### Scope
- Mobile screens for:
  - Workflow list (read-only navigation).
  - Workflow detail with Trigger button (gated by permission).
  - Run list + run detail (read-only).
- Mirror Phase 1 RBAC plumbing in mobile `ApiClient` + auth context.

### Deliverables
- `apps/mobile/src/features/workflows/ui/*`
- `apps/mobile/src/app/workflows/[workflowId]/index.tsx` etc.

### Tests
- `pnpm --filter mobile typecheck` + `pnpm --filter mobile test` pass.
- Manual: trigger from mobile → run visible on both mobile and web.

---

## Cross-cutting non-functional requirements

These apply to every phase above and are part of the Definition of Done:

- **Typecheck clean** on `web`, `mobile`, `api` workspaces.
- **Lint clean** — no new ESLint errors.
- **No new `any`** outside test doubles.
- **RBAC enforced server-side** for every new endpoint; UI gate is
  belt-and-suspenders.
- **Telemetry:** new API endpoints emit structured logs with
  `{tenantId, userId, route, status}`; UI tracks action events
  (`workflow_triggered`, `version_published`, etc.).
- **Error surfaces:** every mutation path renders a `ThemedAlert` on
  failure with the API's `error.code` when present.
- **Tests colocated** with code; at minimum one unit test per new
  service + per form serialiser.
- **Feature flags** for each phase where sensible so rollback is a
  config change, not a deploy.

---

## Summary table

| Phase | Focus | Ship-blocking? | Rough size |
|------:|-------|:---------------:|:----------:|
| 0 | Hygiene + drift | No | ½ day |
| 1 | Client RBAC | **Yes** | 1 day |
| 2 | Collections admin | **Yes** | 2–3 d |
| 3 | Triggers admin | **Yes** | 2–3 d |
| 4 | Step-form builder | **Yes** | 3–4 d |
| 5 | Run trace + live | **Yes** | 2 d |
| 6 | Ops dashboard | **Yes** | 2 d |
| 7 | WhatsApp + settings | **Yes** | 1–2 d |
| 8 | Secrets UX + usage | No | 1 d |
| 9 | Nav + routing hygiene | No | ½ d |
| 10 | Mobile parity | No | 2 d |

Total critical path (phases marked ship-blocking): roughly **13–17
engineering days**.
