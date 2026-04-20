import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { tenantSchema } from '@neon-monorepo/db';
import type { TenantDb } from '../../db/tenant/client.js';
import type { FieldType } from '../../validation/data-model.schemas.js';

export class DataModelError extends Error {
    constructor(
        public code:
            | 'COLLECTION_NOT_FOUND'
            | 'FIELD_NOT_FOUND'
            | 'RECORD_NOT_FOUND'
            | 'UNKNOWN_FIELD'
            | 'INVALID_VALUE_TYPE'
            | 'REQUIRED_FIELD_MISSING'
            | 'DUPLICATE_NAME'
            | 'DUPLICATE_RELATION'
            | 'INVALID_RELATION',
        message: string,
    ) {
        super(message);
        this.name = 'DataModelError';
    }
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export async function listCollections(db: TenantDb, opts: { limit: number; offset: number }) {
    return db
        .select()
        .from(tenantSchema.collections)
        .orderBy(desc(tenantSchema.collections.createdAt))
        .limit(opts.limit)
        .offset(opts.offset);
}

export async function getCollectionById(db: TenantDb, collectionId: string) {
    const [collection] = await db
        .select()
        .from(tenantSchema.collections)
        .where(eq(tenantSchema.collections.id, collectionId))
        .limit(1);
    return collection ?? null;
}

export async function createCollection(
    db: TenantDb,
    data: { name: string; description?: string },
) {
    try {
        const [collection] = await db
            .insert(tenantSchema.collections)
            .values({ name: data.name, description: data.description })
            .returning();
        return collection!;
    } catch (err) {
        if (isUniqueViolation(err, 'collections_name_uidx')) {
            throw new DataModelError('DUPLICATE_NAME', `Collection '${data.name}' already exists`);
        }
        throw err;
    }
}

export async function updateCollection(
    db: TenantDb,
    collectionId: string,
    data: { name?: string; description?: string | null },
) {
    try {
        const [updated] = await db
            .update(tenantSchema.collections)
            .set({
                ...(data.name !== undefined ? { name: data.name } : {}),
                ...(data.description !== undefined ? { description: data.description } : {}),
                updatedAt: new Date(),
            })
            .where(eq(tenantSchema.collections.id, collectionId))
            .returning();
        return updated ?? null;
    } catch (err) {
        if (isUniqueViolation(err, 'collections_name_uidx')) {
            throw new DataModelError('DUPLICATE_NAME', `Collection '${data.name}' already exists`);
        }
        throw err;
    }
}

export async function deleteCollection(db: TenantDb, collectionId: string) {
    const [deleted] = await db
        .delete(tenantSchema.collections)
        .where(eq(tenantSchema.collections.id, collectionId))
        .returning();
    return deleted ?? null;
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

export async function listFields(db: TenantDb, collectionId: string) {
    return db
        .select()
        .from(tenantSchema.fields)
        .where(eq(tenantSchema.fields.collectionId, collectionId))
        .orderBy(asc(tenantSchema.fields.createdAt));
}

export async function getFieldById(db: TenantDb, fieldId: string) {
    const [field] = await db
        .select()
        .from(tenantSchema.fields)
        .where(eq(tenantSchema.fields.id, fieldId))
        .limit(1);
    return field ?? null;
}

export async function createField(
    db: TenantDb,
    collectionId: string,
    data: { name: string; type: FieldType; required?: boolean },
) {
    try {
        const [field] = await db
            .insert(tenantSchema.fields)
            .values({
                collectionId,
                name: data.name,
                type: data.type,
                required: data.required ?? false,
            })
            .returning();
        return field!;
    } catch (err) {
        if (isUniqueViolation(err, 'fields_collection_id_name_uidx')) {
            throw new DataModelError(
                'DUPLICATE_NAME',
                `Field '${data.name}' already exists in this collection`,
            );
        }
        throw err;
    }
}

export async function updateField(
    db: TenantDb,
    fieldId: string,
    data: { name?: string; required?: boolean },
) {
    try {
        const [updated] = await db
            .update(tenantSchema.fields)
            .set({
                ...(data.name !== undefined ? { name: data.name } : {}),
                ...(data.required !== undefined ? { required: data.required } : {}),
                updatedAt: new Date(),
            })
            .where(eq(tenantSchema.fields.id, fieldId))
            .returning();
        return updated ?? null;
    } catch (err) {
        if (isUniqueViolation(err, 'fields_collection_id_name_uidx')) {
            throw new DataModelError(
                'DUPLICATE_NAME',
                `Field '${data.name}' already exists in this collection`,
            );
        }
        throw err;
    }
}

export async function deleteField(db: TenantDb, fieldId: string) {
    const [deleted] = await db
        .delete(tenantSchema.fields)
        .where(eq(tenantSchema.fields.id, fieldId))
        .returning();
    return deleted ?? null;
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

type Field = typeof tenantSchema.fields.$inferSelect;
type RecordRow = typeof tenantSchema.records.$inferSelect;
type RecordValueRow = typeof tenantSchema.recordValues.$inferSelect;

export interface RecordWithValues extends RecordRow {
    values: Record<string, unknown>;
}

function coerceToColumns(
    field: Field,
    value: unknown,
): Pick<RecordValueRow, 'valueText' | 'valueNumber' | 'valueBoolean' | 'valueDatetime' | 'valueJson'> {
    const blank = {
        valueText: null,
        valueNumber: null,
        valueBoolean: null,
        valueDatetime: null,
        valueJson: null,
    } as const;

    if (value === null || value === undefined) {
        return { ...blank };
    }

    switch (field.type) {
        case 'text': {
            if (typeof value !== 'string') {
                throw new DataModelError(
                    'INVALID_VALUE_TYPE',
                    `Field '${field.name}' expects text, got ${typeof value}`,
                );
            }
            return { ...blank, valueText: value };
        }
        case 'number': {
            if (typeof value !== 'number' || Number.isNaN(value)) {
                throw new DataModelError(
                    'INVALID_VALUE_TYPE',
                    `Field '${field.name}' expects number, got ${typeof value}`,
                );
            }
            // drizzle numeric columns accept string | number via unknown casting
            return { ...blank, valueNumber: String(value) as unknown as RecordValueRow['valueNumber'] };
        }
        case 'boolean': {
            if (typeof value !== 'boolean') {
                throw new DataModelError(
                    'INVALID_VALUE_TYPE',
                    `Field '${field.name}' expects boolean, got ${typeof value}`,
                );
            }
            return { ...blank, valueBoolean: value };
        }
        case 'datetime': {
            if (typeof value !== 'string' && !(value instanceof Date)) {
                throw new DataModelError(
                    'INVALID_VALUE_TYPE',
                    `Field '${field.name}' expects ISO datetime string, got ${typeof value}`,
                );
            }
            const d = value instanceof Date ? value : new Date(value);
            if (Number.isNaN(d.getTime())) {
                throw new DataModelError(
                    'INVALID_VALUE_TYPE',
                    `Field '${field.name}' received invalid datetime value`,
                );
            }
            return { ...blank, valueDatetime: d };
        }
        case 'json': {
            return { ...blank, valueJson: value as RecordValueRow['valueJson'] };
        }
        default: {
            const _exhaustive: never = field.type;
            throw new DataModelError(
                'INVALID_VALUE_TYPE',
                `Unsupported field type: ${String(_exhaustive)}`,
            );
        }
    }
}

function extractFromColumns(field: Field, row: RecordValueRow): unknown {
    switch (field.type) {
        case 'text':
            return row.valueText;
        case 'number':
            return row.valueNumber === null ? null : Number(row.valueNumber);
        case 'boolean':
            return row.valueBoolean;
        case 'datetime':
            return row.valueDatetime instanceof Date
                ? row.valueDatetime.toISOString()
                : row.valueDatetime;
        case 'json':
            return row.valueJson;
        default:
            return null;
    }
}

function indexFieldsByName(fieldList: Field[]): Map<string, Field> {
    const map = new Map<string, Field>();
    for (const f of fieldList) map.set(f.name, f);
    return map;
}

function validateRequiredFields(fieldList: Field[], values: Record<string, unknown>): void {
    for (const f of fieldList) {
        if (!f.required) continue;
        const v = values[f.name];
        if (v === undefined || v === null || (typeof v === 'string' && v.length === 0)) {
            throw new DataModelError(
                'REQUIRED_FIELD_MISSING',
                `Field '${f.name}' is required`,
            );
        }
    }
}

function assertKnownFields(fieldList: Field[], values: Record<string, unknown>): void {
    const known = new Set(fieldList.map((f) => f.name));
    for (const key of Object.keys(values)) {
        if (!known.has(key)) {
            throw new DataModelError('UNKNOWN_FIELD', `Unknown field '${key}'`);
        }
    }
}

async function hydrateRecords(
    db: TenantDb,
    recordRows: RecordRow[],
    fieldList: Field[],
): Promise<RecordWithValues[]> {
    if (recordRows.length === 0) return [];

    const recordIds = recordRows.map((r) => r.id);
    const valueRows = await db
        .select()
        .from(tenantSchema.recordValues)
        .where(inArray(tenantSchema.recordValues.recordId, recordIds));

    const fieldsById = new Map<string, Field>();
    for (const f of fieldList) fieldsById.set(f.id, f);

    const byRecord = new Map<string, Record<string, unknown>>();
    for (const row of valueRows) {
        const field = fieldsById.get(row.fieldId);
        if (!field) continue;
        const bucket = byRecord.get(row.recordId) ?? {};
        bucket[field.name] = extractFromColumns(field, row);
        byRecord.set(row.recordId, bucket);
    }

    return recordRows.map((r) => ({ ...r, values: byRecord.get(r.id) ?? {} }));
}

export async function listRecords(
    db: TenantDb,
    collectionId: string,
    opts: { limit: number; offset: number },
): Promise<RecordWithValues[]> {
    const recordRows = await db
        .select()
        .from(tenantSchema.records)
        .where(eq(tenantSchema.records.collectionId, collectionId))
        .orderBy(desc(tenantSchema.records.createdAt))
        .limit(opts.limit)
        .offset(opts.offset);

    const fieldList = await listFields(db, collectionId);
    return hydrateRecords(db, recordRows, fieldList);
}

export async function getRecordById(
    db: TenantDb,
    collectionId: string,
    recordId: string,
): Promise<RecordWithValues | null> {
    const [row] = await db
        .select()
        .from(tenantSchema.records)
        .where(
            and(
                eq(tenantSchema.records.id, recordId),
                eq(tenantSchema.records.collectionId, collectionId),
            ),
        )
        .limit(1);

    if (!row) return null;

    const fieldList = await listFields(db, collectionId);
    const [hydrated] = await hydrateRecords(db, [row], fieldList);
    return hydrated ?? null;
}

export async function createRecord(
    db: TenantDb,
    collectionId: string,
    values: Record<string, unknown>,
): Promise<RecordWithValues> {
    const fieldList = await listFields(db, collectionId);
    assertKnownFields(fieldList, values);
    validateRequiredFields(fieldList, values);

    const byName = indexFieldsByName(fieldList);

    return db.transaction(async (tx) => {
        const [recordRow] = await tx
            .insert(tenantSchema.records)
            .values({ collectionId })
            .returning();
        if (!recordRow) throw new Error('Failed to create record');

        const valueRows: (typeof tenantSchema.recordValues.$inferInsert)[] = [];
        for (const [name, raw] of Object.entries(values)) {
            if (raw === undefined) continue;
            const field = byName.get(name)!;
            valueRows.push({
                recordId: recordRow.id,
                fieldId: field.id,
                ...coerceToColumns(field, raw),
            });
        }
        if (valueRows.length > 0) {
            await tx.insert(tenantSchema.recordValues).values(valueRows);
        }

        const [hydrated] = await hydrateRecords(tx as unknown as TenantDb, [recordRow], fieldList);
        if (!hydrated) throw new Error('Failed to hydrate created record');

        // Write outbox row in the same transaction (at-least-once fan-out).
        await tx.insert(tenantSchema.outboxEvents).values({
            eventType: 'record.created',
            aggregateType: 'record',
            aggregateId: recordRow.id,
            payloadJson: {
                recordId: recordRow.id,
                collectionId,
                values: hydrated.values,
                changedFields: Object.keys(hydrated.values),
            },
        });

        return hydrated;
    });
}

export async function updateRecord(
    db: TenantDb,
    collectionId: string,
    recordId: string,
    values: Record<string, unknown>,
): Promise<RecordWithValues | null> {
    const [existing] = await db
        .select()
        .from(tenantSchema.records)
        .where(
            and(
                eq(tenantSchema.records.id, recordId),
                eq(tenantSchema.records.collectionId, collectionId),
            ),
        )
        .limit(1);
    if (!existing) return null;

    const fieldList = await listFields(db, collectionId);
    assertKnownFields(fieldList, values);
    const byName = indexFieldsByName(fieldList);

    return db.transaction(async (tx) => {
        const changedFields: string[] = [];
        for (const [name, raw] of Object.entries(values)) {
            if (raw === undefined) continue;
            const field = byName.get(name)!;
            const cols = coerceToColumns(field, raw);
            changedFields.push(name);

            // Upsert: on conflict on (record_id, field_id) update the column set.
            await tx
                .insert(tenantSchema.recordValues)
                .values({
                    recordId,
                    fieldId: field.id,
                    ...cols,
                })
                .onConflictDoUpdate({
                    target: [tenantSchema.recordValues.recordId, tenantSchema.recordValues.fieldId],
                    set: {
                        valueText: cols.valueText,
                        valueNumber: cols.valueNumber,
                        valueBoolean: cols.valueBoolean,
                        valueDatetime: cols.valueDatetime,
                        valueJson: cols.valueJson,
                        updatedAt: new Date(),
                    },
                });
        }

        await tx
            .update(tenantSchema.records)
            .set({ updatedAt: new Date() })
            .where(eq(tenantSchema.records.id, recordId));

        const [hydrated] = await hydrateRecords(
            tx as unknown as TenantDb,
            [{ ...existing, updatedAt: new Date() }],
            fieldList,
        );
        if (!hydrated) throw new Error('Failed to hydrate updated record');
        validateRequiredFields(fieldList, hydrated.values);

        await tx.insert(tenantSchema.outboxEvents).values({
            eventType: 'record.updated',
            aggregateType: 'record',
            aggregateId: recordId,
            payloadJson: {
                recordId,
                collectionId,
                values: hydrated.values,
                changedFields,
            },
        });

        return hydrated;
    });
}

export async function deleteRecord(
    db: TenantDb,
    collectionId: string,
    recordId: string,
) {
    return db.transaction(async (tx) => {
        const [deleted] = await tx
            .delete(tenantSchema.records)
            .where(
                and(
                    eq(tenantSchema.records.id, recordId),
                    eq(tenantSchema.records.collectionId, collectionId),
                ),
            )
            .returning();
        if (!deleted) return null;

        await tx.insert(tenantSchema.outboxEvents).values({
            eventType: 'record.deleted',
            aggregateType: 'record',
            aggregateId: recordId,
            payloadJson: {
                recordId,
                collectionId,
            },
        });

        return deleted;
    });
}

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export async function listRecordRelations(db: TenantDb, recordId: string) {
    return db
        .select()
        .from(tenantSchema.recordRelations)
        .where(eq(tenantSchema.recordRelations.fromRecordId, recordId))
        .orderBy(desc(tenantSchema.recordRelations.createdAt));
}

export async function createRecordRelation(
    db: TenantDb,
    fromRecordId: string,
    toRecordId: string,
    relationType: string,
) {
    if (fromRecordId === toRecordId) {
        throw new DataModelError('INVALID_RELATION', 'A record cannot relate to itself');
    }
    const [target] = await db
        .select({ id: tenantSchema.records.id })
        .from(tenantSchema.records)
        .where(eq(tenantSchema.records.id, toRecordId))
        .limit(1);
    if (!target) {
        throw new DataModelError('RECORD_NOT_FOUND', `Target record ${toRecordId} not found`);
    }
    try {
        const [relation] = await db
            .insert(tenantSchema.recordRelations)
            .values({ fromRecordId, toRecordId, relationType })
            .returning();
        return relation!;
    } catch (err) {
        if (isUniqueViolation(err, 'record_relations_from_to_type_uidx')) {
            throw new DataModelError('DUPLICATE_RELATION', 'Relation already exists');
        }
        throw err;
    }
}

export async function deleteRecordRelation(db: TenantDb, relationId: string) {
    const [deleted] = await db
        .delete(tenantSchema.recordRelations)
        .where(eq(tenantSchema.recordRelations.id, relationId))
        .returning();
    return deleted ?? null;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function isUniqueViolation(err: unknown, constraintOrIndex: string): boolean {
    if (!err || typeof err !== 'object') return false;
    // Different drivers expose different fields; check both message and code.
    const anyErr = err as { code?: string; message?: string; constraint?: string };
    if (anyErr.code === '23505') {
        if (!constraintOrIndex) return true;
        return (
            (anyErr.constraint ?? '').includes(constraintOrIndex) ||
            (anyErr.message ?? '').includes(constraintOrIndex)
        );
    }
    return (anyErr.message ?? '').includes(constraintOrIndex);
}

// Silence unused import warning in some builds.
void sql;
