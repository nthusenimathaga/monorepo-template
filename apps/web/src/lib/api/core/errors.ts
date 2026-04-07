import type { ApiErrorPayload } from '../types/contracts';

export class ApiError extends Error {
    readonly status: number;
    readonly payload: unknown;
    readonly code?: string;
    readonly requestId?: string;

    constructor(status: number, message: string, payload?: unknown) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.payload = payload;

        if (payload && typeof payload === 'object') {
            const body = payload as ApiErrorPayload;
            this.code = body.code;
            this.requestId = body.requestId;
        }
    }
}

export function resolveErrorMessage(payload: unknown, fallback = 'Request failed'): string {
    if (!payload || typeof payload !== 'object') {
        return fallback;
    }

    const body = payload as ApiErrorPayload;
    return body.error || body.message || fallback;
}

export function getApiErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
    if (!(error instanceof ApiError)) {
        return fallback;
    }

    if (error.status >= 500) {
        return 'Server error. Please try again shortly.';
    }

    if (error.status === 401 && error.code === 'AUTH_INVALID_CREDENTIALS') {
        return 'Invalid email or password.';
    }

    return error.message || fallback;
}

export function logApiError(context: string, error: unknown): void {
    if (!import.meta.env.DEV) {
        return;
    }

    if (error instanceof ApiError) {
        console.warn('[api-error]', {
            context,
            status: error.status,
            code: error.code,
            requestId: error.requestId,
            message: error.message,
        });
        return;
    }

    console.warn('[api-error]', { context, error });
}
