import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import {
    createAuthApiClient,
    createTenantApiClient,
    cleanupTenant,
    cleanupUser,
} from '../fixtures/index.js';
import { readJson } from '../shared.js';

/**
 * Auth tests exercise the real `/auth/register` + `/auth/login` endpoints
 * (and therefore the real tenant-provision pipeline). Each test that
 * registers takes several seconds because a real Neon project is created.
 */

interface RegisterResponse {
    user: { id: string; email: string; name: string | null; lastActiveTenantId: string };
    accessToken: string;
    refreshToken: string;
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

const REGISTER_TIMEOUT = 30_000;

describe('Auth Routes - Registration & Login', () => {
    let testUserId: string | undefined;
    let testTenantId: string | undefined;

    afterEach(async () => {
        if (testUserId) await cleanupUser(testUserId);
        if (testTenantId) await cleanupTenant(testTenantId);
        testUserId = undefined;
        testTenantId = undefined;
    });

    it('should register a new user and create a default tenant', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;
        const password = 'TestPassword123!';

        const response = await client.postRaw('/auth/register', {
            email,
            password,
            name: 'Test User',
        });

        assert.strictEqual(response.status, 201, 'Should return 201 Created');

        const body = await readJson<RegisterResponse>(response);
        assert(body.user, 'Response should contain user');
        assert(body.accessToken, 'Response should contain accessToken');
        assert(body.refreshToken, 'Response should contain refreshToken');
        assert(body.tenantContext, 'Response should contain tenantContext');

        testUserId = body.user.id;
        testTenantId = body.tenantContext.tenantId;

        assert.strictEqual(body.user.email, email);
        assert(body.user.id);
        assert(body.tenantContext.tenantId);
        assert.strictEqual(body.tenantContext.role, 'owner');
        assert(
            ['provisioning', 'active'].includes(body.tenantContext.status),
            `Unexpected tenant status: ${body.tenantContext.status}`,
        );
    });

    it('should reject registration with invalid email', async () => {
        const client = createAuthApiClient();
        const response = await client.postRaw('/auth/register', {
            email: 'not-an-email',
            password: 'TestPassword123!',
            name: 'Test User',
        });
        assert.strictEqual(response.status, 400, 'Should return 400 Bad Request');
    });

    it('should reject registration with weak password', async () => {
        const client = createAuthApiClient();
        const response = await client.postRaw('/auth/register', {
            email: 'valid@example.com',
            password: 'weak',
            name: 'Test User',
        });
        assert.strictEqual(response.status, 400, 'Should return 400 for weak password');
    });

    it('should reject duplicate email registration', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;
        const password = 'TestPassword123!';

        const response1 = await client.postRaw('/auth/register', { email, password, name: 'Test User' });
        assert.strictEqual(response1.status, 201);
        const body1 = await readJson<RegisterResponse>(response1);
        testUserId = body1.user.id;
        testTenantId = body1.tenantContext.tenantId;

        const response2 = await client.postRaw('/auth/register', { email, password, name: 'Another User' });
        assert.strictEqual(response2.status, 409, 'Should return 409 Conflict');
    });

    it('should login with valid credentials', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;
        const password = 'TestPassword123!';

        const registerRes = await client.postRaw('/auth/register', { email, password, name: 'Test User' });
        const registerBody = await readJson<RegisterResponse>(registerRes);
        testUserId = registerBody.user.id;
        testTenantId = registerBody.tenantContext.tenantId;

        const loginRes = await client.postRaw('/auth/login', { email, password });
        assert.strictEqual(loginRes.status, 200, 'Should return 200 OK');

        const loginBody = await readJson<RegisterResponse>(loginRes);
        assert(loginBody.accessToken, 'Should contain accessToken');
        assert(loginBody.refreshToken, 'Should contain refreshToken');
        assert(loginBody.tenantContext, 'Should contain tenantContext');
        assert(loginBody.user, 'Should contain user');
    });

    it('should reject login with invalid password', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;

        const registerRes = await client.postRaw('/auth/register', {
            email,
            password: 'TestPassword123!',
            name: 'Test User',
        });
        const registerBody = await readJson<RegisterResponse>(registerRes);
        testUserId = registerBody.user.id;
        testTenantId = registerBody.tenantContext.tenantId;

        const loginRes = await client.postRaw('/auth/login', {
            email,
            password: 'WrongPassword123!',
        });
        assert.strictEqual(loginRes.status, 401, 'Should return 401 Unauthorized');
    });

    it('should reject login for non-existent user', async () => {
        const client = createAuthApiClient();
        const response = await client.postRaw('/auth/login', {
            email: 'nonexistent@example.com',
            password: 'SomePassword123!',
        });
        assert.strictEqual(response.status, 401, 'Should return 401 Unauthorized');
    });

    it('should refresh access token with valid refresh token', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;
        const password = 'TestPassword123!';

        const registerRes = await client.postRaw('/auth/register', { email, password, name: 'Test User' });
        const registerBody = await readJson<RegisterResponse>(registerRes);
        testUserId = registerBody.user.id;
        testTenantId = registerBody.tenantContext.tenantId;

        const refreshRes = await client.postRaw('/auth/refresh', { refreshToken: registerBody.refreshToken });
        assert.strictEqual(refreshRes.status, 200, 'Should return 200 OK');

        const refreshBody = await readJson<{ accessToken: string; refreshToken: string }>(refreshRes);
        assert(refreshBody.accessToken, 'Should contain new accessToken');
        assert(refreshBody.refreshToken, 'Should contain new refreshToken');
        assert(refreshBody.accessToken !== registerBody.accessToken, 'Should be different token');
    });

    it('should get current user info with valid token', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;
        const password = 'TestPassword123!';

        const registerRes = await client.postRaw('/auth/register', { email, password, name: 'Test User' });
        const registerBody = await readJson<RegisterResponse>(registerRes);
        testUserId = registerBody.user.id;
        testTenantId = registerBody.tenantContext.tenantId;

        const meClient = createTenantApiClient(registerBody.accessToken, registerBody.tenantContext.externalOrgId);
        const meRes = await meClient.getRaw('/auth/me');
        assert.strictEqual(meRes.status, 200, 'Should return 200 OK');

        const meBody = await readJson<{ user: { id: string; email: string } }>(meRes);
        assert.strictEqual(meBody.user.email, email);
        assert.strictEqual(meBody.user.id, testUserId);
    });

    it('should reject /auth/me without authentication', async () => {
        const client = createAuthApiClient();
        const response = await client.getRaw('/auth/me');
        assert.strictEqual(response.status, 401, 'Should return 401 Unauthorized');
    });

    it('should logout and invalidate refresh token', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;
        const password = 'TestPassword123!';

        const registerRes = await client.postRaw('/auth/register', { email, password, name: 'Test User' });
        const registerBody = await readJson<RegisterResponse>(registerRes);
        testUserId = registerBody.user.id;
        testTenantId = registerBody.tenantContext.tenantId;

        const logoutClient = createTenantApiClient(registerBody.accessToken, registerBody.tenantContext.externalOrgId);
        const logoutRes = await logoutClient.postRaw('/auth/logout', { refreshToken: registerBody.refreshToken });
        assert.strictEqual(logoutRes.status, 200, 'Should return 200 OK');

        const refreshRes = await client.postRaw('/auth/refresh', { refreshToken: registerBody.refreshToken });
        assert.strictEqual(refreshRes.status, 401, 'Should return 401 after logout');
    });
});

describe('Auth - Password Reset Flow', () => {
    let testUserId: string | undefined;
    let testTenantId: string | undefined;

    afterEach(async () => {
        if (testUserId) await cleanupUser(testUserId);
        if (testTenantId) await cleanupTenant(testTenantId);
        testUserId = undefined;
        testTenantId = undefined;
    });

    it('should initiate password reset', { timeout: REGISTER_TIMEOUT }, async () => {
        const client = createAuthApiClient();
        const email = `testuser-${Date.now()}@example.com`;
        const password = 'TestPassword123!';

        const registerRes = await client.postRaw('/auth/register', { email, password, name: 'Test User' });
        const registerBody = await readJson<RegisterResponse>(registerRes);
        testUserId = registerBody.user.id;
        testTenantId = registerBody.tenantContext.tenantId;

        const forgotRes = await client.postRaw('/auth/forgot-password', { email });
        assert.strictEqual(forgotRes.status, 200, 'Should accept password reset request');

        const forgotBody = await readJson<{ message?: string }>(forgotRes);
        assert(forgotBody.message || forgotRes.status === 200);
    });

    it('should handle password reset for non-existent user gracefully', async () => {
        const client = createAuthApiClient();
        const response = await client.postRaw('/auth/forgot-password', {
            email: 'nonexistent@example.com',
        });
        assert([200, 404].includes(response.status));
    });
});
