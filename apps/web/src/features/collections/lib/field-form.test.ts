import { describe, expect, it } from 'vitest';
import {
    serializeCollectionForm,
    serializeFieldForm,
    FIELD_TYPES,
} from './field-form';

describe('serializeFieldForm', () => {
    it('accepts a valid field name for every supported type', () => {
        for (const t of FIELD_TYPES) {
            const result = serializeFieldForm({ name: 'my_field', type: t.value, required: false });
            expect(result.ok).toBe(true);
            if (result.ok) {
                expect(result.payload).toEqual({
                    name: 'my_field',
                    type: t.value,
                    required: false,
                });
            }
        }
    });

    it('preserves the required flag', () => {
        const result = serializeFieldForm({ name: 'age', type: 'number', required: true });
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.payload.required).toBe(true);
    });

    it('trims whitespace from the name', () => {
        const result = serializeFieldForm({ name: '  name  ', type: 'text', required: false });
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.payload.name).toBe('name');
    });

    it('rejects empty name', () => {
        const result = serializeFieldForm({ name: '   ', type: 'text', required: false });
        expect(result.ok).toBe(false);
    });

    it('rejects name starting with a digit', () => {
        const result = serializeFieldForm({ name: '1bad', type: 'text', required: false });
        expect(result.ok).toBe(false);
    });

    it('rejects name containing a hyphen', () => {
        const result = serializeFieldForm({ name: 'bad-name', type: 'text', required: false });
        expect(result.ok).toBe(false);
    });
});

describe('serializeCollectionForm', () => {
    it('serialises name + description', () => {
        const result = serializeCollectionForm({ name: 'users', description: 'App users' });
        expect(result).toEqual({ ok: true, payload: { name: 'users', description: 'App users' } });
    });

    it('omits empty description', () => {
        const result = serializeCollectionForm({ name: 'users', description: '   ' });
        expect(result).toEqual({ ok: true, payload: { name: 'users' } });
    });

    it('rejects invalid name', () => {
        expect(serializeCollectionForm({ name: '', description: '' }).ok).toBe(false);
        expect(serializeCollectionForm({ name: '9bad', description: '' }).ok).toBe(false);
        expect(serializeCollectionForm({ name: 'bad name', description: '' }).ok).toBe(false);
    });
});
