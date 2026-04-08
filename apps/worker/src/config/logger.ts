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
    'secretAccessKey',
];

export const logger = pino(
    {
        level: env.nodeEnv === 'production' ? 'info' : 'debug',
        redact: {
            paths: redactedPaths,
            remove: true,
        },
        timestamp: pino.stdTimeFunctions.isoTime,
    },
    env.nodeEnv === 'production'
        ? undefined
        : pino.transport({
            target: 'pino-pretty',
            options: {
                colorize: true,
                singleLine: false,
                ignore: 'pid,hostname',
            },
        }),
);

export default logger;
