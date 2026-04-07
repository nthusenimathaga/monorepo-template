import { Router } from 'express';
import type { Request, Response } from 'express';
import { eq, and, isNull, gt } from 'drizzle-orm';
import { controlDb } from '../db/control/client.js';
import { users, sessions, tenants, userTenants, tenantEvents, passwordResetTokens } from '../db/control/schema.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
  parseRefreshExpiry,
  verifyAccessToken,
} from '../utils/tokens.js';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';
import { ensureSlugSeed } from '../utils/slug.js';
import { addTenantProvisionJob } from '../queues/tenant-provision.queue.js';
import { addEmailSendJob } from '../queues/email.queue.js';
import { addSmsSendJob } from '../queues/sms.queue.js';
import { resolveTenantContext } from '../services/auth/auth-context.service.js';
import type { TenantContext } from '../services/auth/auth-context.service.js';
import {
  parseBody,
  registerSchema,
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validation/auth.schemas.js';
import crypto from 'node:crypto';

const router = Router();
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

function sendError(
  req: Request,
  res: Response,
  status: number,
  error: string,
  code: string,
): void {
  res.status(status).json({
    error,
    code,
    requestId: req.id,
  });
}

async function getUniqueTenantSlug(baseName: string): Promise<string> {
  const baseSlug = ensureSlugSeed(baseName, 'workspace');

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${attempt + 1}`;
    const candidate = `${baseSlug}${suffix}`;

    const existing = await controlDb.query.tenants.findFirst({
      where: eq(tenants.slug, candidate),
      columns: { id: true },
    });

    if (!existing) {
      return candidate;
    }
  }

  return `${baseSlug}-${Date.now()}`;
}

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createPasswordResetToken(): { token: string; tokenHash: string; expiresAt: Date } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(token);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
  return { token, tokenHash, expiresAt };
}

// --- POST /auth/register ---
router.post('/register', async (req, res) => {
  try {
    const body = parseBody(registerSchema, req, res);
    if (!body) return;

    const { email, password, name } = body;
    const normalizedEmail = email.toLowerCase().trim();

    // Check if user already exists — use a generic error to prevent email enumeration
    try {
      const existing = await controlDb.query.users.findFirst({
        where: eq(users.email, normalizedEmail),
      });

      if (existing) {
        sendError(req, res, 409, 'Unable to register with the provided details', 'AUTH_REGISTER_CONFLICT');
        return;
      }
    } catch (dbErr) {
      logger.error({ err: dbErr }, 'Failed to check existing user');
      throw dbErr;
    }

    let passwordHash: string;
    try {
      passwordHash = await hashPassword(password);
    } catch (hashErr) {
      logger.error({ err: hashErr }, 'Failed to hash password');
      throw hashErr;
    }

    const normalizedName = name?.trim() || normalizedEmail.split('@')[0] || 'User';
    const tenantName = `${normalizedName} organisation`;
    const externalOrgId = `org_${crypto.randomUUID()}`;

    let tenantSlug: string;
    try {
      tenantSlug = await getUniqueTenantSlug(tenantName);
    } catch (slugErr) {
      logger.error({ err: slugErr }, 'Failed to generate tenant slug');
      throw slugErr;
    }

    let createdUser: { id: string; email: string; name: string | null; lastActiveTenantId: string | null; createdAt: Date };
    let createdTenant: { id: string; externalOrgId: string | null; name: string; slug: string; region: string | null };
    try {
      // Insert user first
      const [txUser] = await controlDb
        .insert(users)
        .values({
          email: normalizedEmail,
          passwordHash,
          name: name?.trim() || null,
        })
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          lastActiveTenantId: users.lastActiveTenantId,
          createdAt: users.createdAt,
        });

      if (!txUser) {
        throw new Error('Failed to create user - no result returned');
      }

      // Insert tenant
      const [txTenant] = await controlDb
        .insert(tenants)
        .values({
          externalOrgId,
          name: tenantName,
          slug: tenantSlug,
          status: 'provisioning',
        })
        .returning({
          id: tenants.id,
          externalOrgId: tenants.externalOrgId,
          name: tenants.name,
          slug: tenants.slug,
          region: tenants.region,
        });

      if (!txTenant) {
        throw new Error('Failed to create tenant - no result returned');
      }

      // Link user to tenant
      await controlDb.insert(userTenants).values({
        userId: txUser.id,
        tenantId: txTenant.id,
        role: 'owner',
      });

      // Update user with active tenant
      await controlDb
        .update(users)
        .set({ lastActiveTenantId: txTenant.id, updatedAt: new Date() })
        .where(eq(users.id, txUser.id));

      createdUser = txUser;
      createdTenant = txTenant;
    } catch (txErr) {
      logger.error({ err: txErr }, 'Failed to create user/tenant/relationship in database');
      throw txErr;
    }

    try {
      const job = await addTenantProvisionJob({
        tenantId: createdTenant!.id,
        externalOrgId: createdTenant!.externalOrgId || externalOrgId,
        name: createdTenant!.name,
        slug: createdTenant!.slug,
        region: createdTenant!.region || 'aws-eu-central-1',
      });

      logger.info(
        { tenantId: createdTenant!.id, jobId: job.id, userId: createdUser!.id },
        'Tenant provisioning queued from register flow',
      );
    } catch (queueErr) {
      logger.error(
        { err: queueErr, tenantId: createdTenant!.id, userId: createdUser!.id },
        'Failed to enqueue tenant provisioning from register flow',
      );

      try {
        await controlDb
          .update(tenants)
          .set({ status: 'migration_pending', updatedAt: new Date() })
          .where(eq(tenants.id, createdTenant!.id));

        await controlDb.insert(tenantEvents).values({
          tenantId: createdTenant!.id,
          event: 'provision_queue_failed',
          metadata: JSON.stringify({
            userId: createdUser!.id,
            reason: queueErr instanceof Error ? queueErr.message : String(queueErr),
          }),
        });
      } catch (updateErr) {
        logger.error(
          { err: updateErr, tenantId: createdTenant!.id },
          'Failed to update tenant status after queue failure',
        );
      }
    }

    let tenantContext: TenantContext | null;
    try {
      tenantContext = await resolveTenantContext(createdUser!.id);
    } catch (contextErr) {
      logger.error({ err: contextErr }, 'Failed to resolve tenant context');
      throw contextErr;
    }

    let accessToken: string;
    try {
      accessToken = generateAccessToken({
        userId: createdUser!.id,
        email: createdUser!.email,
        tenantId: tenantContext?.tenantId || null,
        tenantExternalOrgId: tenantContext?.externalOrgId || null,
        tenantRole: tenantContext?.role || null,
        permissions: tenantContext?.permissions || [],
      });
    } catch (tokenErr) {
      logger.error({ err: tokenErr }, 'Failed to generate access token');
      throw tokenErr;
    }

    const refreshToken = generateRefreshToken();
    const refreshTokenHashed = hashRefreshToken(refreshToken);

    try {
      await controlDb.insert(sessions).values({
        userId: createdUser!.id,
        refreshTokenHash: refreshTokenHashed,
        expiresAt: parseRefreshExpiry(),
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || null,
      });
    } catch (sessionErr) {
      logger.error({ err: sessionErr }, 'Failed to create session');
      throw sessionErr;
    }

    logger.info({ userId: createdUser!.id, tenantId: createdTenant!.id }, 'User registered');

    try {
      await addEmailSendJob({
        to: createdUser!.email,
        templateKey: 'welcome_email',
        tenantId: createdTenant!.id,
        variables: {
          recipient_name: createdUser!.name || normalizedName,
          tenant_name: createdTenant!.name,
          action_url: `${env.appUrl}/dashboard`,
        },
      });
    } catch (emailQueueErr) {
      logger.error(
        { err: emailQueueErr, userId: createdUser!.id, tenantId: createdTenant!.id },
        'Failed to enqueue welcome email',
      );
    }

    res.status(201).json({
      accessToken,
      refreshToken,
      user: {
        id: createdUser!.id,
        email: createdUser!.email,
        name: createdUser!.name,
        lastActiveTenantId: tenantContext?.tenantId || createdTenant!.id,
      },
      tenantContext,
    });
  } catch (err) {
    logger.error({ err }, 'Registration failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_REGISTER_FAILED');
  }
});

// --- POST /auth/login ---
router.post('/login', async (req, res) => {
  try {
    const body = parseBody(loginSchema, req, res);
    if (!body) return;

    const { email, password } = body;
    const normalizedEmail = email.toLowerCase().trim();

    const user = await controlDb.query.users.findFirst({
      where: eq(users.email, normalizedEmail),
    });

    if (!user || !user.isActive) {
      sendError(req, res, 401, 'Invalid email or password', 'AUTH_INVALID_CREDENTIALS');
      return;
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      sendError(req, res, 401, 'Invalid email or password', 'AUTH_INVALID_CREDENTIALS');
      return;
    }

    const tenantContext = await resolveTenantContext(user.id);

    // Generate tokens
    const accessToken = generateAccessToken({
      userId: user.id,
      email: user.email,
      tenantId: tenantContext?.tenantId || null,
      tenantExternalOrgId: tenantContext?.externalOrgId || null,
      tenantRole: tenantContext?.role || null,
      permissions: tenantContext?.permissions || [],
    });

    const refreshToken = generateRefreshToken();
    const refreshTokenHashed = hashRefreshToken(refreshToken);

    // Create session
    await controlDb.insert(sessions).values({
      userId: user.id,
      refreshTokenHash: refreshTokenHashed,
      expiresAt: parseRefreshExpiry(),
      userAgent: req.headers['user-agent'] || null,
      ipAddress: req.ip || null,
    });

    logger.info({ userId: user.id }, 'User logged in');

    res.json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        lastActiveTenantId: tenantContext?.tenantId || user.lastActiveTenantId || null,
      },
      tenantContext,
    });
  } catch (err) {
    logger.error({ err }, 'Login failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_LOGIN_FAILED');
  }
});

// --- POST /auth/refresh ---
router.post('/refresh', async (req, res) => {
  try {
    const body = parseBody(refreshSchema, req, res);
    if (!body) return;

    const { refreshToken } = body;

    const tokenHash = hashRefreshToken(refreshToken);

    // Find active, non-expired session
    const session = await controlDb.query.sessions.findFirst({
      where: and(
        eq(sessions.refreshTokenHash, tokenHash),
        isNull(sessions.revokedAt),
      ),
    });

    if (!session) {
      sendError(req, res, 401, 'Invalid refresh token', 'AUTH_INVALID_REFRESH_TOKEN');
      return;
    }

    if (new Date() > session.expiresAt) {
      // Revoke expired session
      await controlDb
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.id, session.id));
      sendError(req, res, 401, 'Refresh token expired', 'AUTH_REFRESH_TOKEN_EXPIRED');
      return;
    }

    // Bind refresh token to originating user-agent to detect token theft
    const requestUA = req.headers['user-agent'] || null;
    if (session.userAgent && requestUA && session.userAgent !== requestUA) {
      // Revoke the stolen/replayed token
      await controlDb
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.id, session.id));
      logger.warn(
        { sessionId: session.id, userId: session.userId },
        'Refresh token user-agent mismatch — session revoked',
      );
      sendError(req, res, 401, 'Invalid refresh token', 'AUTH_INVALID_REFRESH_TOKEN');
      return;
    }

    // Look up the user
    const user = await controlDb.query.users.findFirst({
      where: eq(users.id, session.userId),
    });

    if (!user || !user.isActive) {
      sendError(req, res, 401, 'User not found or inactive', 'AUTH_USER_INACTIVE');
      return;
    }

    // Revoke old session (rotate refresh token)
    await controlDb
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, session.id));

    // Issue new tokens
    const tenantContext = await resolveTenantContext(user.id);

    const newAccessToken = generateAccessToken({
      userId: user.id,
      email: user.email,
      tenantId: tenantContext?.tenantId || null,
      tenantExternalOrgId: tenantContext?.externalOrgId || null,
      tenantRole: tenantContext?.role || null,
      permissions: tenantContext?.permissions || [],
    });

    const newRefreshToken = generateRefreshToken();
    const newRefreshTokenHash = hashRefreshToken(newRefreshToken);

    await controlDb.insert(sessions).values({
      userId: user.id,
      refreshTokenHash: newRefreshTokenHash,
      expiresAt: parseRefreshExpiry(),
      userAgent: req.headers['user-agent'] || null,
      ipAddress: req.ip || null,
    });

    res.json({
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      tenantContext,
    });
  } catch (err) {
    logger.error({ err }, 'Token refresh failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_REFRESH_FAILED');
  }
});

// --- POST /auth/forgot-password ---
router.post('/forgot-password', async (req, res) => {
  try {
    const body = parseBody(forgotPasswordSchema, req, res);
    if (!body) return;

    const normalizedEmail = body.email.toLowerCase().trim();
    const user = await controlDb.query.users.findFirst({
      where: eq(users.email, normalizedEmail),
      columns: {
        id: true,
        email: true,
        name: true,
        isActive: true,
      },
    });

    if (user && user.isActive) {
      const { token, tokenHash, expiresAt } = createPasswordResetToken();

      await controlDb
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));

      await controlDb.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash,
        expiresAt,
      });

      try {
        await addEmailSendJob({
          to: user.email,
          templateKey: 'password_reset_email',
          variables: {
            recipient_name: user.name || 'there',
            action_url: `${env.appUrl}/auth/reset-password?token=${encodeURIComponent(token)}`,
          },
        });
      } catch (emailQueueErr) {
        logger.error({ err: emailQueueErr, userId: user.id }, 'Failed to enqueue password reset email');
      }
    }

    res.json({
      message: 'If an account exists for that email, a password reset link has been sent.',
    });
  } catch (err) {
    logger.error({ err }, 'Forgot-password failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_FORGOT_PASSWORD_FAILED');
  }
});

// --- POST /auth/reset-password ---
router.post('/reset-password', async (req, res) => {
  try {
    const body = parseBody(resetPasswordSchema, req, res);
    if (!body) return;

    const tokenHash = hashResetToken(body.token);

    const resetTokenRecord = await controlDb.query.passwordResetTokens.findFirst({
      where: and(
        eq(passwordResetTokens.tokenHash, tokenHash),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, new Date()),
      ),
      columns: {
        id: true,
        userId: true,
      },
    });

    if (!resetTokenRecord) {
      sendError(req, res, 400, 'Invalid or expired password reset token', 'AUTH_RESET_TOKEN_INVALID');
      return;
    }

    const user = await controlDb.query.users.findFirst({
      where: eq(users.id, resetTokenRecord.userId),
      columns: {
        id: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      await controlDb
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(eq(passwordResetTokens.id, resetTokenRecord.id));
      sendError(req, res, 400, 'Invalid or expired password reset token', 'AUTH_RESET_TOKEN_INVALID');
      return;
    }

    const nextPasswordHash = await hashPassword(body.password);

    await controlDb.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: nextPasswordHash, updatedAt: new Date() })
        .where(eq(users.id, user.id));

      await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));

      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));
    });

    res.json({ message: 'Password reset successful. Please sign in with your new password.' });
  } catch (err) {
    logger.error({ err }, 'Reset-password failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_RESET_PASSWORD_FAILED');
  }
});

// --- GET /auth/me (requires auth) ---
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const userId = req.user!.userId;

    const user = await controlDb.query.users.findFirst({
      where: eq(users.id, userId),
      columns: {
        id: true,
        email: true,
        name: true,
        lastActiveTenantId: true,
        isActive: true,
        createdAt: true,
      },
    });

    if (!user || !user.isActive) {
      sendError(req, res, 404, 'User not found', 'AUTH_USER_NOT_FOUND');
      return;
    }

    const tenantContext = await resolveTenantContext(user.id);

    res.json({ user, tenantContext });
  } catch (err) {
    logger.error({ err }, 'Get current user failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_ME_FAILED');
  }
});

// --- POST /auth/logout (requires auth) ---
router.post('/logout', authMiddleware, async (req, res) => {
  try {
    const authHeader = req.headers.authorization!;
    const token = authHeader.slice(7);
    const payload = verifyAccessToken(token);

    // Revoke all active sessions for this user that match the current token's userId
    // In practice, we revoke the most recent active session. For precise session targeting,
    // the client should send the refresh token.
    const { refreshToken } = req.body as { refreshToken?: string };

    if (refreshToken) {
      const tokenHash = hashRefreshToken(refreshToken);
      await controlDb
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessions.refreshTokenHash, tokenHash),
            eq(sessions.userId, payload.userId),
            isNull(sessions.revokedAt),
          ),
        );
    } else {
      // If no refresh token provided, revoke all active sessions for user
      await controlDb
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(eq(sessions.userId, payload.userId), isNull(sessions.revokedAt)),
        );
    }

    logger.info({ userId: payload.userId }, 'User logged out');

    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    logger.error({ err }, 'Logout failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_LOGOUT_FAILED');
  }
});

// --- POST /auth/logout-all (requires auth) ---
router.post('/logout-all', authMiddleware, async (req, res) => {
  try {
    const userId = req.user!.userId;

    await controlDb
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));

    logger.info({ userId }, 'All sessions revoked');

    res.json({ message: 'All sessions revoked successfully' });
  } catch (err) {
    logger.error({ err }, 'Logout-all failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_LOGOUT_ALL_FAILED');
  }
});

export const authRouter: Router = router;
