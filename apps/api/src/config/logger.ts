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

export const logger = pino({
  level: env.nodeEnv === 'production' ? 'info' : 'debug',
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
  ...(env.nodeEnv !== 'production' && {
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:standard',
        ignore: 'pid,hostname,req,res,responseTime',
      },
    },
  }),
});
