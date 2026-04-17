/**
 * Sentry initialization for the API.
 *
 * IMPORTANT: This module must be imported at the very top of the entry file
 * (index.ts), before any other application imports. Sentry's auto-instrumentation
 * patches Node core modules (http, express, ...) at import time, so anything
 * imported before Sentry.init() is not traced.
 *
 * Keeps init lazy behind SENTRY_DSN so dev runs without a DSN still work.
 */

import * as Sentry from '@sentry/node';
import { env } from './env.js';
import { hasHoneycombConfigured } from './otel.js';

let initialized = false;

export function initSentry(): void {
    if (initialized) return;
    if (!env.observability.sentryDsn) {
        return;
    }

    Sentry.init({
        dsn: env.observability.sentryDsn,
        environment: env.observability.sentryEnvironment,
        release: env.observability.sentryRelease,
        // We rely on Honeycomb for traces; keep Sentry focused on errors to stay
        // well inside the free tier quota.
        tracesSampleRate: env.observability.sentryTracesSampleRate,
        // When Honeycomb's OTel SDK is running, tell Sentry not to register its
        // own OTel setup — otherwise both SDKs race to patch node's http module
        // and we get duplicated or missing spans.
        skipOpenTelemetrySetup: hasHoneycombConfigured(),
        // Don't send PII by default; redaction lives in pino already for logs.
        sendDefaultPii: false,
        // Filter out noisy client-disconnect and rate-limit errors that aren't
        // actionable bugs. Extend as the error budget dictates.
        ignoreErrors: [
            'ECONNRESET',
            'EPIPE',
            'Too many requests',
        ],
    });

    initialized = true;
}

export { Sentry };
