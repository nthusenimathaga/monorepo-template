import pino from 'pino';
import { env } from './env.js';

const redactedPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.body.password',
  'req.body.refreshToken',
  'req.body.accessToken',
  '*.password',
  '*.passwordHash',
  '*.refreshToken',
  '*.refreshTokenHash',
  '*.accessToken',
  '*.token',
  '*.authorization',
  '*.cookie',
  '*.encryptedConnString',
  '*.connStringIv',
  '*.connStringTag',
  '*.apiKey',
  '*.jwtAccessSecret',
  '*.tenantConnKey',
];

const isProd = env.nodeEnv === 'production';
const lokiEnabled = Boolean(env.observability.lokiUrl && env.observability.lokiApiKey);

/**
 * Build the transport configuration.
 *
 * - Dev (no Loki): pretty-printed stdout only.
 * - Prod without Loki: raw JSON stdout (container log drivers pick it up).
 * - Prod with Loki: JSON stdout AND async batched Loki shipping. Running Loki
 *   as a second target means a Loki outage never blocks application logs
 *   from reaching stdout.
 *
 * Redaction + serialization are applied at the root pino level, so every
 * target sees already-redacted records.
 */
function buildTransport(): pino.TransportMultiOptions | pino.TransportSingleOptions | undefined {
  if (!isProd) {
    return {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname,req,res,responseTime',
      },
    };
  }

  if (!lokiEnabled) {
    return undefined; // raw stdout
  }

  return {
    targets: [
      {
        target: 'pino/file',
        level: 'info',
        options: { destination: 1 }, // stdout
      },
      {
        target: 'pino-loki',
        level: 'info',
        options: {
          host: env.observability.lokiUrl,
          basicAuth: {
            username: env.observability.lokiUsername,
            password: env.observability.lokiApiKey,
          },
          batching: true,
          interval: env.observability.lokiBatchIntervalSec,
          labels: {
            service: env.observability.serviceName,
            env: env.observability.sentryEnvironment,
          },
          // Keep the pipe alive if Grafana is briefly unreachable; never crash
          // the app process on a log shipping error.
          silenceErrors: true,
        },
      },
    ],
  };
}

export const logger = pino({
  level: isProd ? 'info' : 'debug',
  redact: {
    paths: redactedPaths,
    censor: '[Redacted]',
  },
  serializers: {
    err: pino.stdSerializers.err,
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url,
        userAgent: req.headers?.['user-agent'],
      };
    },
    res(res) {
      return {
        statusCode: res.statusCode,
      };
    },
  },
  transport: buildTransport(),
});
