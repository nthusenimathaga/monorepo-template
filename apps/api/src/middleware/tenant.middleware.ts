import type { Request, Response, NextFunction } from 'express';
import { and, eq } from 'drizzle-orm';
import { controlDb } from '../db/control/client.js';
import { tenants, tenantProjects, userTenants } from '../db/control/schema.js';
import { decrypt } from '../utils/encryption.js';
import { getTenantDb } from '../db/tenant/client.js';
import { getPermissionsForRole } from '../services/auth/auth-context.service.js';

export async function tenantMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const externalOrgId = req.headers['x-tenant-id'] as string | undefined;

  if (!req.user) {
    res.status(401).json({
      error: 'Authentication is required',
      code: 'AUTH_REQUIRED',
      requestId: req.id,
    });
    return;
  }

  if (!externalOrgId) {
    res.status(403).json({
      error: 'Missing x-tenant-id header',
      code: 'TENANT_HEADER_MISSING',
      requestId: req.id,
    });
    return;
  }

  try {
    // Look up tenant by externalOrgId
    const tenant = await controlDb.query.tenants.findFirst({
      where: eq(tenants.externalOrgId, externalOrgId),
    });

    if (!tenant) {
      res.status(404).json({
        error: 'Tenant not found',
        code: 'TENANT_NOT_FOUND',
        requestId: req.id,
      });
      return;
    }

    if (req.user.tenantExternalOrgId && req.user.tenantExternalOrgId !== externalOrgId) {
      res.status(403).json({
        error: 'Tenant header does not match active tenant context',
        code: 'TENANT_HEADER_MISMATCH',
        requestId: req.id,
      });
      return;
    }

    const membership = await controlDb.query.userTenants.findFirst({
      where: and(eq(userTenants.userId, req.user.userId), eq(userTenants.tenantId, tenant.id)),
      columns: {
        role: true,
      },
    });

    if (!membership) {
      res.status(403).json({
        error: 'User is not a member of this tenant',
        code: 'TENANT_MEMBERSHIP_REQUIRED',
        requestId: req.id,
      });
      return;
    }

    if (tenant.status !== 'active') {
      res.status(403).json({
        error: `Tenant is not active (status: ${tenant.status})`,
        code: 'TENANT_NOT_ACTIVE',
        requestId: req.id,
      });
      return;
    }

    // Get the tenant project to decrypt connection string
    const project = await controlDb.query.tenantProjects.findFirst({
      where: eq(tenantProjects.tenantId, tenant.id),
    });

    if (
      !project ||
      !project.encryptedConnString ||
      !project.connStringIv ||
      !project.connStringTag
    ) {
      res.status(404).json({
        error: 'Tenant database not provisioned',
        code: 'TENANT_DB_NOT_PROVISIONED',
        requestId: req.id,
      });
      return;
    }

    // Decrypt and get cached tenant DB
    const connString = decrypt(
      project.encryptedConnString,
      project.connStringIv,
      project.connStringTag,
    );

    req.tenant = tenant;
    req.tenantDb = getTenantDb(connString, tenant.id);
    req.tenantRole = membership.role;
    req.tenantPermissions = getPermissionsForRole(membership.role);

    next();
  } catch (err) {
    next(err);
  }
}
