import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import {
    createAuthApiClient,
    createTenantApiClient,
    registerTestUser,
    getTenantDbForTest,
    cleanupTenant,
    cleanupUser,
} from '../fixtures/index.js';
import { readJson } from '../shared.js';
import { logger } from '../../config/logger.js';
import { tenantSchema } from '@neon-monorepo/db';
import { eq } from 'drizzle-orm';

/**
 * End-to-end tests that exercise real flows:
 *   POST /auth/register  → real user + tenant row + real Neon provisioning
 *   POST /auth/login     → real JWT
 *   POST /api/workflows  → real workflow CRUD on the newly-provisioned tenant DB
 *   POST /api/workflows/:id/trigger  → real run creation in tenant DB
 */

const PROVISION_TIMEOUT = 180_000;
const E2E_TIMEOUT = 240_000;

describe('End-to-End: User Registration to Workflow Execution', () => {
    let testUserId: string | undefined;
    let testTenantId: string | undefined;

    afterEach(async () => {
        if (testUserId) await cleanupUser(testUserId);
        if (testTenantId) await cleanupTenant(testTenantId);
        testUserId = undefined;
        testTenantId = undefined;
    });

    it(
        'should complete full flow: register -> login -> create workflow -> trigger -> run',
        { timeout: E2E_TIMEOUT },
        async () => {
            const ctx = await registerTestUser({
                name: 'E2E Test User',
                provisionTimeoutMs: PROVISION_TIMEOUT,
            });
            testUserId = ctx.user.id;
            testTenantId = ctx.tenantId;

            logger.info({ userId: testUserId, tenantId: testTenantId }, 'User registered + provisioned');

            // Verify login works with a fresh login call
            const authClient = createAuthApiClient();
            const loginRes = await authClient.postRaw('/auth/login', {
                email: ctx.email,
                password: ctx.password,
            });
            assert.strictEqual(loginRes.status, 200, 'Login should succeed');
            const loginBody = await readJson<{ user: { id: string } }>(loginRes);
            assert.strictEqual(loginBody.user.id, testUserId);

            // Create workflow via real API with real JWT
            const workflowClient = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
            const createRes = await workflowClient.postRaw('/api/workflows', {
                name: 'E2E Test Workflow',
                description: 'End-to-end test',
            });
            assert.strictEqual(createRes.status, 201, 'Workflow creation should succeed');

            const createBody = await readJson<{ workflow: { id: string } }>(createRes);
            const workflowId = createBody.workflow.id;

            // Create a version
            const dag = {
                steps: [
                    {
                        id: 'trigger',
                        type: 'trigger', name: 'Trigger',
                        dependsOn: [],
                        config: { description: 'Workflow trigger' },
                    },
                ],
                edges: [],
            };
            const versionRes = await workflowClient.postRaw(`/api/workflows/${workflowId}/versions`, { dag });
            assert.strictEqual(versionRes.status, 201, 'Version creation should succeed');
            const versionBody = await readJson<{ version: { id: string } }>(versionRes);

            // Publish the version
            const publishRes = await workflowClient.putRaw(
                `/api/workflows/versions/${versionBody.version.id}/publish`,
                {},
            );
            assert.strictEqual(publishRes.status, 200, 'Version publish should succeed');

            // Trigger workflow
            const triggerRes = await workflowClient.postRaw(`/api/workflows/${workflowId}/trigger`, {
                payload: { testData: 'e2e-test', timestamp: Date.now() },
            });
            assert.strictEqual(triggerRes.status, 202, 'Workflow trigger should succeed');

            const triggerBody = await readJson<{ workflowRunId: string }>(triggerRes);
            const runId = triggerBody.workflowRunId;

            // Verify run exists in real tenant DB
            const db = await getTenantDbForTest(ctx.tenantId);
            const [run] = await db
                .select()
                .from(tenantSchema.workflowRuns)
                .where(eq(tenantSchema.workflowRuns.id, runId));

            assert(run, 'Run should exist in tenant DB');
            assert.strictEqual(run.workflowId, workflowId);
            assert(['pending', 'running', 'completed'].includes(run.status));

            // Also fetch via API
            const runRes = await workflowClient.getRaw(`/api/workflows/runs/${runId}`);
            assert.strictEqual(runRes.status, 200, 'Should retrieve run via API');
            const runBody = await readJson<{ run: { id: string } }>(runRes);
            assert.strictEqual(runBody.run.id, runId);
        },
    );
});

describe('End-to-End: Multi-Tenant Isolation', () => {
    let user1Id: string | undefined;
    let user2Id: string | undefined;
    let tenant1Id: string | undefined;
    let tenant2Id: string | undefined;

    afterEach(async () => {
        if (user1Id) await cleanupUser(user1Id);
        if (user2Id) await cleanupUser(user2Id);
        if (tenant1Id) await cleanupTenant(tenant1Id);
        if (tenant2Id) await cleanupTenant(tenant2Id);
        user1Id = user2Id = tenant1Id = tenant2Id = undefined;
    });

    it('should isolate workflows between tenants', { timeout: E2E_TIMEOUT }, async () => {
        const ctx1 = await registerTestUser({ name: 'Tenant 1 Owner', provisionTimeoutMs: PROVISION_TIMEOUT });
        user1Id = ctx1.user.id;
        tenant1Id = ctx1.tenantId;
        const client1 = createTenantApiClient(ctx1.accessToken, ctx1.tenantContext.externalOrgId);

        const ctx2 = await registerTestUser({ name: 'Tenant 2 Owner', provisionTimeoutMs: PROVISION_TIMEOUT });
        user2Id = ctx2.user.id;
        tenant2Id = ctx2.tenantId;
        const client2 = createTenantApiClient(ctx2.accessToken, ctx2.tenantContext.externalOrgId);

        const create1 = await client1.postRaw('/api/workflows', { name: 'Tenant 1 Workflow' });
        assert.strictEqual(create1.status, 201);
        const body1 = await readJson<{ workflow: { id: string } }>(create1);
        const workflow1Id = body1.workflow.id;

        const create2 = await client2.postRaw('/api/workflows', { name: 'Tenant 2 Workflow' });
        assert.strictEqual(create2.status, 201);
        const body2 = await readJson<{ workflow: { id: string } }>(create2);
        const workflow2Id = body2.workflow.id;

        // Tenant 1 sees only its own
        const list1 = await client1.get<{ workflows: Array<{ id: string }> }>('/api/workflows');
        assert(
            list1.workflows.some((w) => w.id === workflow1Id),
            'Tenant 1 should see its workflow',
        );
        assert(
            !list1.workflows.some((w) => w.id === workflow2Id),
            'Tenant 1 should NOT see Tenant 2 workflow',
        );

        // Tenant 2 sees only its own
        const list2 = await client2.get<{ workflows: Array<{ id: string }> }>('/api/workflows');
        assert(
            list2.workflows.some((w) => w.id === workflow2Id),
            'Tenant 2 should see its workflow',
        );
        assert(
            !list2.workflows.some((w) => w.id === workflow1Id),
            'Tenant 2 should NOT see Tenant 1 workflow',
        );

        // Tenant 1 client cannot read Tenant 2's workflow by ID
        const crossRead = await client1.getRaw(`/api/workflows/${workflow2Id}`);
        assert.strictEqual(crossRead.status, 404, 'Cross-tenant read should 404 (not found in caller tenant)');
    });
});

describe('End-to-End: Token Refresh Flow', () => {
    let testUserId: string | undefined;
    let testTenantId: string | undefined;

    afterEach(async () => {
        if (testUserId) await cleanupUser(testUserId);
        if (testTenantId) await cleanupTenant(testTenantId);
        testUserId = undefined;
        testTenantId = undefined;
    });

    it('should handle token refresh and continued workflow access', { timeout: E2E_TIMEOUT }, async () => {
        const ctx = await registerTestUser({
            name: 'Token Refresh User',
            provisionTimeoutMs: PROVISION_TIMEOUT,
        });
        testUserId = ctx.user.id;
        testTenantId = ctx.tenantId;

        const client1 = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
        const createRes = await client1.postRaw('/api/workflows', { name: 'Refresh Test' });
        assert.strictEqual(createRes.status, 201, 'Can create with initial token');

        // Refresh token
        const authClient = createAuthApiClient();
        const refreshRes = await authClient.postRaw('/auth/refresh', { refreshToken: ctx.refreshToken });
        assert.strictEqual(refreshRes.status, 200, 'Refresh should succeed');

        const refreshBody = await readJson<{ accessToken: string; refreshToken: string }>(refreshRes);
        const newAccessToken = refreshBody.accessToken;

        // Use new token
        const client2 = createTenantApiClient(newAccessToken, ctx.tenantContext.externalOrgId);
        const listRes = await client2.get<{ workflows: Array<{ name: string }> }>('/api/workflows');
        assert(
            listRes.workflows.some((w) => w.name === 'Refresh Test'),
            'Should access workflow with refreshed token',
        );
    });
});
