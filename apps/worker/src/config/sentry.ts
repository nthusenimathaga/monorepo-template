/**
 * Sentry initialization for the worker.
 *
 * IMPORTANT: Import this at the top of index.ts before any other app imports
 * so Sentry's auto-instrumentation can patch modules before they load.
 *
 * No-op when SENTRY_DSN is unset (dev-friendly).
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
        tracesSampleRate: env.observability.sentryTracesSampleRate,
        // See api/sentry.ts — yield OTel to Honeycomb's SDK when configured.
        skipOpenTelemetrySetup: hasHoneycombConfigured(),
        sendDefaultPii: false,
        ignoreErrors: [
            'ECONNRESET',
            'EPIPE',
        ],
    });

    initialized = true;
}

export { Sentry };
