/**
 * AI agent rollout controls (Phase 7).
 *
 * Two independent guardrails sit in front of every ai_agent step:
 *
 * 1. Kill switch — a global emergency brake. When AI_AGENT_KILL_SWITCH=1 is set
 *    in the environment, every ai_agent step returns AI_AGENT_KILL_SWITCH and
 *    never reaches the provider. We read the env live (not the cached `env`
 *    object) so ops can flip the switch on a running process (e.g. via ECS task
 *    restart or systemd override) and the next step respects it without
 *    redeploying code.
 *
 * 2. Percentage rollout — a deterministic, tenant-stable canary ramp. A tenant
 *    id hashes into a 0-99 bucket; a tenant is "in the rollout" if its bucket
 *    is strictly less than AI_AGENT_ROLLOUT_PERCENT. Same tenant always maps
 *    to the same bucket, so behavior is stable across worker restarts and
 *    across the fleet.
 *
 * The per-tenant `aiAgentEnabled` column in the control DB is NOT replaced —
 * rollout sits before it. Order of evaluation in step-executor:
 *   killSwitch -> rolloutPercent -> tenant policy.enabled -> quotas -> run.
 */

import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';

export function isAIAgentKillSwitchActive(): boolean {
    // Live read so operators can flip the switch on a running process.
    return process.env['AI_AGENT_KILL_SWITCH'] === '1';
}

/**
 * Map a tenant id to a stable bucket in [0, 100).
 * Uses SHA-256 truncated to 4 bytes to stay fast and deterministic.
 */
export function tenantRolloutBucket(tenantId: string): number {
    const digest = createHash('sha256').update(tenantId).digest();
    const value = digest.readUInt32BE(0);
    return value % 100;
}

export function isTenantInRollout(tenantId: string, rolloutPercent = env.aiAgent.rolloutPercent): boolean {
    if (rolloutPercent >= 100) return true;
    if (rolloutPercent <= 0) return false;
    return tenantRolloutBucket(tenantId) < rolloutPercent;
}
