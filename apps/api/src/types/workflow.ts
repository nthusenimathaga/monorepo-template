/**
 * Re-export workflow types from the shared contracts package.
 *
 * Historical note: this file used to define a local `StepType` that included
 * an orphan `'http'` value that was never accepted by the Zod validation or
 * consumed anywhere. Phase 1 removes that drift and unifies types via
 * `@neon-monorepo/workflow-contracts`.
 */

export type {
    StepType,
    TriggerType,
    WorkflowStep,
    WorkflowDAG,
    WorkflowContext,
    StepExecutionResult,
} from '@neon-monorepo/workflow-contracts';

export { STEP_TYPES, TRIGGER_TYPES } from '@neon-monorepo/workflow-contracts';
