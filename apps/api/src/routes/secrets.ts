import { Router } from 'express';
import type { Router as RouterType } from 'express';
import { z } from 'zod';
import { controlDb } from '../db/control/client.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { parseBody } from '../validation/auth.schemas.js';
import {
    upsertTenantSecret,
    listTenantSecrets,
    deleteTenantSecret,
} from '../services/secrets/secrets.service.js';
import { listSecretUsages } from '../services/secrets/secret-usage.service.js';
import { logger } from '../config/logger.js';

const SECRET_KEY_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

const router: RouterType = Router();

const createSecretSchema = z.object({
    key: z
        .string()
        .min(1)
        .max(64)
        .regex(/^[a-zA-Z0-9_-]+$/, 'key must match [a-zA-Z0-9_-]+'),
    value: z.string().min(1).max(8192),
    description: z.string().max(500).optional(),
});

function requireTenantId(req: import('express').Request, res: import('express').Response): string | null {
    const tenantId = req.tenant?.id;
    if (!tenantId) {
        res.status(500).json({ error: 'Tenant context not initialised' });
        return null;
    }
    return tenantId;
}

// GET / — list secret keys (values never returned)
router.get('/', requirePermission('secrets:read'), async (req, res) => {
    const tenantId = requireTenantId(req, res);
    if (!tenantId) return;
    try {
        const secrets = await listTenantSecrets(controlDb, tenantId);
        res.json({ secrets });
    } catch (err) {
        logger.error({ err, tenantId, requestId: req.id }, 'Failed to list tenant secrets');
        res.status(500).json({ error: 'Failed to list secrets' });
    }
});

// POST / — create or rotate secret
router.post('/', requirePermission('secrets:write'), async (req, res) => {
    const tenantId = requireTenantId(req, res);
    if (!tenantId) return;
    const body = parseBody(createSecretSchema, req, res);
    if (!body) return;

    try {
        const secret = await upsertTenantSecret(controlDb, {
            tenantId,
            key: body.key,
            value: body.value,
            description: body.description,
        });
        logger.info(
            { tenantId, secretKey: secret.key, secretId: secret.id, requestId: req.id },
            'Tenant secret upserted',
        );
        res.status(201).json({ secret });
    } catch (err) {
        logger.error(
            { err, tenantId, requestId: req.id },
            'Failed to upsert tenant secret',
        );
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save secret' });
    }
});

// DELETE /:key — delete a secret
router.delete('/:key', requirePermission('secrets:delete'), async (req, res) => {
    const tenantId = requireTenantId(req, res);
    if (!tenantId) return;
    const rawKey = req.params['key'];
    const key = typeof rawKey === 'string' ? rawKey : '';
    if (!key) {
        res.status(400).json({ error: 'key is required' });
        return;
    }

    try {
        const deleted = await deleteTenantSecret(controlDb, tenantId, key);
        if (!deleted) {
            res.status(404).json({ error: 'Secret not found' });
            return;
        }
        logger.info({ tenantId, secretKey: key, requestId: req.id }, 'Tenant secret deleted');
        res.status(204).end();
    } catch (err) {
        logger.error({ err, tenantId, requestId: req.id }, 'Failed to delete tenant secret');
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete secret' });
    }
});

// GET /:key/usages — workflows (latest published version) that reference
// this secret key. Used by the web UI to warn before deletion.
router.get('/:key/usages', requirePermission('secrets:read'), async (req, res) => {
    const tenantId = requireTenantId(req, res);
    if (!tenantId) return;
    if (!req.tenantDb) {
        res.status(500).json({ error: 'Tenant DB not initialised' });
        return;
    }
    const rawKey = req.params['key'];
    const key = typeof rawKey === 'string' ? rawKey : '';
    if (!key || !SECRET_KEY_PATTERN.test(key)) {
        res.status(400).json({ error: 'Invalid secret key' });
        return;
    }

    try {
        const usages = await listSecretUsages(req.tenantDb, key);
        res.json({ key, usages });
    } catch (err) {
        logger.error(
            { err, tenantId, secretKey: key, requestId: req.id },
            'Failed to list secret usages',
        );
        res.status(500).json({ error: 'Failed to list secret usages' });
    }
});

export { router as secretsRouter };
