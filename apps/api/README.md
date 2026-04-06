# @neon-monorepo/api

Express.js API for the Neon multi-tenant monorepo.

## Architecture

- **Control DB** — Single Neon Postgres database storing tenants, users, sessions, user-tenant memberships, projects, and events
- **Tenant DBs** — One Neon Postgres database per tenant, provisioned automatically via BullMQ workers
- **Auth** — Custom email/password with JWT access tokens + refresh token sessions
- **Encryption** — AES-256-GCM for tenant connection strings at rest

## Key Modules

### Config (`src/config/`)
- `env.ts` — Typed environment variables loaded from monorepo root `.env`
- `logger.ts` — Pino logger (pretty in dev, JSON in prod)
- `redis.ts` — Redis singleton with reconnect strategy

### Database (`src/db/`)
- `control/schema.ts` — Drizzle schema: `tenants`, `tenant_projects`, `tenant_events`, `users`, `sessions`, `user_tenants`
- `control/client.ts` — Drizzle client for control DB (neon-http)
- `tenant/schema.ts` — Drizzle schema: `projects` (starter per-tenant table)
- `tenant/client.ts` — LRU-cached tenant DB connections (max 500, TTL 60s)

### Auth (`src/routes/auth.ts`, `src/middleware/auth.middleware.ts`)
- Register, login, token refresh, logout, logout-all
- JWT access tokens (default 15m), refresh tokens (default 30d)
- Refresh tokens hashed (SHA-256) before storage, rotated on each refresh
- Passwords hashed with bcrypt (cost 12)

### Tenant Resolution (`src/middleware/tenant.middleware.ts`)
- Reads `x-tenant-id` header (externalOrgId)
- Looks up tenant in control DB, validates `active` status
- Decrypts connection string, attaches `req.tenant` and `req.tenantDb`

### Queues (`src/queues/`)
- `tenant-provision.queue.ts` — Enqueues tenant provisioning jobs
- `schema-migrate.queue.ts` — Enqueues schema migration jobs

### Workers (`src/workers/`)
- `tenant-provision.worker.ts` — Creates Neon project, runs migrations, encrypts and stores connection string, activates tenant
- `schema-migrate.worker.ts` — Batch migrates tenant schemas with progress tracking

### Services (`src/services/`)
- `neon.service.ts` — Neon API wrapper: create, delete, get tenant projects

### Utils (`src/utils/`)
- `encryption.ts` — AES-256-GCM encrypt/decrypt for connection strings
- `password.ts` — bcrypt hash/verify
- `tokens.ts` — JWT sign/verify, refresh token generation/hashing

## Environment Variables

```
APP_NAME=neon-monorepo
PORT=4000
NODE_ENV=development
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0
NEON_API_KEY=              # Neon API key
CONTROL_DB_URL=            # Neon connection string for control DB
TENANT_CONN_ENCRYPTION_KEY= # 64-char hex (32 bytes) for AES-256
JWT_ACCESS_SECRET=          # 64-char hex for JWT signing
JWT_ACCESS_EXPIRY=15m       # Access token lifetime
JWT_REFRESH_EXPIRY=30d      # Refresh token lifetime
```

## Development

```bash
# Start in dev mode (with hot reload)
pnpm dev

# Type check
pnpm check-types

# Lint
pnpm lint

# Build for production
pnpm build
```
