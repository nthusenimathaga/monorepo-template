import pino from 'pino';
import { env } from './env.js';

const redactedPaths = [
    'tenantConnKey',
    'decryptedConnString',
    'password',
    'token',
    'accessToken',
    'refreshToken',
    'apiKey',
    'api_key',
    'secretAccessKey',
    'authorization',
    'Authorization',
    'cookie',
    'Cookie',
    'set-cookie',
    'Set-Cookie',
    'clientSecret',
    'client_secret',
    'privateKey',
    'private_key',
    'bearer',
    '*.password',
    '*.token',
    '*.apiKey',
    '*.api_key',
    '*.authorization',
    '*.secret',
    '*.credentials',
    'headers.authorization',
    'headers.Authorization',
    'headers.cookie',
    'headers["set-cookie"]',
    'req.headers.authorization',
    'req.headers.cookie',
];

const isProd = env.nodeEnv === 'production';
const lokiEnabled = Boolean(env.observability.lokiUrl && env.observability.lokiApiKey);

/**
 * Dev: pretty stdout. Prod no Loki: raw JSON stdout (picked up by container
 * log drivers). Prod with Loki: stdout AND async batched Loki shipping so a
 * Grafana outage never blocks application logs.
 */
function buildTransport(): pino.TransportMultiOptions | pino.TransportSingleOptions | undefined {
    if (!isProd) {
        return {
            target: 'pino-pretty',
            options: {
                colorize: true,
                singleLine: false,
                ignore: 'pid,hostname',
            },
        };
    }

    if (!lokiEnabled) {
        return undefined;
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
        remove: true,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    transport: buildTransport(),
});

export default logger;
