# Workflow Extension Plan — Triggers, Tools, Steps, and Dynamic Data Model

Status: Proposed v1
Owner: Platform
Last updated: 2026-04-19

This document is the end-to-end plan for extending the existing workflow system in this monorepo with:

1. New **triggers**: Cron (EventBridge), Webhook, Record Created, Record Updated.
2. New **tools/channels**: WhatsApp, BulkSMS, and Email — all rebuilt in the execution worker using tenant-specific credentials from the secret vault.
3. New **steps**: Fetch Data (internal collections), External API Call, Loop Records, IF/Condition, Create Record, Update Record, Send Message, Log Event.
4. A new **dynamic data model**: Collections, Fields, Records, Values, Relations.
5. An **outbox-driven event layer** so record changes reliably fan out to workflows.

It is designed to build on the existing engine in this repo without rewriting it.

---

## 1. Current System (What Already Exists)

The following is already implemented and MUST be reused:

- Workflow API + CRUD: [apps/api/src/routes/workflows.ts](../apps/api/src/routes/workflows.ts), [apps/api/src/services/workflow/workflow.service.ts](../apps/api/src/services/workflow/workflow.service.ts)
- Workflow trigger service (manual/api): [apps/api/src/services/workflow/workflow-trigger.service.ts](../apps/api/src/services/workflow/workflow-trigger.service.ts)
- DAG validation: [apps/api/src/validation/workflow.schemas.ts](../apps/api/src/validation/workflow.schemas.ts)
- Worker execution loop: [apps/worker/src/index.ts](../apps/worker/src/index.ts)
- Step executor (trigger/delay/condition/ai_agent): [apps/worker/src/engine/execution/step-executor.ts](../apps/worker/src/engine/execution/step-executor.ts)
- DAG resolver: [apps/worker/src/engine/execution/dag-resolver.ts](../apps/worker/src/engine/execution/dag-resolver.ts)
- AI tools + registry: [apps/worker/src/engine/tools/tool-registry.ts](../apps/worker/src/engine/tools/tool-registry.ts), [apps/worker/src/engine/tools/ai-agent-tools.ts](../apps/worker/src/engine/tools/ai-agent-tools.ts)
- SQS contract: [packages/sqs/src/types.ts](../packages/sqs/src/types.ts)
- Tenant DB schema: [packages/db/src/tenant/schema.ts](../packages/db/src/tenant/schema.ts)
- Tenant drizzle migrations: [apps/api/drizzle/tenant](../apps/api/drizzle/tenant)
- BulkSMS provider (reference only — logic will be rebuilt in worker): [apps/api/src/services/sms/sms-provider.service.ts](../apps/api/src/services/sms/sms-provider.service.ts)
- Tenant secret vault (reuse for WhatsApp/BulkSMS/email/webhook keys): [apps/api/src/routes/secrets.ts](../apps/api/src/routes/secrets.ts), [apps/api/src/services/secrets/secrets.service.ts](../apps/api/src/services/secrets/secrets.service.ts)

> **Note:** The existing API-based SMS send path (`sms.queue.ts`, `sms.worker.ts`) is **not reused** for workflow sends. All `send_message` step executions happen directly in the execution worker using tenant-specific credentials from the secret vault.

### Known Drift To Fix First

- [apps/api/src/types/workflow.ts](../apps/api/src/types/workflow.ts) has `http` in `StepType`, but the worker ([apps/worker/src/types/workflow.ts](../apps/worker/src/types/workflow.ts)) and the UI validator ([apps/web/src/features/workflows/lib/dag-validator.ts](../apps/web/src/features/workflows/lib/dag-validator.ts)) do not. This must be unified before adding new step types.

---

## 2. Final Architecture (V1)

High-level components:

1. **Tenant DB** — business data (collections/records/values/relations) + workflow state + outbox events.
2. **API** — CRUD for collections/records, workflow triggers CRUD, webhook receiver, EventBridge schedule management.
3. **Outbox Publisher Worker** — polls `outbox_events`, publishes to a dedicated SQS trigger queue.
4. **Scheduler via AWS EventBridge** — managed cron; targets the dedicated SQS trigger queue.
5. **Trigger Dispatcher Worker** — consumes the trigger queue, resolves matching workflows/triggers, and hands off execution.
6. **Workflow Worker (existing)** — consumes workflow execution jobs, runs DAG, writes logs + communication history.
7. **Channel Adapters** — BulkSMS, Email, WhatsApp. Unified Send Message step.

### System Flow

```mermaid
flowchart TD
  subgraph API
    A1[User creates/updates record]
    A2[Webhook receiver]
    A3[Workflow triggers CRUD]
  end

  subgraph TenantDB
    DB1[(collections / records / record_values)]
    DB2[(workflow_triggers)]
    DB3[(outbox_events)]
    DB4[(workflow_runs / step_runs / logs)]
    DB5[(communication_logs)]
  end

  subgraph AWS
    EB[EventBridge Scheduler]
      TQ[(SQS trigger queue)]
      EQ[(SQS workflow execution queue)]
  end

  W1[Outbox Publisher Worker]
   W2[Trigger Dispatcher Worker]
   W3[Workflow Worker]

  A1 -->|tx: write record + outbox row| DB1
  A1 -->|tx| DB3
  A2 -->|validate signature + idempotency| DB3
  A3 --> DB2
  A3 -->|cron trigger| EB

  DB3 --> W1
   W1 --> TQ
   EB --> TQ
   TQ --> W2
   W2 --> EQ
   EQ --> W3

   W3 --> DB4
   W3 --> DB5
   W3 -->|sends| CH[BulkSMS / Email / WhatsApp]
```

---

## 3. V1 Data Model (Drizzle, Tenant Schema)

Place in `packages/db/src/tenant/schema.ts`. Migration under `apps/api/drizzle/tenant/`.

### 3.1 Dynamic Data Model

**collections**
- id (uuid pk)
- name (text, unique per tenant)
- description (text, nullable)
- created_at, updated_at

**fields**
- id (uuid pk)
- collection_id (fk → collections, on delete cascade)
- name (text)
- type (enum: text, number, boolean, datetime, json)
- required (boolean, default false)
- created_at, updated_at
- unique(collection_id, name)

**records**
- id (uuid pk)
- collection_id (fk → collections, on delete cascade)
- created_at, updated_at
- index(collection_id)

**record_values**
- id (uuid pk)
- record_id (fk → records, on delete cascade)
- field_id (fk → fields, on delete cascade)
- value_text (text, nullable)
- value_number (numeric, nullable)
- value_boolean (boolean, nullable)
- value_datetime (timestamptz, nullable)
- value_json (jsonb, nullable)
- updated_at
- unique(record_id, field_id)

**record_relations**
- id (uuid pk)
- from_record_id (fk → records)
- to_record_id (fk → records)
- relation_type (text)
- created_at
- index(from_record_id), index(to_record_id)

### 3.2 Workflow Triggers

**workflow_triggers**
- id (uuid pk)
- workflow_id (fk → workflows)
- trigger_type (enum: cron, webhook, record_created, record_updated)
- is_enabled (boolean, default true)
- schedule_expression (text, nullable)  — EventBridge `rate()` or `cron()` expr
- eventbridge_schedule_name (text, nullable) — set after provisioning in AWS
- collection_id (uuid, nullable, fk → collections) — for record triggers
- field_filter_json (jsonb, nullable) — optional filter rules
- webhook_path (text, nullable, unique) — e.g. slug used in the public URL
- secret_key_ref (text, nullable) — name of a tenant secret used to verify signatures
- created_at, updated_at

### 3.3 Message Templates

**Already exist in `packages/db/src/tenant/schema.ts` — no new table needed.**

**`email_templates`** (existing)
- id (uuid pk)
- template_key (text) + locale (text) — unique lookup key
- subject (text) — may contain `{{ var }}` placeholders
- body (text) — supports `{{ var }}` Handlebars-style placeholders
- signature, footer, button_enabled, button_text
- is_active (boolean)
- created_at, updated_at

**`sms_templates`** (existing)
- id (uuid pk)
- template_key (text) + locale (text) — unique lookup key
- body (text) — supports `{{ var }}` Handlebars-style placeholders
- is_active (boolean)
- created_at, updated_at

Both tables are already tenant-scoped (one copy per tenant DB). The `send_message` step resolves the template by `id` (or `template_key` + `locale`) at execution time, interpolates `vars` into `subject` and `body`, then dispatches via the channel adapter.

**WhatsApp templates** — no existing table. For v1, inline `body` only; a dedicated `whatsapp_templates` table can be added in Phase 5 if needed.

### 3.4 Outbox + Communication

**outbox_events**
- id (uuid pk)
- event_type (text) — `record.created`, `record.updated`, `workflow.trigger`
- aggregate_type (text)
- aggregate_id (uuid)
- payload_json (jsonb)
- status (enum: pending, published, failed; default pending)
- created_at, published_at (nullable), error_message (text, nullable)
- index(status, created_at)

**communication_logs**
- id (uuid pk)
- workflow_run_id (fk → workflow_runs, nullable)
- channel (enum: sms, email, whatsapp)
- direction (enum: outbound, inbound)
- provider (text)
- to_address (text)
- message_body (text)
- provider_message_id (text, nullable)
- status (text)
- metadata_json (jsonb, nullable)
- created_at

### 3.4 Indexes (Minimum)

- `fields(collection_id)`
- `records(collection_id)`
- `record_values(record_id, field_id)` unique
- `workflow_triggers(trigger_type, is_enabled)`
- `workflow_triggers(collection_id, trigger_type)`
- `outbox_events(status, created_at)`
- `communication_logs(workflow_run_id)`
- `email_templates(template_key, locale)` unique (already exists)
- `sms_templates(template_key, locale)` unique (already exists)

---

## 4. Trigger Integration Plan

### 4.1 Cron (AWS EventBridge Scheduler)

Flow:

```mermaid
flowchart LR
  U[User sets cron trigger in UI] --> API
  API -->|insert workflow_triggers| DB
  API -->|create EventBridge schedule| EB[EventBridge Scheduler]
   EB -->|schedule fires| TQ[(trigger queue)]
   TQ --> TD[Trigger Dispatcher]
   TD --> EQ[(workflow execution queue)]
   EQ --> W[Workflow Worker]
```

Implementation:

1. New service `apps/api/src/services/eventbridge/scheduler.service.ts` wrapping `@aws-sdk/client-scheduler`:
   - `createSchedule(tenantId, triggerId, expression, payload)`
   - `updateSchedule(...)`
   - `deleteSchedule(...)`
   - Target = dedicated SQS trigger queue, payload includes `{ kind: "cron", tenantId, workflowId, triggerId }`.
2. Trigger dispatcher consumes trigger-queue messages, normalizes them into workflow execution jobs, and enqueues the existing workflow execution queue.
3. API route `POST /api/workflow-triggers` creates DB row + EventBridge schedule in one operation with compensating delete on failure.

Cost note: EventBridge Scheduler is billed per invocation (~$1 per million). For v1 volumes this is negligible, and avoids building a custom cron daemon.

### 4.2 Webhook

1. New public route `POST /webhooks/:webhookPath`:
   - Looks up `workflow_triggers` by `webhook_path`.
   - Verifies signature using `secret_key_ref` (HMAC SHA-256).
   - Deduplicates using request idempotency key header.
   - Writes to `outbox_events` with `event_type = 'workflow.trigger'`.
2. Outbox publisher sends message to the trigger queue → trigger dispatcher enqueues workflow execution.
3. Rate limit independently from the authenticated API.

### 4.3 Record Created / Record Updated

1. Record create/update handlers (in Collections service) write:
   - record row + record_values
   - outbox_events row `record.created` or `record.updated` with `{ recordId, collectionId, changedFields }`
   - All in a single DB transaction.
2. Outbox publisher picks up the event and sends to the trigger queue.
3. Trigger dispatcher resolves matching `workflow_triggers` where:
   - `trigger_type` matches
   - `collection_id` matches
   - `field_filter_json` matches (optional)
4. Trigger dispatcher resolves matches and enqueues one workflow execution job per matching trigger.

---

## 5. Steps To Add In Worker

All new step handlers live in `apps/worker/src/engine/execution/` and register in `executeStep()` switch in [step-executor.ts](../apps/worker/src/engine/execution/step-executor.ts).

| Step type        | Config summary                                               | Output                                  |
| ---------------- | ------------------------------------------------------------ | --------------------------------------- |
| `fetch_data`     | `{ collectionId, filters?: FilterRule[], fields?: string[], limit?, offset? }` | `{ records, total }` |
| `api_call`       | `{ method: "GET" \| "POST" \| "PUT" \| "PATCH" \| "DELETE", url, headers?, body?, auth?: { type: "bearer" \| "basic" \| "apikey", secretRef }, protocol?: "rest" \| "graphql" \| "soap" }` | `{ status, data }` |
| `loop_records`   | `{ fromStep: string, itemVar: string, steps: string[] }`     | `{ iterations }`                        |
| `condition`      | (exists) expand with more operators                          | `{ passed, __skipSteps }`               |
| `create_record`  | `{ collection, values: Record<field,val> }`                  | `{ recordId }`                          |
| `update_record`  | `{ recordId, values }`                                       | `{ recordId, updatedFields }`           |
| `send_message`   | `{ channel: "sms" \| "email" \| "whatsapp", to, subject?, templateId?: uuid, body?: string, vars? }` | `{ providerMessageId, status }` |
| `log_event`      | `{ level, message, metadata }`                               | `{ logged: true }`                      |
| `ai_agent`       | (exists) for classify/respond/any AI task                    | model output                            |

Notes:

- `send_message` writes one row to `communication_logs` per send.
- `send_message` body resolution order: if `templateId` is provided, load the matching row from `email_templates` or `sms_templates` (chosen by `channel`) from the tenant DB, interpolate `vars` into `subject`/`body`; otherwise use the inline `body` field. Exactly one of `templateId` or `body` must be set (validated by Zod).
- `fetch_data` queries the internal dynamic data model only (collections/records); it never makes outbound HTTP calls.
- `api_call` calls external services. Credentials are resolved from the tenant secret vault via `secretRef` — never stored inline in the step config.
- `send_message` resolves provider credentials from the tenant secret vault at execution time via `packages/messaging/`. It does **not** call the API's SMS/email queues.
- All new step configs get a Zod schema in [workflow.schemas.ts](../apps/api/src/validation/workflow.schemas.ts) alongside the existing `aiAgentConfigSchema`.
- Step types are added to a single canonical union (see Section 7).

---

## 6. Channel Adapters

Location: `packages/messaging/` — a shared package imported directly by the execution worker. **Sends never go through the API process.**

1. `messaging.types.ts` — `SendMessageInput`, `SendMessageResult`, `MessageChannel`.
2. `bulksms.provider.ts` — BulkSMS HTTP adapter rebuilt here (based on existing provider logic):
   - Credentials resolved **from the tenant secret vault at runtime** (`bulksms_username`, `bulksms_password`).
   - The main site/platform-level BulkSMS credentials are **never used** for workflow sends.
3. `email.provider.ts` — Email send adapter (e.g. SMTP or transactional email API):
   - Credentials resolved from the tenant secret vault at runtime (`email_api_key`, `email_from_address`, etc.).
   - The platform-level email credentials are **never used** for workflow sends.
4. `whatsapp.provider.ts` — WhatsApp Cloud API adapter:
   - Credentials resolved from tenant secret vault (`whatsapp_access_token`, `whatsapp_phone_number_id`).
   - Supports text messages in v1; template messages in v1.1.
5. `messaging.service.ts` — `sendMessage({ channel, to, templateId?, body?, subject?, vars?, tenantId, db })` resolves the template from the tenant DB when `templateId` is provided, interpolates `vars`, dispatches to the correct provider, and writes `communication_logs`.

The execution worker imports `packages/messaging/` directly. There is no HTTP call back to the API for sends. Each provider fails fast with a clear error if the required tenant secret is missing.

---

## 7. Contract Unification (Prerequisite)

Create a single canonical `StepType` and `TriggerType` consumed by API validation, worker runtime, web and mobile:

1. Add `packages/workflow-contracts/` (new package) exporting:
   - `StepType` union
   - `TriggerType` union
   - `WorkflowStep`, `WorkflowDAG` types
   - Per-step config Zod schemas (shared)
2. Refactor:
   - [apps/api/src/validation/workflow.schemas.ts](../apps/api/src/validation/workflow.schemas.ts)
   - [apps/api/src/types/workflow.ts](../apps/api/src/types/workflow.ts)
   - [apps/worker/src/types/workflow.ts](../apps/worker/src/types/workflow.ts)
   - [apps/web/src/features/workflows/lib/dag-validator.ts](../apps/web/src/features/workflows/lib/dag-validator.ts)
   - [apps/web/src/lib/api/types/contracts.ts](../apps/web/src/lib/api/types/contracts.ts)
   - [apps/mobile/src/lib/api/types/contracts.ts](../apps/mobile/src/lib/api/types/contracts.ts)
3. Remove the orphan `http` step type currently only in the API types file.

---

## 8. API Surface (New Endpoints)

All under `/api/*` with existing auth + tenant middleware.

### Collections & Records
- `GET/POST /api/collections`
- `GET/PUT/DELETE /api/collections/:id`
- `GET/POST /api/collections/:id/fields`
- `PUT/DELETE /api/fields/:id`
- `GET/POST /api/collections/:id/records`
- `GET/PUT/DELETE /api/records/:id`

### Message Templates
> Tables `email_templates` and `sms_templates` already exist in the tenant schema. These routes expose CRUD over them.
- `GET/POST /api/message-templates/email`
- `GET/POST /api/message-templates/sms`
- `GET/PUT/DELETE /api/message-templates/:id`

### Workflow Triggers
- `GET/POST /api/workflows/:workflowId/triggers`
- `PUT/DELETE /api/workflow-triggers/:triggerId`

### Public Webhook
- `POST /webhooks/:webhookPath` (not behind auth middleware; signature + idempotency required)

### Secrets (exists)
- Reuse for WhatsApp/BulkSMS/email/webhook keys.

---

## 9. Outbox Publisher

New worker process `apps/api/src/workers/outbox-publisher.worker.ts` (BullMQ timer) or a new worker app.

Responsibilities:

1. Every N ms, select up to X rows from `outbox_events` where `status = 'pending'` ordered by `created_at`.
2. For each event:
   - If `event_type = 'workflow.trigger'`, send one message to the dedicated trigger queue.
   - If `record.created` / `record.updated`, send one normalized event message to the dedicated trigger queue.
3. Mark event `published` with timestamp. On failure, increment retry count and log `error_message`.
4. Acquire a DB advisory lock per tenant to avoid duplicate publishing.

This pattern guarantees **at-least-once** delivery with DB-level durability.

Queue note: use a dedicated trigger queue instead of the workflow execution queue so ingestion spikes from cron/webhooks/record changes do not starve active workflow-step execution.

---

## 10. Observability, Safety, and Multi-tenant Guards

1. Reuse existing tenant concurrency limiter in worker.
2. Per-tenant rate limit for outbound messages (WhatsApp + SMS): counter in quota Redis.
3. Idempotency keys for webhook inbound + send_message outbound.
4. Full audit: every send_message writes `communication_logs`; every workflow step writes `workflow_logs`.
5. Sentry + OpenTelemetry already wired; add spans around new steps and the outbox publisher.
6. Feature flags (env):
   - `FEATURE_WHATSAPP_ENABLED`
   - `FEATURE_RECORD_TRIGGERS_ENABLED`
   - `FEATURE_CRON_TRIGGERS_ENABLED`

---

## 11. Build Order (Rollout Phases)

Phase 1 — Foundations
1. Contract unification package + drop drift.
2. Dynamic data model schema + migrations.
3. Collections/Fields/Records/Values/Relations CRUD API + tests.

Phase 2 — Outbox + Messaging
4. `outbox_events` + publisher worker.
5. `packages/messaging/` — BulkSMS and email adapters rebuilt here with tenant-secret credential resolution (no platform-level credentials).
6. `email_templates` + `sms_templates` CRUD API (`GET/POST /api/message-templates/email`, `GET/POST /api/message-templates/sms`, `GET/PUT/DELETE /api/message-templates/:id`) — tables already exist, just wire the routes.
7. `send_message` step in execution worker (SMS + email in v1); resolves templates from tenant DB; worker imports `packages/messaging/` directly.
8. `communication_logs` writes.

Phase 3 — Triggers
9. Dedicated SQS trigger queue + trigger dispatcher worker.
10. Cron trigger + EventBridge integration to trigger queue.
11. Webhook trigger + signature verification.
12. Record created/updated triggers via outbox.

Phase 4 — More Steps
13. `fetch_data` (internal), `api_call` (external), `loop_records`, `create_record`, `update_record`, `log_event`.

Phase 5 — WhatsApp
14. WhatsApp adapter + `send_message` channel = whatsapp.
15. Inbound WhatsApp webhook → workflow trigger.

Phase 6 — Hardening
16. Rate limits, idempotency, DLQ dashboards, runbooks.

Each phase is independently shippable.

---

## 12. Testing Strategy

- Unit: Zod step config schemas, each new step handler.
- Worker suites: extend [apps/worker/src/testing/suites](../apps/worker/src/testing/suites) to cover new step types.
- API suites: extend [apps/api/src/testing/suites/workflows.test.ts](../apps/api/src/testing/suites/workflows.test.ts) and add `collections.test.ts`, `workflow-triggers.test.ts`, `webhooks.test.ts`.
- E2E: extend [apps/api/src/testing/integration/full-workflow-e2e.test.ts](../apps/api/src/testing/integration/full-workflow-e2e.test.ts) with:
   - Cron → EventBridge mock → trigger queue → execution queue → Run completes
   - Record created → outbox → trigger queue → execution queue → workflow run
   - Webhook → signature → trigger queue → execution queue → workflow run
  - send_message writes `communication_logs` row

---

## 13. Environment Variables (New)

Add to `.env` and to API + worker env loaders:

- `AWS_EVENTBRIDGE_ROLE_ARN`
- `AWS_EVENTBRIDGE_TRIGGER_QUEUE_ARN`
- `WORKFLOW_TRIGGER_QUEUE_URL`
- `WHATSAPP_API_BASE_URL`
- Feature flags listed in Section 10.

Per-tenant secrets (stored via existing secret vault, not env):
- `bulksms_username` — tenant's own BulkSMS account
- `bulksms_password` — tenant's own BulkSMS account
- `email_api_key` — tenant's transactional email provider key
- `email_from_address` — tenant's verified sender address
- `whatsapp_access_token`
- `whatsapp_phone_number_id`
- `webhook_signing_key` (per trigger if needed)

---

## 14. Risks and Mitigations

1. **Missed events** → outbox pattern + DB transaction.
2. **Duplicate sends** → idempotency keys + unique constraint on `communication_logs(provider_message_id)` when available.
3. **EventBridge drift vs DB** → on create/delete failure, compensating action; periodic reconciler job.
4. **Field-level race conditions on updates** → `record_values` unique(record_id, field_id) + `ON CONFLICT` upsert.
5. **Contract drift recurrence** → single `workflow-contracts` package is the source of truth.
6. **Trigger burst starves execution** → dedicated trigger queue isolates ingestion from the workflow execution queue.

---

## 15. Acceptance Criteria (V1)

- A user can define a Collection, its Fields, and create/update Records via the API.
- A workflow can be triggered by:
  - Manual (exists),
  - Cron via EventBridge,
  - Webhook with signature,
  - Record created,
  - Record updated.
- A workflow can execute at minimum: `trigger`, `fetch_data` (internal collections with filters), `api_call` (external REST/GraphQL/SOAP), `condition`, `loop_records`, `create_record`, `update_record`, `send_message` (SMS + email via tenant credentials), `log_event`, `ai_agent` (for classify, respond, or any AI task).
- `send_message` always uses the tenant's own credentials from the secret vault; the platform-level BulkSMS/email accounts are never used for workflow sends.
- All sends are logged to `communication_logs`.
- All record changes produce `outbox_events` rows.
- All flows covered by tests in the existing suites.
