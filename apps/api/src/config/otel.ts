/**
 * OpenTelemetry bootstrap for the API.
 *
 * IMPORTANT: This module must run before Sentry and before any other app
 * imports (express, ioredis, drizzle, etc.) so auto-instrumentation can patch
 * node core + libraries at require time.
 *
 * When Honeycomb's OTel SDK is started here, Sentry is configured with
 * `skipOpenTelemetrySetup: true` (see sentry.ts) so the two SDKs don't fight
 * over node's `http`/`express` patches. Sentry still captures exceptions via
 * its own integrations; we just own the tracing layer.
 */

import { HoneycombSDK } from '@honeycombio/opentelemetry-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { env } from './env.js';

let started = false;
let sdk: HoneycombSDK | null = null;

/**
 * Returns true when Honeycomb is configured and we should disable Sentry's
 * internal OTel setup. Used by sentry.ts to decide the `skipOpenTelemetrySetup`
 * flag.
 */
export function hasHoneycombConfigured(): boolean {
    return env.observability.honeycombApiKey.length > 0;
}

export function initOtel(): void {
    if (started) return;
    if (!hasHoneycombConfigured()) {
        // Honeycomb not configured — skip. OpenTelemetry API calls will no-op,
        // so custom spans in the code remain harmless.
        return;
    }

    sdk = new HoneycombSDK({
        apiKey: env.observability.honeycombApiKey,
        serviceName: env.observability.serviceName,
        // Honeycomb integer deterministic sampler: 1 keeps all, 10 keeps 1-in-10.
        sampleRate: env.observability.honeycombSampleRate,
        instrumentations: [
            getNodeAutoInstrumentations({
                // Filesystem spans are extremely noisy and provide almost no value.
                '@opentelemetry/instrumentation-fs': { enabled: false },
                // Don't emit spans for liveness probes.
                '@opentelemetry/instrumentation-http': {
                    ignoreIncomingRequestHook: (req) => {
                        const url = req.url ?? '';
                        return url.startsWith('/health');
                    },
                },
            }),
        ],
    });

    sdk.start();
    started = true;
}

export async function shutdownOtel(): Promise<void> {
    if (!sdk) return;
    try {
        await sdk.shutdown();
    } catch {
        // Flushing failures during shutdown should not block process exit.
    }
    sdk = null;
    started = false;
}
