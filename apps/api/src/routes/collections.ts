import { Router } from 'express';
import type { Router as RouterType, Request, Response } from 'express';
import { logger } from '../config/logger.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { parseBody } from '../validation/auth.schemas.js';
import {
    createCollectionSchema,
    updateCollectionSchema,
    createFieldSchema,
    updateFieldSchema,
    createRecordSchema,
    updateRecordSchema,
    createRelationSchema,
    listDataModelQuerySchema,
} from '../validation/data-model.schemas.js';
import {
    DataModelError,
    listCollections,
    getCollectionById,
    createCollection,
    updateCollection,
    deleteCollection,
    listFields,
    getFieldById,
    createField,
    updateField,
    deleteField,
    listRecords,
    getRecordById,
    createRecord,
    updateRecord,
    deleteRecord,
    listRecordRelations,
    createRecordRelation,
    deleteRecordRelation,
} from '../services/data-model/data-model.service.js';
import type { TenantDb } from '../db/tenant/client.js';

const router: RouterType = Router();

function requireTenantDb(req: Request, res: Response): TenantDb | null {
    if (!req.tenantDb) {
        res.status(500).json({ error: 'Tenant DB not initialised' });
        return null;
    }
    return req.tenantDb;
}

function handleError(err: unknown, res: Response, fallbackMessage: string): void {
    if (err instanceof DataModelError) {
        const statusByCode: Record<DataModelError['code'], number> = {
            COLLECTION_NOT_FOUND: 404,
            FIELD_NOT_FOUND: 404,
            RECORD_NOT_FOUND: 404,
            UNKNOWN_FIELD: 400,
            INVALID_VALUE_TYPE: 400,
            REQUIRED_FIELD_MISSING: 400,
            DUPLICATE_NAME: 409,
            DUPLICATE_RELATION: 409,
            INVALID_RELATION: 400,
        };
        res.status(statusByCode[err.code] ?? 400).json({ error: err.message, code: err.code });
        return;
    }
    logger.error({ err }, fallbackMessage);
    res.status(500).json({ error: 'Internal server error' });
}

async function loadCollectionOr404(
    db: TenantDb,
    res: Response,
    collectionId: string,
): Promise<boolean> {
    const collection = await getCollectionById(db, collectionId);
    if (!collection) {
        res.status(404).json({ error: 'Collection not found' });
        return false;
    }
    return true;
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

router.get('/', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const query = listDataModelQuerySchema.safeParse(req.query);
    const { limit, offset } = query.success ? query.data : { limit: 20, offset: 0 };

    try {
        const collections = await listCollections(db, { limit, offset });
        res.json({ collections });
    } catch (err) {
        handleError(err, res, 'Failed to list collections');
    }
});

router.post('/', requirePermission('collections:create'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const body = parseBody(createCollectionSchema, req, res);
    if (!body) return;

    try {
        const collection = await createCollection(db, body);
        res.status(201).json({ collection });
    } catch (err) {
        handleError(err, res, 'Failed to create collection');
    }
});

router.get('/:collectionId', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const collection = await getCollectionById(db, req.params.collectionId as string);
        if (!collection) return void res.status(404).json({ error: 'Collection not found' });
        const fields = await listFields(db, collection.id);
        res.json({ collection, fields });
    } catch (err) {
        handleError(err, res, 'Failed to get collection');
    }
});

router.put('/:collectionId', requirePermission('collections:update'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const body = parseBody(updateCollectionSchema, req, res);
    if (!body) return;

    try {
        const collection = await updateCollection(db, req.params.collectionId as string, body);
        if (!collection) return void res.status(404).json({ error: 'Collection not found' });
        res.json({ collection });
    } catch (err) {
        handleError(err, res, 'Failed to update collection');
    }
});

router.delete('/:collectionId', requirePermission('collections:delete'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const deleted = await deleteCollection(db, req.params.collectionId as string);
        if (!deleted) return void res.status(404).json({ error: 'Collection not found' });
        res.status(204).send();
    } catch (err) {
        handleError(err, res, 'Failed to delete collection');
    }
});

// ---------------------------------------------------------------------------
// Fields (nested under collection)
// ---------------------------------------------------------------------------

router.get('/:collectionId/fields', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        if (!(await loadCollectionOr404(db, res, req.params.collectionId as string))) return;
        const fields = await listFields(db, req.params.collectionId as string);
        res.json({ fields });
    } catch (err) {
        handleError(err, res, 'Failed to list fields');
    }
});

router.post(
    '/:collectionId/fields',
    requirePermission('collections:update'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        const body = parseBody(createFieldSchema, req, res);
        if (!body) return;

        try {
            if (!(await loadCollectionOr404(db, res, req.params.collectionId as string))) return;
            const field = await createField(db, req.params.collectionId as string, body);
            res.status(201).json({ field });
        } catch (err) {
            handleError(err, res, 'Failed to create field');
        }
    },
);

router.put(
    '/:collectionId/fields/:fieldId',
    requirePermission('collections:update'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        const body = parseBody(updateFieldSchema, req, res);
        if (!body) return;

        try {
            const existing = await getFieldById(db, req.params.fieldId as string);
            if (!existing || existing.collectionId !== req.params.collectionId) {
                return void res.status(404).json({ error: 'Field not found' });
            }
            const field = await updateField(db, req.params.fieldId as string, body);
            res.json({ field });
        } catch (err) {
            handleError(err, res, 'Failed to update field');
        }
    },
);

router.delete(
    '/:collectionId/fields/:fieldId',
    requirePermission('collections:update'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        try {
            const existing = await getFieldById(db, req.params.fieldId as string);
            if (!existing || existing.collectionId !== req.params.collectionId) {
                return void res.status(404).json({ error: 'Field not found' });
            }
            await deleteField(db, req.params.fieldId as string);
            res.status(204).send();
        } catch (err) {
            handleError(err, res, 'Failed to delete field');
        }
    },
);

// ---------------------------------------------------------------------------
// Records (nested under collection)
// ---------------------------------------------------------------------------

router.get('/:collectionId/records', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const query = listDataModelQuerySchema.safeParse(req.query);
    const { limit, offset } = query.success ? query.data : { limit: 20, offset: 0 };

    try {
        if (!(await loadCollectionOr404(db, res, req.params.collectionId as string))) return;
        const records = await listRecords(db, req.params.collectionId as string, { limit, offset });
        res.json({ records });
    } catch (err) {
        handleError(err, res, 'Failed to list records');
    }
});

router.post(
    '/:collectionId/records',
    requirePermission('records:create'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        const body = parseBody(createRecordSchema, req, res);
        if (!body) return;

        try {
            if (!(await loadCollectionOr404(db, res, req.params.collectionId as string))) return;
            const record = await createRecord(
                db,
                req.params.collectionId as string,
                body.values,
            );
            res.status(201).json({ record });
        } catch (err) {
            handleError(err, res, 'Failed to create record');
        }
    },
);

router.get('/:collectionId/records/:recordId', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const record = await getRecordById(
            db,
            req.params.collectionId as string,
            req.params.recordId as string,
        );
        if (!record) return void res.status(404).json({ error: 'Record not found' });
        res.json({ record });
    } catch (err) {
        handleError(err, res, 'Failed to get record');
    }
});

router.put(
    '/:collectionId/records/:recordId',
    requirePermission('records:update'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        const body = parseBody(updateRecordSchema, req, res);
        if (!body) return;

        try {
            const record = await updateRecord(
                db,
                req.params.collectionId as string,
                req.params.recordId as string,
                body.values,
            );
            if (!record) return void res.status(404).json({ error: 'Record not found' });
            res.json({ record });
        } catch (err) {
            handleError(err, res, 'Failed to update record');
        }
    },
);

router.delete(
    '/:collectionId/records/:recordId',
    requirePermission('records:delete'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        try {
            const deleted = await deleteRecord(
                db,
                req.params.collectionId as string,
                req.params.recordId as string,
            );
            if (!deleted) return void res.status(404).json({ error: 'Record not found' });
            res.status(204).send();
        } catch (err) {
            handleError(err, res, 'Failed to delete record');
        }
    },
);

// ---------------------------------------------------------------------------
// Record relations
// ---------------------------------------------------------------------------

router.get('/:collectionId/records/:recordId/relations', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const record = await getRecordById(
            db,
            req.params.collectionId as string,
            req.params.recordId as string,
        );
        if (!record) return void res.status(404).json({ error: 'Record not found' });
        const relations = await listRecordRelations(db, record.id);
        res.json({ relations });
    } catch (err) {
        handleError(err, res, 'Failed to list record relations');
    }
});

router.post(
    '/:collectionId/records/:recordId/relations',
    requirePermission('records:update'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        const body = parseBody(createRelationSchema, req, res);
        if (!body) return;

        try {
            const record = await getRecordById(
                db,
                req.params.collectionId as string,
                req.params.recordId as string,
            );
            if (!record) return void res.status(404).json({ error: 'Record not found' });

            const relation = await createRecordRelation(
                db,
                record.id,
                body.toRecordId,
                body.relationType,
            );
            res.status(201).json({ relation });
        } catch (err) {
            handleError(err, res, 'Failed to create record relation');
        }
    },
);

router.delete(
    '/:collectionId/records/:recordId/relations/:relationId',
    requirePermission('records:update'),
    async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;

        try {
            const deleted = await deleteRecordRelation(
                db,
                req.params.relationId as string,
            );
            if (!deleted) return void res.status(404).json({ error: 'Relation not found' });
            res.status(204).send();
        } catch (err) {
            handleError(err, res, 'Failed to delete record relation');
        }
    },
);

export { router as collectionsRouter };
