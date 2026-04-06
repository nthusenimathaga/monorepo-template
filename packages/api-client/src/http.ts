import { ApiError, resolveErrorMessage } from './errors';
import type { ApiRequestOptions, FetchLike } from './types';

export interface HttpClientConfig {
    baseUrl: string;
    fetchFn?: FetchLike;
}

function buildHeaders(options?: ApiRequestOptions): Record<string, string> {
    return {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
    };
}

export class HttpClient {
    private readonly baseUrl: string;
    private readonly fetchFn: FetchLike;

    constructor(config: HttpClientConfig) {
        this.baseUrl = config.baseUrl.replace(/\/$/, '');
        this.fetchFn = config.fetchFn || fetch;
    }

    async requestRaw(path: string, options?: ApiRequestOptions): Promise<Response> {
        return this.fetchFn(`${this.baseUrl}${path}`, {
            method: options?.method || 'GET',
            headers: buildHeaders(options),
            body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
            signal: options?.signal,
        });
    }

    async requestJson<T>(path: string, options?: ApiRequestOptions): Promise<T> {
        const response = await this.requestRaw(path, options);
        const payload = await safeJson(response);

        if (!response.ok) {
            throw new ApiError(
                response.status,
                resolveErrorMessage(payload, `Request failed with status ${response.status}`),
                payload,
            );
        }

        return payload as T;
    }
}

export async function safeJson(response: Response): Promise<unknown> {
    const raw = await response.text();
    if (!raw) {
        return null;
    }

    try {
        return JSON.parse(raw);
    } catch {
        return { message: raw };
    }
}
