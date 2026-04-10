# Architecture

## Overview

This is a **pnpm monorepo** orchestrated by Turborepo. It ships four deployable applications and four shared internal packages. The central architectural theme is **database-per-tenant multi-tenancy** backed by [Neon](https://neon.tech) serverless Postgres, combined with a DAG-based workflow execution engine driven by AWS SQS.

---

## Repository Structure

```
monorepo-template/
├── apps/
│   ├── api/       Express REST API (Node.js)
│   ├── web/       React SPA (TanStack Router + HeroUI v3)
│   ├── mobile/    React Native / Expo (HeroUI Native)
│   └── worker/    SQS workflow execution worker (Node.js)
├── packages/
│   ├── db/                Drizzle ORM schemas + DB client factories
│   ├── sqs/               AWS SQS client + message type definitions
│   ├── eslint-config/     Shared ESLint config
│   └── typescript-config/ Shared tsconfig bases
├── scripts/               Dev utility scripts
├── docker-compose.yml     Local Redis
└── turbo.json             Turborepo task graph
```

`pnpm-workspace.yaml` registers both `apps/*` and `packages/*` as workspace packages. Turborepo's `build` task respects inter-package dependencies via `dependsOn: ["^build"]`, so `@neon-monorepo/db` and `@neon-monorepo/sqs` are always built before the apps that consume them.

---

## Applications

### `apps/api` — REST API

**Stack:** Express 5, Drizzle ORM, BullMQ, pino, Zod, tsup  
**Entry point:** `src/index.ts` → `createApp()` in `src/app.ts`

The API is an Express server that serves as the single backend for both the web and mobile clients. On startup it validates required environment variables, pings Redis, then begins listening.

#### Route Structure

| Prefix | File | Auth Required |
|---|---|---|
| `GET /health` | `routes/health.ts` | No |
| `POST /auth/*` | `routes/auth.ts` | Mixed (see below) |
| `POST /tenants` | `routes/tenants.ts` | No (header-gated) |
| `GET /tenants/*` | `routes/tenants.ts` | `authMiddleware` + `tenantMiddleware` |
| `* /workflows/*` | `routes/workflows.ts` | `authMiddleware` + `tenantMiddleware` |

#### Auth Routes (`/auth`)

- `POST /auth/register` — creates a user, creates a default tenant, enqueues provisioning
- `POST /auth/login` — returns `accessToken` + `refreshToken` + tenant context
- `POST /auth/refresh` — exchanges refresh token for new access token
- `GET  /auth/me` — returns current user + resolved tenant context
- `POST /auth/logout` — revokes the refresh token session
- `POST /auth/forgot-password` / `POST /auth/reset-password` — email-based reset flow

#### Middleware Chain

Requests to tenant-scoped routes pass through three layers:

```
Request
  └─ authMiddleware
       Reads Bearer token, calls verifyAccessToken(), attaches req.user
  └─ tenantMiddleware
       Reads x-tenant-id header
       Looks up tenant in control DB
       Verifies user membership
       Decrypts tenant DB connection string
       Resolves tenant DB (LRU-cached)
       Attaches req.tenant, req.tenantDb, req.tenantRole, req.tenantPermissions
  └─ requirePermission('resource:action')   [route-level, optional]
       Checks req.tenantPermissions against required permission string
```

#### Security Middleware (app-level)

- **Helmet** — sets secure HTTP headers
- **CORS** — restricted to `http://localhost:3000` (configure per environment)
- **Rate limiting** — 10 req/15 min on auth routes, 200 req/15 min on API routes
- **pino-http** — structured HTTP request logging with propagated `x-request-id`

---

### `apps/web` — React SPA

**Stack:** React 19, TanStack Router, HeroUI v3, Tailwind CSS v4, Vite  
**Dev port:** `3000`

File-based routing under `src/routes/`. Current routes:

- `/` — landing / redirect
- `/dashboard` — authenticated dashboard
- `/auth/login`, `/auth/register` — auth forms

Features are co-located under `src/features/`:
- `auth/` — login / register / session management
- `workflows/` — workflow list and management UI

The API layer lives in `src/lib/api/`. An `ApiClient` class wraps all HTTP calls. It holds the access token in memory and persists the refresh token to `localStorage` via `webTokenStore`. On startup, `initializeSession()` attempts a silent token refresh using any stored refresh token.

---

### `apps/mobile` — React Native / Expo

**Stack:** React Native 0.81, Expo 54, Expo Router v6, HeroUI Native, Uniwind (Tailwind v4 for RN)

File-based routing under `src/app/` via Expo Router. Currently implements the auth feature (`src/features/auth/`).

The API client is the same `ApiClient` class as the web app (identical interface), but token storage uses `expo-secure-store` (`mobileTokenStore`) instead of localStorage — all session tokens are stored in the OS keychain.

---

### `apps/worker` — Workflow Execution Worker

**Stack:** Node.js, AWS SQS, Drizzle ORM, pino

A long-running process that polls an SQS FIFO queue and executes workflow steps. It has no HTTP server.

**Execution loop:**

1. `pollWorkflowMessages()` long-polls SQS (up to 10 messages, 20s wait)
2. For each `WorkflowStepMessage`, `handleWorkflowStepMessage()` is called:
   a. Resolves tenant DB connection string from the control DB (decrypts it)
   b. Loads the `workflowRun` and its `workflowVersion` (DAG definition)
   c. Marks the `stepRun` as `running`
   d. Calls `executeStep()` to run the step
   e. Persists step result and output to the tenant DB
   f. Calls `resolveNextSteps()` on the DAG to find newly unblocked steps
   g. Creates `stepRun` rows for those steps and sends them to SQS as new messages
3. Message is deleted from SQS on success; left in queue for retry on failure (SQS DLQ after max receives)

**Step types supported:**

| Type | Description |
|---|---|
| `trigger` | Initial step; passes workflow input payload into context |
| `delay` | Sleeps for a configured duration |
| `condition` | Evaluates an expression; routes branches via `__skipSteps` output |
| `ai_agent` | Calls an AI model endpoint |
| `http` | Not yet implemented (planned) |

**DAG resolution rules (`dag-resolver.ts`):**

- A step is eligible when all its `dependsOn` steps are `completed`
- If any dependency is `failed` or `skipped`, the downstream step is also `skipped`
- Condition steps output a `__skipSteps` array to block specific branches

---

## Packages

### `@neon-monorepo/db`

The single source of truth for all database schemas and connection factories. Apps never call Neon or Drizzle directly — they use this package.

**Exports:**

- `createControlDb(url)` → singleton-style Drizzle client for the control DB
- `getTenantDb(connString, tenantId)` → LRU-cached Drizzle client for a tenant DB (500 entries, 60s TTL)
- `invalidateTenantDb(tenantId)` → evicts a tenant from the LRU cache (called after schema migration)
- `controlSchema` / `tenantSchema` — re-exported namespaces for use in queries

**Control DB schema** (tables stored in the single shared Neon project):

| Table | Purpose |
|---|---|
| `tenants` | Registered tenants; status lifecycle: `provisioning → active → suspended → deleting → deleted` (or `migration_pending`) |
| `tenant_projects` | Maps a tenant to its Neon project; stores encrypted connection string (AES-256-GCM: `encrypted_conn_string`, `conn_string_iv`, `conn_string_tag`) and `schema_version` |
| `tenant_events` | Audit log of provisioning and migration events |
| `users` | Platform user accounts (email + bcrypt password hash) |
| `sessions` | Refresh token sessions (hashed, with expiry and revocation) |
| `password_reset_tokens` | Short-lived (30 min) SHA-256-hashed reset tokens |
| `user_tenants` | Many-to-many user ↔ tenant membership with `role` (owner / admin / member) |
| `email_templates` | System email templates (keyed by `template_key` + `locale`) |
| `sms_templates` | System SMS templates |

**Tenant DB schema** (one instance per tenant Neon project):

| Table | Purpose |
|---|---|
| `projects` | Domain-level projects (tenant-scoped) |
| `email_templates` | Tenant-overridable email templates |
| `sms_templates` | Tenant-overridable SMS templates |
| `workflows` | Workflow definitions (`draft / active / archived`) |
| `workflow_versions` | Versioned DAG snapshots (JSON) for a workflow; one can be `published` |
| `workflow_runs` | Individual workflow executions with status and trigger type |
| `workflow_step_runs` | Per-step execution records with status, output, and log |

---

### `@neon-monorepo/sqs`

Thin wrapper around `@aws-sdk/client-sqs`.

- `getSQSClient(region?)` — lazy singleton `SQSClient`; picks up `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` from env if present
- `sendWorkflowStepMessage(msg, queueUrl)` — sends a single `WorkflowStepMessage` with `MessageGroupId = tenantId` (FIFO fairness)
- `sendWorkflowStepMessagesBatch(msgs, queueUrl)` — batches into groups of 10 (SQS limit) and sends in parallel
- `WorkflowStepMessage` type: `{ tenantId, workflowRunId, stepKey, stepType, attempt, context, delaySeconds? }`

---

### `@neon-monorepo/eslint-config` / `@neon-monorepo/typescript-config`

Shared lint and TypeScript configuration packages consumed by all apps and packages as dev dependencies.

---

## Multi-Tenancy Model

This system uses **database-per-tenant isolation**. Each tenant gets a dedicated Neon Postgres project. The control DB acts as a registry and directory.

### Tenant Provisioning Flow

```
POST /tenants
  │
  ├─ Insert tenant (status: provisioning) into control DB
  ├─ Enqueue BullMQ job: tenant-provision
  └─ Return 202 Accepted

BullMQ Worker (tenant-provision.worker.ts, runs inside api process)
  │
  ├─ Call Neon API → create new Postgres project
  ├─ Run Drizzle migrations on new tenant DB
  ├─ Encrypt connection URI (AES-256-GCM)
  ├─ Insert into tenant_projects
  └─ Update tenant status → active
```

### Tenant Schema Migrations

When the tenant schema changes, all tenant DBs must be migrated. This is handled by the `schema-migrate.worker.ts` BullMQ worker (triggered via `POST /tenants/migrate`):

1. Query all active tenants from the control DB
2. Run Drizzle migrations on each tenant DB (concurrency: 5)
3. Update `schema_version` in `tenant_projects`
4. Call `invalidateTenantDb(tenantId)` to evict stale LRU entries
5. Log events to `tenant_events`

---

## Authentication & Authorization

### Token Model

| Token | Storage | Lifetime | Transport |
|---|---|---|---|
| Access token (JWT) | In-memory (client) | 15 min | `Authorization: Bearer` header |
| Refresh token | localStorage (web) / SecureStore (mobile) | 30 days | Request body on `/auth/refresh` |

The refresh token itself is never stored — only its SHA-256 hash is persisted in the `sessions` table.

### RBAC Permissions

Three roles, checked per-request by `requirePermission()` / `requireAnyPermission()` middleware:

| Role | Permissions |
|---|---|
| `owner` | `*` (everything) |
| `admin` | `members:*`, `projects:*`, `roles:read/update`, `billing:read`, `tenant:read` |
| `member` | `members:read`, `projects:read`, `roles:read`, `tenant:read` |

Permission strings use `resource:action` format. Wildcards: `*` (global), `resource:*` (resource-scoped).

---

## Workflow Engine

### Workflow Data Model

```
Workflow (tenant DB)
  └─ WorkflowVersion[]  ← versioned DAG snapshots; one is "published"
       └─ WorkflowRun[]  ← one execution per trigger
            └─ WorkflowStepRun[]  ← one row per step per run
```

A `WorkflowDAG` is a JSON object:
```ts
{
  steps: WorkflowStep[],  // each has id, type, dependsOn[], config
  edges?: { from, to }[]  // optional explicit edge list
}
```

### Execution Flow

```
POST /workflows/:id/trigger (API)
  │
  ├─ Resolve published WorkflowVersion
  ├─ Insert WorkflowRun (status: pending)
  ├─ Find initial steps (dependsOn is empty)
  ├─ Insert WorkflowStepRun rows (status: queued)
  └─ Send WorkflowStepMessages to SQS (one per initial step)

SQS FIFO Queue (MessageGroupId = tenantId for per-tenant ordering)

apps/worker polls SQS
  │
  ├─ Load WorkflowRun + WorkflowVersion (DAG)
  ├─ Mark StepRun → running
  ├─ executeStep() → StepExecutionResult
  ├─ Persist result + output to StepRun
  ├─ resolveNextSteps(dag, completedIds, failedIds, skippedIds)
  ├─ Insert new StepRun rows for unblocked steps
  ├─ Send next step messages to SQS
  └─ If isWorkflowComplete() → update WorkflowRun status
```

---

## Infrastructure & Local Dev

| Service | Technology | Config |
|---|---|---|
| Control DB | Neon Postgres (serverless) | `CONTROL_DB_URL` |
| Tenant DBs | Neon Postgres (one project per tenant) | `NEON_API_KEY` to provision |
| Job queues (infra) | BullMQ over Redis | `REDIS_HOST/PORT/PASSWORD` |
| Workflow queues | AWS SQS FIFO | `SQS_WORKFLOW_QUEUE_URL` |
| Email | Resend | `RESEND_API_KEY` |
| SMS | BulkSMS | `BULKSMS_TOKEN_ID/SECRET` |

**Local Redis** is provided by Docker Compose (`docker-compose.yml`). All other services use cloud credentials.

### Dev Scripts

```bash
pnpm dev:all          # starts api, 3 BullMQ workers, worker, web, mobile concurrently
pnpm dev:api          # api only
pnpm dev:web          # web only
pnpm dev:mobile       # mobile / Expo only
pnpm dev:worker:execute   # SQS workflow worker
pnpm dev:worker:provision # BullMQ tenant provision worker
pnpm dev:worker:migrate   # BullMQ schema migrate worker
pnpm db:migrate:control   # run Drizzle migrations on control DB
```

`predev:all` runs `scripts/ensure-env.mjs` (validates `.env` exists) and then runs the control DB migration automatically before starting any process.

---

## Data Flow Summary

```
Client (web / mobile)
  │  JWT Bearer + x-tenant-id header
  ▼
apps/api (Express)
  │  authMiddleware → tenantMiddleware → handler
  │  reads/writes control DB for auth + tenant management
  │  reads/writes tenant DB (via LRU-cached Drizzle client) for domain data
  │  enqueues BullMQ jobs (Redis) for infra tasks
  │  enqueues SQS messages for workflow steps
  │
  ├──► Redis (BullMQ)
  │      └─ tenant-provision.worker.ts  → Neon API → new tenant project
  │      └─ schema-migrate.worker.ts    → runs migrations across all tenant DBs
  │      └─ email.worker.ts             → Resend
  │      └─ sms.worker.ts               → BulkSMS
  │
  └──► AWS SQS FIFO
         └─ apps/worker
              polls + executes DAG steps
              reads/writes tenant DB
              sends next-step messages back to SQS
```
