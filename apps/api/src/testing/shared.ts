import assert from 'node:assert';
import type { TenantDb } from '../db/tenant/client.js';
import type { ControlDb } from '../db/control/client.js';

/**
 * Test context - shared state across a test or suite
 */
export interface TestContext {
    // User
    userId: string;
    email: string;
    password: string;

    // Tenant
    tenantId: string;
    tenantName: string;

    // Auth
    accessToken: string;
    refreshToken: string;

    // Databases
    controlDb: ControlDb;
    tenantDb: TenantDb;

    // Config
    apiBaseUrl: string;
}

/**
 * Setup test context with fresh user, tenant, and authentication
 *
 * Usage:
 * ```
 * const ctx = await setupTest('feature-name');
 * ```
 */
export async function setupTest(testName: string): Promise<TestContext> {
    // This is a placeholder - we'll implement with actual fixtures
    throw new Error('setupTest() not yet implemented - see fixtures/index.ts');
}

/**
 * Clean up test context - remove user, tenant, and all related data
 *
 * Usage:
 * ```
 * await cleanupTest(ctx);
 * ```
 */
export async function cleanupTest(ctx: TestContext): Promise<void> {
    // This is a placeholder - we'll implement with actual cleanup logic
    throw new Error('cleanupTest() not yet implemented');
}

/**
 * Assert helper: HTTP response has expected status
 */
export function assertStatus(response: Response, expected: number, message?: string): void {
    assert.strictEqual(
        response.status,
        expected,
        message || `Expected status ${expected}, got ${response.status}`,
    );
}

/**
 * Assert helper: Response body contains error
 */
export async function assertErrorResponse(
    response: Response,
    expectedErrorCode?: string,
): Promise<void> {
    assertStatus(response, response.status >= 400 ? response.status : 400);
    const body = await readJson<{ error?: string; code?: string }>(response);

    assert(body.error || body.code, 'Response should contain error or code field');

    if (expectedErrorCode) {
        const errorValue = body.code || body.error || '';
        assert.match(
            errorValue.toString(),
            new RegExp(expectedErrorCode, 'i'),
            `Expected error containing "${expectedErrorCode}", got "${errorValue}"`,
        );
    }
}

/**
 * Assert helper: Response parses as valid JSON
 */
export async function assertJsonResponse(response: Response): Promise<Record<string, unknown>> {
    try {
        return await response.json() as Record<string, unknown>;
    } catch {
        assert.fail(`Response is not valid JSON: ${await response.text()}`);
    }
}

export async function readJson<T>(response: Response): Promise<T> {
    return await response.json() as T;
}

/**
 * Assert helper: Database row exists
 */
export async function assertRowExists(
    query: Promise<unknown[]>,
    message?: string,
): Promise<unknown> {
    const [row] = await query;
    assert(row, message || 'Expected row to exist in database');
    return row;
}

/**
 * Assert helper: Database row does not exist
 */
export async function assertRowNotExists(
    query: Promise<unknown[]>,
    message?: string,
): Promise<void> {
    const [row] = await query;
    assert(!row, message || 'Expected row to not exist in database');
}

/**
 * Wait for condition with timeout
 */
export async function waitFor(
    condition: () => Promise<boolean> | boolean,
    timeoutMs: number = 5000,
    message?: string,
): Promise<void> {
    const startTime = Date.now();
    const pollInterval = 100;

    while (true) {
        try {
            const result = await condition();
            if (result) return;
        } catch {
            // Condition may throw, that's okay, keep polling
        }

        if (Date.now() - startTime > timeoutMs) {
            assert.fail(message || `Condition not met within ${timeoutMs}ms`);
        }

        await new Promise((resolve) => setTimeout(resolve, pollInterval));
    }
}

/**
 * Create a test timeout promise
 */
export function testTimeout(ms: number = 30_000): Promise<never> {
    return new Promise((_resolve, reject) => {
        setTimeout(() => reject(new Error(`Test timeout after ${ms}ms`)), ms);
    });
}
