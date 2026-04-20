import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert';
import {
    createTenantApiClient,
    registerTestUser,
    getTenantDbForTest,
    cleanupTenant,
    cleanupUser,
    type RegisteredTestUser,
} from '../fixtures/index.js';
import { readJson } from '../shared.js';
import { tenantSchema } from '@neon-monorepo/db';

/**
 * Dynamic Data Model CRUD tests — Phase 2.
 *
 * Covers:
 *   - collections CRUD
 *   - fields CRUD
 *   - records CRUD (including record_values upsert + required validation)
 *   - tenant isolation via real tenant DB provisioning
 */

const PROVISION_TIMEOUT = 180_000;
const TEST_TIMEOUT = 30_000;

async function clearDataModel(tenantId: string): Promise<void> {
    const db = await getTenantDbForTest(tenantId);
    // FK cascades clear dependent rows, but list explicitly to be safe.
    await db.delete(tenantSchema.outboxEvents);
    await db.delete(tenantSchema.recordRelations);
    await db.delete(tenantSchema.recordValues);
    await db.delete(tenantSchema.records);
    await db.delete(tenantSchema.fields);
    await db.delete(tenantSchema.collections);
}

describe('Dynamic Data Model — Collections', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;

    before(async () => {
        ctx = await registerTestUser({ name: 'DataModel Collections', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    afterEach(async () => {
        await clearDataModel(ctx.tenantId);
    });

    it('should create, list, get, update, delete a collection', { timeout: TEST_TIMEOUT }, async () => {
        // Create
        const create = await client.postRaw('/api/collections', {
            name: 'customers',
            description: 'CRM customers',
        });
        assert.strictEqual(create.status, 201);
        const created = await readJson<{ collection: { id: string; name: string } }>(create);
        assert.strictEqual(created.collection.name, 'customers');
        const id = created.collection.id;

        // List
        const list = await client.getRaw('/api/collections');
        assert.strictEqual(list.status, 200);
        const listBody = await readJson<{ collections: unknown[] }>(list);
        assert.strictEqual(listBody.collections.length, 1);

        // Get
        const get = await client.getRaw(`/api/collections/${id}`);
        assert.strictEqual(get.status, 200);

        // Update
        const put = await client.putRaw(`/api/collections/${id}`, { description: 'Updated' });
        assert.strictEqual(put.status, 200);
        const putBody = await readJson<{ collection: { description: string } }>(put);
        assert.strictEqual(putBody.collection.description, 'Updated');

        // Delete
        const del = await client.deleteRaw(`/api/collections/${id}`);
        assert.strictEqual(del.status, 204);

        const getAfter = await client.getRaw(`/api/collections/${id}`);
        assert.strictEqual(getAfter.status, 404);
    });

    it('should reject duplicate collection name', { timeout: TEST_TIMEOUT }, async () => {
        const first = await client.postRaw('/api/collections', { name: 'orders' });
        assert.strictEqual(first.status, 201);

        const second = await client.postRaw('/api/collections', { name: 'orders' });
        assert.strictEqual(second.status, 409);
        const body = await readJson<{ code?: string }>(second);
        assert.strictEqual(body.code, 'DUPLICATE_NAME');
    });

    it('should reject invalid collection name', { timeout: TEST_TIMEOUT }, async () => {
        const res = await client.postRaw('/api/collections', { name: '1invalid name' });
        assert.strictEqual(res.status, 400);
    });
});

describe('Dynamic Data Model — Fields', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;
    let collectionId: string;

    before(async () => {
        ctx = await registerTestUser({ name: 'DataModel Fields', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    afterEach(async () => {
        await clearDataModel(ctx.tenantId);
    });

    async function freshCollection(name = 'coll'): Promise<string> {
        const res = await client.postRaw('/api/collections', { name });
        assert.strictEqual(res.status, 201);
        const body = await readJson<{ collection: { id: string } }>(res);
        collectionId = body.collection.id;
        return collectionId;
    }

    it('should create and list fields for a collection', { timeout: TEST_TIMEOUT }, async () => {
        const id = await freshCollection('people');

        const nameRes = await client.postRaw(`/api/collections/${id}/fields`, {
            name: 'full_name',
            type: 'text',
            required: true,
        });
        assert.strictEqual(nameRes.status, 201);

        const ageRes = await client.postRaw(`/api/collections/${id}/fields`, {
            name: 'age',
            type: 'number',
        });
        assert.strictEqual(ageRes.status, 201);

        const list = await client.getRaw(`/api/collections/${id}/fields`);
        assert.strictEqual(list.status, 200);
        const body = await readJson<{ fields: { name: string; type: string }[] }>(list);
        assert.strictEqual(body.fields.length, 2);
        assert(body.fields.some((f) => f.name === 'full_name' && f.type === 'text'));
    });

    it('should reject duplicate field name', { timeout: TEST_TIMEOUT }, async () => {
        const id = await freshCollection('dupe_test');
        const first = await client.postRaw(`/api/collections/${id}/fields`, {
            name: 'email',
            type: 'text',
        });
        assert.strictEqual(first.status, 201);

        const second = await client.postRaw(`/api/collections/${id}/fields`, {
            name: 'email',
            type: 'text',
        });
        assert.strictEqual(second.status, 409);
    });

    it('should update and delete a field', { timeout: TEST_TIMEOUT }, async () => {
        const id = await freshCollection('coll_update');
        const create = await client.postRaw(`/api/collections/${id}/fields`, {
            name: 'note',
            type: 'text',
        });
        const { field } = await readJson<{ field: { id: string } }>(create);

        const put = await client.putRaw(`/api/collections/${id}/fields/${field.id}`, {
            name: 'notes',
            required: true,
        });
        assert.strictEqual(put.status, 200);

        const del = await client.deleteRaw(`/api/collections/${id}/fields/${field.id}`);
        assert.strictEqual(del.status, 204);
    });

    it('should return 404 when field belongs to a different collection', { timeout: TEST_TIMEOUT }, async () => {
        const c1 = await client.postRaw('/api/collections', { name: 'coll_a' });
        const c2 = await client.postRaw('/api/collections', { name: 'coll_b' });
        const { collection: ca } = await readJson<{ collection: { id: string } }>(c1);
        const { collection: cb } = await readJson<{ collection: { id: string } }>(c2);

        const f = await client.postRaw(`/api/collections/${ca.id}/fields`, {
            name: 'x',
            type: 'text',
        });
        const { field } = await readJson<{ field: { id: string } }>(f);

        const wrong = await client.putRaw(`/api/collections/${cb.id}/fields/${field.id}`, {
            required: true,
        });
        assert.strictEqual(wrong.status, 404);
    });
});

describe('Dynamic Data Model — Records', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;

    before(async () => {
        ctx = await registerTestUser({ name: 'DataModel Records', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    afterEach(async () => {
        await clearDataModel(ctx.tenantId);
    });

    async function seedCollectionWithFields(): Promise<string> {
        const c = await client.postRaw('/api/collections', { name: 'contacts' });
        const { collection } = await readJson<{ collection: { id: string } }>(c);
        await client.postRaw(`/api/collections/${collection.id}/fields`, {
            name: 'name',
            type: 'text',
            required: true,
        });
        await client.postRaw(`/api/collections/${collection.id}/fields`, {
            name: 'age',
            type: 'number',
        });
        await client.postRaw(`/api/collections/${collection.id}/fields`, {
            name: 'active',
            type: 'boolean',
        });
        await client.postRaw(`/api/collections/${collection.id}/fields`, {
            name: 'joined_at',
            type: 'datetime',
        });
        await client.postRaw(`/api/collections/${collection.id}/fields`, {
            name: 'meta',
            type: 'json',
        });
        return collection.id;
    }

    it('should create record and round-trip values of every type', { timeout: TEST_TIMEOUT }, async () => {
        const id = await seedCollectionWithFields();
        const now = new Date().toISOString();

        const res = await client.postRaw(`/api/collections/${id}/records`, {
            values: {
                name: 'Alice',
                age: 30,
                active: true,
                joined_at: now,
                meta: { tier: 'gold' },
            },
        });
        assert.strictEqual(res.status, 201);
        const body = await readJson<{ record: { id: string; values: Record<string, unknown> } }>(res);
        assert.strictEqual(body.record.values.name, 'Alice');
        assert.strictEqual(body.record.values.age, 30);
        assert.strictEqual(body.record.values.active, true);
        assert.deepStrictEqual(body.record.values.meta, { tier: 'gold' });
        assert.strictEqual(
            new Date(body.record.values.joined_at as string).toISOString(),
            new Date(now).toISOString(),
        );

        const getRes = await client.getRaw(`/api/collections/${id}/records/${body.record.id}`);
        assert.strictEqual(getRes.status, 200);
        const getBody = await readJson<{ record: { values: Record<string, unknown> } }>(getRes);
        assert.strictEqual(getBody.record.values.name, 'Alice');
    });

    it('should reject record missing required field', { timeout: TEST_TIMEOUT }, async () => {
        const id = await seedCollectionWithFields();
        const res = await client.postRaw(`/api/collections/${id}/records`, {
            values: { age: 10 },
        });
        assert.strictEqual(res.status, 400);
        const body = await readJson<{ code?: string }>(res);
        assert.strictEqual(body.code, 'REQUIRED_FIELD_MISSING');
    });

    it('should reject unknown field', { timeout: TEST_TIMEOUT }, async () => {
        const id = await seedCollectionWithFields();
        const res = await client.postRaw(`/api/collections/${id}/records`, {
            values: { name: 'A', mystery: 'x' },
        });
        assert.strictEqual(res.status, 400);
        const body = await readJson<{ code?: string }>(res);
        assert.strictEqual(body.code, 'UNKNOWN_FIELD');
    });

    it('should reject value with wrong type', { timeout: TEST_TIMEOUT }, async () => {
        const id = await seedCollectionWithFields();
        const res = await client.postRaw(`/api/collections/${id}/records`, {
            values: { name: 'A', age: 'not-a-number' },
        });
        assert.strictEqual(res.status, 400);
        const body = await readJson<{ code?: string }>(res);
        assert.strictEqual(body.code, 'INVALID_VALUE_TYPE');
    });

    it('should update record values (upsert) without clobbering untouched fields', { timeout: TEST_TIMEOUT }, async () => {
        const id = await seedCollectionWithFields();
        const create = await client.postRaw(`/api/collections/${id}/records`, {
            values: { name: 'Bob', age: 22 },
        });
        const { record } = await readJson<{ record: { id: string } }>(create);

        const put = await client.putRaw(`/api/collections/${id}/records/${record.id}`, {
            values: { age: 23 },
        });
        assert.strictEqual(put.status, 200);
        const putBody = await readJson<{ record: { values: Record<string, unknown> } }>(put);
        assert.strictEqual(putBody.record.values.name, 'Bob');
        assert.strictEqual(putBody.record.values.age, 23);

        // Update same field again to confirm unique(record_id, field_id) upsert path
        const put2 = await client.putRaw(`/api/collections/${id}/records/${record.id}`, {
            values: { age: 24 },
        });
        assert.strictEqual(put2.status, 200);
        const put2Body = await readJson<{ record: { values: Record<string, unknown> } }>(put2);
        assert.strictEqual(put2Body.record.values.age, 24);
    });

    it('should list records and delete one', { timeout: TEST_TIMEOUT }, async () => {
        const id = await seedCollectionWithFields();
        const a = await client.postRaw(`/api/collections/${id}/records`, {
            values: { name: 'A' },
        });
        await client.postRaw(`/api/collections/${id}/records`, { values: { name: 'B' } });

        const list = await client.getRaw(`/api/collections/${id}/records`);
        assert.strictEqual(list.status, 200);
        const listBody = await readJson<{ records: unknown[] }>(list);
        assert.strictEqual(listBody.records.length, 2);

        const { record } = await readJson<{ record: { id: string } }>(a);
        const del = await client.deleteRaw(`/api/collections/${id}/records/${record.id}`);
        assert.strictEqual(del.status, 204);
    });

    it('should cascade delete record_values when record is deleted', { timeout: TEST_TIMEOUT }, async () => {
        const id = await seedCollectionWithFields();
        const create = await client.postRaw(`/api/collections/${id}/records`, {
            values: { name: 'C', age: 99 },
        });
        const { record } = await readJson<{ record: { id: string } }>(create);

        const del = await client.deleteRaw(`/api/collections/${id}/records/${record.id}`);
        assert.strictEqual(del.status, 204);

        // Verify no record_values rows remain for this record_id
        const db = await getTenantDbForTest(ctx.tenantId);
        const valuesAfter = await db
            .select()
            .from(tenantSchema.recordValues);
        const remaining = valuesAfter.filter((v) => v.recordId === record.id);
        assert.strictEqual(remaining.length, 0);
    });
});

describe('Dynamic Data Model — Relations', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;

    before(async () => {
        ctx = await registerTestUser({ name: 'DataModel Relations', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    afterEach(async () => {
        await clearDataModel(ctx.tenantId);
    });

    it('should create, list, and delete a relation; reject duplicates and self-relations', { timeout: TEST_TIMEOUT }, async () => {
        const c = await client.postRaw('/api/collections', { name: 'people' });
        const { collection } = await readJson<{ collection: { id: string } }>(c);
        await client.postRaw(`/api/collections/${collection.id}/fields`, {
            name: 'name',
            type: 'text',
            required: true,
        });
        const a = await client.postRaw(`/api/collections/${collection.id}/records`, {
            values: { name: 'A' },
        });
        const b = await client.postRaw(`/api/collections/${collection.id}/records`, {
            values: { name: 'B' },
        });
        const { record: ra } = await readJson<{ record: { id: string } }>(a);
        const { record: rb } = await readJson<{ record: { id: string } }>(b);

        // Create relation A -> B
        const rel = await client.postRaw(
            `/api/collections/${collection.id}/records/${ra.id}/relations`,
            { toRecordId: rb.id, relationType: 'follows' },
        );
        assert.strictEqual(rel.status, 201);
        const { relation } = await readJson<{ relation: { id: string } }>(rel);

        // Duplicate should 409
        const dup = await client.postRaw(
            `/api/collections/${collection.id}/records/${ra.id}/relations`,
            { toRecordId: rb.id, relationType: 'follows' },
        );
        assert.strictEqual(dup.status, 409);

        // Self-relation rejected
        const self = await client.postRaw(
            `/api/collections/${collection.id}/records/${ra.id}/relations`,
            { toRecordId: ra.id, relationType: 'follows' },
        );
        assert.strictEqual(self.status, 400);

        // List
        const list = await client.getRaw(
            `/api/collections/${collection.id}/records/${ra.id}/relations`,
        );
        assert.strictEqual(list.status, 200);
        const listBody = await readJson<{ relations: unknown[] }>(list);
        assert.strictEqual(listBody.relations.length, 1);

        // Delete
        const del = await client.deleteRaw(
            `/api/collections/${collection.id}/records/${ra.id}/relations/${relation.id}`,
        );
        assert.strictEqual(del.status, 204);
    });
});
