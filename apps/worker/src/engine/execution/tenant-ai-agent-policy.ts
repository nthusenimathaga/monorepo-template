import { eq } from 'drizzle-orm';
import { controlSchema, type createControlDb } from '@neon-monorepo/db';
import {
    DEFAULT_TENANT_AI_AGENT_POLICY,
    type TenantAIAgentPolicy,
} from '../types/ai-agent-policy.js';

type ControlDb = ReturnType<typeof createControlDb>;

/**
 * Loads tenant-level ai_agent policy from control DB.
 * Defaults are permissive (enabled) with bounded quotas.
 */
export async function loadTenantAIAgentPolicy(
    controlDb: ControlDb,
    tenantId: string,
): Promise<TenantAIAgentPolicy> {
    const [tenant] = await controlDb
        .select({
            enabled: controlSchema.tenants.aiAgentEnabled,
            maxRunsPerHour: controlSchema.tenants.aiAgentMaxRunsPerHour,
            maxToolCallsPerHour: controlSchema.tenants.aiAgentMaxToolCallsPerHour,
        })
        .from(controlSchema.tenants)
        .where(eq(controlSchema.tenants.id, tenantId))
        .limit(1);

    if (!tenant) {
        return DEFAULT_TENANT_AI_AGENT_POLICY;
    }

    return {
        enabled: tenant.enabled,
        maxRunsPerHour: Math.max(0, Number(tenant.maxRunsPerHour ?? DEFAULT_TENANT_AI_AGENT_POLICY.maxRunsPerHour)),
        maxToolCallsPerHour: Math.max(0, Number(tenant.maxToolCallsPerHour ?? DEFAULT_TENANT_AI_AGENT_POLICY.maxToolCallsPerHour)),
    };
}
