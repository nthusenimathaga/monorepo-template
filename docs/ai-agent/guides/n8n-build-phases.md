# n8n-Style AI Agent Build Phases

This document turns the rebuild strategy into an execution plan with clear sequencing and outcomes.

## Phase 0: Scope and Guardrails (1-2 days)

- Lock initial tool surface area:
  - fetch URL
  - get run context
  - list workflows
  - trigger workflow
  - send email/SMS
- Define hard limits:
  - max iterations
  - max tool calls per step
  - per-step timeout
  - max response size
  - allowed outbound domains
- Define ai_agent config contract:
  - provider
  - model
  - systemPrompt
  - tools
  - maxIterations
  - temperature
  - outputMode
- Exit criteria:
  - approved spec doc
  - agreed validation and safety rules

Phase 0 implementation artifacts:
- spec: `docs/ai-agent/specs/phase-0-spec.md`
- API validation: `apps/api/src/validation/workflow.schemas.ts`
- worker guardrails: `apps/worker/src/engine/execution/step-executor.ts`

## Tool Catalog: Workflow, Document, and API Tools

This section details the three high-priority tool families to implement across all phases.

### 1. Workflow and Orchestration Tools

These tools allow the agent to create, inspect, and trigger multi-step automations.

#### `trigger_workflow`
- **Purpose**: Enqueue a new workflow run from within an agent step.
- **Input Schema**:
  - `workflow_id` (string, required): ID of the workflow to trigger.
  - `trigger_type` (enum: "immediate", "scheduled", "conditional", default: "immediate"):
    - `immediate`: Fire the workflow now.
    - `scheduled`: Queue with a delay (requires `delay_seconds`).
    - `conditional`: Enqueue only if a condition evaluates to true (requires `condition`).
  - `delay_seconds` (number, optional): If trigger_type is "scheduled", delay before execution.
  - `condition` (string, optional): If trigger_type is "conditional", a simple JS expression to evaluate against run context.
  - `input_data` (object, optional): JSON payload to pass as workflow input.
  - `wait_for_completion` (boolean, optional, default: false): Block until workflow finishes (immediate trigger only).
  - `timeout_seconds` (number, optional, default: 300): Max wait time if blocking.
- **Returns**: Workflow run ID, status, and optional final output (immediate/wait); queue ID (scheduled/conditional).
- **Risk**: low (existing DAG engine, tenant-scoped)
- **Auth**: Require workflow visibility in tenant.
- **Phase**: 3 (Phase 3 output feeds back into same execution trace).

#### `list_workflows`
- **Purpose**: Discover available workflows by name, tag, or status.
- **Input Schema**:
  - `search` (string, optional): Filter by name or description.
  - `tags` (array, optional): Filter by tags.
  - `limit` (number, optional, default: 20, max: 100).
  - `offset` (number, optional, default: 0).
- **Returns**: Array of workflow summaries with IDs, names, descriptions, tags.
- **Risk**: low (read-only)
- **Auth**: Tenant-scoped visibility.
- **Phase**: 2.

#### `get_workflow_context`
- **Purpose**: Inspect the calling workflow's run state, inputs, step outputs, and logs.
- **Input Schema**:
  - `include_logs` (boolean, optional, default: false): Fetch all step logs.
  - `include_step_outputs` (boolean, optional, default: true): Include prior step results.
- **Returns**: Run metadata, inputs, step history, current state.
- **Risk**: low (read-only, tenant-scoped)
- **Auth**: Only the running workflow can inspect itself.
- **Phase**: 2 (core orchestration safety).

#### `schedule_followup`
- **Purpose**: Enqueue a callback or reminder to re-trigger a step or workflow.
- **Input Schema**:
  - `delay_seconds` (number, required): How long to wait.
  - `step_key` (string, optional): Step to repeat.
  - `workflow_id` (string, optional): Workflow to re-trigger.
  - `payload` (object, optional): Input for the callback.
- **Returns**: Schedule ID and next run time.
- **Risk**: medium (persists state, requires audit trail)
- **Auth**: Tenant-scoped.
- **Phase**: 4 (post-basic-loop, safer with observability in place).

#### `request_approval`
- **Purpose**: Pause execution and wait for a human to approve before proceeding.
- **Input Schema**:
  - `title` (string, required): Approval request title.
  - `description` (string, optional): Details.
  - `approvers` (array, required): User IDs or role names.
  - `timeout_seconds` (number, optional, default: 3600): Max wait.
- **Returns**: Approval ID, decision, and approver identity.
- **Risk**: medium (blocks execution, identity-sensitive)
- **Auth**: Only authorized requesters can create high-risk approvals.
- **Phase**: 5 (workflow hardening; gated approvals).

---

### 2. External API Call Tools

These tools make flexible HTTP/REST requests to external APIs.

#### `call_rest_api`
- **Purpose**: Generic REST/HTTP request to any external service.
- **Input Schema**:
  - `endpoint` (string, required): Full URL or endpoint key matching approved domain.
  - `method` (enum: "GET", "POST", "PUT", "PATCH", "DELETE", default: "GET").
  - `headers` (object, optional): Custom headers (no raw Authorization without secrets manager).
  - `query_params` (object, optional): URL query parameters.
  - `body` (object, optional): JSON or form request body.
  - `auth_key` (string, optional): Reference to stored credentials.
  - `timeout_seconds` (number, optional, default: 30).
- **Returns**: Status code, headers, response body (JSON parsed if possible).
- **Risk**: high (arbitrary HTTP, external service dependency)
- **Auth**: 
  - Strict allowlist of approved domains.
  - Credentials stored in tenant secrets vault, never in workflow.
  - Log all external calls with request/response summary.
- **Phase**: 3 (core loop stable), with domain allowlist hardened in Phase 0.

---

### Tool Security Model for External APIs

All external API tools must:

1. **Domain Allowlist**: Only call pre-approved domains per tenant/workflow.
2. **Secrets Management**: Never embed credentials in workflow config.
   - Use a tenant secrets vault (encrypted, audit-logged).
   - Reference auth via `auth_key` only.
3. **Request Limits**:
   - Max request size: 1 MB.
   - Max response size: 10 MB.
   - Timeout: 30–60 seconds (configurable per tool).
4. **Validation**:
   - Validate all URLs and parameter types strictly.
   - Reject suspicious patterns (e.g., localhost, private IPs unless explicitly allowed).
5. **Audit Trail**:
   - Log all API calls with:
     - URL (redact sensitive params)
     - Method and response code
     - Latency and error details
     - Credentials used (ID only, not value)
6. **Rate Limiting**:
   - Per-tenant, per-workflow, per-tool quotas (configurable).
   - Reject if quota exceeded; return actionable error.
7. **Error Handling**:
   - Distinguish retryable vs. permanent failures.
   - Propagate error details to agent without exposing secrets.

---

## Phase 1: Provider Abstraction (2-3 days)

- Create a provider interface that normalizes model outputs into:
  - final answer
  - tool calls
- Implement OpenAI adapter first.
- Add normalized error handling and bounded retry behavior.
- Keep provider API minimal and provider-agnostic.
- Exit criteria:
  - step executor calls one provider interface
  - unit tests for response normalization and failure paths

Phase 1 implementation artifacts:
- spec: `docs/ai-agent/specs/phase-1-provider-abstraction.md`
- provider contract: `apps/worker/src/engine/providers/agent-provider.ts`
- OpenAI adapter: `apps/worker/src/engine/providers/openai-provider.ts`
- integration point: `apps/worker/src/engine/execution/step-executor.ts`
- unit tests: `apps/worker/src/engine/providers/openai-provider.test.ts`

## Phase 2: Tool Registry and Secure Tool Execution (3-5 days)

- Implement typed tool registry:
  - name
  - description
  - input schema
  - execute function
- Add strict input validation for model-generated args.
- Enforce tenant-aware authorization in each tool path.
- Add per-tool limits and domain allowlists.
- Exit criteria:
  - tools callable through centralized executor
  - negative tests for invalid/unsafe tool args

Phase 2 implementation artifacts:
- spec: `docs/ai-agent/specs/phase-2-tool-registry.md`
- tool registry: `apps/worker/src/engine/tools/tool-registry.ts`
- tool executor: `apps/worker/src/engine/tools/tool-executor.ts`
- ai_agent integration: `apps/worker/src/engine/execution/step-executor.ts`
- runtime context wiring: `apps/worker/src/index.ts`
- negative tests: `apps/worker/src/engine/tools/tool-executor.test.ts`

## Phase 3: Agent Loop in ai_agent Step (3-5 days)

- Replace one-shot completion with iterative runtime loop:
  - model request
  - tool call detection
  - tool execution
  - tool result injection
  - repeat
- Stop conditions:
  - final answer
  - no tool calls
  - max iterations reached
  - timeout or safety limit reached
- Keep outer worker/DAG orchestration unchanged.
- Exit criteria:
  - end-to-end run demonstrates multi-step tool calling successfully

## Phase 4: Observability and Debuggability (2-4 days)

- Log:
  - selected model/provider
  - enabled tools
  - per-iteration events
  - tool calls
  - summarized tool results
  - final stop reason
- Add correlation IDs across run, step, and agent loop.
- Add alerts for:
  - iteration limit breaches
  - tool failure spikes
  - provider error spikes
- Exit criteria:
  - any run can be reconstructed from logs without local replay

## Phase 5: Workflow Schema and UX Hardening (2-4 days)

- Extend workflow schema for richer ai_agent config.
- Add compatibility/migration behavior for existing ai_agent nodes.
- Add safe defaults and feature flags.
- Exit criteria:
  - existing workflows remain stable
  - new ai_agent options are validated and usable

## Phase 6: Memory (Optional, after stability) (3-6 days)

- Start with run-scoped memory only.
- Add persistent message store only if needed.
- Add bounded retrieval and retention controls.
- Keep memory opt-in per workflow/step.
- Exit criteria:
  - continuity improves outcomes without major latency or cost regressions

## Phase 7: Production Rollout (2-3 days)

- Release behind feature flag.
- Roll out to internal tenants first.
- Run failure/load drills:
  - tool latency spikes
  - malformed tool args
  - provider failures
  - timeout paths
- Keep rollback and kill-switch controls for fast recovery.
- Exit criteria:
  - SLOs met
  - no critical security findings
  - stable success rates under expected load

## Recommended Execution Order

0 -> 1 -> 2 -> 3 -> 4 -> 5, then 6 if needed.

This order front-loads safety and runtime correctness before persistence complexity.
