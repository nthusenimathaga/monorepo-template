# Neon Multi-Tenant Monorepo Template

## Overview

This repository is a Turborepo + pnpm workspace for building a multi-tenant SaaS stack with shared contracts across backend, web, and mobile.

Main building blocks:
- API: Express + Drizzle + Neon + BullMQ workers
- Web: TanStack Start + HeroUI React
- Mobile: Expo Router + HeroUI Native
- Shared contract: packages/api-client (used by web and mobile)

## Current App Status (2026-04-07)

What is implemented now:
- API has auth (register/login/refresh/logout/logout-all), tenant context endpoints, tenant provisioning, and tenant schema migration jobs.
- Queue-backed workers are in place for tenant provisioning and schema migration, plus email/SMS worker scaffolding.
- Web app has working auth screens and dashboard route wiring.
- Mobile app has auth screens and shared API client integration patterns in place.
- Shared API contract flow is established via packages/api-client.

Current default routing behavior:
- Web index route `/` redirects to `/auth/login`.
- Mobile index route `/` redirects to `/login`.

## Monorepo Structure

```text
apps/
	api/      # Express API, control/tenant schemas, queues, workers
	web/      # TanStack Start web app
	mobile/   # Expo Router mobile app
packages/
	api-client/       # Shared typed API client
	eslint-config/    # Shared lint config
	typescript-config/# Shared TS config
docs/
	...               # Design docs and contributor docs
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
- NEON_API_KEY
- CONTROL_DB_URL
- TENANT_CONN_ENCRYPTION_KEY
- JWT_ACCESS_SECRET

Optional local values:
- JWT_ACCESS_EXPIRY (default 15m)
- JWT_REFRESH_EXPIRY (default 30d)

Generate secrets:

```bash
openssl rand -hex 32
openssl rand -hex 32
```

### 3) Start Redis

```bash
docker-compose up -d
```

### 4) Initialize database state

```bash
pnpm --filter @neon-monorepo/api db:push:control
pnpm --filter @neon-monorepo/api db:generate:tenant
```

### 5) Start development processes

Run independently:

```bash
pnpm dev:api
pnpm dev:worker:provision
pnpm dev:worker:migrate
pnpm dev:web
pnpm dev:mobile
```

Or run all at once:

```bash
pnpm dev:all
```

## Runtime Configuration

- API env loader: apps/api/src/config/env.ts
- Web API base URL: apps/web/src/config/env.ts (VITE_API_BASE_URL)
- Mobile API base URL: apps/mobile/src/config/env.ts (EXPO_PUBLIC_API_BASE_URL)

Default local API URL is http://localhost:4000.

## Authentication and Tenant Context

API auth includes email/password login with access + refresh tokens.

Core flow:
1. POST /auth/register
2. POST /auth/login
3. POST /auth/refresh
4. POST /auth/logout
5. POST /auth/logout-all

Tenant-scoped access uses x-tenant-id plus membership/permission checks.

## High-Level API Surface

| Method | Path | Description |
| --- | --- | --- |
| GET | /health | Health status and Redis connectivity |
| POST | /auth/register | Register user and bootstrap tenant context |
| POST | /auth/login | Login and issue token pair |
| POST | /auth/refresh | Rotate refresh token and return new pair |
| POST | /tenants | Queue tenant provisioning |
| GET | /tenants/current | Return current tenant context |
| GET | /tenants/events | Tenant event log |
| POST | /tenants/migrate | Queue tenant schema migration |

## Root Scripts

| Script | Description |
| --- | --- |
| pnpm dev | Run workspace dev tasks via Turbo |
| pnpm dev:all | Run API, both workers, web, and mobile concurrently |
| pnpm dev:api | Start API |
| pnpm dev:worker:provision | Start tenant provision worker |
| pnpm dev:worker:migrate | Start schema migration worker |
| pnpm dev:web | Start web app (port 3000) |
| pnpm dev:mobile | Start Expo dev server |
| pnpm build | Build all workspaces |
| pnpm lint | Lint all workspaces |
| pnpm check-types | Type check all workspaces |

## Documentation For AI Agents and Contributors

- docs/ai-agent-setup-guide.md
- docs/ai-feature-development-playbook.md
- docs/heroui-web-design-principles.md
- docs/heroui-mobile-design-principles

These docs explain:
- How to bootstrap and validate local setup
- Where key architecture boundaries are
- How to add features with existing patterns and minimal regressions
- How to keep API contracts synchronized across web and mobile

## Development Best Practices (Project-Specific)

1. Keep features modular by domain instead of adding large mixed files.
2. Preserve control-plane and tenant-plane data boundaries.
3. Update packages/api-client whenever API contract changes.
4. Use queues/workers for long-running operations.
5. Run pnpm lint and pnpm check-types before finishing feature work.
