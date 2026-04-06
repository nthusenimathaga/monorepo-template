# Neon Multi-Tenant API Monorepo

## Overview

A Turborepo + pnpm monorepo containing an Express.js API for multi-tenant SaaS with:

- **Neon Postgres** database-per-tenant architecture
- **Drizzle ORM** for type-safe database access
- **BullMQ + Redis** for background job processing (tenant provisioning, schema migrations)
- **AES-256-GCM** encryption for stored connection strings
- **Custom auth** with email/password, JWT access tokens, and refresh token sessions
- **Tenant resolution** via `x-tenant-id` header with per-tenant role-based membership

## Structure

```
neon-monorepo/
├── apps/
│   └── api/
│       ├── src/
│       │   ├── config/
│       │   │   ├── env.ts              # Typed environment config
│       │   │   ├── logger.ts           # Pino logger
│       │   │   └── redis.ts            # Redis singleton (ioredis)
│       │   ├── db/
│       │   │   ├── control/
│       │   │   │   ├── schema.ts       # Control plane schema (tenants, users, sessions, user_tenants)
│       │   │   │   └── client.ts       # Drizzle client for control DB
│       │   │   └── tenant/
│       │   │       ├── schema.ts       # Per-tenant schema (projects)
│       │   │       └── client.ts       # LRU-cached tenant DB client
│       │   ├── middleware/
│       │   │   ├── auth.middleware.ts   # JWT access token verification
│       │   │   └── tenant.middleware.ts # Tenant resolution & DB attachment
│       │   ├── queues/
│       │   │   ├── tenant-provision.queue.ts
│       │   │   └── schema-migrate.queue.ts
│       │   ├── routes/
│       │   │   ├── auth.ts             # Register, login, refresh, logout
│       │   │   ├── health.ts           # Health check with Redis ping
│       │   │   └── tenants.ts          # Tenant CRUD, provisioning, migration
│       │   ├── services/
│       │   │   └── neon.service.ts     # Neon API client wrapper
│       │   ├── utils/
│       │   │   ├── encryption.ts       # AES-256-GCM encrypt/decrypt
│       │   │   ├── password.ts         # bcrypt hash/verify
│       │   │   └── tokens.ts           # JWT + refresh token utilities
│       │   ├── workers/
│       │   │   ├── tenant-provision.worker.ts
│       │   │   └── schema-migrate.worker.ts
│       │   ├── app.ts                  # Express app factory
│       │   └── index.ts               # Server entry point
│       ├── drizzle.control.config.ts
│       ├── drizzle.tenant.config.ts
│       ├── tsup.config.ts
│       ├── tsconfig.json
│       └── package.json
├── packages/
│   ├── eslint-config/
│   └── typescript-config/
├── docker-compose.yml
├── turbo.json
├── pnpm-workspace.yaml
├── package.json
├── .env.example
└── .gitignore
```

## Getting Started

### Prerequisites

- Node.js >= 20
- pnpm 9.x
- Docker (for Redis)

### Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Configure environment
cp .env.example .env
# Fill in: NEON_API_KEY, CONTROL_DB_URL, TENANT_CONN_ENCRYPTION_KEY, JWT_ACCESS_SECRET

# 3. Start Redis
docker-compose up -d

# 4. Push control DB schema
cd apps/api && pnpm db:push:control

# 5. Generate tenant migrations
pnpm db:generate:tenant

# 6. Start the API
cd ../.. && pnpm dev:api

# 7. Start the provision worker (separate terminal)
pnpm dev:worker:provision
```

### Generate Encryption Key

```bash
openssl rand -hex 32  # TENANT_CONN_ENCRYPTION_KEY (64 hex chars)
openssl rand -hex 32  # JWT_ACCESS_SECRET (64 hex chars)
```

## Authentication

This API uses a custom email/password auth system with JWT access tokens and refresh token sessions stored in the control database.

### Auth Flow

1. **Register** — `POST /auth/register` — creates a user
2. **Login** — `POST /auth/login` — returns `accessToken` + `refreshToken`
3. **Refresh** — `POST /auth/refresh` — rotates refresh token, issues new pair
4. **Logout** — `POST /auth/logout` — revokes session
5. **Logout All** — `POST /auth/logout-all` — revokes all sessions

Access tokens are short-lived JWTs (default 15m). Refresh tokens are opaque, SHA-256 hashed in the DB, with configurable expiry (default 30d).

### Tenant Membership

Users are linked to tenants via the `user_tenants` table with per-tenant roles (`owner`, `admin`, `member`). Roles only exist in the context of a tenant — there are no global roles.

## API Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | No | Health check with Redis ping |
| `POST` | `/auth/register` | No | Register a new user |
| `POST` | `/auth/login` | No | Login, get tokens |
| `POST` | `/auth/refresh` | No | Refresh access token |
| `POST` | `/auth/logout` | Bearer | Logout (revoke session) |
| `POST` | `/auth/logout-all` | Bearer | Revoke all sessions |
| `POST` | `/tenants` | x-tenant-id | Provision a new tenant |
| `GET` | `/tenants/current` | x-tenant-id | Get current tenant info |
| `GET` | `/tenants/events` | x-tenant-id | Get tenant event log |
| `POST` | `/tenants/migrate` | x-tenant-id | Trigger schema migration |
| `*` | `/api/*` | x-tenant-id | Tenant-scoped routes (requires active tenant) |

## Scripts

### Root

| Script | Description |
|--------|-------------|
| `pnpm dev` | Start all apps in dev mode |
| `pnpm dev:api` | Start API in dev mode |
| `pnpm dev:worker:provision` | Start provision worker |
| `pnpm dev:worker:migrate` | Start migrate worker |
| `pnpm build` | Build all packages |
| `pnpm build:api` | Build API only |
| `pnpm lint` | Lint all packages |
| `pnpm format` | Format with Prettier |
| `pnpm check-types` | Type check all packages |
| `pnpm clean` | Clean build artifacts |

### apps/api

| Script | Description |
|--------|-------------|
| `pnpm db:generate:control` | Generate control DB migrations |
| `pnpm db:migrate:control` | Run control DB migrations |
| `pnpm db:push:control` | Push control schema directly |
| `pnpm db:studio:control` | Open Drizzle Studio (control) |
| `pnpm db:generate:tenant` | Generate tenant DB migrations |
| `pnpm db:migrate:tenant` | Run tenant DB migrations |
| `pnpm db:push:tenant` | Push tenant schema directly |
| `pnpm db:studio:tenant` | Open Drizzle Studio (tenant) |
| `pnpm worker:provision` | Start provision worker (dev) |
| `pnpm worker:migrate` | Start migrate worker (dev) |
