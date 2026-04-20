/**
 * Re-export workflow types from the shared contracts package.
 * See `packages/workflow-contracts/src/types.ts` for the canonical definitions.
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
