# AI Feature Development Playbook

This playbook captures best practices already present in this repository so future features stay consistent and maintainable.

## Current Product Snapshot

- API foundations are active: full auth lifecycle, tenant context resolution, and tenant event/migration routes.
- Async tenant operations (provisioning, schema migrations, email, SMS) run through BullMQ queues and workers inside the API process.
- Web and mobile each keep their own API client implementation under `src/lib/api`, using the same endpoint contracts.
- Workflow execution worker (`apps/worker`) supports:
  - Parallel step fan-out for DAG branches
  - Condition step branching via `__skipSteps` output
  - Retry with exponential backoff (SQS DLQ after max receives)
  - Cancellation-safe execution
  - AI agent step execution
  - Delay steps
- Both app entry routes are login-first:
  - Web `/` redirects to `/auth/login`.
  - Mobile `/` redirects to `/login`.

## Core Engineering Principles

1. Keep features modular by domain.
- Prefer feature-focused folders over large mixed files.
- Keep routing, validation, service logic, and data access separated.

2. Respect control-plane vs tenant-plane boundaries.
- Control DB (`packages/db/src/control/schema.ts`): global platform data (users, tenants, sessions, memberships, events).
- Tenant DB (`packages/db/src/tenant/schema.ts`): tenant-scoped product data (workflows, runs, steps, projects, templates).
- Canonical schemas live in `packages/db`. The re-exports in `apps/api/src/db/*/schema.ts` are thin pass-throughs.

3. Treat API contracts as the boundary.
- If API response/request shapes change, update both `apps/web/src/lib/api` and `apps/mobile/src/lib/api` clients together.
- There is no shared `packages/api-client` package — each app owns its own typed client.

4. Preserve async workflow design.
- BullMQ (Redis-backed): tenant provisioning, schema migrations, email, SMS.
- SQS (`apps/worker`): workflow step execution — use this for any long-running DAG work.

## Existing Patterns To Reuse

### API Pattern

- Route files in `apps/api/src/routes/`
- Input validation in `apps/api/src/validation/` (Zod schemas)
- Cross-cutting concerns in `apps/api/src/middleware/`
- Business logic in `apps/api/src/services/`
- DB schemas (canonical) in `packages/db/src/control/schema.ts` and `packages/db/src/tenant/schema.ts`
- BullMQ queue definitions in `apps/api/src/queues/`
- BullMQ workers in `apps/api/src/workers/`

### Frontend Pattern

- Domain-first grouping in `apps/web/src/features/` and `apps/mobile/src/features/`
- Auth state and token handling in feature model + `src/lib/api` token store
  - Web: refresh token stored in `localStorage` via `webTokenStore`
  - Mobile: refresh token stored in OS keychain via `mobileTokenStore` (expo-secure-store)
- Keep UI components in feature ui folders, not mixed with transport code

### Shared Contract Pattern

- Contract types and request/response logic live in each app client (`apps/web/src/lib/api` and `apps/mobile/src/lib/api`).
- Keep request/response shapes and error handling (`ApiError`) aligned between web and mobile whenever API contracts change.
- `WorkflowStepMessage` type and SQS utilities are shared via `@neon-monorepo/sqs`.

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
   - `packages/db/src/control/schema.ts` for platform/infrastructure data (users, tenants, sessions)
   - `packages/db/src/tenant/schema.ts` for tenant product data (workflows, projects, templates)

2. Keep migration flow explicit.
   - Generate control DB migrations: `pnpm --filter @neon-monorepo/api db:generate:control`
   - Apply control DB migrations: `pnpm db:migrate:control`
   - Generate tenant DB migrations: `pnpm --filter @neon-monorepo/api db:generate:tenant`
   - Apply to all active tenants: `POST /tenants/migrate` → BullMQ schema-migrate worker runs Drizzle migrations across all tenant DBs with concurrency 5.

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
