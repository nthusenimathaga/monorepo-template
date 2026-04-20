import type { CreateFieldInput, FieldType } from '#/lib/api/types/contracts';

/**
 * Ordered list of supported field types (server contract:
 * `fieldTypeSchema` in `apps/api/src/validation/data-model.schemas.ts`).
 *
 * The backend also declares `enum` / `relation` in the Phase-2 plan, but
 * they are not currently part of the API contract so we only expose what
 * the server will accept.
 */
export const FIELD_TYPES: ReadonlyArray<{ value: FieldType; label: string; helpText: string }> = [
    { value: 'text', label: 'Text', helpText: 'Short or long string value.' },
    { value: 'number', label: 'Number', helpText: 'Integer or decimal. NaN rejected.' },
    { value: 'boolean', label: 'Boolean', helpText: 'true / false only.' },
    { value: 'datetime', label: 'Datetime', helpText: 'ISO-8601 timestamp.' },
    { value: 'json', label: 'JSON', helpText: 'Arbitrary JSON payload.' },
];

/**
 * Raw string state of the field form. Each input carries a string so the
 * form is trivial to drive from controlled inputs; `serializeFieldForm`
 * coerces it to the strongly-typed payload the API accepts.
 */
export interface FieldFormState {
    name: string;
    type: FieldType;
    required: boolean;
}

export type FieldFormResult =
    | { ok: true; payload: CreateFieldInput }
    | { ok: false; error: string };

export const FIELD_NAME_REGEX = /^[A-Za-z][A-Za-z0-9_]*$/;

export function serializeFieldForm(state: FieldFormState): FieldFormResult {
    const name = state.name.trim();
    if (name.length === 0) {
        return { ok: false, error: 'Field name is required.' };
    }
    if (!FIELD_NAME_REGEX.test(name)) {
        return {
            ok: false,
            error: 'Field name must start with a letter and contain only letters, numbers, and underscores.',
        };
    }
    if (!FIELD_TYPES.some((t) => t.value === state.type)) {
        return { ok: false, error: 'Unknown field type.' };
    }
    return {
        ok: true,
        payload: { name, type: state.type, required: state.required },
    };
}

export const COLLECTION_NAME_REGEX = /^[A-Za-z][A-Za-z0-9_]*$/;

export interface CollectionFormState {
    name: string;
    description: string;
}

export type CollectionFormResult =
    | { ok: true; payload: { name: string; description?: string } }
    | { ok: false; error: string };

export function serializeCollectionForm(state: CollectionFormState): CollectionFormResult {
    const name = state.name.trim();
    if (name.length === 0) {
        return { ok: false, error: 'Collection name is required.' };
    }
    if (!COLLECTION_NAME_REGEX.test(name)) {
        return {
            ok: false,
            error: 'Collection name must start with a letter and contain only letters, numbers, and underscores.',
        };
    }
    const description = state.description.trim();
    return {
        ok: true,
        payload: description ? { name, description } : { name },
    };
}
