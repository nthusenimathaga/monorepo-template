# Worker Testing Strategy (In-Progress)

## Overview

This document outlines the testing strategy for `apps/worker` — the SQS-based workflow execution engine that processes DAG steps with support for conditional branching, retries, delays, and AI agent steps.

**Status**: Framework prepared, test suites pending implementation.

---

## What Needs Testing

### 1. Step Execution Engine
- **Trigger step** — Workflow initialization
- **Delay step** — Timeout handling, concurrent delays
- **Condition step** — Boolean evaluation, step skipping via `__skipSteps`
- **AI Agent step** — Tool calls, model integration, retries
- **Error step** — Halt on error vs continue

### 2. DAG Resolution
- Next step calculation from DAG edges
- Parallel fan-out (multiple next steps)
- Condition branching (`__skipSteps` output)
- Workflow completion detection
- Missing dependency handling

### 3. Retry Logic
- Exponential backoff (1s, 2s, 4s, ...)
- Max retries per step
- DLQ handling after max retries
- Stale message detection (attempt < current attempt)

### 4. Concurrency & Performance
- Tenant concurrency limiting (max 3 parallel per tenant)
- SQS long-poll behavior
- Message batch processing
- Connection pool management

### 5. AI Agent Integration
- OpenAI API calls with mocking
- Tool catalog availability
- Token usage tracking
- Rate limiting (Phase 0 quotas)
- Timeout enforcement

### 6. Error Handling
- Missing workflow/version
- Missing final state
- Network failures
- Database transaction failures
- External service timeouts

---

## Test File Structure

```
apps/worker/src/testing/
├── fixtures/
│   ├── db.fixtures.ts         # DB factories (tenants, workflows, runs)
│   ├── sqs.fixtures.ts        # SQS message builders
│   ├── ai-provider.mock.ts    # OpenAI mock provider
│   └── index.ts
├── suites/
│   ├── step-execution.test.ts
│   ├── dag-resolver.test.ts
│   ├── retry-logic.test.ts
│   ├── ai-agent-steps.test.ts
│   └── error-handling.test.ts
├── integration/
│   ├── full-workflow-execution.test.ts
│   └── multi-tenant-concurrency.test.ts
├── shared.ts
└── README.md
```

---

## Test Categories

### Unit Tests (Fast, No Infrastructure)
- DAG resolution logic
- Condition evaluation
- Retry calculation
- Message parsing

### Integration Tests (Real DB, Mocked SQS)
- Step execution with real database mutations
- AI agent calls (with mocked provider)
- Workflow completion detection

### End-to-End Tests (Real Everything)
- Full workflow execution via SQS
- Real message polling & processing
- Multi-step workflows with branches

---

## Example Test: Step Execution

```typescript
describe('Step Execution - Trigger Step', () => {
  let ctx: WorkerTestContext;
  let db: TenantDb;

  beforeEach(async () => {
    ctx = await setupWorkerTest('step-exec');
    db = ctx.tenantDb;
  });

  afterEach(async () => {
    await cleanupWorkerTest(ctx);
  });

  it('should execute trigger step and output payload', async () => {
    const step: WorkflowStep = {
      id: 'trigger',
      type: 'trigger',
      dependsOn: [],
    };

    const result = await executeStep(step, { payload: { test: true } }, ctx.runtime);

    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.output, { payload: { test: true } });
  });

  it('should handle delay step', async () => {
    const step: WorkflowStep = {
      id: 'delay',
      type: 'delay',
      dependsOn: [],
      config: { delayMs: 100 },
    };

    const start = Date.now();
    const result = await executeStep(step, {}, ctx.runtime);
    const elapsed = Date.now() - start;

    assert.strictEqual(result.success, true);
    assert(elapsed >= 100, 'Should delay for at least 100ms');
  });

  it('should evaluate condition and set __skipSteps', async () => {
    const step: WorkflowStep = {
      id: 'branch',
      type: 'condition',
      dependsOn: [],
      config: {
        expression: 'input.amount > 100',
        operator: 'eq',
        value: 'true',
      },
    };

    const resultTrue = await executeStep(
      step,
      { amount: 150 }, // condition met
      ctx.runtime,
    );

    assert.strictEqual(resultTrue.success, true);
    assert(!resultTrue.output.__skipSteps?.includes('skip_step_1'));

    const resultFalse = await executeStep(
      step,
      { amount: 50 }, // condition not met
      ctx.runtime,
    );

    assert.strictEqual(resultFalse.success, true);
    assert(resultFalse.output.__skipSteps?.includes('skip_step_1'));
  });
});
```

---

## Running Worker Tests

```bash
# All worker tests
pnpm --filter @neon-monorepo/worker test

# Specific test file
pnpm --filter @neon-monorepo/worker test -- src/testing/suites/step-execution.test.ts

# Watch mode
tsx watch --test "apps/worker/src/testing/**/*.test.ts"
```

---

## Expected Timeline

**Current Status**: Fixtures prepared, test file stubs created
**Next 2-3 days**: Implementation of all test suites
**Post-Phase**: Benchmark tests for load/concurrency

---

## Links

- [Phase 0 Spec](../ai-agent/specs/phase-0-spec.md) — AI agent constraints
- [Step Executor Source](../src/engine/execution/step-executor.ts)
- [DAG Resolver Source](../src/engine/execution/dag-resolver.ts)
- [API Test Strategy](../PRODUCTION_TESTING_STRATEGY.md)
