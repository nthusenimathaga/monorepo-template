/**
 * Minimal worker-scoped data-model helpers (Phase 6).
 *
 * Replicates the strict subset of the API `data-model.service.ts` logic the
 * new step handlers need (field lookup, type coercion, hydration, filter
 * evaluation, atomic create/update with outbox fan-out). Duplicated rather
 * than imported because worker cannot depend on `apps/api`; extracting to a
 * shared package is tracked as follow-up work.
 */

import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { tenantSchema, type TenantDb } from '@neon-monorepo/db';
import type { StepConditionOperator } from '@neon-monorepo/workflow-contracts';

export type Field = typeof tenantSchema.fields.$inferSelect;
export type RecordRow = typeof tenantSchema.records.$inferSelect;
type RecordValueRow = typeof tenantSchema.recordValues.$inferSelect;

export interface HydratedRecord extends RecordRow {
    values: Record<string, unknown>;
}

export class RecordIOError extends Error {
    constructor(
        public code:
            | 'COLLECTION_NOT_FOUND'
            | 'RECORD_NOT_FOUND'
            | 'UNKNOWN_FIELD'
            | 'INVALID_VALUE_TYPE'
            | 'REQUIRED_FIELD_MISSING',
        message: string,
    ) {
        super(message);
        this.name = 'RecordIOError';
    }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Look up a collection by UUID first, falling back to `name`. */
export async function resolveCollectionId(db: TenantDb, ref: string): Promise<string> {
    if (UUID_RE.test(ref)) {
        const [row] = await db
            .select({ id: tenantSchema.collections.id })
            .from(tenantSchema.collections)
            .where(eq(tenantSchema.collections.id, ref))
            .limit(1);
        if (!row) throw new RecordIOError('COLLECTION_NOT_FOUND', `Collection not found: ${ref}`);
        return row.id;
    }

    const [row] = await db
        .select({ id: tenantSchema.collections.id })
        .from(tenantSchema.collections)
        .where(eq(tenantSchema.collections.name, ref))
        .limit(1);
    if (!row) throw new RecordIOError('COLLECTION_NOT_FOUND', `Collection not found: ${ref}`);
    return row.id;
}

export async function listFields(db: TenantDb, collectionId: string): Promise<Field[]> {
    return db
        .select()
        .from(tenantSchema.fields)
        .where(eq(tenantSchema.fields.collectionId, collectionId))
        .orderBy(asc(tenantSchema.fields.createdAt));
}

function indexFieldsByName(fields: Field[]): Map<string, Field> {
    const out = new Map<string, Field>();
    for (const f of fields) out.set(f.name, f);
    return out;
}

export function assertKnownFields(fields: Field[], values: Record<string, unknown>): void {
    const known = new Set(fields.map((f) => f.name));
    for (const key of Object.keys(values)) {
        if (!known.has(key)) {
            throw new RecordIOError('UNKNOWN_FIELD', `Unknown field '${key}'`);
        }
    }
}

export function validateRequiredFields(fields: Field[], values: Record<string, unknown>): void {
    for (const f of fields) {
        if (!f.required) continue;
        const v = values[f.name];
        if (v === undefined || v === null || (typeof v === 'string' && v.length === 0)) {
            throw new RecordIOError('REQUIRED_FIELD_MISSING', `Field '${f.name}' is required`);
        }
    }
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

    if (value === null || value === undefined) return { ...blank };

    switch (field.type) {
        case 'text':
            if (typeof value !== 'string') {
                throw new RecordIOError('INVALID_VALUE_TYPE', `Field '${field.name}' expects text`);
            }
            return { ...blank, valueText: value };
        case 'number':
            if (typeof value !== 'number' || Number.isNaN(value)) {
                throw new RecordIOError('INVALID_VALUE_TYPE', `Field '${field.name}' expects number`);
            }
            return { ...blank, valueNumber: String(value) as unknown as RecordValueRow['valueNumber'] };
        case 'boolean':
            if (typeof value !== 'boolean') {
                throw new RecordIOError('INVALID_VALUE_TYPE', `Field '${field.name}' expects boolean`);
            }
            return { ...blank, valueBoolean: value };
        case 'datetime': {
            if (typeof value !== 'string' && !(value instanceof Date)) {
                throw new RecordIOError('INVALID_VALUE_TYPE', `Field '${field.name}' expects datetime`);
            }
            const d = value instanceof Date ? value : new Date(value);
            if (Number.isNaN(d.getTime())) {
                throw new RecordIOError('INVALID_VALUE_TYPE', `Field '${field.name}' invalid datetime`);
            }
            return { ...blank, valueDatetime: d };
        }
        case 'json':
            return { ...blank, valueJson: value as RecordValueRow['valueJson'] };
        default:
            throw new RecordIOError('INVALID_VALUE_TYPE', `Unsupported field type`);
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

export async function hydrateRecords(
    db: TenantDb,
    recordRows: RecordRow[],
    fields: Field[],
): Promise<HydratedRecord[]> {
    if (recordRows.length === 0) return [];

    const recordIds = recordRows.map((r) => r.id);
    const valueRows = await db
        .select()
        .from(tenantSchema.recordValues)
        .where(inArray(tenantSchema.recordValues.recordId, recordIds));

    const fieldsById = new Map(fields.map((f) => [f.id, f]));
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

// ---------------------------------------------------------------------------
// Create / update
// ---------------------------------------------------------------------------

export async function createRecord(
    db: TenantDb,
    collectionId: string,
    values: Record<string, unknown>,
    fields: Field[],
): Promise<HydratedRecord> {
    assertKnownFields(fields, values);
    validateRequiredFields(fields, values);

    const byName = indexFieldsByName(fields);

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

        const [hydrated] = await hydrateRecords(tx as unknown as TenantDb, [recordRow], fields);
        if (!hydrated) throw new Error('Failed to hydrate created record');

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
    fields: Field[],
): Promise<HydratedRecord> {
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
    if (!existing) {
        throw new RecordIOError('RECORD_NOT_FOUND', `Record not found: ${recordId}`);
    }

    assertKnownFields(fields, values);
    const byName = indexFieldsByName(fields);

    return db.transaction(async (tx) => {
        const changedFields: string[] = [];
        for (const [name, raw] of Object.entries(values)) {
            if (raw === undefined) continue;
            const field = byName.get(name)!;
            const cols = coerceToColumns(field, raw);
            changedFields.push(name);

            await tx
                .insert(tenantSchema.recordValues)
                .values({ recordId, fieldId: field.id, ...cols })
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
            fields,
        );
        if (!hydrated) throw new Error('Failed to hydrate updated record');
        validateRequiredFields(fields, hydrated.values);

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

// ---------------------------------------------------------------------------
// Fetch / filter
// ---------------------------------------------------------------------------

export async function listHydratedRecords(
    db: TenantDb,
    collectionId: string,
    opts: { limit: number; offset: number; orderDirection: 'asc' | 'desc' },
): Promise<HydratedRecord[]> {
    const orderBy =
        opts.orderDirection === 'asc'
            ? asc(tenantSchema.records.createdAt)
            : desc(tenantSchema.records.createdAt);

    const rows = await db
        .select()
        .from(tenantSchema.records)
        .where(eq(tenantSchema.records.collectionId, collectionId))
        .orderBy(orderBy)
        .limit(opts.limit)
        .offset(opts.offset);

    const fields = await listFields(db, collectionId);
    return hydrateRecords(db, rows, fields);
}

export interface FilterRule {
    field: string;
    op: StepConditionOperator;
    value?: unknown;
}

export function evaluateFilter(
    values: Record<string, unknown>,
    rules: FilterRule[],
    match: 'all' | 'any',
): boolean {
    if (rules.length === 0) return true;
    const results = rules.map((rule) => evaluateRule(values[rule.field], rule.op, rule.value));
    return match === 'all' ? results.every(Boolean) : results.some(Boolean);
}

function evaluateRule(left: unknown, op: StepConditionOperator, right: unknown): boolean {
    switch (op) {
        case 'eq':
            return left === right;
        case 'ne':
        case 'neq':
            return left !== right;
        case 'gt':
            return Number(left) > Number(right);
        case 'gte':
            return Number(left) >= Number(right);
        case 'lt':
            return Number(left) < Number(right);
        case 'lte':
            return Number(left) <= Number(right);
        case 'in':
            return Array.isArray(right) && right.includes(left);
        case 'contains':
            if (Array.isArray(left)) return left.includes(right);
            if (typeof left === 'string') return left.includes(String(right ?? ''));
            return false;
        case 'notContains':
            if (Array.isArray(left)) return !left.includes(right);
            if (typeof left === 'string') return !left.includes(String(right ?? ''));
            return true;
        case 'startsWith':
            return typeof left === 'string' && left.startsWith(String(right ?? ''));
        case 'endsWith':
            return typeof left === 'string' && left.endsWith(String(right ?? ''));
        case 'exists':
            return left !== undefined && left !== null;
        default:
            return false;
    }
}
