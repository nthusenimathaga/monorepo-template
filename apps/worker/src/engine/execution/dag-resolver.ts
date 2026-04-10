import type { WorkflowDAG, WorkflowStep } from '../../types/workflow.js';
import { logger } from '../../config/logger.js';

/**
 * Resolve which steps are ready to execute.
 *
 * Rules:
 * - Step is eligible only once (not already queued/running/completed/failed/skipped)
 * - All dependencies must be completed
 * - If dependency failed/skipped, this step is marked skipped
 * - Steps marked by condition output (__skipSteps) are skipped
 */
export function resolveNextSteps(
    dag: WorkflowDAG,
    activeOrFinishedStepIds: Set<string>,
    completedStepIds: Set<string>,
    failedStepIds: Set<string>,
    skippedStepIds: Set<string>,
    blockedStepIds: Set<string>,
): { nextSteps: WorkflowStep[]; skippedStepKeys: string[] } {
    const nextSteps: WorkflowStep[] = [];
    const skippedStepKeys: string[] = [];

    for (const step of dag.steps) {
        // Skip any step that has already been seen by execution state
        if (activeOrFinishedStepIds.has(step.id)) {
            continue;
        }

        // Step blocked by branch decision from condition node
        if (blockedStepIds.has(step.id)) {
            skippedStepKeys.push(step.id);
            continue;
        }

        // Initial step
        if (!step.dependsOn || step.dependsOn.length === 0) {
            nextSteps.push(step);
            continue;
        }

        // Check if all dependencies are satisfied
        const allDependenciesSatisfied = step.dependsOn.every((depId) =>
            completedStepIds.has(depId),
        );

        // Dependency failed/skipped => this node cannot run
        const dependencyFailedOrSkipped = step.dependsOn.some(
            (depId) => failedStepIds.has(depId) || skippedStepIds.has(depId),
        );

        if (dependencyFailedOrSkipped) {
            skippedStepKeys.push(step.id);
            logger.warn(
                {
                    stepId: step.id,
                    blockedBy: step.dependsOn.filter((d) => failedStepIds.has(d) || skippedStepIds.has(d)),
                },
                'Step skipped due to failed/skipped dependency',
            );
            continue;
        }

        if (allDependenciesSatisfied) {
            nextSteps.push(step);
        }
    }

    return { nextSteps, skippedStepKeys };
}

/**
 * Check if workflow execution is complete
 */
export function isWorkflowComplete(
    dag: WorkflowDAG,
    completedStepIds: Set<string>,
    failedStepIds: Set<string>,
    skippedStepIds: Set<string>,
): boolean {
    const totalSteps = dag.steps.length;
    const finishedSteps = completedStepIds.size + failedStepIds.size + skippedStepIds.size;

    // Workflow complete when all steps are completed, failed, or skipped
    return finishedSteps === totalSteps;
}

/**
 * Determine final workflow status
 */
export function getFinalWorkflowStatus(
    failedStepIds: Set<string>,
): 'completed' | 'failed' {
    return failedStepIds.size > 0 ? 'failed' : 'completed';
}
