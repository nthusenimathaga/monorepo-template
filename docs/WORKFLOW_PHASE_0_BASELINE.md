# Phase 0 Baseline — Workflow Extension

Status: Locked
Owner: Platform
Last updated: 2026-04-19

This document captures the **frozen baseline** required to enter Phase 1 of `WORKFLOW_IMPLEMENTATION_PLAN.md`. It records current contracts, drift, test posture, queue strategy, and the naming conventions the team commits to before new work begins.

---

## 1. Current Workflow Execution Path (As-Is)

```
[User / API] ──POST /workflows/:id/trigger──► apps/api/src/services/workflow/workflow-trigger.service.ts
                                              │
                                              ├─ Resolve published WorkflowVersion
                                              ├─ INSERT workflow_runs (status: pending)
                                              ├─ INSERT step_runs (status: queued) for roots
                                              └─ sendWorkflowStepMessagesBatch() → SQS FIFO (SQS_WORKFLOW_QUEUE_URL)
                                                                                    │
                                                                                    ▼
[Worker] apps/worker/src/index.ts → poll ─► apps/worker/src/engine/execution/step-executor.ts
                                              │
                                              ├─ Supports step types: trigger | delay | condition | ai_agent
                                              ├─ On success: enqueue downstream steps via dag-resolver.ts
                                              └─ Writes workflow_runs / step_runs / workflow_run_logs
```

- API entrypoint: [apps/api/src/routes/workflows.ts](../apps/api/src/routes/workflows.ts)
- Trigger service: [apps/api/src/services/workflow/workflow-trigger.service.ts](../apps/api/src/services/workflow/workflow-trigger.service.ts)
- Validation: [apps/api/src/validation/workflow.schemas.ts](../apps/api/src/validation/workflow.schemas.ts)
- Worker loop: [apps/worker/src/index.ts](../apps/worker/src/index.ts)
- Step executor: [apps/worker/src/engine/execution/step-executor.ts](../apps/worker/src/engine/execution/step-executor.ts)
- DAG resolver: [apps/worker/src/engine/execution/dag-resolver.ts](../apps/worker/src/engine/execution/dag-resolver.ts)
- SQS contract: [packages/sqs/src/types.ts](../packages/sqs/src/types.ts)

---

## 2. Canonical Naming (Frozen for Phase 1+)

These names are locked. Any variation in future PRs is a review blocker.

### 2.1 `StepType` enum (authoritative set going forward)

Current (baseline):

- `trigger`
- `delay`
- `condition`
- `ai_agent`

Reserved (to be introduced in later phases — do **not** invent variants):

- `fetch_data`      — Phase 6
- `api_call`        — Phase 6 (replaces the stale `http` value)
- `loop_records`    — Phase 6
- `create_record`   — Phase 6
- `update_record`   — Phase 6
- `send_message`    — Phase 4
- `log_event`       — Phase 6

### 2.2 `TriggerType` enum (authoritative set going forward)

Current (baseline, as accepted by `triggerWorkflow`):

- `manual`
- `api`
- `scheduled`
- `webhook`

Reserved (Phase 5):

- `record_created`
- `record_updated`
- `cron`     — alias of `scheduled` only if required for CRUD; prefer `scheduled` on run rows

### 2.3 Package boundaries

- `packages/workflow-contracts` — Phase 1. Source of truth for `StepType`, `TriggerType`, `WorkflowStep`, `WorkflowDAG`, and shared Zod config schemas. No runtime deps on API/worker.
- `packages/messaging` — Phase 4. Provider adapters (SMS/Email, then WhatsApp). Consumed **only** by the worker.
- `packages/sqs` — existing. Adds new message types as queues are introduced; no breaking changes to `WorkflowStepMessage`.
- `packages/db` — existing. Tenant schema additions land here; migrations remain in `apps/api/drizzle/tenant/`.

No other packages are to be introduced in Phases 1–6 without a plan update.

---

## 3. Contract Drift — Confirmed

Single known drift in the baseline. **Fix in Phase 1, not Phase 0**, so this file captures it but does not mutate code.

| Location | Symbol | State | Action |
| --- | --- | --- | --- |
| [apps/api/src/types/workflow.ts](../apps/api/src/types/workflow.ts) | `StepType` | Contains stale `'http'` value | Remove in Phase 1 (replaced by `api_call` in Phase 6) |
| [apps/api/src/validation/workflow.schemas.ts](../apps/api/src/validation/workflow.schemas.ts) | `workflowStepSchema.type` enum | Correct (`trigger`/`delay`/`condition`/`ai_agent`) | No change |
| [apps/worker/src/types/workflow.ts](../apps/worker/src/types/workflow.ts) | `StepType` | Correct | No change |
| [apps/web/src/features/workflows/lib/dag-validator.ts](../apps/web/src/features/workflows/lib/dag-validator.ts) | `ALLOWED_STEP_TYPES` | Correct | Replace with shared package import in Phase 1 |
| [apps/mobile/src/lib/api/types/contracts.ts](../apps/mobile/src/lib/api/types/contracts.ts) | `triggerType`/`stepType` fields | Typed as `string` | Tighten to shared union in Phase 1 |

Net effect: the `'http'` value in the API types file is **unreachable** today (Zod validation rejects it at the API boundary), so removing it is a non-breaking change for the database, queue, worker, and client.

---

## 4. Queue Strategy — Baseline and Target

### 4.1 Baseline (today)

- Single SQS FIFO queue: `SQS_WORKFLOW_QUEUE_URL`.
- `MessageGroupId = tenantId` enforces per-tenant ordering / fairness.
- Message body: `WorkflowStepMessage` from [packages/sqs/src/types.ts](../packages/sqs/src/types.ts).
- Retries: SQS native (receive-count → DLQ after max receives).
- Producers: `apps/api` (initial trigger) and `apps/worker` (step fan-out).
- Consumer: `apps/worker` only.

### 4.2 Target (Phase 3+) — Queue Split

```
┌────────────────────┐        ┌─────────────────────┐        ┌──────────────────────────┐
│  outbox_events     │        │ EventBridge         │        │ Webhook receiver (API)   │
│  publisher worker  │        │ Scheduler (cron)    │        │                          │
└─────────┬──────────┘        └──────────┬──────────┘        └──────────────┬───────────┘
          │                              │                                  │
          └───────────────┬──────────────┴──────────────────────────────────┘
                          ▼
                ┌────────────────────┐
                │ SQS trigger queue  │   (new — SQS_WORKFLOW_TRIGGER_QUEUE_URL)
                └─────────┬──────────┘
                          ▼
                ┌────────────────────────┐
                │ Trigger dispatcher     │   (new worker; resolves workflow_triggers,
                │ (apps/worker/...)      │    deduplicates, creates workflow_runs)
                └─────────┬──────────────┘
                          ▼
                ┌────────────────────────┐
                │ SQS execution queue    │   (existing — SQS_WORKFLOW_QUEUE_URL)
                └─────────┬──────────────┘
                          ▼
                ┌────────────────────────┐
                │ Workflow execution     │   (existing worker / step-executor)
                │ worker                 │
                └────────────────────────┘
```

Why split:

- Trigger bursts (webhook floods, record-change fan-out) must not starve step execution.
- Distinct DLQs let trigger replay happen without re-running step work.
- Distinct consumer scaling policies (ingestion vs execution).

Frozen env var names for later phases:

- `SQS_WORKFLOW_QUEUE_URL`         — execution queue (already in use).
- `SQS_WORKFLOW_TRIGGER_QUEUE_URL` — trigger queue (reserved name; introduced in Phase 3).
- `SQS_WORKFLOW_TRIGGER_DLQ_URL`   — trigger DLQ (reserved name).

---

## 5. Test Baseline

### 5.1 Current Green Gate (what Phase 1 must not regress)

- **Worker unit suite**: `pnpm --filter @neon-monorepo/worker test` — **40 tests, 9 suites, all passing** as of this commit.
  - Suites: `ai-agent-step`, `dag-resolver`, `openai-provider`, `agent-quota`, `rollout`, `tool-executor`.
  - Runner: `node:test` via `tsx`.
  - Fixtures: [apps/worker/src/testing/shared.ts](../apps/worker/src/testing/shared.ts).
- **Typecheck**: the worker package typechecks cleanly (`tsc --noEmit` via its own scripts / tsup build). The API and web packages currently emit `TS5103: Invalid value for '--ignoreDeprecations'` from their local `tsconfig.json`; this is a **pre-existing** toolchain issue unrelated to workflow work and is tracked separately. Phase 1 must not introduce additional diagnostics beyond this known one.

### 5.2 Known Non-Gates (do not rely on these in CI)

- **API integration tests** (`apps/api/src/testing/integration/*.test.ts`) require a running API + live tenant DB + Redis. They use `fetch` against the local server and fail with `fetch failed` when run in isolation. They are **not** a Phase 0 gate.
- **Web tests**: `vitest run` reports "No test files found". Web has no unit suite today; Phase 1 does not need to add one.

### 5.3 Baseline Shared Fixtures (reused by later phases)

Located in [apps/worker/src/testing/shared.ts](../apps/worker/src/testing/shared.ts):

- `createEnqueueRecorder()` — captures SQS sends (replaces real SQS client).
- `createMockRuntime({ ... })` — returns `{ runtime, enqueue }`; auto-provisions a drizzle-shaped in-memory tenant DB stub satisfying `requireTenantRuntime`.
- `buildStubTenantDb({ runId })` — minimal chain-supporting stub (`select().from().where().limit()` + thenable).
- `DEFAULT_TEST_AI_POLICY` — permissive AI policy.
- `createMockAgentProvider(scripted)` / `buildProviderResponse()` — deterministic agent provider.

These are **sufficient for Phase 1** (contract unification does not add DB-shape tests).
Phases that will need new fixtures:

- **Phase 2**: collections/fields/records/values/relations CRUD fixtures + real tenant DB integration harness.
- **Phase 3**: outbox publisher fixtures (advisory-lock mock, outbox row factory).
- **Phase 4**: messaging provider fixtures (SMS/Email adapter stubs, tenant-secret fixtures, `communication_logs` assertions).
- **Phase 5**: scheduler/webhook fixtures (EventBridge mock, signed-webhook request factory).

Adding those fixtures is **out of scope for Phase 0**. They will be introduced alongside the phase that needs them, colocated under `apps/worker/src/testing/` or `apps/api/src/testing/`.

---

## 6. Exit Criteria (Phase 0)

- [x] Worker baseline tests pass unchanged (40/40).
- [x] Current step types confirmed (`trigger`, `delay`, `condition`, `ai_agent`) — no regression.
- [x] Drift catalogued — see §3. Fix deferred to Phase 1.
- [x] Canonical naming frozen — see §2.
- [x] Queue split strategy documented with reserved env var names — see §4.2.
- [x] Shared fixtures inventoried — see §5.3.

Phase 0 is **complete** when this file is merged. Phase 1 (`packages/workflow-contracts`) starts next and MUST reference §2 for enum values and §3 for the drift fix.
