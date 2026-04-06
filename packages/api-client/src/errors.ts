import type { ApiErrorPayload } from './types';

export class ApiError extends Error {
    readonly status: number;
    readonly payload: unknown;

    constructor(status: number, message: string, payload?: unknown) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.payload = payload;
    }
}

export function resolveErrorMessage(payload: unknown, fallback = 'Request failed'): string {
    if (!payload || typeof payload !== 'object') {
        return fallback;
    }

    const body = payload as ApiErrorPayload;
    return body.error || body.message || fallback;
}
