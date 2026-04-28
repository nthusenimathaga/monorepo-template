import type { Field, FieldType } from '#/lib/api/types/contracts'

export function formatTableValue(value: unknown, type: FieldType): string {
    if (value === null || value === undefined) return ''
    if (type === 'json') return JSON.stringify(value)
    if (type === 'datetime') return String(value).slice(0, 16)
    return String(value)
}

export function parseTableValue(value: string, type: FieldType): unknown {
    const trimmed = value.trim()
    if (trimmed === '') return null
    if (type === 'number') {
        const numeric = Number(trimmed)
        return Number.isFinite(numeric) ? numeric : value
    }
    if (type === 'boolean') return trimmed === 'true'
    if (type === 'json') {
        try {
            return JSON.parse(trimmed)
        } catch {
            return value
        }
    }
    return value
}

export function getEmptyValue(type: FieldType): unknown {
    if (type === 'boolean') return false
    return null
}

export function buildEmptyRecordValues(fields: Field[]): Record<string, unknown> {
    return Object.fromEntries(
        fields.map((field) => [field.name, getEmptyValue(field.type)]),
    )
}

export function getFieldTypeLabel(type: FieldType): string {
    const labels: Record<FieldType, string> = {
        text: 'Text',
        number: 'Number',
        boolean: 'Checkbox',
        datetime: 'Date/time',
        json: 'JSON',
    }

    return labels[type]
}