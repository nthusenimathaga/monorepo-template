# Workflow Extension Implementation Plan (Testable Phases)

Status: Proposed v1
Owner: Platform
Last updated: 2026-04-19

This implementation plan turns `docs/WORKFLOW_EXTENSION_PLAN.md` into a delivery roadmap with **testable, shippable phases**.

## 1. Objectives

- Extend workflows with new triggers: `cron`, `webhook`, `record_created`, `record_updated`.
- Add new execution steps: `fetch_data`, `api_call`, `loop_records`, `create_record`, `update_record`, `send_message`, `log_event`.
- Introduce dynamic data model: collections, fields, records, values, relations.
- Add reliable event fan-out with `outbox_events` + dedicated trigger queue.
- Ensure all message sending is performed by worker using **tenant secrets** only.
- Keep rollout safe with strict phase gates and measurable acceptance tests.

## 2. Delivery Rules

- Every phase must be independently deployable.
- Every phase must include: code, tests, observability, runbook notes.
- No phase is “done” without passing its test gate in CI.
- Backward compatibility must be preserved unless explicitly approved.
- If a phase fails gate checks, stop and fix before moving forward.

## 3. Phase Overview

1. Phase 0: Alignment and contract baseline
2. Phase 1: Workflow contracts unification
3. Phase 2: Dynamic data model + CRUD APIs
4. Phase 3: Outbox and trigger ingestion pipeline
5. Phase 4: Messaging package + `send_message` (SMS/Email)
6. Phase 5: Trigger implementations (cron/webhook/record events)
7. Phase 6: New step handlers (data/API/loop/records/log)
8. Phase 7: WhatsApp channel support
9. Phase 8: Hardening, performance, and production readiness

---

## Phase 0: Alignment and Baseline

Status: **Complete** — see [docs/WORKFLOW_PHASE_0_BASELINE.md](docs/WORKFLOW_PHASE_0_BASELINE.md) for the frozen baseline (naming, drift catalogue, queue split strategy, test fixtures inventory).

### Scope

- Confirm existing behavior of current workflow execution path.
- Capture baseline for tests and queue behavior.
- Freeze naming conventions for step/trigger enums.

### Implementation Tasks

- Document current API/worker/web contracts and drift points.
- Add or refresh architecture notes for queue split strategy.
- Establish shared test fixtures for tenant DB + SQS mocks.

### Test Gate (must pass)

- Existing workflow tests pass unchanged.
- Baseline E2E (manual/API trigger) is green.
- No regression in current step types (`trigger`, `delay`, `condition`, `ai_agent`).

### Exit Criteria

- Baseline CI is stable.
- Team agrees on canonical naming and package boundaries.

---

## Phase 1: Workflow Contracts Unification

Status: **Complete** — `packages/workflow-contracts` is the source of truth for `StepType`, `TriggerType`, `WorkflowStep`, `WorkflowDAG`, and shared Zod schemas. API, worker, web, and mobile all import from it. Stale `http` step type removed.

### Scope

- Create `packages/workflow-contracts` as source of truth for:
- `StepType`, `TriggerType`
- shared workflow types
- shared Zod step config schemas

### Implementation Tasks

- Add new package scaffolding + exports.
- Refactor API, worker, web, mobile to import from shared package.
- Remove orphan `http` step type across all consumers.

### Test Gate (must pass)

- Typecheck passes in all apps/packages.
- Unit tests for schema parsing and invalid config rejection.
- Existing DAG validation tests pass in web + worker.

### Exit Criteria

- All services compile against shared contracts only.
- No local duplicate enums remain.

### Rollback Plan

- Revert package import migration in one PR rollback.
- Keep old enums behind short-lived fallback branch only if needed.

---

## Phase 2: Dynamic Data Model + CRUD APIs

### Scope

- Add tenant schema tables:
- `collections`, `fields`, `records`, `record_values`, `record_relations`
- Add indexes and constraints from extension plan.
- Add CRUD APIs for collections/fields/records.

### Implementation Tasks

- Update `packages/db/src/tenant/schema.ts`.
- Add drizzle migration under `apps/api/drizzle/tenant/`.
- Implement routes/services/validation for CRUD endpoints.
- Add upsert logic for record values and relation handling.

### Test Gate (must pass)

- Migration test: fresh DB and upgrade path both succeed.
- API integration tests:
- create/list/update/delete collection
- create/list/update/delete fields
- create/list/update/delete records
- `record_values` uniqueness and update behavior validated

### Exit Criteria

- New CRUD endpoints functional with tenant isolation.
- DB constraints enforce integrity under concurrent writes.

### Rollback Plan

- Feature flag API routes if issues appear.
- Leave tables in place if non-breaking; disable write paths until fixed.

---

## Phase 3: Outbox + Trigger Queue Ingestion

### Scope

- Add `outbox_events` table and publisher process.
- Introduce dedicated trigger queue separate from execution queue.
- Ensure record create/update writes outbox rows in same transaction.

### Implementation Tasks

- Add schema + migration for `outbox_events`.
- Implement publisher worker with advisory lock and retries.
- Normalize outbox payload format for trigger dispatcher.
- Add queue config and env wiring.

### Test Gate (must pass)

- Unit tests for publisher state transitions:
- `pending -> published`
- `pending -> failed`
- retry behavior with error capture
- Integration tests:
- record write creates outbox row atomically
- publisher sends queue message and marks row published

### Exit Criteria

- At-least-once delivery semantics demonstrated in tests.
- Trigger queue receives normalized events reliably.

### Rollback Plan

- Disable publisher worker and queue consumer via feature flags.
- Keep outbox writes enabled for replay if safe.

---

## Phase 4: Messaging Package + Send Message (SMS/Email)

### Scope

- Create `packages/messaging` consumed directly by worker.
- Implement SMS and Email adapters with tenant secret resolution.
- Add `communication_logs` table and writes.
- Implement worker `send_message` step for `sms` and `email`.

### Implementation Tasks

- Build messaging interfaces, service layer, and provider adapters.
- Resolve template from `email_templates` and `sms_templates`.
- Enforce `templateId` XOR `body` validation.
- Add idempotency strategy for outbound send attempts.

### Test Gate (must pass)

- Unit tests:
- template interpolation behavior
- provider credential missing errors
- channel routing behavior
- Integration tests:
- worker executes `send_message` and writes `communication_logs`
- tenant secret lookup used (platform creds never touched)

### Exit Criteria

- `send_message` works in workflow worker for SMS + Email.
- Every send attempt creates communication log with status metadata.

### Rollback Plan

- Disable `send_message` for workflows via feature flag.
- Keep package isolated so rollback does not affect API message paths.

---

## Phase 5: Trigger Implementations (Cron/Webhook/Record)

### Scope

- Add `workflow_triggers` table + CRUD APIs.
- Implement EventBridge scheduler integration for `cron` triggers.
- Implement public webhook endpoint with signature + idempotency.
- Implement trigger dispatcher worker from trigger queue to execution queue.

### Implementation Tasks

- Add schema + migration for `workflow_triggers`.
- Add scheduler service wrapper in API.
- Add webhook receiver and trigger matching logic.
- Add dispatcher worker resolving trigger conditions and enqueueing runs.

### Test Gate (must pass)

- API integration tests for trigger CRUD.
- Webhook tests:
- valid signature accepted
- invalid signature rejected
- duplicate idempotency key ignored
- Cron tests with scheduler mock:
- schedule create/update/delete behavior
- Record trigger tests:
- `record.created` and `record.updated` fan out to matching workflows only

### Exit Criteria

- All 4 trigger types can start workflows end-to-end.
- Trigger ingestion does not starve step execution queue.

### Rollback Plan

- Disable specific trigger types independently via feature flags.
- Stop dispatcher consumer while preserving queued events for replay.

---

## Phase 6: New Step Handlers

### Scope

- Add worker execution support for:
- `fetch_data` (internal dynamic model)
- `api_call` (external REST/GraphQL/SOAP)
- `loop_records`
- `create_record`
- `update_record`
- `log_event`
- Expand `condition` operators.

### Implementation Tasks

- Extend shared schemas and worker step executor switch.
- Add dedicated handlers with typed inputs/outputs.
- Add timeout/retry behavior for `api_call`.
- Add structured logs and step output persistence.

### Test Gate (must pass)

- Unit tests for each step handler.
- Worker suite coverage for branching and loop behavior.
- E2E scenario:
- trigger -> fetch data -> condition -> loop -> update/create -> log event

### Exit Criteria

- New step types are executable and validated at API boundary.
- Step failures are observable and recoverable.

### Rollback Plan

- Gate new step types in validator and UI picker.
- Keep existing step types operational with no schema breakage.

---

## Phase 7: WhatsApp Channel (v2)

### Scope

- Ship WhatsApp as a first-class outbound and inbound channel via two interchangeable providers behind one adapter contract:
  - `cloud_api`: direct Meta Cloud API (Graph API on `graph.facebook.com`).
  - `infobip`: Infobip WhatsApp channel (Tech Provider model, including Embedded Signup).
- Extend the `send_message` step to accept `channel: 'whatsapp'` with `messageType ∈ { text, template, media }`.
- Provision per-tenant webhooks for inbound messages, delivery statuses, quality updates, and (Infobip only) registration status, funnelling all events into the outbox for deduped processing.
- Ship a new `whatsapp_message` workflow trigger, gated by feature flags so the DAG and DB migrations are in place without exposing the channel until a tenant is onboarded.

### Non-Goals

- Building the Embedded Signup UI flow (the schema + share-waba wiring lands here; the UI is a separate track).
- Multi-region routing / least-cost provider selection.
- Template management (creation / approval). Templates are referenced by name + language; authoring remains in Meta Business Manager / Infobip Portal.

### Implementation Tasks

- **`packages/messaging` — adapter layer**
  - Add `adapters/whatsapp/{types,errors,index}.ts` defining `WhatsAppAdapter`, `WhatsAppProvider = 'cloud_api' | 'infobip'`, `WhatsAppTenantConfig` (discriminated by `provider`), `SendTextInput | SendTemplateInput | SendMediaInput`, and `SendResult`.
  - Implement `cloud-api/adapter.ts` + `infobip/adapter.ts` with per-provider `request-builder.ts`, `response-mapper.ts`, and `webhook.ts` modules.
  - Add `resolveWhatsAppAdapter(cfg, deps)` factory and a `WhatsappChannelAdapter` bridge that implements `MessagingAdapter<TenantWhatsappCredentials>`. The bridge exposes `sendDirective(directive, credentials)` as the sole worker entrypoint; the inherited `send()` method throws to prevent accidental routing through the email/SMS path (which would strip WhatsApp-specific fields).
  - Map provider errors onto a shared `WhatsAppErrorCode` union (`RATE_LIMITED`, `UPSTREAM_5XX`, `ACCESS_TOKEN_INVALID`, `RECIPIENT_NOT_ON_WHATSAPP`, `OUTSIDE_24H_WINDOW`, `TEMPLATE_NOT_APPROVED`, `TEMPLATE_PARAM_MISMATCH`, `INVALID_PHONE`, …) with an `isRetryable(code)` helper; convert to `MessagingAdapterError` at the bridge boundary.

- **`packages/workflow-contracts` — DAG surface**
  - Extend the `send_message` schema to accept `channel: 'whatsapp'` with a `superRefine` enforcing the three `messageType` shapes (`text` requires `body`; `template` requires `templateName` + `languageCode` and accepts numbered `variables`; `media` requires `mediaType` + `mediaUrl`).
  - Add `whatsapp_message` to `TRIGGER_TYPES` and wire the corresponding `workflowTriggers` config schema (filters by `direction`, `messageType`, and optional `fromAddress` / `toAddress`).

- **Tenant secrets & feature flags**
  - Secret key convention: `messaging.whatsapp.{cloud_api|infobip}.{field}` plus a provider selector `messaging.whatsapp.provider`. All secrets are AES-encrypted in the control DB `tenantSecrets` table and resolved via the worker's `runtime.resolveSecret(key)` / API's `resolveTenantSecret`.
  - Cloud API keys: `wabaId`, `phoneNumberId`, `displayPhoneNumber`, `businessToken`, `webhookVerifyToken`, `appSecret`, `graphApiVersion` (default `v20.0`).
  - Infobip keys: `baseUrl`, `apiKey`, `sender`, `wabaId`, `phoneNumberId`, `webhookSecret`.
  - Environment flags (all default **false**): `FEATURE_WHATSAPP_ENABLED`, `FEATURE_WHATSAPP_PROVIDER_CLOUD_API`, `FEATURE_WHATSAPP_PROVIDER_INFOBIP`, plus `WHATSAPP_CLOUD_API_GRAPH_VERSION`.

- **Tenant DB schema (migration `0009_whatsapp_channel`)**
  - Add `provider text` column to `communication_logs` (+ channel/provider index).
  - Create enums `whatsapp_provider` and `whatsapp_channel_status`.
  - Create `whatsapp_channel_state` (provider/WABA/phone/verified name/quality/status/last error/last sync) with unique `(provider, phoneNumberId)`.
  - Create `whatsapp_inbound_events` (provider, wamid, kind, phone/WABA, from/to, direction, messageType, status, payload, FK → `outbox_events` set-null) with unique `(provider, wamid)` for dedupe.
  - Append `'whatsapp_message'` to the existing `workflow_trigger_type` enum.

- **Worker — `send_message` branch**
  - Extend `SendMessageConfig` to carry `messageType`, `templateName`, `languageCode`, `variables`, `mediaType`, `mediaUrl`, `caption`, `filename`.
  - On `channel === 'whatsapp'`, load tenant credentials via `resolveSecret`, construct a `WhatsAppSendDirective` (inputs carry `to` + idempotency key), call `deps.whatsappAdapter.sendDirective(directive, credentials)`, and write a `communication_logs` row with `provider`, `messageType`, and `whatsappCode` metadata. Propagate `retryable` from `MessagingAdapterError` onto the step result.
  - Return `TENANT_NOT_CONFIGURED` when the provider secret is absent; return `INVALID_CONFIG` when a directive fails messageType-specific validation.

- **API — webhook routes (gated by `env.whatsapp.enabled`)**
  - Mount `whatsappWebhooksRouter` at `/integrations/whatsapp/*`; the feature-flag guard returns 404 when disabled so the surface area is invisible in production until explicitly turned on.
  - `GET  /cloud-api/webhook?tenantId=...` — echoes `hub.challenge` when `verifyCloudApiChallenge` succeeds (token + mode match), else 403.
  - `POST /cloud-api/webhook` — raw body (`express.raw({ type: '*/*', limit: '1mb' })`) for HMAC verification. Resolve tenant by looking up `phone_number_id` in `whatsapp_channel_state` (Phase 8 will add a cache; the current O(n) scan is acknowledged). Verify `X-Hub-Signature-256` via `verifyCloudApiSignature`, normalise via `normaliseCloudApiEvents`, persist with dedupe.
  - `POST /infobip/webhook?tenantId=...` — raw body, verify via `verifyInfobipSignature`. Try `extractRegistrationPayload` first — on match, upsert `whatsapp_channel_state` (`onConflictDoUpdate` on `(provider, phoneNumberId)`) with the latest registration status; otherwise normalise events and persist.
  - `persistEventWithDedupe(db, provider, event)` runs in a transaction: insert an `outbox_events` row (`eventType='whatsapp.message'`, `aggregateType='whatsapp_event'`, random-UUID `aggregateId`, normalised event as `payloadJson`) and insert `whatsapp_inbound_events` with unique `(provider, wamid)` dedupe. Events without a native wamid (e.g. quality updates) get a synthetic `${kind}:${uuid}` wamid so the unique constraint still applies and retries dedupe.

### Test Gate (must pass)

- **Messaging package (`pnpm --filter @neon-monorepo/messaging test`)**
  - Cloud API request builders (text/template/media) and `mapCloudApiError` code table (`130429` → RATE_LIMITED/retryable, `190` → ACCESS_TOKEN_INVALID/non-retryable, `5xx` → UPSTREAM_5XX/retryable).
  - Cloud API webhook `verifyChallenge`, `verifySignature` (timing-safe; rejects tampered body), `normaliseCloudApiEvents` for inbound and outbound.
  - Infobip request builders (numeric placeholder sort) and `mapInfobipError` code table (401, 429, 5xx, `NUMBER_NOT_ON_WHATSAPP`).
  - Infobip webhook signature verifier (accepts `sha256=` prefix), `normaliseInfobipEvents` (inbound/status), `extractRegistrationPayload` (FINISHED/FAILED/ignores message payloads).
  - Adapter factory dispatch (`resolveWhatsAppAdapter` + `WhatsappChannelAdapter.sendDirective` by `messageType`) and `WhatsAppError` → `MessagingAdapterError` mapping.

- **Worker (`pnpm --filter @neon-monorepo/worker test`)**
  - `send_message` + `channel: 'whatsapp'` happy path through a stubbed `WhatsappChannelAdapter` for both providers.
  - Template variable interpolation pulling from both explicit `variables` and `context`.
  - `TENANT_NOT_CONFIGURED` when provider secret missing.
  - Retryable `MessagingAdapterError` propagates to the step result and the `communication_logs` failed row.

- **Contracts**
  - `TRIGGER_TYPES` baseline assertion updated to include `whatsapp_message`; existing send_message tests unchanged.

### Exit Criteria

- Outbound WhatsApp send works end-to-end via either provider, with the provider selection driven purely by the tenant's `messaging.whatsapp.provider` secret (no worker/config branching at the DAG level).
- Inbound messages and delivery statuses land in `outbox_events` exactly once under retry, and the `whatsapp_message` trigger can fan out follow-up workflows.
- `whatsapp_channel_state` tracks provisioning status (especially for Infobip's multi-step registration), so operators can diagnose a blocked tenant without grepping logs.
- All feature flags default **false** in every environment; enabling them is a deliberate per-environment action.

### Rollback Plan

- Flip `FEATURE_WHATSAPP_ENABLED=false` — route surface disappears (404) and the worker branch refuses to load credentials. Email/SMS paths are untouched.
- For a hot regression, additionally disable one provider via `FEATURE_WHATSAPP_PROVIDER_CLOUD_API=false` / `FEATURE_WHATSAPP_PROVIDER_INFOBIP=false`; tenants on the disabled provider fail with `TENANT_NOT_CONFIGURED` rather than silently routing to the other provider.
- Migration is additive (new tables + new enum values + new nullable column) so no schema rollback is required to disable the channel.

---

## Phase 8: Hardening and Production Readiness

Status: **Complete** — per-tenant messaging rate limiter, WhatsApp phone-number → tenant cache, SQS queue-depth + DLQ monitor helpers, pure scheduler reconciler (`computeReconciliation` + `reconcileSchedules`), OTel spans wrapping every worker step, and the production runbook (`docs/operations/workflow-runbook.md`). See `/memories/repo/workflow-phase-8-hardening.md` for the full deliverable list. Remaining follow-ups (Redis-backed limiter, real EventBridge adapter, automated drift remediation, load/chaos harness) are explicitly deferred.

### Scope

- Enforce quotas, idempotency, observability, and operational safety.
- Validate performance and failure-mode handling.

### Implementation Tasks

- Add per-tenant send rate limits (Redis counters).
- Add DLQ policies and dashboards for trigger/execution queues.
- Add OpenTelemetry spans for outbox/publisher/dispatcher/new steps.
- Add reconciler job for EventBridge vs DB drift.
- Finalize runbooks and on-call playbooks.

### Test Gate (must pass)

- Load tests for trigger burst and workflow execution concurrency.
- Chaos tests:
- queue unavailable
- provider timeout
- partial downstream failures
- Recovery and replay procedure validated in staging.

### Exit Criteria

- SLO/SLA thresholds met in staging.
- Production checklist signed off by platform + operations.

### Rollback Plan

- Controlled feature disable by trigger type and channel.
- Replay strategy documented and validated.

---

## 4. CI/CD and Release Gates

## Required Checks per Phase

- Lint + typecheck across monorepo.
- Unit and integration tests for touched apps/packages.
- Migration validation on empty and existing tenant database.
- Security checks for secrets handling and webhook signature paths.

## Promotion Path

1. Local dev + targeted suites
2. PR CI full checks
3. Staging deploy + E2E validation
4. Production canary (feature flags)
5. Full production enablement

## 5. Test Matrix (Minimum)

| Capability | Unit | Integration | E2E | Perf/Load |
| --- | --- | --- | --- | --- |
| Shared workflow contracts | Yes | Yes | N/A | N/A |
| Dynamic data model CRUD | Yes | Yes | Yes | Optional |
| Outbox publisher | Yes | Yes | Yes | Yes |
| Trigger dispatcher | Yes | Yes | Yes | Yes |
| Cron trigger | Yes (mock scheduler) | Yes | Yes | Optional |
| Webhook trigger | Yes | Yes | Yes | Optional |
| Record triggers | Yes | Yes | Yes | Yes |
| `send_message` SMS/Email | Yes | Yes | Yes | Optional |
| WhatsApp send | Yes | Yes | Yes | Optional |
| New step handlers | Yes | Yes | Yes | Optional |

## 6. Definition of Done (Project Level)

- All V1 acceptance criteria from extension plan are met.
- All phase test gates are green in CI and staging.
- Feature flags allow gradual rollout and safe rollback.
- Operational dashboards, alerts, and runbooks are complete.
- No known contract drift between API, worker, web, mobile.

## 7. Suggested Timeline (Example)

- Week 1: Phase 0-1
- Week 2-3: Phase 2
- Week 3-4: Phase 3
- Week 4-5: Phase 4
- Week 5-6: Phase 5
- Week 6-7: Phase 6
- Week 7-8: Phase 7
- Week 8-9: Phase 8 + production rollout

Adjust by team size and parallelization capacity.

## 8. Immediate Next Actions

1. Create implementation tracking tickets per phase and test gate.
2. Start with Phase 1 contract package and migration PR template.
3. Prepare staging queue and EventBridge mock/test harness before Phase 3.
4. Define canary rollout plan for triggers and message channels.
