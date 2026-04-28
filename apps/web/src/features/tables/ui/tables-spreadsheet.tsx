import { useMemo, useState } from 'react'
import { Button, Dropdown, Input, Label, Modal } from '@heroui/react'
import { getCoreRowModel, useReactTable } from '@tanstack/react-table'
import type { ColumnDef } from '@tanstack/react-table'
import { Copy, Plus, Rows3, Trash2 } from 'lucide-react'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import type {
    Collection,
    CollectionRecord,
    Field,
    FieldType,
} from '#/lib/api/types/contracts'
import { getFieldTypeLabel } from '../lib/table-utils'
import { TableCellEditor } from './table-cell-editor'
import { TableHeader } from './table-header'
import { TableRow } from './table-row'

const fieldTypes: FieldType[] = ['text', 'number', 'boolean', 'datetime', 'json']

interface TablesSpreadsheetProps {
    table: Collection | null
    fields: Field[]
    records: CollectionRecord[]
    loading?: boolean
    error?: string | null
    canUpdateColumns: boolean
    canUpdateRecords: boolean
    canCreateRecords: boolean
    canDeleteRecords: boolean
    onAddField: (payload: { name: string; type: FieldType }) => Promise<void>
    onAddRecord: () => Promise<void>
    onCopyRecord: (record: CollectionRecord) => Promise<void>
    onDeleteRecord: (recordId: string) => Promise<void>
    onUpdateCell: (
        record: CollectionRecord,
        field: Field,
        value: unknown,
    ) => Promise<void>
}

export function TablesSpreadsheet({
    table,
    fields,
    records,
    loading = false,
    error = null,
    canUpdateColumns,
    canUpdateRecords,
    canCreateRecords,
    canDeleteRecords,
    onAddField,
    onAddRecord,
    onCopyRecord,
    onDeleteRecord,
    onUpdateCell,
}: TablesSpreadsheetProps) {
    const [fieldName, setFieldName] = useState('')
    const [fieldType, setFieldType] = useState<FieldType>('text')
    const [fieldModalOpen, setFieldModalOpen] = useState(false)
    const [addingField, setAddingField] = useState(false)
    const [addingRecord, setAddingRecord] = useState(false)

    const columns = useMemo<ColumnDef<CollectionRecord>[]>(() => {
        const recordColumns: ColumnDef<CollectionRecord>[] = fields.map((field) => ({
            id: field.id,
            header: () => (
                <div className="flex items-center justify-between gap-3">
                    <span className="truncate font-mono">{field.name}</span>
                    <span className="shrink-0 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-muted">
                        {getFieldTypeLabel(field.type)}
                    </span>
                </div>
            ),
            cell: ({ row }) => (
                <TableCellEditor
                    disabled={!canUpdateRecords}
                    field={field}
                    value={row.original.values[field.name]}
                    onCommit={(value) => onUpdateCell(row.original, field, value)}
                />
            ),
        }))

        return [
            {
                id: 'record',
                header: () => 'ID',
                cell: ({ row }) => (
                    <div className="flex h-10 items-center gap-2 px-3 font-mono text-[11px] text-muted">
                        <span>{row.original.id.slice(0, 8)}</span>
                    </div>
                ),
            },
            ...recordColumns,
            {
                id: 'actions',
                header: () => '',
                cell: ({ row }) => (
                    <div className="flex h-10 items-center justify-end px-2 opacity-0 transition-opacity group-hover:opacity-100">
                        <Dropdown>
                            <Button
                                isIconOnly
                                aria-label="Row actions"
                                size="sm"
                                variant="ghost"
                            >
                                <Rows3 className="size-4" />
                            </Button>
                            <Dropdown.Popover>
                                <Dropdown.Menu
                                    onAction={(key) => {
                                        if (key === 'copy') void onCopyRecord(row.original)
                                        if (key === 'delete') void onDeleteRecord(row.original.id)
                                    }}
                                >
                                    <Dropdown.Item id="copy" textValue="Copy row">
                                        <Copy className="size-4 text-muted" />
                                        <Label>Copy row</Label>
                                    </Dropdown.Item>
                                    {canDeleteRecords ? (
                                        <Dropdown.Item
                                            id="delete"
                                            textValue="Delete row"
                                            variant="danger"
                                        >
                                            <Trash2 className="size-4 text-danger" />
                                            <Label>Delete row</Label>
                                        </Dropdown.Item>
                                    ) : null}
                                </Dropdown.Menu>
                            </Dropdown.Popover>
                        </Dropdown>
                    </div>
                ),
            },
        ]
    }, [canDeleteRecords, canUpdateRecords, fields, onCopyRecord, onDeleteRecord, onUpdateCell])

    const reactTable = useReactTable({
        data: records,
        columns,
        getCoreRowModel: getCoreRowModel(),
    })

    const addField = async () => {
        const name = fieldName.trim()
        if (!name) return
        setAddingField(true)
        try {
            await onAddField({ name, type: fieldType })
            setFieldName('')
            setFieldType('text')
            setFieldModalOpen(false)
        } finally {
            setAddingField(false)
        }
    }

    const addRecord = async () => {
        setAddingRecord(true)
        try {
            await onAddRecord()
        } finally {
            setAddingRecord(false)
        }
    }

    if (!table) {
        return (
            <section className="grid min-h-[620px] place-items-center bg-background p-8 text-center">
                <div className="max-w-sm space-y-2">
                    <h2 className="text-xl font-semibold text-foreground">Select a table</h2>
                    <p className="text-sm leading-6 text-muted">
                        Choose a table from the left panel to view and edit its rows.
                    </p>
                </div>
            </section>
        )
    }

    return (
        <section className="flex min-h-[620px] min-w-0 flex-col bg-background">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-5 py-4">
                <div className="min-w-0">
                    <h1 className="truncate font-display text-2xl font-extrabold text-foreground">
                        {table.name}
                    </h1>
                    <p className="text-sm text-muted">
                        {records.length} {records.length === 1 ? 'record' : 'records'}
                    </p>
                </div>

                <Button
                    isDisabled={!canUpdateColumns || addingField}
                    variant="primary"
                    onPress={() => setFieldModalOpen(true)}
                >
                    <Plus className="size-4" />
                    New field
                </Button>
            </div>

            {error ? (
                <div className="p-5">
                    <ThemedAlert status="danger" title="Unable to load table" description={error} />
                </div>
            ) : loading ? (
                <div className="grid flex-1 place-items-center">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                        Loading rows...
                    </p>
                </div>
            ) : fields.length === 0 ? (
                <div className="grid flex-1 place-items-center p-8 text-center">
                    <div className="max-w-sm space-y-2">
                        <h2 className="text-xl font-semibold text-foreground">Add a column</h2>
                        <p className="text-sm leading-6 text-muted">
                            Tables need at least one column before rows can be edited.
                        </p>
                    </div>
                </div>
            ) : (
                <div className="flex-1 overflow-auto">
                    <table className="min-w-full border-separate border-spacing-0 text-sm">
                        <thead className="sticky top-0 z-10">
                            {reactTable.getHeaderGroups().map((headerGroup) => (
                                <tr key={headerGroup.id}>
                                    {headerGroup.headers.map((header) => (
                                        <TableHeader key={header.id} header={header} />
                                    ))}
                                </tr>
                            ))}
                        </thead>
                        <tbody>
                            {reactTable.getRowModel().rows.map((row) => (
                                <TableRow key={row.id} row={row} />
                            ))}
                            <tr>
                                <td
                                    className="h-11 border-r border-border/50 px-3"
                                    colSpan={Math.max(fields.length + 2, 1)}
                                >
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        isDisabled={!canCreateRecords || addingRecord}
                                        onPress={() => void addRecord()}
                                    >
                                        <Plus className="size-4" />
                                        Add row
                                    </Button>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            )}

            <Modal>
                <Modal.Backdrop isOpen={fieldModalOpen} onOpenChange={setFieldModalOpen} variant="blur">
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Add field">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <div>
                                    <Modal.Heading>New field</Modal.Heading>
                                    <p className="mt-1 text-sm text-muted">
                                        Add a new field to {table.name}.
                                    </p>
                                </div>
                            </Modal.Header>
                            <Modal.Body className="space-y-3 p-6">
                                <div className="flex min-w-48 flex-col gap-1">
                                    <Label className="text-xs font-semibold text-muted">Field name</Label>
                                    <Input
                                        className="h-10 border-border/90 bg-background"
                                        disabled={!canUpdateColumns || addingField}
                                        placeholder="email"
                                        value={fieldName}
                                        variant="secondary"
                                        onChange={(event) => setFieldName(event.target.value)}
                                    />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <Label className="text-xs font-semibold text-muted">Type</Label>
                                    <select
                                        className="h-10 rounded-lg border border-border/90 bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                        disabled={!canUpdateColumns || addingField}
                                        value={fieldType}
                                        onChange={(event) => setFieldType(event.target.value as FieldType)}
                                    >
                                        {fieldTypes.map((type) => (
                                            <option key={type} value={type}>
                                                {getFieldTypeLabel(type)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button
                                    isDisabled={!canUpdateColumns || addingField || !fieldName.trim()}
                                    isPending={addingField}
                                    onPress={() => void addField()}
                                >
                                    Add field
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </section>
    )
}