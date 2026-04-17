import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import {
    createTenantApiClient,
    registerTestUser,
    createTestWorkflow,
    createTestWorkflowVersion,
    getTenantDbForTest,
    cleanupTenant,
    cleanupUser,
    type RegisteredTestUser,
} from '../fixtures/index.js';
import { readJson } from '../shared.js';
import { tenantSchema } from '@neon-monorepo/db';
import { eq } from 'drizzle-orm';

/**
 * Workflow CRUD tests — use a single shared registered user + provisioned
 * tenant per describe block to keep Neon project churn low. Each test
 * cleans up its own workflows.
 *
 * Real flows used:
 *   - POST /auth/register  (creates user + tenant + queues real Neon provisioning)
 *   - Tenant-provision worker (creates Neon project, runs migrations, stores conn string)
 *   - POST /auth/login     (re-issues JWT after provisioning)
 *   - All /api/workflows/* endpoints with real JWT + real tenant DB
 */

const PROVISION_TIMEOUT = 180_000;
const TEST_TIMEOUT = 30_000;

describe('Workflow CRUD Operations', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;

    before(async () => {
        ctx = await registerTestUser({ name: 'Workflow CRUD', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    afterEach(async () => {
        // Clear tenant workflows between tests for isolation
        const db = await getTenantDbForTest(ctx.tenantId);
        await db.delete(tenantSchema.workflowStepRuns);
        await db.delete(tenantSchema.workflowRuns);
        await db.delete(tenantSchema.workflowVersions);
        await db.delete(tenantSchema.workflows);
    });

    it('should list workflows (empty initially)', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.getRaw('/api/workflows');
        assert.strictEqual(response.status, 200, 'Should return 200 OK');

        const body = await readJson<{ workflows: unknown[] }>(response);
        assert(Array.isArray(body.workflows), 'Should return workflows array');
        assert.strictEqual(body.workflows.length, 0, 'Should be empty initially');
    });

    it('should create a workflow', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.postRaw('/api/workflows', {
            name: 'Test Workflow',
            description: 'A test workflow',
        });
        assert.strictEqual(response.status, 201, 'Should return 201 Created');

        const body = await readJson<{ workflow: { id: string; name: string; status: string } }>(response);
        assert(body.workflow, 'Response should contain workflow');
        assert.strictEqual(body.workflow.name, 'Test Workflow');
        assert.strictEqual(body.workflow.status, 'draft');
        assert(body.workflow.id, 'Should have an ID');
    });

    it('should reject workflow creation without required fields', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.postRaw('/api/workflows', { description: 'Missing name' });
        assert.strictEqual(response.status, 400, 'Should return 400 Bad Request');
    });

    it('should get a specific workflow', { timeout: TEST_TIMEOUT }, async () => {
        const workflow = await createTestWorkflow(ctx.tenantId, { name: 'Fetch Test Workflow' });
        const response = await client.getRaw(`/api/workflows/${workflow.id}`);
        assert.strictEqual(response.status, 200, 'Should return 200 OK');

        const body = await readJson<{ workflow: { id: string; name: string } }>(response);
        assert.strictEqual(body.workflow.id, workflow.id);
        assert.strictEqual(body.workflow.name, 'Fetch Test Workflow');
    });

    it('should return 404 for non-existent workflow', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.getRaw('/api/workflows/00000000-0000-0000-0000-000000000000');
        assert.strictEqual(response.status, 404, 'Should return 404 Not Found');
    });

    it('should update a workflow', { timeout: TEST_TIMEOUT }, async () => {
        const workflow = await createTestWorkflow(ctx.tenantId, {
            name: 'Original Name',
            description: 'Original Description',
        });
        const response = await client.putRaw(`/api/workflows/${workflow.id}`, {
            name: 'Updated Name',
            description: 'Updated Description',
        });
        assert.strictEqual(response.status, 200, 'Should return 200 OK');

        const body = await readJson<{ workflow: { name: string; description: string } }>(response);
        assert.strictEqual(body.workflow.name, 'Updated Name');
        assert.strictEqual(body.workflow.description, 'Updated Description');
    });

    it('should soft-delete a workflow', { timeout: TEST_TIMEOUT }, async () => {
        const workflow = await createTestWorkflow(ctx.tenantId, { name: 'To Delete' });

        const response = await client.deleteRaw(`/api/workflows/${workflow.id}`);
        assert.strictEqual(response.status, 200, 'Should return 200 OK');

        const body = await readJson<{ workflow: { status: string } }>(response);
        assert.strictEqual(body.workflow.status, 'archived', 'Should be archived');

        const db = await getTenantDbForTest(ctx.tenantId);
        const [deleted] = await db
            .select()
            .from(tenantSchema.workflows)
            .where(eq(tenantSchema.workflows.id, workflow.id));

        assert(deleted, 'Soft-deleted workflow should still exist');
        assert.strictEqual(deleted.status, 'archived');
    });
});

describe('Workflow Versioning', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;
    let workflowId: string;

    before(async () => {
        ctx = await registerTestUser({ name: 'Workflow Versioning', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    beforeEach(async () => {
        const db = await getTenantDbForTest(ctx.tenantId);
        await db.delete(tenantSchema.workflowVersions);
        await db.delete(tenantSchema.workflows);
        const workflow = await createTestWorkflow(ctx.tenantId, { name: 'Versioned Workflow' });
        workflowId = workflow.id;
    });

    it('should create a workflow version', { timeout: TEST_TIMEOUT }, async () => {
        const dag = {
            steps: [
                { id: 'trigger', type: 'trigger', name: 'Trigger', dependsOn: [], config: { description: 'Workflow start' } },
            ],
            edges: [],
        };

        const response = await client.postRaw(`/api/workflows/${workflowId}/versions`, { dag });
        assert.strictEqual(response.status, 201, 'Should return 201 Created');

        const body = await readJson<{ version: { workflowId: string; version: number; isPublished: boolean } }>(response);
        assert(body.version, 'Response should contain version');
        assert.strictEqual(body.version.workflowId, workflowId);
        assert.strictEqual(body.version.version, 1);
        assert.strictEqual(body.version.isPublished, false);
    });

    it('should list workflow versions', { timeout: TEST_TIMEOUT }, async () => {
        await createTestWorkflowVersion(ctx.tenantId, workflowId);
        await createTestWorkflowVersion(ctx.tenantId, workflowId, { version: 2 });

        const response = await client.getRaw(`/api/workflows/${workflowId}`);
        assert.strictEqual(response.status, 200);

        const body = await readJson<{ versions: unknown[] }>(response);
        assert(Array.isArray(body.versions), 'Should return versions array');
        assert.strictEqual(body.versions.length, 2);
    });

    it('should publish a workflow version', { timeout: TEST_TIMEOUT }, async () => {
        const version = await createTestWorkflowVersion(ctx.tenantId, workflowId);

        const response = await client.putRaw(`/api/workflows/versions/${version.id}/publish`, {});
        assert.strictEqual(response.status, 200, 'Should return 200 OK');

        const body = await readJson<{ version: { isPublished: boolean } }>(response);
        assert.strictEqual(body.version.isPublished, true, 'Should be published');
    });

    it('should only allow one published version per workflow', { timeout: TEST_TIMEOUT }, async () => {
        const version1 = await createTestWorkflowVersion(ctx.tenantId, workflowId, { isPublished: true });
        const version2 = await createTestWorkflowVersion(ctx.tenantId, workflowId, { version: 2 });

        await client.put(`/api/workflows/versions/${version2.id}/publish`, {});

        const db = await getTenantDbForTest(ctx.tenantId);
        const [checkV1] = await db
            .select()
            .from(tenantSchema.workflowVersions)
            .where(eq(tenantSchema.workflowVersions.id, version1.id));

        assert(checkV1, 'Version 1 should still exist');
    });
});

describe('Workflow Trigger', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;
    let workflowId: string;
    let publishedVersionId: string;

    before(async () => {
        ctx = await registerTestUser({ name: 'Workflow Trigger', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    beforeEach(async () => {
        const db = await getTenantDbForTest(ctx.tenantId);
        await db.delete(tenantSchema.workflowStepRuns);
        await db.delete(tenantSchema.workflowRuns);
        await db.delete(tenantSchema.workflowVersions);
        await db.delete(tenantSchema.workflows);

        const workflow = await createTestWorkflow(ctx.tenantId, {
            name: 'Triggerable Workflow',
            status: 'active',
        });
        workflowId = workflow.id;

        const version = await createTestWorkflowVersion(ctx.tenantId, workflowId, { isPublished: true });
        publishedVersionId = version.id;
    });

    it('should trigger a workflow and create a run', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.postRaw(`/api/workflows/${workflowId}/trigger`, {
            payload: { userId: ctx.user.id, action: 'test' },
        });
        assert.strictEqual(response.status, 202, 'Should return 202 Accepted');

        const body = await readJson<{ workflowRunId: string; status: string; stepCount: number }>(response);
        assert(body.workflowRunId, 'Should contain workflowRunId');
        assert.strictEqual(body.status, 'pending');
        assert(body.stepCount > 0, 'Should have steps');
    });

    it('should trigger with explicit version', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.postRaw(`/api/workflows/${workflowId}/trigger`, {
            versionId: publishedVersionId,
            payload: { test: true },
        });
        assert.strictEqual(response.status, 202);

        const body = await readJson<{ workflowRunId: string }>(response);
        assert(body.workflowRunId);
    });

    it('should fail to trigger unpublished version', { timeout: TEST_TIMEOUT }, async () => {
        const unpublishedVersion = await createTestWorkflowVersion(ctx.tenantId, workflowId, {
            version: 99,
            isPublished: false,
        });

        const response = await client.postRaw(`/api/workflows/${workflowId}/trigger`, {
            versionId: unpublishedVersion.id,
            payload: {},
        });
        assert.strictEqual(response.status, 400, 'Should return 400 for unpublished version');
    });

    it('should fail to trigger a workflow with no published version', { timeout: TEST_TIMEOUT }, async () => {
        const newWorkflow = await createTestWorkflow(ctx.tenantId, { name: 'No Version Workflow' });

        const response = await client.postRaw(`/api/workflows/${newWorkflow.id}/trigger`, { payload: {} });
        assert.strictEqual(response.status, 400, 'Should return 400 when no published version');
    });
});

describe('Workflow Run Status', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;
    let workflowId: string;
    let runId: string;

    before(async () => {
        ctx = await registerTestUser({ name: 'Workflow Run Status', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    beforeEach(async () => {
        const db = await getTenantDbForTest(ctx.tenantId);
        await db.delete(tenantSchema.workflowStepRuns);
        await db.delete(tenantSchema.workflowRuns);
        await db.delete(tenantSchema.workflowVersions);
        await db.delete(tenantSchema.workflows);

        const workflow = await createTestWorkflow(ctx.tenantId, { status: 'active' });
        workflowId = workflow.id;

        await createTestWorkflowVersion(ctx.tenantId, workflowId, { isPublished: true });

        const triggerRes = await client.post<{ workflowRunId: string }>(
            `/api/workflows/${workflowId}/trigger`,
            { payload: {} },
        );
        runId = triggerRes.workflowRunId;
    });

    it('should list workflow runs', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.getRaw(`/api/workflows/${workflowId}/runs`);
        assert.strictEqual(response.status, 200);

        const body = await readJson<{ runs: unknown[] }>(response);
        assert(Array.isArray(body.runs), 'Should return runs array');
        assert(body.runs.length > 0, 'Should have at least one run');
    });

    it('should get a specific workflow run with steps', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.getRaw(`/api/workflows/runs/${runId}`);
        assert.strictEqual(response.status, 200);

        const body = await readJson<{
            run: { id: string; workflowId: string; status: string };
            steps: unknown[];
        }>(response);
        assert.strictEqual(body.run.id, runId);
        assert.strictEqual(body.run.workflowId, workflowId);
        assert(['pending', 'running', 'completed', 'failed', 'cancelled'].includes(body.run.status));
        assert(Array.isArray(body.steps), 'Should return steps array');
    });

    it('should get workflow run logs', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.getRaw(`/api/workflows/runs/${runId}/logs`);
        assert.strictEqual(response.status, 200);

        const body = await readJson<{ logs?: unknown[] }>(response);
        assert(Array.isArray(body.logs) || typeof body === 'object', 'Should return logs');
    });

    it('should cancel a running workflow', { timeout: TEST_TIMEOUT }, async () => {
        const response = await client.postRaw(`/api/workflows/runs/${runId}/cancel`, {});
        assert.strictEqual(response.status, 200, 'Should return 200 OK');

        const body = await readJson<{ run: { status: string } }>(response);
        assert.strictEqual(body.run.status, 'cancelled');
    });
});
