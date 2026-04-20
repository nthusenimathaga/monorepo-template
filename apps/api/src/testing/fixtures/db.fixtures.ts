import { createControlDb, getTenantDb, controlSchema, tenantSchema } from '@neon-monorepo/db';
import { eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { decrypt } from '../../utils/encryption.js';
import { deleteTenantProject } from '../../services/tenant/neon.service.js';
import type { TenantDb } from '../../db/tenant/client.js';
import type { ControlDb } from '../../db/control/client.js';

let _controlDbInstance: ControlDb | null = null;

/**
 * Get or create singleton control DB connection.
 */
export async function getControlDb(): Promise<ControlDb> {
    if (_controlDbInstance) return _controlDbInstance;
    _controlDbInstance = createControlDb(env.neon.controlDbUrl);
    logger.info('Control DB initialized for testing');
    return _controlDbInstance;
}

/**
 * Resolve a tenant's real (decrypted) connection string from `tenant_projects`.
 * Requires the tenant to have been fully provisioned by the tenant-provision worker.
 */
export async function getTenantDbForTest(tenantId: string): Promise<TenantDb> {
    const controlDb = await getControlDb();

    const [tenantProject] = await controlDb
        .select()
        .from(controlSchema.tenantProjects)
        .where(eq(controlSchema.tenantProjects.tenantId, tenantId))
        .limit(1);

    if (
        !tenantProject?.encryptedConnString ||
        !tenantProject.connStringIv ||
        !tenantProject.connStringTag
    ) {
        throw new Error(
            `Tenant DB connection not configured for tenant ${tenantId} — ensure the tenant-provision worker is running and has completed provisioning.`,
        );
    }

    const connString = decrypt(
        tenantProject.encryptedConnString,
        tenantProject.connStringIv,
        tenantProject.connStringTag,
    );

    return getTenantDb(connString, tenantId);
}

/**
 * Default base URL for the running API under test.
 */
const DEFAULT_API_BASE_URL = `http://localhost:${env.port}`;

/**
 * Poll the tenant's status in the control DB until it is 'active'
 * (meaning the tenant-provision worker has finished creating the Neon
 * project, running migrations, and persisting the encrypted conn string).
 */
export async function waitForTenantActive(
    tenantId: string,
    opts?: { timeoutMs?: number; pollIntervalMs?: number },
): Promise<void> {
    const timeoutMs = opts?.timeoutMs ?? 120_000;
    const pollIntervalMs = opts?.pollIntervalMs ?? 1_000;
    const controlDb = await getControlDb();
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        const [tenant] = await controlDb
            .select({ status: controlSchema.tenants.status })
            .from(controlSchema.tenants)
            .where(eq(controlSchema.tenants.id, tenantId))
            .limit(1);

        if (!tenant) throw new Error(`Tenant ${tenantId} not found while waiting for provisioning`);
        if (tenant.status === 'active') {
            const [project] = await controlDb
                .select({ encryptedConnString: controlSchema.tenantProjects.encryptedConnString })
                .from(controlSchema.tenantProjects)
                .where(eq(controlSchema.tenantProjects.tenantId, tenantId))
                .limit(1);
            if (project?.encryptedConnString) return;
        }
        if (tenant.status === 'migration_pending') {
            throw new Error(
                `Tenant ${tenantId} entered 'migration_pending' — provisioning failed (check worker logs).`,
            );
        }
        await new Promise((r) => setTimeout(r, pollIntervalMs));
    }

    throw new Error(
        `Timed out after ${timeoutMs}ms waiting for tenant ${tenantId} to become active. ` +
        `Is the tenant-provision worker running? (pnpm workers:start)`,
    );
}

export interface RegisteredTestUser {
    user: { id: string; email: string; name: string | null; lastActiveTenantId: string };
    tenantId: string;
    accessToken: string;
    refreshToken: string;
    email: string;
    password: string;
    name: string | null;
    tenantContext: {
        tenantId: string;
        externalOrgId: string;
        name: string;
        slug: string;
        status: 'provisioning' | 'active' | 'migration_pending';
        role: 'owner' | 'admin' | 'member';
        permissions: string[];
    };
}

/**
 * Register a fresh user through the real `/auth/register` endpoint.
 * Exercises the real transactional create (user + tenant + membership + session)
 * AND the real async tenant provisioning pipeline.
 *
 * Returns a fully-authenticated test context (real JWT, real tenantId).
 * By default waits until the tenant is provisioned (status='active') so the
 * caller can immediately issue tenant-scoped API calls.
 */
export async function registerTestUser(opts?: {
    email?: string;
    password?: string;
    name?: string;
    waitForActive?: boolean;
    provisionTimeoutMs?: number;
    baseUrl?: string;
}): Promise<RegisteredTestUser> {
    const baseUrl = opts?.baseUrl ?? DEFAULT_API_BASE_URL;
    const testId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const email = opts?.email ?? `testuser-${testId}@example.com`;
    const password = opts?.password ?? `TestPassword123!${testId}`;
    const name = opts?.name ?? `Test User ${testId}`;

    const response = await fetch(`${baseUrl}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name }),
    });

    if (response.status !== 201) {
        const text = await response.text();
        throw new Error(`Register failed (${response.status}): ${text}`);
    }

    const body = (await response.json()) as {
        accessToken: string;
        refreshToken: string;
        user: RegisteredTestUser['user'];
        tenantContext: RegisteredTestUser['tenantContext'];
    };

    const result: RegisteredTestUser = {
        user: body.user,
        tenantId: body.tenantContext.tenantId,
        accessToken: body.accessToken,
        refreshToken: body.refreshToken,
        email,
        password,
        name,
        tenantContext: body.tenantContext,
    };

    const shouldWait = opts?.waitForActive ?? true;
    if (shouldWait) {
        await waitForTenantActive(result.tenantId, { timeoutMs: opts?.provisionTimeoutMs });

        // Re-login so the JWT reflects the now-active tenant context (permissions
        // may have been populated during provisioning).
        const loginResponse = await fetch(`${baseUrl}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password }),
        });
        if (loginResponse.status === 200) {
            const loginBody = (await loginResponse.json()) as {
                accessToken: string;
                refreshToken: string;
                tenantContext: RegisteredTestUser['tenantContext'];
            };
            result.accessToken = loginBody.accessToken;
            result.refreshToken = loginBody.refreshToken;
            result.tenantContext = loginBody.tenantContext;
        }
    }

    logger.info(
        { userId: result.user.id, tenantId: result.tenantId, provisioned: shouldWait },
        'Test user registered via real /auth/register',
    );
    return result;
}

/**
 * Create a test workflow directly in the tenant DB (assumes tenant is active).
 */
export async function createTestWorkflow(
    tenantId: string,
    overrides?: {
        name?: string;
        description?: string;
        status?: 'draft' | 'active' | 'archived';
    },
): Promise<typeof tenantSchema.workflows.$inferSelect> {
    const db = await getTenantDbForTest(tenantId);
    const testId = Math.random().toString(36).substring(7);

    const [workflow] = await db
        .insert(tenantSchema.workflows)
        .values({
            name: overrides?.name || `Test Workflow ${testId}`,
            description: overrides?.description,
            status: overrides?.status || 'draft',
        })
        .returning();

    if (!workflow) throw new Error('Failed to create test workflow');
    logger.info({ workflowId: workflow.id, tenantId }, 'Test workflow created');
    return workflow;
}

/**
 * Create a workflow version directly in the tenant DB.
 */
export async function createTestWorkflowVersion(
    tenantId: string,
    workflowId: string,
    overrides?: {
        dag?: Record<string, unknown>;
        isPublished?: boolean;
        version?: number;
    },
): Promise<typeof tenantSchema.workflowVersions.$inferSelect> {
    const db = await getTenantDbForTest(tenantId);

    const defaultDag = {
        steps: [
            {
                id: 'trigger',
                type: 'trigger',
                name: 'Workflow trigger',
                dependsOn: [],
                config: { description: 'Workflow trigger' },
            },
        ],
        edges: [],
    };

    const [version] = await db
        .insert(tenantSchema.workflowVersions)
        .values({
            workflowId,
            dag: overrides?.dag || defaultDag,
            isPublished: overrides?.isPublished || false,
            version: overrides?.version || 1,
        })
        .returning();

    if (!version) throw new Error('Failed to create workflow version');
    logger.info({ versionId: version.id, workflowId }, 'Test workflow version created');
    return version;
}

/**
 * Clean up a test tenant end-to-end:
 *   1. Delete tenant-scoped data
 *   2. Delete the Neon project (so we don't accumulate projects in the Neon account)
 *   3. Delete control-plane rows
 *
 * Safe to call even if tenant provisioning never completed.
 */
export async function cleanupTenant(tenantId: string): Promise<void> {
    const controlDb = await getControlDb();

    const [tenantProject] = await controlDb
        .select()
        .from(controlSchema.tenantProjects)
        .where(eq(controlSchema.tenantProjects.tenantId, tenantId))
        .limit(1);

    // 1) Best-effort: clear tenant data if DB reachable
    if (
        tenantProject?.encryptedConnString &&
        tenantProject.connStringIv &&
        tenantProject.connStringTag
    ) {
        try {
            const db = await getTenantDbForTest(tenantId);
            await db.delete(tenantSchema.workflowStepRuns);
            await db.delete(tenantSchema.workflowRuns);
            await db.delete(tenantSchema.webhookDeliveries);
            await db.delete(tenantSchema.workflowTriggers);
            await db.delete(tenantSchema.workflowVersions);
            await db.delete(tenantSchema.workflows);
            await db.delete(tenantSchema.outboxEvents);
            await db.delete(tenantSchema.communicationLogs);
            await db.delete(tenantSchema.recordRelations);
            await db.delete(tenantSchema.recordValues);
            await db.delete(tenantSchema.records);
            await db.delete(tenantSchema.fields);
            await db.delete(tenantSchema.collections);
        } catch (err) {
            logger.warn({ err, tenantId }, 'Failed to clear tenant data during cleanup (continuing)');
        }
    }

    // 2) Delete the Neon project itself
    if (tenantProject?.neonProjectId) {
        try {
            await deleteTenantProject(tenantProject.neonProjectId);
        } catch (err) {
            logger.warn(
                { err, tenantId, neonProjectId: tenantProject.neonProjectId },
                'Failed to delete Neon project during cleanup (continuing)',
            );
        }
    }

    // 3) Control-plane cleanup
    await controlDb
        .delete(controlSchema.tenantEvents)
        .where(eq(controlSchema.tenantEvents.tenantId, tenantId));
    await controlDb
        .delete(controlSchema.tenantProjects)
        .where(eq(controlSchema.tenantProjects.tenantId, tenantId));
    await controlDb
        .delete(controlSchema.userTenants)
        .where(eq(controlSchema.userTenants.tenantId, tenantId));
    await controlDb
        .delete(controlSchema.tenants)
        .where(eq(controlSchema.tenants.id, tenantId));

    logger.info({ tenantId }, 'Test tenant cleaned up (incl. Neon project)');
}

/**
 * Delete a test user (sessions + user row).
 */
export async function cleanupUser(userId: string): Promise<void> {
    const controlDb = await getControlDb();
    await controlDb.delete(controlSchema.sessions).where(eq(controlSchema.sessions.userId, userId));
    await controlDb.delete(controlSchema.users).where(eq(controlSchema.users.id, userId));
    logger.info({ userId }, 'Test user cleaned up');
}
