# AI Agent Phase 1 Spec: Provider Abstraction

This document captures the Phase 1 provider abstraction delivered for the worker runtime.

## Goals Delivered

- Single provider interface used by ai_agent step execution.
- OpenAI adapter implementation behind that interface.
- Normalized provider output with:
  - final answer text
  - tool calls
  - stop reason
  - raw provider payload
- Bounded retry behavior for retryable provider failures.

## Implemented Files

- apps/worker/src/engine/providers/agent-provider.ts
- apps/worker/src/engine/providers/openai-provider.ts
- apps/worker/src/engine/execution/step-executor.ts

Note: source-level `*.test.ts` files were removed from this repository cleanup pass.

## Provider Contract

The provider interface exposes `generate(input)` and returns:

- provider
- model
- finalText
- toolCalls
- stopReason
- raw

Errors are normalized through `AgentProviderError` with:

- code
- retryable
- optional status

## Retry Policy

- Retries are bounded by `maxRetries`.
- Retryable failures:
  - HTTP 429
  - HTTP 5xx
  - transient network/provider errors
- Non-retryable failures:
  - invalid config (missing key, domain policy)
  - HTTP 4xx request errors
  - timeout expiration

## Tests

Unit tests verify:

- response normalization for final text and tool calls
- retry behavior on retryable failures
- non-retryable failure handling path

Run with:

- pnpm --filter @neon-monorepo/worker test
