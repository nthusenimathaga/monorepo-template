import { logger } from '../../config/logger.js';
import { env } from '../../config/env.js';

/**
 * Test API client for making HTTP requests to the API
 * Handles auth token injection and error parsing
 *
 * Usage:
 * ```
 * const client = createApiClient('access-token-here');
 * const workflow = await client.get('/workflows/123');
 * ```
 */
export interface TestApiClient {
    get<T = unknown>(path: string): Promise<T>;
    post<T = unknown>(path: string, body?: unknown): Promise<T>;
    put<T = unknown>(path: string, body?: unknown): Promise<T>;
    delete<T = unknown>(path: string): Promise<T>;
    // Raw response for status/header checks
    getRaw(path: string): Promise<Response>;
    postRaw(path: string, body?: unknown): Promise<Response>;
    putRaw(path: string, body?: unknown): Promise<Response>;
    deleteRaw(path: string): Promise<Response>;
}

class ApiClientImpl implements TestApiClient {
    constructor(
        private baseUrl: string,
        private accessToken?: string,
        private tenantId?: string,
    ) { }

    private getHeaders(): Record<string, string> {
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
        };

        if (this.accessToken) {
            headers['Authorization'] = `Bearer ${this.accessToken}`;
        }

        if (this.tenantId) {
            headers['x-tenant-id'] = this.tenantId;
        }

        return headers;
    }

    async getRaw(path: string): Promise<Response> {
        const url = `${this.baseUrl}${path}`;
        logger.debug({ method: 'GET', path }, 'API request');

        try {
            return await fetch(url, {
                method: 'GET',
                headers: this.getHeaders(),
            });
        } catch (err) {
            logger.error({ err, url }, 'API request failed');
            throw err;
        }
    }

    async get<T = unknown>(path: string): Promise<T> {
        const response = await this.getRaw(path);
        return this.parseResponse<T>(response);
    }

    async postRaw(path: string, body?: unknown): Promise<Response> {
        const url = `${this.baseUrl}${path}`;
        logger.debug({ method: 'POST', path, body }, 'API request');

        try {
            return await fetch(url, {
                method: 'POST',
                headers: this.getHeaders(),
                body: body ? JSON.stringify(body) : undefined,
            });
        } catch (err) {
            logger.error({ err, url }, 'API request failed');
            throw err;
        }
    }

    async post<T = unknown>(path: string, body?: unknown): Promise<T> {
        const response = await this.postRaw(path, body);
        return this.parseResponse<T>(response);
    }

    async putRaw(path: string, body?: unknown): Promise<Response> {
        const url = `${this.baseUrl}${path}`;
        logger.debug({ method: 'PUT', path, body }, 'API request');

        try {
            return await fetch(url, {
                method: 'PUT',
                headers: this.getHeaders(),
                body: body ? JSON.stringify(body) : undefined,
            });
        } catch (err) {
            logger.error({ err, url }, 'API request failed');
            throw err;
        }
    }

    async put<T = unknown>(path: string, body?: unknown): Promise<T> {
        const response = await this.putRaw(path, body);
        return this.parseResponse<T>(response);
    }

    async deleteRaw(path: string): Promise<Response> {
        const url = `${this.baseUrl}${path}`;
        logger.debug({ method: 'DELETE', path }, 'API request');

        try {
            return await fetch(url, {
                method: 'DELETE',
                headers: this.getHeaders(),
            });
        } catch (err) {
            logger.error({ err, url }, 'API request failed');
            throw err;
        }
    }

    async delete<T = unknown>(path: string): Promise<T> {
        const response = await this.deleteRaw(path);
        return this.parseResponse<T>(response);
    }

    private async parseResponse<T = unknown>(response: Response): Promise<T> {
        if (!response.ok) {
            const body = await response.text();
            logger.error(
                { status: response.status, body },
                'API response error',
            );
            throw new ApiError(
                `HTTP ${response.status}`,
                response.status,
                body,
            );
        }

        try {
            const json = await response.json();
            logger.debug({ status: response.status }, 'API response ok');
            return json as T;
        } catch {
            throw new Error(`Failed to parse response as JSON: ${await response.text()}`);
        }
    }
}

export class ApiError extends Error {
    constructor(
        message: string,
        public status: number,
        public responseBody: string,
    ) {
        super(message);
        this.name = 'ApiError';
    }
}

/**
 * Create a test API client with optional auth context
 *
 * Usage:
 * ```
 * // Unauthenticated
 * const client = createApiClient();
 *
 * // With access token
 * const client = createApiClient({ accessToken: 'token' });
 *
 * // With tenant context
 * const client = createApiClient({
 *   accessToken: 'token',
 *   tenantId: 'tenant-123'
 * });
 * ```
 */
export function createApiClient(options?: {
    accessToken?: string;
    tenantId?: string;
    baseUrl?: string;
}): TestApiClient {
    const baseUrl = options?.baseUrl || `http://localhost:${env.port}`;
    const accessToken = options?.accessToken;
    const tenantId = options?.tenantId;

    return new ApiClientImpl(baseUrl, accessToken, tenantId);
}

/**
 * Create a client for auth endpoints (no token needed)
 */
export function createAuthApiClient(): TestApiClient {
    return createApiClient();
}

/**
 * Create a client with specific tenant context.
 * `tenantExternalOrgId` is the value the API's tenant middleware expects in the
 * `x-tenant-id` header (the tenant's external org id, not the internal UUID).
 */
export function createTenantApiClient(
    accessToken: string,
    tenantExternalOrgId: string,
): TestApiClient {
    return createApiClient({ accessToken, tenantId: tenantExternalOrgId });
}
