# Production Readiness Checklist

Use this checklist to verify your application is ready for production deployment.

---

## Pre-Deployment Verification

### ✅ Infrastructure & Environment

- [ ] Redis is running and accessible
  ```bash
  redis-cli ping
  # Expected: PONG
  ```

- [ ] Control database exists and is accessible
  ```bash
  psql $CONTROL_DB_URL -c "SELECT version();"
  ```

- [ ] At least one tenant database is configured and accessible

- [ ] `.env` file has all required variables:
  ```
  NEON_API_KEY=...
  CONTROL_DB_URL=...
  TENANT_CONN_ENCRYPTION_KEY=... (64 hex chars)
  JWT_ACCESS_SECRET=... (32 hex chars)
  RESEND_API_KEY=... (or mock)
  BULKSMS_TOKEN_ID=... (or mock)
  SQS_WORKFLOW_QUEUE_URL=...
  ```

- [ ] API service can start without errors
  ```bash
  pnpm --filter @neon-monorepo/api dev
  # Should see "API listening on port 4000"
  ```

- [ ] Worker process can start without errors
  ```bash
  pnpm --filter @neon-monorepo/worker dev
  # Should see "Starting workflow worker"
  ```

---

### ✅ Code Quality

- [ ] No TypeScript errors
  ```bash
  pnpm check-types
  ```

- [ ] All linting passes
  ```bash
  pnpm lint
  ```

- [ ] No unused or commented-out code in critical paths

- [ ] No `.console.log()` in production code (use logger)

- [ ] No hardcoded secrets or API keys in code

- [ ] `.env.example` documents all required variables

---

### ✅ API Tests - Critical Domains

Run full test suite:
```bash
pnpm --filter @neon-monorepo/api test 2>&1 | tee api-tests.log
```

All of the following should pass:

#### Authentication ✅
- [ ] User registration with email and password
- [ ] Email validation on registration
- [ ] Password strength validation
- [ ] Duplicate email rejection
- [ ] User login with valid credentials
- [ ] Login rejection with wrong password
- [ ] Token generation (access + refresh)
- [ ] Token refresh flow
- [ ] `GET /auth/me` with valid token
- [ ] Token invalidation on logout
- [ ] Password reset initiation
- [ ] Password reset with token

#### Tenant Management ✅
- [ ] Tenant creation during registration
- [ ] Tenant DB connection resolution
- [ ] Multi-tenant data isolation (User A cannot see User B's tenants)
- [ ] Tenant context in all requests
- [ ] Tenant permission enforcement

#### Workflow CRUD ✅
- [ ] List workflows (empty, paginated)
- [ ] Create workflow with name + description
- [ ] Fetch single workflow
- [ ] Update workflow properties
- [ ] Soft-delete workflow (archived)
- [ ] Validate required fields

#### Workflow Versioning ✅
- [ ] Create workflow version with DAG
- [ ] List versions for a workflow
- [ ] Publish version
- [ ] Only one published version per workflow (at a time)
- [ ] Reject publishing invalid DAG

#### Workflow Triggering ✅
- [ ] Trigger workflow with published version
- [ ] Trigger with explicit version override
- [ ] Creation of workflow run record
- [ ] Creation of initial step_run records
- [ ] Initial steps enqueued to SQS
- [ ] Reject trigger without published version
- [ ] Reject trigger on non-existent workflow

#### Workflow Run Status ✅
- [ ] List workflow runs
- [ ] Fetch specific run
- [ ] Get run steps (step_runs)
- [ ] Get run logs
- [ ] Cancel running workflow
- [ ] Run status transitions (pending → running → completed)

#### AI Agent Validation ✅
- [ ] Accept valid ai_agent step config
- [ ] Reject unknown tool names
- [ ] Validate maxIterations (1-12)
- [ ] Validate temperature (0-1)
- [ ] Validate maxToolCallsPerStep (1-25)
- [ ] Validate stepTimeoutMs (1000-300000)
- [ ] Validate maxResponseBytes (1024-1000000)
- [ ] Validate systemPrompt length (1-6000)
- [ ] Validate outputMode (text or json)
- [ ] Validate allowedOutboundDomains
- [ ] Require api.openai.com in domains for OpenAI provider
- [ ] Accept all Phase 0 tool names

#### Permission Enforcement ✅
- [ ] Non-authenticated requests rejected (401)
- [ ] Authenticated requests with wrong tenant rejected
- [ ] Permission checks (workflows:create, workflows:update, etc.)
- [ ] Owner/admin/member role differentiation

#### Error Handling ✅
- [ ] Invalid JSON payloads return 400
- [ ] Missing required fields return 400
- [ ] Malformed IDs return 400 or 404
- [ ] Non-existent resources return 404
- [ ] Database errors return 500
- [ ] Rate limiting returns 429 (if enabled)

---

### ✅ End-to-End Workflows

Run integration tests:
```bash
pnpm --filter @neon-monorepo/api test -- --grep "End-to-End"
```

- [ ] Complete user journey: register → login → create workflow → trigger → run created
- [ ] Multi-tenant isolation verified (Tenant A isolation from Tenant B)
- [ ] Permission enforcement (member vs owner role differences)
- [ ] Token refresh flow (old token invalidated, new token works)

---

### ✅ Worker / SQS Tests

*Pending implementation* — See [WORKER_TESTING_STRATEGY.md](WORKER_TESTING_STRATEGY.md)

When completed, verify:

- [ ] Step execution (trigger, delay, condition, ai_agent)
- [ ] DAG resolution and parallel steps
- [ ] Retry logic with exponential backoff
- [ ] DLQ handling after max retries
- [ ] Workflow completion detection
- [ ] AI agent tool calls
- [ ] Multi-tenant concurrency limits
- [ ] Message ordering and idempotency

---

### ✅ Data Integrity

- [ ] No orphaned workflow runs after test cleanup
  ```bash
  psql $TENANT_DB_URL -c "SELECT COUNT(*) FROM workflow_runs;"
  # Should be 0 (or match expected production runs)
  ```

- [ ] No orphaned test users
  ```bash
  psql $CONTROL_DB_URL -c \
    "SELECT COUNT(*) FROM users WHERE email LIKE 'testuser-%';"
  # Should be 0
  ```

- [ ] Database sequences not corrupted
  ```bash
  pnpm --filter @neon-monorepo/api db:migrate:control
  # Should complete without errors
  ```

- [ ] Foreign key constraints intact
  ```bash
  psql $CONTROL_DB_URL -c \
    "SELECT COUNT(*) FROM information_schema.constraint_column_usage \
     WHERE constraint_name LIKE '%fk%';"
  # Should return expected count
  ```

---

### ✅ Security

- [ ] API runs HTTPS in production (or behind HTTPS reverse proxy)

- [ ] CORS is properly restricted (not `*`)
  ```typescript
  // Check apps/api/src/app.ts
  cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' })
  ```

- [ ] Rate limiting is enabled
  ```bash
  curl -X POST http://localhost:4000/auth/login \
       -H "Content-Type: application/json" \
       -d '{"email":"a@b.com","password":"x"}' \
       -w "\nRate-Limit-Remaining: %{header_name: X-RateLimit-Remaining}\n"
  # Should show rate limit headers
  ```

- [ ] Passwords are hashed (bcrypt), not plaintext
  ```typescript
  // Check apps/api/src/services/auth/auth.service.ts
  // Should use bcrypt.hash() and bcrypt.compare()
  ```

- [ ] Refresh tokens are stored hashed in database
  ```typescript
  // Check apps/api/src/services/auth/auth.service.ts
  // Should use crypto.subtle.digest() or bcrypt
  ```

- [ ] Connection strings are encrypted in control DB
  ```typescript
  // Check apps/api/src/services/tenant/tenant.service.ts
  // Should use AES-256-GCM encryption
  ```

- [ ] API keys (OpenAI, Resend, BulkSMS) are never logged
  ```bash
  grep -rE "(OPENAI_API_KEY|RESEND_API_KEY|BULKSMS)" \
       apps/api/src --include="*.ts" --exclude-dir=testing
  # Should not be logged in strings
  ```

- [ ] JWT tokens have short expiry (15m access, 7d refresh)
  ```typescript
  // Check apps/api/src/config/auth.ts
  // accessTokenExpiry should be ~15 minutes
  // refreshTokenExpiry should be ~7 days
  ```

---

### ✅ Logging & Observability

- [ ] Structured logging is used (pino, not console.log)
  ```bash
  curl http://localhost:4000/health 2>&1 | grep -E '\"level\"|\"msg\"'
  # Should see JSON structured logs
  ```

- [ ] Request IDs are propagated
  ```bash
  curl -H "x-request-id: test-123" http://localhost:4000/health
  # Response should echo request ID in logs
  ```

- [ ] Error messages don't leak sensitive info
  ```javascript
  // Error responses should show generic messages, not stack traces
  // Only log details server-side with request ID
  ```

- [ ] Database queries are logged at debug level (not info)
  ```bash
  VERBOSE=1 pnpm --filter @neon-monorepo/api dev
  # Should NOT show every query as info
  ```

---

### ✅ Performance

- [ ] API response times < 500ms (p95) for non-AI endpoints
  ```bash
  time curl http://localhost:4000/workflows
  # Should be < 500ms
  ```

- [ ] Workflow trigger response < 1s (enqueue time)
  ```bash
  time curl -X POST http://localhost:4000/workflows/123/trigger
  # Should be < 1s
  ```

- [ ] Database queries use indexes
  ```bash
  # Check drizzle migrations for CREATE INDEX statements
  # Verify no sequential scans in slow queries
  ```

- [ ] Connection pools are configured appropriately
  ```typescript
  // apps/api/src/db/tenant/client.ts
  // Should have max: 10-20 connections per pool
  ```

- [ ] Redis is used for session storage and caching
  ```bash
  redis-cli SCAN 0
  # Should have sessions, tokens, cache keys
  ```

---

### ✅ Deployment Readiness

- [ ] Build succeeds without warnings
  ```bash
  pnpm build 2>&1 | tee build.log
  # Should exit with code 0
  ```

- [ ] Docker image builds successfully (if applicable)
  ```bash
  docker build -t my-app:latest .
  ```

- [ ] All environment variables are documented
  ```bash
  cat .env.example
  # Should have all required vars with descriptions
  ```

- [ ] Database migrations are current
  ```bash
  pnpm --filter @neon-monorepo/api db:migrate:control
  pnpm --filter @neon-monorepo/api db:migrate:tenant
  # Should complete without errors or pending migrations
  ```

- [ ] Health endpoint is available and responsive
  ```bash
  curl http://localhost:4000/health
  # Expected: { "status": "ok" }
  ```

---

### ✅ Rollback Plan

- [ ] Database migrations are reversible
  ```bash
  # Each migration should have up() and down() functions
  # Verify via drizzle migration history
  ```

- [ ] Hot-reload capability (no downtime deploys)
  ```bash
  # Stateless API allows multiple instances
  # Sessions stored in Redis (shared)
  # Queues in SQS (distributed)
  ```

- [ ] Backup strategy documented
  ```bash
  # Control DB: Daily snapshots via Neon
  # Tenant DBs: Automatic via Neon
  # Configuration: Stored in .env (backed up separately)
  ```

---

## Final Sign-Off

Use this template to document approval:

```markdown
## Production Deployment Sign-Off

**Date**: [DATE]
**Deployed By**: [NAME]
**Environment**: Production

### Pre-Deployment Verification
- [x] All infrastructure checks passed
- [x] Code quality checks passed (lint, types)
- [x] API test suite: [# tests] passed
- [x] Worker test suite: [# tests] passed (if completed)
- [x] E2E tests: [# tests] passed
- [x] Security audit: PASS
- [x] Performance benchmarks: PASS

### Known Issues / Trade-offs
(None, or document any)

### Post-Deployment Validation
- [ ] Health check endpoint responding
- [ ] Sample workflow triggered successfully
- [ ] Logs show normal operation
- [ ] Error rate within acceptable bounds

### Rollback Plan
In case of critical issues:
1. Revert to previous commit: `git revert [commit-hash]`
2. Redeploy previous Docker image
3. Verify using health endpoint
4. Check logs for errors

### Approval
- [ ] Tech Lead: _____________  Date: ________
- [ ] DevOps: _____________  Date: ________
- [ ] Product Manager: _____________  Date: ________
```

---

## Quick Deployment Command Reference

```bash
# Full verification before deploy
pnpm check-types
pnpm lint
pnpm build
pnpm --filter @neon-monorepo/api test
pnpm --filter @neon-monorepo/worker test

# If all green:
git tag -a v1.0.0 -m "Production release"
git push origin v1.0.0

# Deploy via your CI/CD system
```

---

## Emergency Rollback

If something goes wrong in production:

```bash
# Revert to last known good version
git revert HEAD

# OR checkout previous tag
git checkout v0.9.9

# Redeploy
# (via your CI/CD system)

# Verify health
curl https://api.yourdomain.com/health

# Check logs for errors
docker logs my-app-container | tail -100
```

---

**Once everything is green, you are ready for production! 🚀**
