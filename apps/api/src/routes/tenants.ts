import { Router } from 'express';
import { eq, desc } from 'drizzle-orm';
import { controlDb } from '../db/control/client.js';
import { tenants, tenantProjects, tenantEvents } from '../db/control/schema.js';
import { addTenantProvisionJob } from '../queues/tenant-provision.queue.js';
import { addSchemaMigrateJob } from '../queues/schema-migrate.queue.js';
import { logger } from '../config/logger.js';
import { tenantMiddleware } from '../middleware/tenant.middleware.js';
import { requirePermission } from '../middleware/permission.middleware.js';

const router = Router();

// --- POST /tenants — Provision a new tenant ---
router.post('/', async (req, res) => {
  try {
    const externalOrgId = req.headers['x-tenant-id'] as string | undefined;

    if (!externalOrgId) {
      res.status(400).json({ error: 'Missing x-tenant-id header' });
      return;
    }

    const { name, slug } = req.body as { name?: string; slug?: string };

    if (!name || !slug) {
      res.status(400).json({ error: 'name and slug are required' });
      return;
    }

    // Check if tenant already exists for this org
    const existing = await controlDb.query.tenants.findFirst({
      where: eq(tenants.externalOrgId, externalOrgId),
    });

    if (existing) {
      res.status(409).json({ error: 'Tenant already exists for this organization' });
      return;
    }

    // Check slug uniqueness
    const slugExists = await controlDb.query.tenants.findFirst({
      where: eq(tenants.slug, slug),
    });

    if (slugExists) {
      res.status(409).json({ error: 'Slug already taken' });
      return;
    }

    // Insert tenant
    const [tenant] = await controlDb
      .insert(tenants)
      .values({
        externalOrgId,
        name,
        slug,
        status: 'provisioning',
      })
      .returning();

    // Enqueue provisioning job
    const job = await addTenantProvisionJob({
      tenantId: tenant!.id,
      externalOrgId,
      name,
      slug,
      region: tenant!.region || 'aws-eu-central-1',
    });

    logger.info({ tenantId: tenant!.id, jobId: job.id }, 'Tenant provisioning started');

    res.status(202).json({ tenant, jobId: job.id });
  } catch (err) {
    logger.error({ err }, 'Failed to create tenant');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- GET /tenants/current — Get current tenant ---
router.get('/current', tenantMiddleware, async (req, res) => {
  try {
    const tenant = req.tenant!;

    const project = await controlDb.query.tenantProjects.findFirst({
      where: eq(tenantProjects.tenantId, tenant.id),
    });

    res.json({
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        status: tenant.status,
        region: tenant.region,
        createdAt: tenant.createdAt,
        updatedAt: tenant.updatedAt,
      },
      role: req.tenantRole,
      permissions: req.tenantPermissions,
      project: project
        ? {
          neonProjectId: project.neonProjectId,
          schemaVersion: project.schemaVersion,
          createdAt: project.createdAt,
        }
        : null,
    });
  } catch (err) {
    logger.error({ err }, 'Failed to get current tenant');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- GET /tenants/events — Get tenant events ---
router.get('/events', tenantMiddleware, async (req, res) => {
  try {
    const events = await controlDb
      .select()
      .from(tenantEvents)
      .where(eq(tenantEvents.tenantId, req.tenant!.id))
      .orderBy(desc(tenantEvents.createdAt));

    res.json({ events });
  } catch (err) {
    logger.error({ err }, 'Failed to get tenant events');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- POST /tenants/migrate — Trigger schema migration (requires projects:update) ---
router.post('/migrate', tenantMiddleware, requirePermission('projects:update'), async (req, res) => {
  try {
    const { targetVersion } = req.body as { targetVersion?: number };

    if (targetVersion === undefined || typeof targetVersion !== 'number') {
      res.status(400).json({ error: 'targetVersion (number) is required' });
      return;
    }

    const tenant = req.tenant!;

    const job = await addSchemaMigrateJob({
      targetVersion,
      tenantId: tenant.id,
    });

    logger.info(
      { tenantId: tenant.id, jobId: job.id, targetVersion },
      'Schema migration triggered',
    );

    res.status(202).json({ jobId: job.id, targetVersion });
  } catch (err) {
    logger.error({ err }, 'Failed to trigger migration');
    res.status(500).json({ error: 'Internal server error' });
  }
});

export const tenantsRouter: Router = router;
