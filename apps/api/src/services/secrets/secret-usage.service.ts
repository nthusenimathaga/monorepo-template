import { desc, eq } from 'drizzle-orm';
import { tenantSchema } from '@neon-monorepo/db';
import type { TenantDb } from '../../db/tenant/client.js';
import type { WorkflowDAG, WorkflowStep } from '../../types/workflow.js';

/**
 * A single usage of a tenant secret inside a workflow DAG.
 *
 * `reason` explains which config field referenced the secret so the UI
 * can give a precise hint (e.g. "api_call secretKeyRef").
 */
export interface SecretStepUsage {
    stepId: string;
    stepType: string;
    stepName: string;
    reason: string;
}

/**
 * An aggregated usage across a single workflow (latest published version).
 */
export interface SecretWorkflowUsage {
    workflowId: string;
    workflowName: string;
    versionId: string;
    version: number;
    steps: SecretStepUsage[];
}

/**
 * Scan a DAG for references to the given secret `key`.
 *
 * Current reference surfaces:
 *  - `api_call.secretKeyRef` (Phase 4 step-form builder; see
 *    `apiCallConfigSchema` in workflow-contracts).
 *  - `ai_agent.tools[].secretKeyRef` (defensive — some tool configs may
 *    carry a per-tool secret reference). The DAG shape is permissive
 *    (`config: Record<string, unknown>`) so we walk it defensively
 *    rather than relying on a typed narrowing.
 *
 * Exported for unit tests.
 */
export function scanWorkflowForSecretRefs(dag: WorkflowDAG, key: string): SecretStepUsage[] {
    if (!key) return [];
    const usages: SecretStepUsage[] = [];
    const steps = Array.isArray(dag?.steps) ? dag.steps : [];

    for (const step of steps) {
        const stepUsages = collectStepUsages(step, key);
        usages.push(...stepUsages);
    }
    return usages;
}

function collectStepUsages(step: WorkflowStep, key: string): SecretStepUsage[] {
    const config = (step?.config ?? {}) as Record<string, unknown>;
    const found: SecretStepUsage[] = [];

    if (step.type === 'api_call') {
        if (typeof config['secretKeyRef'] === 'string' && config['secretKeyRef'] === key) {
            found.push({
                stepId: step.id,
                stepType: step.type,
                stepName: step.name,
                reason: 'api_call.secretKeyRef',
            });
        }
    }

    if (step.type === 'ai_agent') {
        // Top-level secretKeyRef (future-proofing) + any per-tool secretKeyRef.
        if (typeof config['secretKeyRef'] === 'string' && config['secretKeyRef'] === key) {
            found.push({
                stepId: step.id,
                stepType: step.type,
                stepName: step.name,
                reason: 'ai_agent.secretKeyRef',
            });
        }
        const toolConfigs = config['toolConfigs'];
        if (toolConfigs && typeof toolConfigs === 'object') {
            for (const [toolName, toolCfg] of Object.entries(toolConfigs as Record<string, unknown>)) {
                if (
                    toolCfg &&
                    typeof toolCfg === 'object' &&
                    typeof (toolCfg as Record<string, unknown>)['secretKeyRef'] === 'string' &&
                    (toolCfg as Record<string, unknown>)['secretKeyRef'] === key
                ) {
                    found.push({
                        stepId: step.id,
                        stepType: step.type,
                        stepName: step.name,
                        reason: `ai_agent.toolConfigs.${toolName}.secretKeyRef`,
                    });
                }
            }
        }
    }

    return found;
}

/**
 * List usages of the given secret `key` across every workflow in the
 * tenant's latest **published** version. Drafts are deliberately excluded
 * — the goal is to warn operators when deleting a secret will break a
 * workflow currently in production.
 */
export async function listSecretUsages(
    tenantDb: TenantDb,
    key: string,
): Promise<SecretWorkflowUsage[]> {
    if (!key) return [];

    const rows = await tenantDb
        .select({
            versionId: tenantSchema.workflowVersions.id,
            version: tenantSchema.workflowVersions.version,
            dag: tenantSchema.workflowVersions.dag,
            workflowId: tenantSchema.workflows.id,
            workflowName: tenantSchema.workflows.name,
        })
        .from(tenantSchema.workflowVersions)
        .innerJoin(
            tenantSchema.workflows,
            eq(tenantSchema.workflows.id, tenantSchema.workflowVersions.workflowId),
        )
        .where(
            eq(tenantSchema.workflowVersions.isPublished, true),
        )
        .orderBy(desc(tenantSchema.workflowVersions.version));

    // A workflow may have multiple published rows historically if the
    // `isPublished=false` flip in `publishWorkflowVersion` ever failed
    // mid-flight. Keep only the latest per workflow.
    const latestByWorkflow = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
        if (!latestByWorkflow.has(row.workflowId)) {
            latestByWorkflow.set(row.workflowId, row);
        }
    }

    const usages: SecretWorkflowUsage[] = [];
    for (const row of latestByWorkflow.values()) {
        const dag = row.dag as WorkflowDAG | null;
        if (!dag) continue;
        const steps = scanWorkflowForSecretRefs(dag, key);
        if (steps.length === 0) continue;
        usages.push({
            workflowId: row.workflowId,
            workflowName: row.workflowName,
            versionId: row.versionId,
            version: row.version,
            steps,
        });
    }

    return usages;
}
