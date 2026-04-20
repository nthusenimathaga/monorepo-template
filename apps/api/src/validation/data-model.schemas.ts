import { z } from 'zod';

// --- Field Types ---

export const fieldTypeSchema = z.enum(['text', 'number', 'boolean', 'datetime', 'json']);
export type FieldType = z.infer<typeof fieldTypeSchema>;

// --- Collections ---

export const collectionNameSchema = z
    .string()
    .trim()
    .min(1, 'Collection name is required')
    .max(255)
    .regex(/^[A-Za-z][A-Za-z0-9_]*$/, 'Collection name must start with a letter and contain only letters, numbers, and underscores');

export const createCollectionSchema = z.object({
    name: collectionNameSchema,
    description: z.string().max(1000).optional(),
});

export const updateCollectionSchema = z.object({
    name: collectionNameSchema.optional(),
    description: z.string().max(1000).nullable().optional(),
});

// --- Fields ---

export const fieldNameSchema = z
    .string()
    .trim()
    .min(1, 'Field name is required')
    .max(255)
    .regex(/^[A-Za-z][A-Za-z0-9_]*$/, 'Field name must start with a letter and contain only letters, numbers, and underscores');

export const createFieldSchema = z.object({
    name: fieldNameSchema,
    type: fieldTypeSchema,
    required: z.boolean().optional().default(false),
});

export const updateFieldSchema = z.object({
    name: fieldNameSchema.optional(),
    required: z.boolean().optional(),
});

// --- Records ---

// Values are a flat object keyed by field name. Values are validated
// against the field's declared type inside the service layer (where the
// field catalog is available).
export const recordValuesSchema = z.record(z.string(), z.unknown());

export const createRecordSchema = z.object({
    values: recordValuesSchema.optional().default({}),
});

export const updateRecordSchema = z.object({
    // Partial update: only provided field names are changed. To clear a value,
    // pass `null`. To remove a value entirely, omit it.
    values: recordValuesSchema,
});

// --- Relations ---

export const createRelationSchema = z.object({
    toRecordId: z.string().uuid('toRecordId must be a valid UUID'),
    relationType: z.string().trim().min(1).max(100),
});

// --- Pagination ---

export const listDataModelQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
});
