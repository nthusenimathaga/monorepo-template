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
import { resolveTenantContext } from '../services/auth/auth-context.service.js';
import {
  parseBody,
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  switchTenantSchema,
} from '../validation/auth.schemas.js';
import crypto from 'node:crypto';

const router = Router();
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

// ---------------------------------------------------------------------------
// Cookie helpers
// ---------------------------------------------------------------------------
const REFRESH_COOKIE_NAME = 'refresh_token';
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: env.nodeEnv === 'production',
  sameSite: 'strict' as const,
  maxAge: 30 * 24 * 60 * 60 * 1000,
  path: '/',
};

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, COOKIE_OPTIONS);
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'strict',
    path: '/',
  });
}

function extractRefreshToken(req: Request): string | null {
  return req.cookies?.[REFRESH_COOKIE_NAME] ??
    (req.body as { refreshToken?: string } | undefined)?.refreshToken ??
    null;
}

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

function isRegistrationCodeValid(providedCode: string | undefined, expectedCode: string): boolean {
  if (!providedCode) {
    return false;
  }

  const provided = Buffer.from(providedCode.trim(), 'utf8');
  const expected = Buffer.from(expectedCode.trim(), 'utf8');

  if (provided.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(provided, expected);
}

// --- POST /auth/register ---
router.post('/register', async (req, res) => {
  try {
    const body = parseBody(registerSchema, req, res);
    if (!body) return;

    const requiredRegistrationCode = env.auth.registrationSecretCode;
    if (
      requiredRegistrationCode &&
      env.nodeEnv !== 'test' &&
      !isRegistrationCodeValid(body.registrationCode, requiredRegistrationCode)
    ) {
      sendError(req, res, 403, 'A valid registration code is required', 'AUTH_REGISTER_INVITE_REQUIRED');
      return;
    }

    const { email, password, name } = body;
    const normalizedEmail = email.toLowerCase().trim();

    // Check email availability before opening a transaction
    const existing = await controlDb.query.users.findFirst({
      where: eq(users.email, normalizedEmail),
      columns: { id: true },
    });

    if (existing) {
      sendError(req, res, 409, 'Unable to register with the provided details', 'AUTH_REGISTER_CONFLICT');
      return;
    }

    const passwordHash = await hashPassword(password);
    const normalizedName = name?.trim() || normalizedEmail.split('@')[0] || 'User';
    const tenantName = `${normalizedName} organisation`;
    const externalOrgId = `org_${crypto.randomUUID()}`;
    const tenantSlug = await getUniqueTenantSlug(tenantName);

    // Pre-generate refresh token and family before transaction
    const familyId = crypto.randomUUID();
    const refreshToken = generateRefreshToken();
    const refreshTokenHashed = hashRefreshToken(refreshToken);

    // Atomic creation: user + tenant + membership + session in one transaction
    const { createdUser, createdTenant } = await controlDb.transaction(async (tx) => {
      const [txUser] = await tx
        .insert(users)
        .values({ email: normalizedEmail, passwordHash, name: name?.trim() || null })
        .returning({ id: users.id, email: users.email, name: users.name, createdAt: users.createdAt });

      if (!txUser) throw new Error('Failed to create user');

      const [txTenant] = await tx
        .insert(tenants)
        .values({ externalOrgId, name: tenantName, slug: tenantSlug, status: 'provisioning' })
        .returning({
          id: tenants.id,
          externalOrgId: tenants.externalOrgId,
          name: tenants.name,
          slug: tenants.slug,
          region: tenants.region,
        });

      if (!txTenant) throw new Error('Failed to create tenant');

      await tx.insert(userTenants).values({ userId: txUser.id, tenantId: txTenant.id, role: 'owner' });

      await tx
        .update(users)
        .set({ lastActiveTenantId: txTenant.id, updatedAt: new Date() })
        .where(eq(users.id, txUser.id));

      await tx.insert(sessions).values({
        userId: txUser.id,
        refreshTokenHash: refreshTokenHashed,
        familyId,
        expiresAt: parseRefreshExpiry(),
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || null,
      });

      return { createdUser: txUser, createdTenant: txTenant };
    });

    // Best-effort provisioning (don't fail register if queue is down)
    try {
      const job = await addTenantProvisionJob({
        tenantId: createdTenant.id,
        externalOrgId: createdTenant.externalOrgId || externalOrgId,
        name: createdTenant.name,
        slug: createdTenant.slug,
        region: createdTenant.region || 'aws-eu-central-1',
      });
      logger.info({ tenantId: createdTenant.id, jobId: job.id, userId: createdUser.id }, 'Tenant provisioning queued');
    } catch (queueErr) {
      logger.error({ err: queueErr, tenantId: createdTenant.id }, 'Failed to enqueue provisioning — will retry via scheduler');
      try {
        await controlDb
          .update(tenants)
          .set({ status: 'migration_pending', updatedAt: new Date() })
          .where(eq(tenants.id, createdTenant.id));
        await controlDb.insert(tenantEvents).values({
          tenantId: createdTenant.id,
          event: 'provision_queue_failed',
          metadata: JSON.stringify({
            userId: createdUser.id,
            reason: queueErr instanceof Error ? queueErr.message : String(queueErr),
          }),
        });
      } catch (updateErr) {
        logger.error({ err: updateErr, tenantId: createdTenant.id }, 'Failed to update tenant status after queue failure');
      }
    }

    const tenantContext = await resolveTenantContext(createdUser.id);

    const accessToken = generateAccessToken({
      userId: createdUser.id,
      email: createdUser.email,
      tenantId: tenantContext?.tenantId || null,
      tenantExternalOrgId: tenantContext?.externalOrgId || null,
      tenantRole: tenantContext?.role || null,
      permissions: tenantContext?.permissions || [],
    });

    setRefreshCookie(res, refreshToken);
    logger.info({ userId: createdUser.id, tenantId: createdTenant.id }, 'User registered');

    try {
      await addEmailSendJob({
        to: createdUser.email,
        templateKey: 'welcome_email',
        tenantId: createdTenant.id,
        variables: {
          recipient_name: createdUser.name || normalizedName,
          tenant_name: createdTenant.name,
          action_url: `${env.appUrl}/dashboard`,
        },
      });
    } catch (emailErr) {
      logger.error({ err: emailErr }, 'Failed to enqueue welcome email');
    }

    res.status(201).json({
      accessToken,
      refreshToken, // mobile consumes this; web relies on the httpOnly cookie
      user: {
        id: createdUser.id,
        email: createdUser.email,
        name: createdUser.name,
        lastActiveTenantId: tenantContext?.tenantId || createdTenant.id,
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

    const accessToken = generateAccessToken({
      userId: user.id,
      email: user.email,
      tenantId: tenantContext?.tenantId || null,
      tenantExternalOrgId: tenantContext?.externalOrgId || null,
      tenantRole: tenantContext?.role || null,
      permissions: tenantContext?.permissions || [],
    });

    const familyId = crypto.randomUUID();
    const refreshToken = generateRefreshToken();
    const refreshTokenHashed = hashRefreshToken(refreshToken);

    await controlDb.insert(sessions).values({
      userId: user.id,
      refreshTokenHash: refreshTokenHashed,
      familyId,
      expiresAt: parseRefreshExpiry(),
      userAgent: req.headers['user-agent'] || null,
      ipAddress: req.ip || null,
    });

    setRefreshCookie(res, refreshToken);
    logger.info({ userId: user.id }, 'User logged in');

    res.json({
      accessToken,
      refreshToken, // mobile consumes this; web relies on the httpOnly cookie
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
    const refreshTokenRaw = extractRefreshToken(req);
    if (!refreshTokenRaw) {
      sendError(req, res, 401, 'Refresh token required', 'AUTH_MISSING_REFRESH_TOKEN');
      return;
    }

    const tokenHash = hashRefreshToken(refreshTokenRaw);

    // Fetch session regardless of revocation status — needed for reuse detection
    const session = await controlDb.query.sessions.findFirst({
      where: eq(sessions.refreshTokenHash, tokenHash),
    });

    if (!session) {
      sendError(req, res, 401, 'Invalid refresh token', 'AUTH_INVALID_REFRESH_TOKEN');
      return;
    }

    // Reuse detection: presented token was already revoked → entire family is compromised
    if (session.revokedAt !== null) {
      logger.warn(
        { sessionId: session.id, userId: session.userId, familyId: session.familyId },
        'Refresh token reuse detected — revoking entire token family',
      );
      await controlDb
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.familyId, session.familyId), isNull(sessions.revokedAt)));
      sendError(req, res, 401, 'Token reuse detected. All sessions revoked.', 'AUTH_TOKEN_REUSE_DETECTED');
      return;
    }

    if (new Date() > session.expiresAt) {
      await controlDb.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, session.id));
      sendError(req, res, 401, 'Refresh token expired', 'AUTH_REFRESH_TOKEN_EXPIRED');
      return;
    }

    // Bind to originating user-agent to detect token theft
    const requestUA = req.headers['user-agent'] || null;
    if (session.userAgent && requestUA && session.userAgent !== requestUA) {
      await controlDb.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, session.id));
      logger.warn({ sessionId: session.id, userId: session.userId }, 'Refresh token UA mismatch — session revoked');
      sendError(req, res, 401, 'Invalid refresh token', 'AUTH_INVALID_REFRESH_TOKEN');
      return;
    }

    const user = await controlDb.query.users.findFirst({
      where: eq(users.id, session.userId),
    });

    if (!user || !user.isActive) {
      sendError(req, res, 401, 'User not found or inactive', 'AUTH_USER_INACTIVE');
      return;
    }

    // Rotate: revoke old session + issue new one in same family (atomic)
    const newRefreshToken = generateRefreshToken();
    const newRefreshTokenHash = hashRefreshToken(newRefreshToken);

    await controlDb.transaction(async (tx) => {
      await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, session.id));
      await tx.insert(sessions).values({
        userId: user.id,
        refreshTokenHash: newRefreshTokenHash,
        familyId: session.familyId,
        expiresAt: parseRefreshExpiry(),
        userAgent: req.headers['user-agent'] || null,
        ipAddress: req.ip || null,
      });
    });

    const tenantContext = await resolveTenantContext(user.id);

    const newAccessToken = generateAccessToken({
      userId: user.id,
      email: user.email,
      tenantId: tenantContext?.tenantId || null,
      tenantExternalOrgId: tenantContext?.externalOrgId || null,
      tenantRole: tenantContext?.role || null,
      permissions: tenantContext?.permissions || [],
    });

    setRefreshCookie(res, newRefreshToken);

    res.json({
      accessToken: newAccessToken,
      refreshToken: newRefreshToken, // mobile consumes this; web relies on the httpOnly cookie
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

    const refreshTokenRaw = extractRefreshToken(req);

    if (refreshTokenRaw) {
      const tokenHash = hashRefreshToken(refreshTokenRaw);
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
      await controlDb
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.userId, payload.userId), isNull(sessions.revokedAt)));
    }

    clearRefreshCookie(res);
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

    clearRefreshCookie(res);
    logger.info({ userId }, 'All sessions revoked');

    res.json({ message: 'All sessions revoked successfully' });
  } catch (err) {
    logger.error({ err }, 'Logout-all failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_LOGOUT_ALL_FAILED');
  }
});

// --- POST /auth/switch-tenant (requires auth) ---
router.post('/switch-tenant', authMiddleware, async (req, res) => {
  try {
    const body = parseBody(switchTenantSchema, req, res);
    if (!body) return;

    const userId = req.user!.userId;
    const { tenantExternalOrgId } = body;

    const tenant = await controlDb.query.tenants.findFirst({
      where: eq(tenants.externalOrgId, tenantExternalOrgId),
      columns: { id: true, externalOrgId: true, name: true, slug: true, status: true },
    });

    if (!tenant) {
      sendError(req, res, 404, 'Tenant not found', 'TENANT_NOT_FOUND');
      return;
    }

    if (tenant.status !== 'active') {
      sendError(req, res, 403, 'Tenant is not active', 'TENANT_NOT_ACTIVE');
      return;
    }

    const membership = await controlDb.query.userTenants.findFirst({
      where: and(eq(userTenants.userId, userId), eq(userTenants.tenantId, tenant.id)),
      columns: { role: true },
    });

    if (!membership) {
      sendError(req, res, 403, 'You are not a member of this tenant', 'TENANT_ACCESS_DENIED');
      return;
    }

    await controlDb
      .update(users)
      .set({ lastActiveTenantId: tenant.id, updatedAt: new Date() })
      .where(eq(users.id, userId));

    const tenantContext = await resolveTenantContext(userId);

    const accessToken = generateAccessToken({
      userId,
      email: req.user!.email,
      tenantId: tenantContext?.tenantId || null,
      tenantExternalOrgId: tenantContext?.externalOrgId || null,
      tenantRole: tenantContext?.role || null,
      permissions: tenantContext?.permissions || [],
    });

    logger.info({ userId, tenantId: tenant.id }, 'User switched tenant');

    res.json({ accessToken, tenantContext });
  } catch (err) {
    logger.error({ err }, 'Switch tenant failed');
    sendError(req, res, 500, 'Internal server error', 'AUTH_SWITCH_TENANT_FAILED');
  }
});

export const authRouter: Router = router;
