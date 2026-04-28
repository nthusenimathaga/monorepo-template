import { useEffect, useState } from 'react'
import { Input } from '@heroui/react'
import type { Field } from '#/lib/api/types/contracts'
import { formatTableValue, parseTableValue } from '../lib/table-utils'

interface TableCellEditorProps {
    field: Field
    value: unknown
    disabled?: boolean
    onCommit: (value: unknown) => Promise<void> | void
}

export function TableCellEditor({
    field,
    value,
    disabled = false,
    onCommit,
}: TableCellEditorProps) {
    const [draft, setDraft] = useState(formatTableValue(value, field.type))
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        setDraft(formatTableValue(value, field.type))
    }, [field.type, value])

    const commit = async () => {
        const nextValue = parseTableValue(draft, field.type)
        if (Object.is(nextValue, value)) return
        setSaving(true)
        try {
            await onCommit(nextValue)
        } finally {
            setSaving(false)
        }
    }

    if (field.type === 'boolean') {
        return (
            <select
                aria-label={field.name}
                className="h-9 w-full min-w-28 rounded-none border-0 bg-transparent px-2 text-sm text-foreground outline-none focus:bg-surface focus:ring-2 focus:ring-primary/30 disabled:text-muted"
                disabled={disabled || saving}
                value={draft === 'true' ? 'true' : 'false'}
                onChange={(event) => {
                    setDraft(event.target.value)
                    void onCommit(event.target.value === 'true')
                }}
            >
                <option value="false">No</option>
                <option value="true">Yes</option>
            </select>
        )
    }

    return (
        <Input
            aria-label={field.name}
            className="h-9 min-w-40 rounded-none border-0 bg-transparent px-2 shadow-none focus:bg-surface disabled:text-muted"
            disabled={disabled || saving}
            type={
                field.type === 'number'
                    ? 'number'
                    : field.type === 'datetime'
                        ? 'datetime-local'
                        : 'text'
            }
            value={draft}
            variant="secondary"
            onBlur={() => void commit()}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key === 'Escape') {
                    setDraft(formatTableValue(value, field.type))
                    event.currentTarget.blur()
                }
            }}
        />
    )
}