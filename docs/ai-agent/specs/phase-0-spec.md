# AI Agent Phase 0 Spec: Implemented Scope and Guardrails

This document reflects the ai_agent contract currently enforced by the codebase. If implementation and docs ever diverge, implementation wins.

## Status

- Phase: 0
- Scope status: locked
- Validation status: implemented in API and worker
- Owner: workflow platform
- Date: 2026-04-17

## Active Tool Surface Area

The API validation layer and worker runtime currently allow only the implemented production tool surface.

Registered tool names:

- get_run_context
- get_workflow_context
- list_workflows
- trigger_workflow
- schedule_followup
- fetch_url
- call_rest_api

Notes:
- Tool names are validated in workflow schema for ai_agent steps.
- Unknown tools are rejected.
- Duplicate tool names are rejected.
- `send_email_sms` and `request_approval` are not part of the active surface and must not appear in ai_agent configs.

## Hard Runtime Limits

The ai_agent config must respect these limits:

- maxIterations: integer 1-12 (default 6)
- maxToolCallsPerStep: integer 1-25 (default 10)
- stepTimeoutMs: integer 1000-300000 (default 120000)
- maxResponseBytes: integer 1024-1000000 (default 100000)
- temperature: number 0-1 (default 0.2)
- allowedOutboundDomains: up to 25 domains
- memory.maxMessages: integer 1-50 (default 12)
- memory.maxCharsPerMessage: integer 100-4000 (default 600)
- memory.maxInjectedChars: integer 500-20000 (default 6000)

Outbound safety:
- Domains must be valid hostnames.
- Any network-capable tool (`fetch_url`, `call_rest_api`) requires a non-empty `allowedOutboundDomains` list.
- `allowedOutboundDomains` entries are normalized to lowercase and deduplicated.

## ai_agent Config Contract

Required shape for ai_agent config:

- provider: openai
- model: string (1-100)
- systemPrompt: string (1-6000)
- prompt: string (1-12000)
- tools: array of allowed active tool names
- maxIterations: integer limits above
- maxToolCallsPerStep: integer limits above
- stepTimeoutMs: integer limits above
- maxResponseBytes: integer limits above
- allowedOutboundDomains: string[] limits above
- temperature: number limits above
- outputMode: text or json
- featureFlags:
  - enableToolCalls: boolean (default true)
  - includeExecutionTrace: boolean (default true)
- memory:
  - enabled: boolean (default false)
  - maxMessages: integer limits above
  - maxCharsPerMessage: integer limits above
  - maxInjectedChars: integer limits above

Optional fields:

- none beyond the fields listed above; API schema is strict and rejects unknown keys.

Defaults:

- provider: openai
- model: gpt-4o-mini
- systemPrompt: You are a workflow automation assistant.
- tools: [] when persisted through the API schema
- outputMode: text
- featureFlags.enableToolCalls: true
- featureFlags.includeExecutionTrace: true
- memory.enabled: false
- memory.maxMessages: 12
- memory.maxCharsPerMessage: 600
- memory.maxInjectedChars: 6000

Implementation note:
- The worker runtime has a defensive fallback that expands missing `tools` to the current active tool list when parsing raw configs directly.
- In normal product flow, workflow versions are created through the API schema, which materializes `tools` as `[]` unless explicitly set.

## Validation and Safety Rules

API schema validation:

- ai_agent config is strict and rejects unknown fields.
- All bounds and enum values are validated before workflow version creation.
- Network tools are rejected unless `allowedOutboundDomains` is non-empty.
- Tool duplicates are rejected.

Worker runtime validation:

- ai_agent config is validated again before provider call.
- Unsupported providers are rejected.
- Calls abort at stepTimeoutMs.
- Oversized model responses are rejected by maxResponseBytes.
- `featureFlags.enableToolCalls=false` disables tool execution even if `tools` is populated.
- `memory.enabled=true` injects bounded run-scoped memory from prior step outputs.

## Exit Criteria Mapping

- Approved spec doc: this file
- Agreed validation and safety rules: enforced in
  - apps/api/src/validation/workflow.schemas.ts
  - apps/worker/src/engine/execution/step-executor.ts

## Non-Goals in Phase 0

- No persistent cross-run memory.
- No stubbed tool surface in production (`send_email_sms`, `request_approval` remain excluded).

Those land in later phases per docs/ai-agent/guides/n8n-build-phases.md.
