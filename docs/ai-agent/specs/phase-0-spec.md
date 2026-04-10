# AI Agent Phase 0 Spec: Scope and Guardrails

This document defines the locked scope and hard safety limits for the first AI agent release.

## Status

- Phase: 0
- Scope status: locked
- Validation status: implemented in API and worker
- Owner: workflow platform
- Date: 2026-04-09

## Locked Tool Surface Area

The app now recognizes the full Tool Catalog list, with Phase 0 defaults still focused on the initial safe subset.

Registered tool names:

- fetch_url
- get_run_context
- list_workflows
- trigger_workflow
- send_email_sms
- get_workflow_context
- schedule_followup
- request_approval
- call_rest_api

Notes:
- Tool names are validated in workflow schema for ai_agent steps.
- Unknown tools are rejected.

## Hard Runtime Limits

The ai_agent config must respect these limits:

- maxIterations: integer 1-12 (default 6)
- maxToolCallsPerStep: integer 1-25 (default 10)
- stepTimeoutMs: integer 1000-300000 (default 120000)
- maxResponseBytes: integer 1024-1000000 (default 100000)
- temperature: number 0-1 (default 0.2)
- allowedOutboundDomains: up to 25 domains

Outbound safety:
- Domains must be valid hostnames.
- For provider=openai, allowedOutboundDomains must include api.openai.com when a non-empty list is provided.

## ai_agent Config Contract

Required shape for ai_agent config:

- provider: openai
- model: string (1-100)
- systemPrompt: string (1-6000)
- tools: array of allowed Phase 0 tool names
- maxIterations: integer limits above
- temperature: number limits above
- outputMode: text or json

Optional fields:

- prompt: string (1-12000)
- maxToolCallsPerStep
- stepTimeoutMs
- maxResponseBytes
- allowedOutboundDomains

Defaults:

- provider: openai
- model: gpt-4o-mini
- systemPrompt: You are a workflow automation assistant.
- prompt: Summarize this JSON context: {{trigger}}
- tools: all Phase 0 tools
- outputMode: text

## Validation and Safety Rules

API schema validation:

- ai_agent config is strict and rejects unknown fields.
- All bounds and enum values are validated before workflow version creation.

Worker runtime validation:

- ai_agent config is validated again before provider call.
- Unsupported providers are rejected.
- Calls abort at stepTimeoutMs.
- Oversized model responses are rejected by maxResponseBytes.

## Exit Criteria Mapping

- Approved spec doc: this file
- Agreed validation and safety rules: enforced in
  - apps/api/src/validation/workflow.schemas.ts
  - apps/worker/src/engine/execution/step-executor.ts

## Non-Goals in Phase 0

- No multi-iteration tool execution loop yet.
- No persistent memory.
- No external arbitrary REST execution tool.

Those land in later phases per docs/ai-agent/guides/n8n-build-phases.md.
