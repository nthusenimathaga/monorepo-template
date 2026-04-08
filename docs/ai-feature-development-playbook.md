# AI Feature Development Playbook

This playbook captures best practices already present in this repository so future features stay consistent and maintainable.

## Current Product Snapshot (2026-04-07)

- API foundations are active: auth lifecycle endpoints, tenant context resolution, and tenant event/migration routes.
- Async tenant operations run through BullMQ queues and workers.
- Web and mobile each keep their own API client implementation under `lib/api`, using the same endpoint contracts.
- Workflow execution worker supports Phase 3 and 4 runtime capabilities:
- Parallel step fan-out for DAG branches
- Condition step branching
- Retry with exponential backoff
- Cancellation-safe execution
- AI agent step execution via provider integration
- Both app entry routes are login-first:
- Web `/` redirects to `/auth/login`.
- Mobile `/` redirects to `/login`.

## Core Engineering Principles

1. Keep features modular by domain.
- Prefer feature-focused folders over large mixed files.
- Keep routing, validation, service logic, and data access separated.

2. Respect control-plane vs tenant-plane boundaries.
- Control DB: global platform data (users, tenants, sessions, memberships, events).
- Tenant DB: tenant-scoped product data.

3. Treat API contracts as the boundary.
- If API response/request shapes change, update both app clients and affected consumers together.

4. Preserve async workflow design.
- Long-running operations should use queues/workers, not blocking request paths.

## Existing Patterns To Reuse

### API Pattern

- Route files in apps/api/src/routes
- Input validation in apps/api/src/validation
- Cross-cutting concerns in middleware
- Shared business logic in services or utils
- Persistent models in Drizzle schemas

### Frontend Pattern

- Domain-first grouping in apps/web/src/features and apps/mobile/src/features
- Auth state and token handling in feature model + lib/api token store
- Keep UI components in feature ui folders, not mixed with transport code

### Shared Contract Pattern

- Contract types and request/response logic live in each app client (`apps/web/src/lib/api` and `apps/mobile/src/lib/api`).
- Keep request/response shapes aligned between web and mobile whenever API contracts change.

## Feature Implementation Workflow

1. Define scope and affected domains.
- API only, frontend only, or full-stack
- Control DB and/or tenant DB impact

2. Update backend contract first.
- Add/adjust validation schema
- Add/adjust route behavior
- Enforce auth and tenant permissions where needed

3. Update app API clients.
- Add typed method and payload types in both web and mobile clients
- Keep error handling consistent with existing ApiError behavior

4. Update consumers.
- Wire feature in web and/or mobile feature modules
- Reuse existing auth context and token-store patterns

5. Handle async work correctly.
- Use queue + worker for provisioning/migrations/heavy jobs
- Add event/state tracking where needed

6. Verify quality gates.

```bash
pnpm lint
pnpm check-types
pnpm build
```

## Data Change Guidelines

1. Choose the correct schema location.
- apps/api/src/db/control/schema.ts for platform data
- apps/api/src/db/tenant/schema.ts for tenant product data

2. Keep migration flow explicit.
- Generate migrations using existing Drizzle scripts.
- For tenant-wide schema evolution, use existing migration queue/worker flow where applicable.

3. Avoid hidden coupling.
- If schema changes impact API payloads, update both app API clients immediately.

## API Security and Context Rules

- Authenticated endpoints should require auth middleware.
- Tenant-aware endpoints should resolve tenant context consistently.
- Permission-sensitive actions should use permission middleware.
- Do not bypass refresh/access token handling conventions.

## Definition of Done (Feature)

- Domain-modular implementation (no unnecessary monolithic files)
- Validation + auth + permissions in place where needed
- Web and mobile API clients updated for contract changes
- Web/mobile consumers updated if affected
- Lint, type-check, and build pass
- README/docs updated if behavior or setup changed

## PR Checklist For AI Agents

- Scope documented
- Breaking contract risk checked
- Queue/worker need assessed
- Tenant boundary and security checks validated
- Dev commands run and passing
