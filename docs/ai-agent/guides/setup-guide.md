# AI Agent Setup Guide

This guide helps AI agents and new contributors quickly bootstrap the monorepo and verify a healthy local development environment.

## Goal

Provide a repeatable setup flow for:
- Running API + workers + web + mobile
- Validating required infrastructure (Redis + control DB)
- Understanding where to make safe, modular changes

## Stack Snapshot

- Monorepo: Turborepo + pnpm workspaces
- API: Express + Drizzle ORM + Neon Postgres + BullMQ + Redis
- Web: TanStack Router + HeroUI v3 React + Tailwind CSS v4 + Vite
- Mobile: Expo 54 + Expo Router v6 + HeroUI Native + Uniwind
- Workflow worker: Node.js SQS long-poll consumer (`apps/worker`)
- API clients: app-local implementations in web and mobile (`src/lib/api`)
- Shared packages: `@neon-monorepo/db` (schemas + DB factories), `@neon-monorepo/sqs` (SQS client + types)

## Current App Status

- API auth endpoints are implemented and token rotation flow is active.
- Tenant provisioning and schema migration are job-driven via BullMQ queues/workers.
- Email (Resend) and SMS (BulkSMS) workers are scaffolded.
- SQS workflow worker executes DAG steps with condition branching, parallel fan-out, delays, retries, and AI agent steps.
- Web has auth + dashboard + workflow management route flow active.
- Mobile has auth route flow active.
- Entry route behavior is login-first on both clients:
  - Web `/` redirects to `/auth/login`.
  - Mobile `/` redirects to `/login`.

## Workspace Layout

```
apps/api        — Express backend, BullMQ queues + workers
apps/web        — TanStack Router SPA
apps/mobile     — Expo Router mobile app
apps/worker     — SQS workflow execution worker
packages/db     — Drizzle schemas + control/tenant DB client factories
packages/sqs    — AWS SQS client + WorkflowStepMessage types
docs/           — Design principles and process docs
```

## Prerequisites

- Node.js 20+
- pnpm 9+
- Docker (for Redis)
- Neon account + API key

## First-Time Setup

1. Install dependencies.

```bash
pnpm install
```

2. Create environment file.

```bash
cp .env.example .env
```

3. Fill required values in `.env`:
   - `NEON_API_KEY`
   - `CONTROL_DB_URL`
   - `TENANT_CONN_ENCRYPTION_KEY` (64 hex chars — `openssl rand -hex 32`)
   - `JWT_ACCESS_SECRET` (`openssl rand -hex 32`)
   - `RESEND_API_KEY` + `RESEND_FROM_EMAIL`
   - `BULKSMS_TOKEN_ID` + `BULKSMS_TOKEN_SECRET`
   - `SQS_WORKFLOW_QUEUE_URL`

4. Start Redis.

```bash
docker-compose up -d
```

5. Start local services (`predev:all` runs control DB migrations automatically).

```bash
pnpm dev:all
```

Or individually:

```bash
pnpm dev:api
pnpm dev:worker:provision
pnpm dev:worker:migrate
pnpm dev:worker:execute
pnpm dev:web
pnpm dev:mobile
```

## Environment Contract

Root `.env` drives API runtime. Frontend runtimes use app-specific public variables.

- API reads root `.env` via `apps/api/src/config/env.ts`
- Web reads `VITE_API_BASE_URL` in `apps/web/src/config/env.ts`
- Mobile reads `EXPO_PUBLIC_API_BASE_URL` in `apps/mobile/src/config/env.ts`

Recommended local defaults:
- API: `http://localhost:4000`
- Web: `http://localhost:3000`

## Quick Health Verification

1. API health endpoint returns success.

```bash
curl http://localhost:4000/health
```

2. Web app loads and can reach API.
3. Mobile app loads via Expo and can hit API base URL.
4. Redis container is running.

```bash
docker ps
```

## High-Signal Files For AI Agents

### API
- `apps/api/src/app.ts` — middleware and route wiring
- `apps/api/src/routes/` — route-level behavior
- `apps/api/src/workers/` — BullMQ async workers (provision, migrate, email, SMS)
- `apps/api/src/queues/` — BullMQ queue definitions
- `apps/api/src/services/` — business logic (auth context, tenant, workflow trigger)
- `apps/api/src/middleware/` — auth, tenant resolution, permission checks
- `apps/api/src/config/env.ts` — environment config

### Database Schemas (canonical location)
- `packages/db/src/control/schema.ts` — control DB tables (users, tenants, sessions, memberships)
- `packages/db/src/tenant/schema.ts` — tenant DB tables (workflows, runs, steps, projects, templates)
- `packages/db/src/control/index.ts` — `createControlDb()` factory
- `packages/db/src/tenant/index.ts` — `getTenantDb()` LRU-cached factory

### SQS
- `packages/sqs/src/` — SQS client, producer, and `WorkflowStepMessage` type

### Workflow Worker
- `apps/worker/src/index.ts` — main poll + dispatch loop
- `apps/worker/src/sqs/consumer.ts` — SQS long-poll
- `apps/worker/src/engine/execution/dag-resolver.ts` — DAG step resolution logic
- `apps/worker/src/engine/execution/step-executor.ts` — step type handlers

### Clients
- `apps/web/src/lib/api/` — web API client (access token in memory, refresh in localStorage)
- `apps/mobile/src/lib/api/` — mobile API client (refresh token in SecureStore/keychain)
- `apps/web/src/features/` and `apps/mobile/src/features/` — domain feature boundaries

## Safe Change Strategy

1. Start with shared types/contracts if API surface changes.
2. Update API route + validation + service logic.
3. Update web and mobile app API clients if endpoint contract changes.
4. Update web/mobile feature modules that consume the contract.
5. Run lint and type-check before finishing.

## Standard Verification Commands

```bash
pnpm lint
pnpm check-types
pnpm build
```

## Common Pitfalls

- Missing root .env values causes API boot failure.
- Workers not running means async tenant provisioning and schema migration jobs do not complete.
- API contract changes without updating web/mobile app clients can break both frontends.
- Tenant-scoped actions require x-tenant-id context and valid auth tokens.

## Definition of Ready for New Feature Work

- Feature domain is identified (auth, tenants, projects, etc.)
- Owning app(s) and shared package impact are listed
- Data model impact (control DB vs tenant DB) is explicit
- Validation and authorization requirements are explicit
