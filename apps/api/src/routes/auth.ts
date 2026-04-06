import { Router } from 'express';
import { eq, and, isNull } from 'drizzle-orm';
import { controlDb } from '../db/control/client.js';
import { users, sessions, tenants, userTenants, tenantEvents } from '../db/control/schema.js';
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
import { ensureSlugSeed } from '../utils/slug.js';
import { addTenantProvisionJob } from '../queues/tenant-provision.queue.js';
import { resolveTenantContext } from '../services/auth-context.service.js';
import { parseBody, registerSchema, loginSchema, refreshSchema } from '../validation/auth.schemas.js';
import crypto from 'node:crypto';

const router = Router();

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

// --- POST /auth/register ---
router.post('/register', async (req, res) => {
  try {
    const body = parseBody(registerSchema, req, res);
    if (!body) return;

    const { email, password, name } = body;
    const normalizedEmail = email.toLowerCase().trim();

    // Check if user already exists — use a generic error to prevent email enumeration
    const existing = await controlDb.query.users.findFirst({
      where: eq(users.email, normalizedEmail),
    });

    if (existing) {
      res.status(409).json({ error: 'Unable to register with the provided details' });
      return;
    }

    const passwordHash = await hashPassword(password);

    const normalizedName = name?.trim() || normalizedEmail.split('@')[0] || 'User';
    const tenantName = `${normalizedName} organisation`;
    const externalOrgId = `org_${crypto.randomUUID()}`;
    const tenantSlug = await getUniqueTenantSlug(tenantName);

    const { createdUser, createdTenant } = await controlDb.transaction(async (tx) => {
      const [txUser] = await tx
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

      const [txTenant] = await tx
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

      await tx.insert(userTenants).values({
        userId: txUser!.id,
        tenantId: txTenant!.id,
        role: 'owner',
      });

      await tx
        .update(users)
        .set({ lastActiveTenantId: txTenant!.id, updatedAt: new Date() })
        .where(eq(users.id, txUser!.id));

      return {
        createdUser: txUser!,
        createdTenant: txTenant!,
      };
    });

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

      await controlDb.transaction(async (tx) => {
        await tx
          .update(tenants)
          .set({ status: 'migration_pending', updatedAt: new Date() })
          .where(eq(tenants.id, createdTenant!.id));

        await tx.insert(tenantEvents).values({
          tenantId: createdTenant!.id,
          event: 'provision_queue_failed',
          metadata: JSON.stringify({
            userId: createdUser!.id,
            reason: queueErr instanceof Error ? queueErr.message : String(queueErr),
          }),
        });
      });
    }

    const tenantContext = await resolveTenantContext(createdUser!.id);

    const accessToken = generateAccessToken({
      userId: createdUser!.id,
      email: createdUser!.email,
      tenantId: tenantContext?.tenantId || null,
      tenantExternalOrgId: tenantContext?.externalOrgId || null,
      tenantRole: tenantContext?.role || null,
      permissions: tenantContext?.permissions || [],
    });

    const refreshToken = generateRefreshToken();
    const refreshTokenHashed = hashRefreshToken(refreshToken);

    await controlDb.insert(sessions).values({
      userId: createdUser!.id,
      refreshTokenHash: refreshTokenHashed,
      expiresAt: parseRefreshExpiry(),
      userAgent: req.headers['user-agent'] || null,
      ipAddress: req.ip || null,
    });

    logger.info({ userId: createdUser!.id, tenantId: createdTenant!.id }, 'User registered');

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
    res.status(500).json({ error: 'Internal server error' });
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
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password' });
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
    res.status(500).json({ error: 'Internal server error' });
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
      res.status(401).json({ error: 'Invalid refresh token' });
      return;
    }

    if (new Date() > session.expiresAt) {
      // Revoke expired session
      await controlDb
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.id, session.id));
      res.status(401).json({ error: 'Refresh token expired' });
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
      res.status(401).json({ error: 'Invalid refresh token' });
      return;
    }

    // Look up the user
    const user = await controlDb.query.users.findFirst({
      where: eq(users.id, session.userId),
    });

    if (!user || !user.isActive) {
      res.status(401).json({ error: 'User not found or inactive' });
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
    res.status(500).json({ error: 'Internal server error' });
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
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const tenantContext = await resolveTenantContext(user.id);

    res.json({ user, tenantContext });
  } catch (err) {
    logger.error({ err }, 'Get current user failed');
    res.status(500).json({ error: 'Internal server error' });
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
    res.status(500).json({ error: 'Internal server error' });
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
    res.status(500).json({ error: 'Internal server error' });
  }
});

export const authRouter: Router = router;
