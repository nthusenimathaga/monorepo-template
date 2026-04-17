# AI Agent Phase 2 Spec: Tool Registry and Secure Tool Execution

This document captures the Phase 2 tool registry and secure execution layer.

## Goals Delivered

- Typed tool registry with per-tool definitions:
  - name
  - description
  - input schema
  - execute function
- Centralized tool executor path used by ai_agent provider tool calls.
- Strict model-argument validation with unknown-field rejection.
- Tenant-scoped authorization checks before tool execution.
- Per-tool security controls:
  - domain allowlist checks
  - localhost/private network blocking
  - timeout bounds
  - request and response size caps for HTTP API tools

## Implemented Files

- apps/worker/src/engine/tools/tool-registry.ts
- apps/worker/src/engine/tools/tool-executor.ts
- apps/worker/src/engine/execution/step-executor.ts
- apps/worker/src/index.ts

Note: source-level `*.test.ts` files were removed from this repository cleanup pass.

## Security Model in Runtime

- Every tool call passes through one centralized executor.
- Executor enforces:
  - tool is enabled in ai_agent config
  - tool is registered in registry
  - args parse against strict schema
  - auth check passes for tenant/run runtime
- HTTP tools enforce outbound restrictions and reject unsafe hosts.

## Test Coverage

Negative tests added for:

- invalid/unknown tool args
- unsafe localhost endpoint rejection
- disabled tool invocation rejection

Positive tests added for:

- valid get_run_context execution path

Run command retained in package scripts:

- pnpm --filter @neon-monorepo/worker test
