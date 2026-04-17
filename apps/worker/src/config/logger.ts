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
