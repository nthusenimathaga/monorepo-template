import { useMemo, useState } from 'react'
import { Button, Dropdown, Input, Label, Modal, TextField } from '@heroui/react'
import { Copy, MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { TableSummary } from '../model/use-tables'

interface TablesListProps {
    tables: TableSummary[]
    selectedTableId?: string
    loading?: boolean
    canCreate: boolean
    canDelete: boolean
    onCreate: (name: string) => Promise<void>
    onDelete: (tableId: string) => Promise<void>
    onDuplicate: (tableId: string) => Promise<void>
    onRename: (tableId: string) => Promise<void>
    onSelect: (tableId: string) => void
}

export function TablesList({
    tables,
    selectedTableId,
    loading = false,
    canCreate,
    canDelete,
    onCreate,
    onDelete,
    onDuplicate,
    onRename,
    onSelect,
}: TablesListProps) {
    const [search, setSearch] = useState('')
    const [createModalOpen, setCreateModalOpen] = useState(false)
    const [newTableName, setNewTableName] = useState('')
    const [creating, setCreating] = useState(false)

    const filteredTables = useMemo(() => {
        const query = search.trim().toLowerCase()
        if (!query) return tables
        return tables.filter((table) =>
            `${table.name} ${table.description ?? ''}`.toLowerCase().includes(query),
        )
    }, [search, tables])

    const createTable = async () => {
        const name = newTableName.trim()
        if (!name) return
        setCreating(true)
        try {
            await onCreate(name)
            setNewTableName('')
            setCreateModalOpen(false)
        } finally {
            setCreating(false)
        }
    }

    return (
        <aside className="flex h-full min-h-0 flex-col overflow-hidden border-r border-border bg-surface">
            <div className="flex min-h-[72px] items-center border-b border-border p-4">
                <div className="flex w-full items-center gap-2">
                    <TextField variant="secondary" className="flex-1">
                        <Label className="sr-only">Search tables</Label>
                        <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                            <Input
                                className="h-9 border-border/90 bg-background pl-9"
                                placeholder="Search tables"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                            />
                        </div>
                    </TextField>

                    <Button
                        isIconOnly
                        aria-label="Create table"
                        isDisabled={!canCreate || creating}
                        variant="primary"
                        onPress={() => setCreateModalOpen(true)}
                    >
                        <Plus className="size-4" />
                    </Button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-2">
                {loading ? (
                    <p className="px-3 py-4 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                        Loading tables...
                    </p>
                ) : filteredTables.length === 0 ? (
                    <p className="px-3 py-4 text-sm text-muted">No tables found.</p>
                ) : (
                    <ul className="space-y-1">
                        {filteredTables.map((table) => {
                            const active = table.id === selectedTableId
                            const rowCount =
                                table.rowCount === null
                                    ? 'Rows unavailable'
                                    : `${table.rowCountIsEstimate ? '100+' : table.rowCount} rows`

                            return (
                                <li key={table.id}>
                                    <div
                                        className={[
                                            'group flex items-center gap-2 px-3 py-2 transition-colors',
                                            active
                                                ? 'bg-black text-white'
                                                : 'text-foreground hover:bg-surface-secondary',
                                        ].join(' ')}
                                    >
                                        <button
                                            className="min-w-0 flex-1 text-left"
                                            type="button"
                                            onClick={() => onSelect(table.id)}
                                        >
                                            <span className="min-w-1 flex flex-row items-center gap-3">
                                                <span className="truncate font-mono text-sm font-semibold">
                                                    {table.name}
                                                </span>
                                                <span
                                                    className={[
                                                        'shrink-0 text-xs',
                                                        active ? 'text-white/70' : 'text-muted',
                                                    ].join(' ')}
                                                >
                                                    {rowCount}
                                                </span>
                                            </span>
                                        </button>

                                        <Dropdown>
                                            <Button
                                                isIconOnly
                                                aria-label={`Actions for ${table.name}`}
                                                className={[
                                                    'transition-colors hover:!text-black active:!text-black data-[hovered=true]:!text-black data-[pressed=true]:!text-black',
                                                    active ? 'text-white' : 'text-muted',
                                                ].join(' ')}
                                                size="sm"
                                                variant="ghost"
                                            >
                                                <MoreHorizontal className="size-4" />
                                            </Button>
                                            <Dropdown.Popover>
                                                <Dropdown.Menu
                                                    onAction={(key) => {
                                                        if (key === 'rename') void onRename(table.id)
                                                        if (key === 'duplicate') void onDuplicate(table.id)
                                                        if (key === 'delete') void onDelete(table.id)
                                                    }}
                                                >
                                                    <Dropdown.Item id="rename" textValue="Rename">
                                                        <Pencil className="size-4 text-muted" />
                                                        <Label>Rename</Label>
                                                    </Dropdown.Item>
                                                    <Dropdown.Item id="duplicate" textValue="Duplicate">
                                                        <Copy className="size-4 text-muted" />
                                                        <Label>Duplicate</Label>
                                                    </Dropdown.Item>
                                                    {canDelete ? (
                                                        <Dropdown.Item
                                                            id="delete"
                                                            textValue="Delete"
                                                            variant="danger"
                                                        >
                                                            <Trash2 className="size-4 text-danger" />
                                                            <Label>Delete</Label>
                                                        </Dropdown.Item>
                                                    ) : null}
                                                </Dropdown.Menu>
                                            </Dropdown.Popover>
                                        </Dropdown>
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </div>

            <Modal>
                <Modal.Backdrop isOpen={createModalOpen} onOpenChange={setCreateModalOpen} variant="blur">
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Create table">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <div>
                                    <Modal.Heading>New table</Modal.Heading>
                                    <p className="mt-1 text-sm text-muted">
                                        Add a new table to your workspace.
                                    </p>
                                </div>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <Input
                                    aria-label="New table name"
                                    className="h-10 w-full border-border/90 bg-background"
                                    disabled={!canCreate || creating}
                                    placeholder="New table"
                                    value={newTableName}
                                    variant="secondary"
                                    onChange={(event) => setNewTableName(event.target.value)}
                                />
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button
                                    isDisabled={!canCreate || creating || !newTableName.trim()}
                                    isPending={creating}
                                    onPress={() => void createTable()}
                                >
                                    Create table
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </aside>
    )
}