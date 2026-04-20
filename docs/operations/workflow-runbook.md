# Workflow Runbook — Phase 8 Production Readiness

Scope: on-call playbook for the workflow trigger → dispatcher → execution
pipeline introduced by WORKFLOW_IMPLEMENTATION_PLAN.md Phases 1-8. This
document assumes familiarity with `docs/WORKFLOW_EXTENSION_PLAN.md` and the
per-phase notes in `/memories/repo/workflow-phase-*.md`.

## 1. Architecture Recap

```
                 ┌────────────┐
 Triggers ───────▶  API / DB  ├───▶ outbox_events ───▶ outbox-publisher
 (cron,webhook,  └────────────┘                             │
  record,        ┌────────────┐                             ▼
  whatsapp)      │  EventBridge├────▶   SQS trigger queue   │
                 └────────────┘                │            │
                                               ▼            │
                                       trigger-dispatcher   │
                                               │            │
                                               ▼            │
                                       SQS workflow queue ◀─┘
                                               │
                                               ▼
                                         worker (send_message,
                                         ai_agent, fetch_data, …)
                                               │
                                               ▼
                                      providers (Resend, BulkSMS,
                                      WhatsApp Cloud API, Infobip, etc.)
```

Hot-path SLOs (staging baseline — revise after prod burn-in):

| Signal                                              | Target    |
| --------------------------------------------------- | --------- |
| Outbox publisher tick → SQS enqueue                 | p95 < 2 s |
| Trigger dispatcher → workflow queue enqueue        | p95 < 1 s |
| `send_message` step execution (email/sms)           | p95 < 3 s |
| `send_message` step execution (whatsapp cloud_api)  | p95 < 4 s |

## 2. Feature Flags

All Phase 5-8 features ship behind environment flags. Flip to **disabled**
for a fast rollback without redeploy.

| Flag                                             | Default  | Effect when disabled                                    |
| ------------------------------------------------ | -------- | ------------------------------------------------------- |
| `FEATURE_WHATSAPP_ENABLED`                       | `false`  | `/integrations/whatsapp/*` returns 404; worker branch refuses. |
| `FEATURE_WHATSAPP_PROVIDER_CLOUD_API`            | `false`  | Cloud API handshake + POST route 404.                    |
| `FEATURE_WHATSAPP_PROVIDER_INFOBIP`              | `false`  | Infobip POST route 404.                                   |
| `SCHEDULER_ENABLED`                              | `false`  | `LoggingSchedulerAdapter` — cron triggers do not fire.    |
| `MESSAGING_RATE_LIMIT_ENABLED`                   | `true`   | Rate limiter installed as a no-op (sends uncapped).       |
| `AI_AGENT_ROLLOUT_PERCENT`                       | `100`    | Gate `ai_agent` by tenant-id hash bucket.                 |

## 3. Quotas & Rate Limits

The worker applies a fixed-window limiter per `(tenantId, channel)` pair in
`executeSendMessageStep`. When breached the step fails with
`RATE_LIMITED` and writes a `failed` `communication_logs` row tagged
`stage=rate_limit`.

- Tuning: `MESSAGING_RATE_LIMIT_PER_WINDOW` (default 60),
  `MESSAGING_RATE_LIMIT_WINDOW_MS` (default 60 000).
- Scope: process-local today. When running > 1 worker replica, expect the
  effective limit to be `N * limit`. The Redis-backed variant (issue TBD)
  gives exact multi-replica accounting.
- Alert recipe: query `communication_logs` for
  `error_code = 'RATE_LIMITED'` grouped by `tenant_id, channel` in the
  last 5 min. A sustained stream points at a stuck workflow loop.

## 4. Queue Health

Use `getQueueDepth` from `@neon-monorepo/sqs` to poll SQS queue
attributes. Recommended alert thresholds (review after observing
production traffic):

| Queue                                           | Backlog alert | DLQ alert |
| ----------------------------------------------- | ------------- | --------- |
| `SQS_WORKFLOW_QUEUE_URL` (step execution)       | > 500         | ≥ 1       |
| `SQS_WORKFLOW_TRIGGER_QUEUE_URL` (dispatcher)   | > 200         | ≥ 1       |

Any DLQ entry is a bug — our retry policy should only move messages to
DLQ after `OUTBOX_MAX_ATTEMPTS` exhaustion (publisher) or the SQS
`maxReceiveCount` threshold (consumers). Replay procedure: use
`aws sqs receive-message` to inspect the payload, fix the underlying
issue, then `send-message` back onto the primary queue and
`delete-message` from the DLQ.

## 5. Scheduler Drift

Cron triggers are stored in `workflow_triggers` and provisioned onto
EventBridge Scheduler. The two can drift when the scheduler API is
flaky mid-transaction. Use `reconcileSchedules` from
`apps/api/src/services/scheduler/scheduler-reconciler.service.ts` to
produce a `ReconciliationReport` — run on a 10-minute cron in production.

- `missing` (in DB, not in scheduler): re-run the trigger's
  `createSchedule` call. Tenant's cron has not been firing.
- `orphaned` (in scheduler, not in DB): `deleteSchedule(name)`. Usually
  caused by a failed API delete that did not compensate.
- `drifted` (expression or enabled mismatch): call `updateSchedule` with
  the DB-side values — DB is the source of truth.

## 6. WhatsApp Operations

### Webhook tenant resolution
Cloud API webhooks are resolved via a process-local TTL cache keyed on
`phone_number_id`. Misses fall back to the per-tenant DB scan; both
positive and negative lookups are cached to avoid retry storms for
unknown numbers.

- TTL default: 5 min. Cache entries auto-refresh after that window.
- Manual invalidation: restart the API pod, or call
  `whatsappTenantCache.invalidate(phoneNumberId)` via a one-off script.
- Signs of a stale cache: incoming webhook 404s for a tenant whose
  `whatsapp_channel_state` was just updated.

### Provider rotation
Tenants pick a provider via the `messaging.whatsapp.provider` secret
(`cloud_api` or `infobip`). No worker deploy is needed to switch a
tenant between providers — update the secret and let the next
`send_message` step pick it up.

## 7. Outbox Dead Rows

Rows parked in `outbox_events` with `status='failed'` are the canonical
signal for downstream provider failures (SQS send failures past
`OUTBOX_MAX_ATTEMPTS`). Investigate the `error_message` column, fix the
underlying cause, then:

```sql
UPDATE outbox_events
   SET status = 'pending', attempts = 0, error_message = NULL
 WHERE id = $1;
```

The next publisher tick will replay.

## 8. Observability

- **Honeycomb** (workflow steps): filter on
  `service.name = "neon-monorepo-worker"` and span name starting with
  `workflow.step.`. Attributes include `workflow.tenant_id`,
  `workflow.step_type`, and `workflow.step.error_code`.
- **Sentry** (exceptions): errors thrown outside the step envelope — the
  span wrapper catches and reports via `logger.error` + `SpanStatusCode.ERROR`.
- **Loki** (logs): structured pino output; correlate by
  `workflowRunId` / `stepId`.

## 9. Rollback Cheatsheet

| Symptom                                            | Action                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------------ |
| WhatsApp outage / provider meltdown                | Set `FEATURE_WHATSAPP_ENABLED=false`. Email/SMS paths unaffected.         |
| Tenant abuse                                        | Lower `MESSAGING_RATE_LIMIT_PER_WINDOW`; investigate via `communication_logs`. |
| Scheduler sending stale triggers                    | `SCHEDULER_ENABLED=false` halts new fires; run reconciler to clean up.    |
| Outbox backlog spike                                | Increase `OUTBOX_BATCH_SIZE` temporarily; diagnose upstream write burst.  |
| Trigger dispatcher starving execution queue         | Inspect SQS depths with `getQueueDepth`; scale worker replicas.           |

## 10. Production Readiness Checklist

- [ ] All Phase 1-7 tests green in CI.
- [ ] Phase 8 unit tests green (`rate-limit`, `tenant-cache`,
      `queue-metrics`, `scheduler-reconciler`).
- [ ] Feature flags audited for prod env — WhatsApp stays **off** until a
      tenant is explicitly onboarded.
- [ ] Scheduler reconciler wired to a 10-min cron in production.
- [ ] Alerts configured for DLQ ≥ 1 on both workflow + trigger queues.
- [ ] Rate-limit dashboard shows non-zero traffic and zero
      `RATE_LIMITED` under normal load.
- [ ] Runbook reviewed by platform + on-call rotation.
