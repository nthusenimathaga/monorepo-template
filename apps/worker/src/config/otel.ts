/**
 * OpenTelemetry bootstrap for the worker.
 *
 * IMPORTANT: This module must run before Sentry and before any other app
 * imports (aws-sdk, drizzle, ioredis, ...) so auto-instrumentation can patch
 * modules at require time.
 *
 * Sentry is configured with `skipOpenTelemetrySetup: true` (see sentry.ts) so
 * the two SDKs don't collide on node `http` patching. Sentry still captures
 * exceptions; we own the trace layer (spans fan out to Honeycomb).
 */

import { HoneycombSDK } from '@honeycombio/opentelemetry-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { env } from './env.js';

let started = false;
let sdk: HoneycombSDK | null = null;

export function hasHoneycombConfigured(): boolean {
    return env.observability.honeycombApiKey.length > 0;
}

export function initOtel(): void {
    if (started) return;
    if (!hasHoneycombConfigured()) {
        return;
    }

    sdk = new HoneycombSDK({
        apiKey: env.observability.honeycombApiKey,
        serviceName: env.observability.serviceName,
        sampleRate: env.observability.honeycombSampleRate,
        instrumentations: [
            getNodeAutoInstrumentations({
                '@opentelemetry/instrumentation-fs': { enabled: false },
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
        // Ignore shutdown errors — don't block process exit.
    }
    sdk = null;
    started = false;
}
