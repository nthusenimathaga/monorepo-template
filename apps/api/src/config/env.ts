import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from monorepo root (two levels up from apps/api)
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
  appUrl: process.env['APP_URL'] || 'http://localhost:3000',
  port: parseInt(process.env['PORT'] || '4000', 10),
  nodeEnv: process.env['NODE_ENV'] || 'development',
  corsOrigins: (process.env['CORS_ORIGINS'] || 'http://localhost:3000,http://localhost:3001').split(',').map((s) => s.trim()),

  redis: {
    host: process.env['REDIS_HOST'] || 'localhost',
    port: parseInt(process.env['REDIS_PORT'] || '6379', 10),
    password: process.env['REDIS_PASSWORD'] || undefined,
    db: parseInt(process.env['REDIS_DB'] || '0', 10),
  },

  neon: {
    apiKey: process.env['NEON_API_KEY'] || '',
    controlDbUrl: process.env['CONTROL_DB_URL'] || '',
  },

  encryption: {
    tenantConnKey: process.env['TENANT_CONN_ENCRYPTION_KEY'] || '',
  },

  auth: {
    jwtAccessSecret: process.env['JWT_ACCESS_SECRET'] || '',
    jwtAccessExpiry: process.env['JWT_ACCESS_EXPIRY'] || '15m',
    jwtRefreshExpiry: process.env['JWT_REFRESH_EXPIRY'] || '30d',
    registrationSecretCode: process.env['REGISTRATION_SECRET_CODE'] || '',
  },

  rateLimit: {
    authWindowMs: parseInt(process.env['AUTH_RATE_LIMIT_WINDOW_MS'] || String(15 * 60 * 1000), 10),
    authMax: parseInt(process.env['AUTH_RATE_LIMIT_MAX'] || '10', 10),
    apiWindowMs: parseInt(process.env['API_RATE_LIMIT_WINDOW_MS'] || String(15 * 60 * 1000), 10),
    apiMax: parseInt(process.env['API_RATE_LIMIT_MAX'] || '200', 10),
  },

  email: {
    resendApiKey: process.env['RESEND_API_KEY'] || '',
    from: process.env['RESEND_FROM_EMAIL'] || '',
    replyTo: process.env['RESEND_REPLY_TO_EMAIL'] || undefined,
  },

  sms: {
    bulksmsTokenId: process.env['BULKSMS_TOKEN_ID'] || '',
    bulksmsTokenSecret: process.env['BULKSMS_TOKEN_SECRET'] || '',
    from: process.env['BULKSMS_FROM_NUMBER'] || undefined,
  },

  sqs: {
    region: process.env['AWS_REGION'] || 'us-east-1',
    workflowQueueUrl: process.env['SQS_WORKFLOW_QUEUE_URL'] || '',
    workflowDlqUrl: process.env['SQS_WORKFLOW_DLQ_URL'] || '',
    triggerQueueUrl: process.env['SQS_WORKFLOW_TRIGGER_QUEUE_URL'] || '',
    triggerDlqUrl: process.env['SQS_WORKFLOW_TRIGGER_DLQ_URL'] || '',
  },

  outboxPublisher: {
    // Poll interval for the outbox publisher worker (ms).
    pollIntervalMs: parseInt(process.env['OUTBOX_POLL_INTERVAL_MS'] || '1000', 10),
    // Max rows claimed per poll per tenant.
    batchSize: parseInt(process.env['OUTBOX_BATCH_SIZE'] || '50', 10),
    // Max attempts before a row is parked in `failed`.
    maxAttempts: parseInt(process.env['OUTBOX_MAX_ATTEMPTS'] || '5', 10),
  },

  triggerDispatcher: {
    // Long-poll wait for the trigger queue (seconds). Capped at 20 by SQS.
    waitTimeSeconds: parseInt(process.env['TRIGGER_DISPATCHER_WAIT_SECONDS'] || '10', 10),
    // Max messages to pull per receive. Capped at 10 by SQS.
    batchSize: parseInt(process.env['TRIGGER_DISPATCHER_BATCH_SIZE'] || '10', 10),
    // Idle pause between empty polls (ms).
    idleIntervalMs: parseInt(process.env['TRIGGER_DISPATCHER_IDLE_INTERVAL_MS'] || '500', 10),
  },

  scheduler: {
    // AWS region for the EventBridge scheduler.
    region: process.env['SCHEDULER_REGION'] || process.env['AWS_REGION'] || 'us-east-1',
    // Schedule group name for tenant workflow schedules.
    groupName: process.env['SCHEDULER_GROUP_NAME'] || 'default',
    // IAM role ARN assumed by the scheduler when delivering to the target.
    roleArn: process.env['SCHEDULER_ROLE_ARN'] || '',
    // When false, all scheduler calls are no-ops (logs a warning).
    enabled: process.env['SCHEDULER_ENABLED'] === 'true',
  },

  observability: {
    sentryDsn: process.env['SENTRY_DSN'] || '',
    sentryEnvironment: process.env['SENTRY_ENVIRONMENT'] || process.env['NODE_ENV'] || 'development',
    sentryRelease: process.env['SENTRY_RELEASE'] || undefined,
    sentryTracesSampleRate: parseFloat(process.env['SENTRY_TRACES_SAMPLE_RATE'] || '0'),
    honeycombApiKey: process.env['HONEYCOMB_API_KEY'] || '',
    honeycombDataset: process.env['HONEYCOMB_DATASET'] || 'neon-monorepo',
    // Integer sample rate where 1 keeps every span, 10 keeps 1-in-10, etc.
    // API traffic is cheaper to sample more aggressively.
    honeycombSampleRate: parseInt(process.env['HONEYCOMB_SAMPLE_RATE'] || '10', 10),
    serviceName: process.env['OTEL_SERVICE_NAME'] || 'neon-monorepo-api',
    // Grafana Cloud Loki — free tier is 50GB/mo. Leave LOKI_URL blank to disable.
    // Example URL: https://logs-prod-us-central1.grafana.net
    lokiUrl: process.env['LOKI_URL'] || '',
    lokiUsername: process.env['LOKI_USERNAME'] || '',
    lokiApiKey: process.env['LOKI_API_KEY'] || '',
    lokiBatchIntervalSec: parseInt(process.env['LOKI_BATCH_INTERVAL_SEC'] || '5', 10),
  },

  /**
   * WhatsApp (Phase 7). All flags default to FALSE — Phase 7 ships dark
   * behind feature flags so production tenants opt in per provider.
   * Webhook routes and the worker's whatsapp branch both gate on
   * `enabled` plus at least one provider flag.
   */
  whatsapp: {
    enabled: process.env['FEATURE_WHATSAPP_ENABLED'] === 'true',
    enableCloudApi: process.env['FEATURE_WHATSAPP_PROVIDER_CLOUD_API'] === 'true',
    enableInfobip: process.env['FEATURE_WHATSAPP_PROVIDER_INFOBIP'] === 'true',
    // Optional: custom Graph API version for Cloud API. Tenants may also
    // override per-tenant via the `messaging.whatsapp.cloud_api.graph_api_version`
    // secret key.
    cloudApiGraphVersion: process.env['WHATSAPP_CLOUD_API_GRAPH_VERSION'] || 'v20.0',
  },
} as const;

export type Env = typeof env;

/**
 * Call once at process startup. Throws if any security-critical env var is missing.
 */
export function validateEnv(): void {
  requireEnv('JWT_ACCESS_SECRET');
  requireEnv('TENANT_CONN_ENCRYPTION_KEY');
  requireEnv('CONTROL_DB_URL');
  requireEnv('RESEND_API_KEY');
  requireEnv('RESEND_FROM_EMAIL');
  requireEnv('BULKSMS_TOKEN_ID');
  requireEnv('BULKSMS_TOKEN_SECRET');
}
