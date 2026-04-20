import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from monorepo root (three levels up from apps/worker/src/config)
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

function requireEnv(key: string): string {
    const value = process.env[key];
    if (!value) {
        throw new Error(`Missing required environment variable: ${key}`);
    }
    return value;
}

export const env = {
    appName: process.env['APP_NAME'] || 'neon-monorepo',
    nodeEnv: process.env['NODE_ENV'] || 'development',

    // DB
    neon: {
        controlDbUrl: process.env['CONTROL_DB_URL'] || '',
    },

    encryption: {
        tenantConnKey: process.env['TENANT_CONN_ENCRYPTION_KEY'] || '',
    },

    // AWS SQS
    aws: {
        region: process.env['AWS_REGION'] || 'us-east-1',
        accessKeyId: process.env['AWS_ACCESS_KEY_ID'] || '',
        secretAccessKey: process.env['AWS_SECRET_ACCESS_KEY'] || '',
    },

    sqs: {
        workflowQueueUrl: process.env['SQS_WORKFLOW_QUEUE_URL'] || '',
        workflowDlqUrl: process.env['SQS_WORKFLOW_DLQ_URL'] || '',
    },

    // Redis used exclusively for distributed quota counters.
    // Prod: AWS ElastiCache. Dev: local docker redis (compose service).
    // Kept separate from any "system" Redis so quota load never impacts app caches.
    quotaRedis: {
        host: process.env['QUOTA_REDIS_HOST'] || 'localhost',
        port: parseInt(process.env['QUOTA_REDIS_PORT'] || '6379', 10),
        password: process.env['QUOTA_REDIS_PASSWORD'] || undefined,
        db: parseInt(process.env['QUOTA_REDIS_DB'] || '1', 10),
        tls: process.env['QUOTA_REDIS_TLS'] === 'true',
        keyPrefix: process.env['QUOTA_REDIS_KEY_PREFIX'] || 'quota:',
    },

    // Worker config
    worker: {
        concurrency: parseInt(process.env['WORKER_CONCURRENCY'] || '10', 10),
        pollIntervalMs: parseInt(process.env['WORKER_POLL_INTERVAL_MS'] || '1000', 10),
        stepTimeoutMs: parseInt(process.env['WORKER_STEP_TIMEOUT_MS'] || '300000', 10), // 5 min
        healthPort: parseInt(process.env['WORKER_HEALTH_PORT'] || '9090', 10),
    },

    // AI agent rollout controls (Phase 7)
    // - killSwitch: when "1", all ai_agent steps are rejected globally, regardless of tenant policy.
    //   Intended for emergency rollback without redeploying. Read live from process.env via
    //   `isAIAgentKillSwitchActive()` so ops can flip the env in a running process (e.g. via
    //   ECS task override or container restart with new env) and the next step respects it.
    // - rolloutPercent: integer 0-100. Tenants whose id hashes into [0, rolloutPercent) are
    //   allowed to run ai_agent steps. 100 = fully rolled out (default).
    //   This complements the per-tenant aiAgentEnabled flag (which remains authoritative for
    //   opt-outs / explicit allowlist). Use rolloutPercent for gradual canary ramp-ups.
    aiAgent: {
        rolloutPercent: (() => {
            const raw = parseInt(process.env['AI_AGENT_ROLLOUT_PERCENT'] || '100', 10);
            if (!Number.isFinite(raw)) return 100;
            return Math.min(100, Math.max(0, raw));
        })(),
    },

    /**
     * Phase 8 hardening — per-tenant outbound messaging rate limits.
     * Applies to `send_message` steps. `limit` messages per `windowMs` per
     * (tenantId, channel) pair. When `enabled=false` the limiter is
     * installed as a no-op so behavior is unchanged.
     */
    messagingRateLimit: {
        enabled: process.env['MESSAGING_RATE_LIMIT_ENABLED'] !== 'false',
        limit: (() => {
            const raw = parseInt(process.env['MESSAGING_RATE_LIMIT_PER_WINDOW'] || '60', 10);
            return Number.isFinite(raw) && raw > 0 ? raw : 60;
        })(),
        windowMs: (() => {
            const raw = parseInt(process.env['MESSAGING_RATE_LIMIT_WINDOW_MS'] || '60000', 10);
            return Number.isFinite(raw) && raw > 0 ? raw : 60_000;
        })(),
    },

    observability: {
        sentryDsn: process.env['SENTRY_DSN'] || '',
        sentryEnvironment: process.env['SENTRY_ENVIRONMENT'] || process.env['NODE_ENV'] || 'development',
        sentryRelease: process.env['SENTRY_RELEASE'] || undefined,
        sentryTracesSampleRate: parseFloat(process.env['SENTRY_TRACES_SAMPLE_RATE'] || '0'),
        honeycombApiKey: process.env['HONEYCOMB_API_KEY'] || '',
        honeycombDataset: process.env['HONEYCOMB_DATASET'] || 'neon-monorepo',
        // Worker runs AI agents — keep more samples than API to see agent behavior.
        honeycombSampleRate: parseInt(process.env['HONEYCOMB_SAMPLE_RATE'] || '5', 10),
        serviceName: process.env['OTEL_SERVICE_NAME'] || 'neon-monorepo-worker',
        // Grafana Cloud Loki (50GB/mo free). Blank to disable — stdout-only.
        lokiUrl: process.env['LOKI_URL'] || '',
        lokiUsername: process.env['LOKI_USERNAME'] || '',
        lokiApiKey: process.env['LOKI_API_KEY'] || '',
        lokiBatchIntervalSec: parseInt(process.env['LOKI_BATCH_INTERVAL_SEC'] || '5', 10),
    },
} as const;

export type Env = typeof env;

/**
 * Call once at worker startup. Throws if any critical env var is missing.
 */
export function validateEnv(): void {
    requireEnv('CONTROL_DB_URL');
    requireEnv('TENANT_CONN_ENCRYPTION_KEY');
    requireEnv('SQS_WORKFLOW_QUEUE_URL');
    requireEnv('AWS_REGION');
    // AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY can be omitted if using IAM role
}
