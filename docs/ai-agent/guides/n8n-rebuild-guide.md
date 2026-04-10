# Rebuilding an n8n-Style AI Agent in This System

This document explains how to rebuild the behavior of n8n's AI Agent node inside this monorepo, based on both the current codebase and public n8n documentation.

## Summary

This repo already has most of the outer orchestration needed for an AI agent system:

- A workflow DAG engine
- An SQS-backed worker for long-running execution
- Persistent workflow runs, step runs, and logs
- An existing `ai_agent` step type

What it does **not** have yet is a true agent loop. The current `ai_agent` step is a single LLM call with a templated prompt, not a tools-based multi-step runtime like n8n's AI Agent.

## What n8n Does Under the Hood

n8n's AI Agent is effectively a tools-enabled agent runtime built on top of LangChain JS.

The core loop is:

1. Build prompt state from instructions, input, memory, and available tools.
2. Send that state to a model.
3. Let the model either:
   - return a final answer, or
   - request one or more tool calls.
4. Execute the requested tools in the runtime.
5. Feed tool results back into the model.
6. Repeat until the model stops or an iteration limit is reached.

That is the key behavior you need to recreate.

## What This Repo Already Has

The main execution shell already exists.

### Workflow engine

- `apps/worker/src/index.ts` loads workflow runs, claims step runs, executes a step, persists output, resolves next DAG steps, and re-enqueues downstream work.

### Current AI step

- `apps/worker/src/engine/execution/step-executor.ts` contains the current `ai_agent` handler.
- Today it only:
  - reads provider/model/prompt config
  - interpolates workflow context into a user prompt
  - makes one OpenAI chat completions request
  - stores the returned text

### Persistence

- `packages/db/src/tenant/schema.ts` already stores:
  - `workflow_runs`
  - `workflow_step_runs`
  - `workflow_logs`

That means you do **not** need to invent a new orchestration system. You only need to replace the internals of the `ai_agent` step with a real agent runtime.

## The Correct Architecture Here

Keep the outer DAG worker as-is.

Rebuild the inner `ai_agent` step as its own agent runtime with four layers:

1. Provider layer
2. Tool registry
3. Agent loop
4. Memory/tracing layer

### 1. Provider layer

Create a small abstraction around model providers so the worker does not directly hardcode one OpenAI HTTP call.

Responsibilities:

- Send chat/tool-calling requests
- Normalize model responses
- Normalize tool call requests
- Normalize final text/output

Keep this minimal. You do not need LangChain to get the core behavior.

### 2. Tool registry

Define tools as typed server-side capabilities.

Each tool should have:

- name
- description
- JSON-schema-like input definition
- execute function

Example categories for this repo:

- fetch external URL
- read workflow/run context
- trigger another workflow
- query tenant project/workflow metadata
- send email or SMS through existing systems

The model should never execute arbitrary code. It should only choose from server-approved tools.

### 3. Agent loop

This is the missing part today.

Basic loop:

```ts
let messages = initialMessages;
let iterations = 0;

while (iterations < maxIterations) {
  const response = await provider.generate({
    messages,
    tools,
  });

  if (response.finalText) {
    return {
      success: true,
      output: { text: response.finalText },
    };
  }

  if (response.toolCalls.length === 0) {
    return {
      success: true,
      output: { text: response.text ?? '' },
    };
  }

  for (const toolCall of response.toolCalls) {
    const result = await executeTool(toolCall, runtimeContext);

    messages.push({
      role: 'tool',
      tool_call_id: toolCall.id,
      content: JSON.stringify(result),
    });
  }

  iterations += 1;
}

return {
  success: false,
  error: {
    code: 'MAX_ITERATIONS_EXCEEDED',
    message: 'Agent exceeded iteration limit',
  },
};
```

That loop is the core of the n8n-style behavior.

### 4. Memory and tracing layer

There are two distinct concerns:

- memory for future turns
- traceability for debugging

For this repo:

- Phase 1: use workflow run context plus logs only
- Phase 2: add dedicated persisted chat memory

You already have `workflow_logs`, which is enough to start tracing:

- model request started
- tool selected
- tool result summary
- model final answer
- iteration count

If you want true conversational continuity later, add a dedicated table such as `agent_messages` keyed by tenant, workflow run, and step key.

## Best Way To Fit This Into This Monorepo

### Keep agent execution in the worker

Do not move this into the API process.

Why:

- the worker already owns long-running execution
- the worker already handles retries
- the worker already persists step output and status
- agent/tool loops can take multiple round trips and belong in async execution

### Keep tools modular

Do not build one generic mega-tool.

Prefer small domain tools like:

- `fetch_url`
- `get_run_context`
- `list_workflows`
- `trigger_workflow`
- `send_email`

This matches the existing modular style of the repo.

### Start provider-native, not LangChain-first

Since the worker is already plain TypeScript and currently calls OpenAI directly, the fastest path is:

- introduce a provider abstraction
- use provider-native tool calling
- keep the runtime lightweight

LangChain is optional, not required.

### Add memory after tool calling works

Do not start by implementing long-term memory.

Order of operations should be:

1. real tool-calling loop
2. trace logging
3. safe tool validation
4. persistent memory if needed

## Concrete Mapping From n8n to This Repo

### n8n AI Agent node

Maps to:

- `ai_agent` step type in `apps/worker/src/types/workflow.ts`
- `ai_agent` execution path in `apps/worker/src/engine/execution/step-executor.ts`

### n8n tool sub-nodes

Maps to:

- a worker-side tool registry
- workflow-configured enabled tools in the step config

### n8n memory nodes

Maps to:

- workflow run context for phase 1
- tenant Postgres-backed message history for phase 2

### n8n workflow tool

Maps naturally to:

- a server-side tool that creates or enqueues another workflow run

### n8n execution traces

Maps to:

- `workflow_logs`
- optional future `agent_messages` or `agent_tool_calls` tables

## Recommended Build Plan

### Phase 1: make `ai_agent` a real agent

Change the current step handler so it:

- supports tool declarations
- calls the model in a loop
- executes requested tools
- stops on final answer or max iterations

### Phase 2: extend workflow schema

Update workflow validation to support richer `ai_agent` config such as:

- `provider`
- `model`
- `systemPrompt`
- `tools`
- `maxIterations`
- `temperature`
- `memoryMode`
- `outputMode`

### Phase 3: add observability

Persist:

- each model iteration
- each tool call
- tool result summary
- final answer metadata

### Phase 4: add memory

If you need chat-style continuity across executions, add a dedicated message store in the tenant DB.

## Minimal Folder Structure To Add

Suggested worker modules:

```text
apps/worker/src/engine/
  agent-runtime.ts
  agent-provider.ts
  tool-registry.ts
  tool-executor.ts
  memory-store.ts
  step-executor.ts
```

Possible tool modules:

```text
apps/worker/src/tools/
  fetch-url.tool.ts
  get-run-context.tool.ts
  list-workflows.tool.ts
  trigger-workflow.tool.ts
```

## Important Implementation Rules

### Validate tool inputs strictly

Never trust model-generated tool arguments directly.

Always:

- validate shape
- coerce where safe
- reject unknown or unsafe values

### Enforce tenant permissions in the tool layer

The agent runtime should not bypass tenant boundaries.

Tool executors must receive tenant-aware runtime context and enforce access rules explicitly.

### Set hard limits

You need guardrails for:

- max iterations
- max tool calls per step
- per-step timeout
- max response size
- allowed outbound domains for fetch tools

### Log enough to debug failures

Without detailed trace logs, agent systems become hard to operate.

At minimum log:

- selected model
- enabled tools
- iteration count
- tool names invoked
- summarized tool results
- failure reasons

## Final Recommendation

The right way to rebuild n8n-like AI agents in this system is:

- keep the existing workflow worker as the outer orchestration shell
- replace the current one-shot `ai_agent` implementation with a true iterative tool-calling loop
- expose internal capabilities as validated tools
- add memory only after the core loop is stable

That gives you the same essential behavior as n8n's AI Agent without forcing the rest of your architecture to change.

## Short Version

You do **not** need to rebuild n8n.

You need to:

1. keep your current DAG worker
2. turn `ai_agent` from one LLM call into a tool-calling loop
3. register safe tools
4. persist traces and optional memory

That is the cleanest path for this repo.