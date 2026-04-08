# AI Agent Setup Guide

This guide helps AI agents and new contributors quickly bootstrap the monorepo and verify a healthy local development environment.

## Goal

Provide a repeatable setup flow for:
- Running API + workers + web + mobile
- Validating required infrastructure (Redis + control DB)
- Understanding where to make safe, modular changes

## Stack Snapshot

- Monorepo: Turborepo + pnpm workspaces
- API: Express + Drizzle + Neon + BullMQ
- Web: TanStack Start + HeroUI React
- Mobile: Expo Router + HeroUI Native + Uniwind
- API clients: app-local implementations in web and mobile (`src/lib/api`)

## Current App Status (2026-04-07)

- API auth endpoints are implemented and token rotation flow is active.
- Tenant provisioning and tenant schema migration are job-driven via queues/workers.
- Web has auth + dashboard route flow active.
- Mobile has auth route flow active.
- Entry route behavior is login-first on both clients:
- Web `/` redirects to `/auth/login`.
- Mobile `/` redirects to `/login`.

## Workspace Layout

- apps/api: backend, queues, workers, schemas
- apps/web: web app
- apps/mobile: mobile app
- docs: design principles and process docs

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

3. Fill required values in .env.
- NEON_API_KEY
- CONTROL_DB_URL
- TENANT_CONN_ENCRYPTION_KEY
- JWT_ACCESS_SECRET

4. Start Redis.

```bash
docker-compose up -d
```

5. Push control schema.

```bash
pnpm --filter @neon-monorepo/api db:push:control
```

6. Generate tenant migrations.

```bash
pnpm --filter @neon-monorepo/api db:generate:tenant
```

7. Start local services.

```bash
pnpm dev:api
pnpm dev:worker:provision
pnpm dev:worker:migrate
pnpm dev:web
pnpm dev:mobile
```

Optional single command for all apps:

```bash
pnpm dev:all
```

## Environment Contract

Root .env drives API runtime. Frontend runtimes use app-specific public variables.

- API reads root .env via apps/api/src/config/env.ts
- Web reads VITE_API_BASE_URL in apps/web/src/config/env.ts
- Mobile reads EXPO_PUBLIC_API_BASE_URL in apps/mobile/src/config/env.ts

Recommended local defaults:
- API: http://localhost:4000
- Web: http://localhost:3000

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

- apps/api/src/app.ts: middleware and route wiring
- apps/api/src/routes: route-level behavior
- apps/api/src/db/control/schema.ts: control plane schema
- apps/api/src/db/tenant/schema.ts: tenant schema baseline
- apps/api/src/workers: async provisioning and migration execution
- apps/web/src/lib/api: web API client implementation
- apps/mobile/src/lib/api: mobile API client implementation
- apps/web/src/features and apps/mobile/src/features: domain feature boundaries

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
