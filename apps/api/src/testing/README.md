# API Testing Strategy

## Overview

This directory contains comprehensive test suites for production readiness validation. Tests use Node.js native test runner (`node:test`) with real infrastructure (Redis, databases, API services).

## Test Organization

```
src/testing/
├── README.md                           # This file
├── fixtures/                           # Test data factories and mocks
│   ├── user.fixtures.ts               # User/auth test data
│   ├── tenant.fixtures.ts             # Tenant test data
│   ├── workflow.fixtures.ts           # Workflow/DAG test data
│   ├── api-client.fixtures.ts         # HTTP client setup
│   └── db.fixtures.ts                 # Database utilities
├── setup/                              # Test environment setup
│   ├── test-env.ts                    # Environment validation
│   ├── db-setup.ts                    # Database initialization
│   ├── redis-setup.ts                 # Redis connection
│   └── cleanup.ts                     # Test teardown
├── suites/                             # Test suites by domain
│   ├── auth.test.ts                   # Auth flow tests
│   ├── tenants.test.ts                # Tenant management
│   ├── workflows.test.ts              # Workflow CRUD
│   ├── workflow-trigger.test.ts       # Workflow execution
│   ├── ai-agent-steps.test.ts         # AI agent step execution
│   ├── permissions.test.ts            # RBAC validation
│   └── error-handling.test.ts         # Error cases
├── integration/                        # Integration test scenarios
│   ├── full-workflow-run.test.ts      # End-to-end workflow
│   ├── tenant-provisioning.test.ts    # Tenant onboarding
│   └── auth-to-workflow.test.ts       # Full user journeys
└── shared.ts                           # Shared test utilities
```

## Running Tests

```bash
# Run all API tests
pnpm --filter @neon-monorepo/api test

# Run specific test file
pnpm --filter @neon-monorepo/api test -- src/testing/suites/auth.test.ts

# Run tests matching pattern
pnpm --filter @neon-monorepo/api test -- --grep "auth"

# Run with verbose output
pnpm --filter @neon-monorepo/api test -- --verbose

# Watch mode (useful during development)
tsx watch --test src/testing/suites/*.test.ts
```

## Test Categories

### Unit Tests
- Single function/service validation
- No external service calls
- Fast (< 50ms each)
- Located alongside source code or in `suites/` with `\.unit\.` naming

### Integration Tests
- Services + real database
- Real Redis but mocked external APIs
- Moderate speed (100ms - 2s)
- Located in `suites/` or `integration/`

### End-to-End Tests
- Full workflow from API request to database state
- Real infrastructure (DB, Redis, SQS)
- Slower (1-10s each)
- Located in `integration/`

## Key Testing Patterns

### 1. Test Setup/Teardown

Every test file should:
- Import `setupTest()` and `cleanupTest()` from `shared.ts`
- Create isolated test tenant per suite (not per test if expensive)
- Clean up database state before/after

```typescript
import { describe, it, beforeEach, afterEach } from 'node:test';
import { setupTest, cleanupTest } from '../shared.ts';

describe('My Feature', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await setupTest('my-feature-test');
  });

  afterEach(async () => {
    await cleanupTest(ctx);
  });

  it('should do something', async (t) => {
    // test code using ctx.tenantId, ctx.apiClient, etc.
  });
});
```

### 2. API Client Usage

```typescript
import { createApiClient } from '../fixtures/api-client.fixtures.ts';

const client = createApiClient(ctx.accessToken);
const workflow = await client.createWorkflow({
  name: 'Test Workflow'
});
```

### 3. Database Access

```typescript
import { getTenantDb } from '../fixtures/db.fixtures.ts';

const db = await getTenantDb(ctx.tenantId);
const workflows = await db.query.workflows.findMany();
```

### 4. Factory Functions

Create consistent test data:

```typescript
import {
  createTestUser,
  createTestTenant,
  createTestWorkflow
} from '../fixtures/index.ts';

const user = await createTestUser();
const tenant = await createTestTenant();
const workflow = await createTestWorkflow(tenant.id, {
  name: 'Custom Name'
});
```

## Test Assertions

- Use Node.js native `assert` module (no external assertion library)
- Assertions should be clear and specific
- Check both success and error cases

```typescript
import assert from 'node:assert';

assert.strictEqual(result.status, 'active');
assert.match(error.message, /invalid input/i);
assert.throws(() => { /* code */ });
```

## Mocking External Services

- **OpenAI**: Mock in `fixtures/ai-provider.mock.ts`
- **Resend (Email)**: Mock in `fixtures/email.mock.ts`
- **BulkSMS**: Mock in `fixtures/sms.mock.ts`

Mock setup:
```typescript
import { mockOpenAI } from '../fixtures/ai-provider.mock.ts';

beforeEach(() => {
  mockOpenAI.reset();
  mockOpenAI.mockToolCall('fetch_url', { content: 'mocked response' });
});
```

## Environment Variables

Tests use `.env.test` if available, otherwise `.env`. Required vars:

```
# Must exist and point to real local services
CONTROL_DB_URL=postgresql://...
REDIS_URL=redis://localhost:6379
SQS_WORKFLOW_QUEUE_URL=...

# API keys (use test/sandbox accounts)
OPENAI_API_KEY=sk-...
RESEND_API_KEY=re_...
BULKSMS_TOKEN_ID=...
BULKSMS_TOKEN_SECRET=...
```

## Test Data Lifecycle

1. **Setup Phase**: Create user, tenant, load schemas
2. **Test Phase**: Execute business logic
3. **Assertion Phase**: Verify database state, response
4. **Cleanup Phase**: Delete test data, reset Redis

## Common Pitfalls to Avoid

❌ **Don't:**
- Assume test isolation without cleanup
- Hard-code IDs or tenant names
- Skip error cases
- Create tests that depend on execution order
- Leave test data in production

✅ **Do:**
- Use fixture factories for consistent data
- Create separate contexts for parallel tests
- Test both happy path and error cases
- Make tests independent and idempotent
- Clean up all created data

## Skipping/Focusing Tests

For development, mark tests as skip/focus:

```typescript
it.skip('not ready yet', async () => {});
it.only('working on this', async () => {}); // runs only this test
```

Remember to remove `.only` before committing!

## CI/CD Integration

Tests are designed to run in CI environments:
- Tests timeout after 30s (configurable per test)
- Use environment-specific DB/Redis connections
- Exit with non-zero code on failure
- Generate structured logs for debugging

## Performance Profile

Expected test execution times:

- **Auth tests**: 2-5s total
- **Workflow tests**: 5-10s total
- **AI agent tests**: 10-20s total (OpenAI calls)
- **E2E tests**: 20-60s total

Total suite: < 2 minutes for all tests

## Debugging Test Failures

1. **Check logs**: `VERBOSE=1 pnpm test`
2. **Check database state**: Use Drizzle Studio
3. **Check Redis state**: Use `redis-cli`
4. **Isolate test**: Run single test with `.only`
5. **Check cleanup**: Is test data persisting?

## Production Readiness Checklist

Before production deployment:

- [ ] All test files pass: `pnpm test`
- [ ] No `.only` or `.skip` in production code
- [ ] Test coverage for critical paths > 80%
- [ ] Error cases tested (auth, validation, permissions)
- [ ] Database migrations tested
- [ ] Cleanup verified (no orphaned test data)
- [ ] Performance acceptable (< 2min total)
- [ ] External service mocks use realistic responses
