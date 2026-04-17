# Neon Multi-Tenant Monorepo Template

## Overview

This repository is a Turborepo + pnpm workspace for building a multi-tenant SaaS stack with database-per-tenant isolation.

Main building blocks:
- API: Express + Drizzle + Neon + BullMQ workers
- Web: TanStack Router + HeroUI v3 React
- Mobile: Expo Router + HeroUI Native
- Shared packages: `@neon-monorepo/db` (schemas + DB clients) and `@neon-monorepo/sqs` (workflow queue)

## Current App Status

What is implemented now:
- API has full auth lifecycle (register/login/refresh/logout/logout-all/forgot-password/reset-password), tenant context endpoints, tenant provisioning, and tenant schema migration jobs.
- Queue-backed BullMQ workers run inside the API process for tenant provisioning, schema migration, email (Resend), and SMS (BulkSMS).
- SQS workflow worker (`apps/worker`) executes DAG-based workflows with condition branching, parallel fan-out, delays, and AI agent steps.
- Web app has working auth screens, dashboard route, and workflow management UI.
- Mobile app has auth screens and a shared `ApiClient` backed by OS keychain token storage.

Current default routing behavior:
- Web index route `/` redirects to `/auth/login`.
- Mobile index route `/` redirects to `/login`.

## Monorepo Structure

```text
apps/
  api/      # Express API, queues, BullMQ workers
  web/      # TanStack Router SPA (port 3000)
  mobile/   # Expo Router app (iOS/Android)
  worker/   # SQS workflow execution worker
packages/
  db/                # Drizzle schemas + control/tenant DB client factories
  sqs/               # AWS SQS client + WorkflowStepMessage types
  eslint-config/     # Shared lint config
  typescript-config/ # Shared tsconfig bases
docs/
  ...                # Design docs and contributor docs
```

## Quick Start

### Prerequisites

- Node.js 20+
- pnpm 9+
- Docker (for Redis)
- Neon API key + control database URL

### 1) Install dependencies

```bash
pnpm install
```

### 2) Configure environment

```bash
cp .env.example .env
```

Required values:
- `NEON_API_KEY`
- `CONTROL_DB_URL`
- `TENANT_CONN_ENCRYPTION_KEY` — 64 hex chars (32 bytes), generate with `openssl rand -hex 32`
- `JWT_ACCESS_SECRET` — generate with `openssl rand -hex 32`
- `RESEND_API_KEY` + `RESEND_FROM_EMAIL`
- `BULKSMS_TOKEN_ID` + `BULKSMS_TOKEN_SECRET`
- `SQS_WORKFLOW_QUEUE_URL`

AI agent enablement and quotas are configured per tenant in control DB (`tenants.ai_agent_enabled`, `tenants.ai_agent_max_runs_per_hour`, `tenants.ai_agent_max_tool_calls_per_hour`).

Optional:
- `JWT_ACCESS_EXPIRY` (default `15m`)
- `JWT_REFRESH_EXPIRY` (default `30d`)
- `APP_NAME`, `PORT` (default `4000`), `APP_URL`

### 3) Start Redis

```bash
docker-compose up -d
```

### 4) Start development processes

Run independently:

```bash
pnpm dev:api
pnpm dev:worker:provision
pnpm dev:worker:migrate
pnpm dev:worker:execute
pnpm dev:web
pnpm dev:mobile
```

Or run all at once (automatically runs control DB migrations before starting):

```bash
pnpm dev:all
```

## Runtime Configuration

- API env loader: `apps/api/src/config/env.ts` (reads root `.env`)
- Web API base URL: `apps/web/src/config/env.ts` (`VITE_API_BASE_URL`)
- Mobile API base URL: `apps/mobile/src/config/env.ts` (`EXPO_PUBLIC_API_BASE_URL`)

Default local API URL is `http://localhost:4000`.

## Authentication and Tenant Context

API auth includes email/password login with access + refresh tokens.

Core flow:
1. `POST /auth/register`
2. `POST /auth/login`
3. `POST /auth/refresh`
4. `POST /auth/logout`
5. `POST /auth/logout-all`

Tenant-scoped routes require `Authorization: Bearer <access_token>` and `x-tenant-id: <externalOrgId>` header. The tenant middleware resolves membership, decrypts the tenant DB connection string, and attaches role + permissions to the request.

## High-Level API Surface

| Method | Path | Description |
| --- | --- | --- |
| GET | /health | Health status and Redis connectivity |
| POST | /auth/register | Register user, auto-provision default tenant |
| POST | /auth/login | Login and issue access + refresh token pair |
| POST | /auth/refresh | Rotate refresh token and return new pair |
| GET | /auth/me | Return current user + resolved tenant context |
| POST | /auth/logout | Revoke current session |
| POST | /auth/logout-all | Revoke all sessions for current user |
| POST | /auth/forgot-password | Send password reset email |
| POST | /auth/reset-password | Complete password reset with token |
| POST | /tenants | Queue tenant provisioning (202 Accepted) |
| GET | /tenants/current | Return current tenant context, role, permissions |
| GET | /tenants/events | Tenant event log |
| POST | /tenants/migrate | Queue tenant schema migration (requires `projects:update`) |
| GET | /workflows | List workflows (tenant-scoped) |
| POST | /workflows | Create workflow |
| GET | /workflows/:id | Get workflow |
| PATCH | /workflows/:id | Update workflow |
| DELETE | /workflows/:id | Soft-delete workflow |
| GET | /workflows/:id/versions | List versions |
| POST | /workflows/:id/versions | Create version |
| POST | /workflows/:id/versions/:vId/publish | Publish a version |
| POST | /workflows/:id/trigger | Trigger a workflow run |
| GET | /workflows/:id/runs | List runs |
| GET | /workflows/:id/runs/:runId | Get run |
| GET | /workflows/:id/runs/:runId/steps | Get step runs |
| GET | /workflows/:id/runs/:runId/logs | Get step run logs |
| POST | /workflows/:id/runs/:runId/cancel | Cancel a run |
| GET | /api/secrets | List tenant secret keys (no plaintext values) |
| POST | /api/secrets | Create/rotate tenant secret |
| DELETE | /api/secrets/:key | Delete tenant secret |

## Root Scripts

| Script | Description |
| --- | --- |
| `pnpm dev` | Run workspace dev tasks via Turbo |
| `pnpm dev:all` | Run API, all BullMQ workers, SQS worker, web, and mobile concurrently |
| `pnpm dev:api` | Start API (port 4000) |
| `pnpm dev:worker:provision` | Start BullMQ tenant provision worker |
| `pnpm dev:worker:migrate` | Start BullMQ schema migration worker |
| `pnpm dev:worker:execute` | Start SQS workflow execution worker |
| `pnpm dev:web` | Start web app (port 3000) |
| `pnpm dev:mobile` | Start Expo dev server |
| `pnpm benchmark:ai-load` | Run multi-process AI workflow load benchmark |
| `pnpm db:migrate:control` | Run Drizzle migrations on the control DB |
| `pnpm build` | Build all workspaces |
| `pnpm lint` | Lint all workspaces |
| `pnpm check-types` | Type check all workspaces |

## AI Workflow Load Testing

Use this benchmark to stress the AI workflow engine with real Node.js processes and configurable concurrency.

Default run (mocked AI API, no external calls):

```bash
pnpm benchmark:ai-load
```

This starts multiple child processes, each executing real `ai_agent` workflow step logic through the worker engine, then prints throughput and latency metrics.

Common tuning variables:

- `LOAD_PROCESSES` (default `4`)
- `LOAD_WORKFLOWS_PER_PROCESS` (default `250`)
- `LOAD_CONCURRENCY_PER_PROCESS` (default `20`)
- `LOAD_MOCK_AI` (`1` by default, set `0` for real provider calls)
- `LOAD_MOCK_AI_LATENCY_MS` (default `40`)
- `LOAD_STEP_TIMEOUT_MS` (default `15000`)
- `LOAD_MODEL` (default `gpt-4o-mini`)
- `LOAD_PROMPT_SIZE` (default `256`)

Example high-volume dry run:

```bash
LOAD_PROCESSES=8 \
LOAD_WORKFLOWS_PER_PROCESS=1000 \
LOAD_CONCURRENCY_PER_PROCESS=50 \
LOAD_MOCK_AI=1 \
pnpm benchmark:ai-load
```

Example run against real AI API:

```bash
OPENAI_API_KEY=your_key \
LOAD_MOCK_AI=0 \
LOAD_PROCESSES=4 \
LOAD_WORKFLOWS_PER_PROCESS=200 \
pnpm benchmark:ai-load
```

Output includes:

- Completed and failed workflow counts
- Success rate
- Total duration
- Throughput (workflows/second)
- p50, p95, p99, and max step latency

## Documentation For AI Agents and Contributors

- [docs/README.md](docs/README.md)
- [docs/architecture/architecture.md](docs/architecture/architecture.md)
- [docs/ai-agent/guides/setup-guide.md](docs/ai-agent/guides/setup-guide.md)
- [docs/ai-agent/guides/feature-development-playbook.md](docs/ai-agent/guides/feature-development-playbook.md)
- [docs/design/heroui-web-design-principles.md](docs/design/heroui-web-design-principles.md)
- [docs/design/heroui-mobile-design-principles.md](docs/design/heroui-mobile-design-principles.md)

These docs explain:
- Full system architecture and data flow
- How to bootstrap and validate local setup
- Where key architecture boundaries are
- How to add features with existing patterns and minimal regressions

## Development Best Practices (Project-Specific)

1. Keep features modular by domain instead of adding large mixed files.
2. Preserve control-plane and tenant-plane data boundaries (schemas live in `packages/db`).
3. Each app maintains its own API client under `src/lib/api` — update both web and mobile if endpoint contracts change.
4. Use BullMQ queues/workers for infra-level async work (provisioning, migrations, email, SMS).
5. Use SQS + `apps/worker` for workflow step execution.
6. Run `pnpm lint` and `pnpm check-types` before finishing feature work.
