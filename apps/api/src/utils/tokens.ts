import jwt, { type SignOptions } from 'jsonwebtoken';
import crypto from 'node:crypto';
import { env } from '../config/env.js';

export interface AccessTokenPayload {
  userId: string;
  email: string;
  tenantId: string | null;
  tenantExternalOrgId: string | null;
  tenantRole: string | null;
  permissions: string[];
}

export function generateAccessToken(payload: AccessTokenPayload): string {
  const options: SignOptions = {
    expiresIn: env.auth.jwtAccessExpiry as unknown as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.auth.jwtAccessSecret, options);
}


export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, env.auth.jwtAccessSecret) as AccessTokenPayload;
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(64).toString('hex');
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parseRefreshExpiry(): Date {
  const expiry = env.auth.jwtRefreshExpiry;
  const match = expiry.match(/^(\d+)([dhms])$/);
  if (!match) {
    throw new Error(`Invalid JWT_REFRESH_EXPIRY format: ${expiry}`);
  }

  const value = parseInt(match[1]!, 10);
  const unit = match[2]!;

  const now = new Date();
  switch (unit) {
    case 'd':
      now.setDate(now.getDate() + value);
      break;
    case 'h':
      now.setHours(now.getHours() + value);
      break;
    case 'm':
      now.setMinutes(now.getMinutes() + value);
      break;
    case 's':
      now.setSeconds(now.getSeconds() + value);
      break;
  }

  return now;
}
