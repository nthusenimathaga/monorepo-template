import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Card, Input, Modal } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import type { CollectionRecord, Field, FieldType } from '#/lib/api/types/contracts'
import { serializeCollectionForm } from '#/features/collections/lib/field-form'
import { useTableData } from '../model/use-table-data'
import { useTables } from '../model/use-tables'
import { TablesList } from './tables-list'
import { TablesSpreadsheet } from './tables-spreadsheet'

interface TablesPageProps {
    selectedTableId?: string
}

export function TablesPage({ selectedTableId }: TablesPageProps) {
    const navigate = useNavigate()
    const { has } = usePermissions()
    const canCreateTables = has('collections:create')
    const canUpdateTables = has('collections:update')
    const canDeleteTables = has('collections:delete')
    const canUpdateRecords = has('records:update')
    const canDeleteRecords = has('records:delete')

    const { tables, loading: tablesLoading, error: tablesError, refetch } =
        useTables()
    const [activeTableId, setActiveTableId] = useState(selectedTableId)
    const [actionError, setActionError] = useState<string | null>(null)
    const [renameTableId, setRenameTableId] = useState<string | null>(null)
    const [renameName, setRenameName] = useState('')
    const [deleteTableId, setDeleteTableId] = useState<string | null>(null)

    useEffect(() => {
        if (selectedTableId) setActiveTableId(selectedTableId)
    }, [selectedTableId])

    useEffect(() => {
        if (!activeTableId && tables.length > 0) setActiveTableId(tables[0]?.id)
    }, [activeTableId, tables])

    const { table, fields, records, loading, error, refetch: refetchTable } =
        useTableData(activeTableId)

    const selectedTableExists = useMemo(
        () =>
            !activeTableId ||
            tables.some((tableSummary) => tableSummary.id === activeTableId),
        [activeTableId, tables],
    )

    const selectTable = useCallback(
        (tableId: string) => {
            setActiveTableId(tableId)
            void navigate({ to: '/tables/$tableId', params: { tableId } })
        },
        [navigate],
    )

    const createTable = async (name: string) => {
        const result = serializeCollectionForm({ name, description: '' })
        if (!result.ok) {
            setActionError(result.error)
            return
        }

        setActionError(null)
        try {
            const created = await apiClient.createCollection(result.payload)
            await refetch()
            selectTable(created.collection.id)
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to create table.'))
        }
    }

    const renameTable = async (tableId: string) => {
        const current = tables.find((tableSummary) => tableSummary.id === tableId)
        setRenameTableId(tableId)
        setRenameName(current?.name ?? '')
    }

    const submitRenameTable = async () => {
        if (!renameTableId) return
        const current = tables.find((tableSummary) => tableSummary.id === renameTableId)
        const nextName = renameName.trim()
        if (!nextName) return

        const result = serializeCollectionForm({
            name: nextName,
            description: current?.description ?? '',
        })
        if (!result.ok) {
            setActionError(result.error)
            return
        }

        setActionError(null)
        try {
            await apiClient.updateCollection(renameTableId, {
                name: result.payload.name,
                description: result.payload.description ?? null,
            })
            await refetch()
            await refetchTable()
            setRenameTableId(null)
            setRenameName('')
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to rename table.'))
        }
    }

    const deleteTable = async (tableId: string) => {
        setDeleteTableId(tableId)
    }

    const confirmDeleteTable = async () => {
        if (!deleteTableId) return
        setActionError(null)
        try {
            await apiClient.deleteCollection(deleteTableId)
            await refetch()
            if (activeTableId === deleteTableId) {
                setActiveTableId(undefined)
                void navigate({ to: '/tables' })
            }
            setDeleteTableId(null)
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to delete table.'))
        }
    }

    const duplicateTable = async (tableId: string) => {
        const source = tables.find((tableSummary) => tableSummary.id === tableId)
        if (!source) return

        setActionError(null)
        try {
            const sourceData = await apiClient.getCollection(tableId)
            const created = await apiClient.createCollection({
                name: `${source.name}_copy`,
                description: source.description ?? undefined,
            })
            await Promise.all(
                sourceData.fields.map((field) =>
                    apiClient.createField(created.collection.id, {
                        name: field.name,
                        type: field.type,
                        required: field.required,
                    }),
                ),
            )
            await refetch()
            selectTable(created.collection.id)
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to duplicate table.'))
        }
    }

    const addField = async (payload: { name: string; type: FieldType }) => {
        if (!activeTableId) return
        setActionError(null)
        try {
            await apiClient.createField(activeTableId, payload)
            await refetchTable()
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to add column.'))
        }
    }

    const copyRecord = async (record: CollectionRecord) => {
        if (!activeTableId) return
        setActionError(null)
        try {
            await apiClient.createCollectionRecord(activeTableId, { values: record.values })
            await Promise.all([refetchTable(), refetch()])
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to copy row.'))
        }
    }

    const deleteRecord = async (recordId: string) => {
        if (!activeTableId) return
        setActionError(null)
        try {
            await apiClient.deleteCollectionRecord(activeTableId, recordId)
            await Promise.all([refetchTable(), refetch()])
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to delete row.'))
        }
    }

    const updateCell = async (
        record: CollectionRecord,
        field: Field,
        value: unknown,
    ) => {
        if (!activeTableId) return
        setActionError(null)
        try {
            await apiClient.updateCollectionRecord(activeTableId, record.id, {
                values: { [field.name]: value },
            })
            await refetchTable()
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to update cell.'))
        }
    }

    return (
        <div className="flex h-full min-h-0 w-full flex-col">

            {tablesError ? (
                <ThemedAlert
                    status="danger"
                    title="Unable to load tables"
                    description={tablesError}
                />
            ) : null}
            {actionError ? (
                <ThemedAlert
                    status="danger"
                    title="Action failed"
                    description={actionError}
                />
            ) : null}
            {!selectedTableExists && !tablesLoading ? (
                <ThemedAlert
                    status="danger"
                    title="Table not found"
                    description="Choose another table from the list."
                />
            ) : null}

            <Card className="flex h-full min-h-0 flex-1 overflow-hidden bg-surface p-0">
                <div className="grid h-full min-h-0 w-full grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)]">
                    <TablesList
                        canCreate={canCreateTables}
                        canDelete={canDeleteTables}
                        loading={tablesLoading}
                        selectedTableId={activeTableId}
                        tables={tables}
                        onCreate={createTable}
                        onDelete={deleteTable}
                        onDuplicate={duplicateTable}
                        onRename={renameTable}
                        onSelect={selectTable}
                    />
                    <TablesSpreadsheet
                        canDeleteRecords={canDeleteRecords}
                        canUpdateColumns={canUpdateTables}
                        canUpdateRecords={canUpdateRecords}
                        error={error}
                        fields={fields}
                        loading={loading}
                        records={records}
                        table={table}
                        onAddField={addField}
                        onCopyRecord={copyRecord}
                        onDeleteRecord={deleteRecord}
                        onUpdateCell={updateCell}
                    />
                </div>
            </Card>

            <Modal>
                <Modal.Backdrop
                    isOpen={renameTableId !== null}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) {
                            setRenameTableId(null)
                            setRenameName('')
                        }
                    }}
                    variant="blur"
                >
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Rename table">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <Modal.Heading>Rename table</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <Input
                                    aria-label="Rename table name"
                                    className="h-11 w-full border-border/90 bg-background"
                                    value={renameName}
                                    onChange={(event) => setRenameName(event.target.value)}
                                />
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button
                                    isDisabled={!renameName.trim()}
                                    onPress={() => void submitRenameTable()}
                                >
                                    Save
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>

            <Modal>
                <Modal.Backdrop
                    isOpen={deleteTableId !== null}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) setDeleteTableId(null)
                    }}
                    variant="blur"
                >
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Delete table confirmation">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <Modal.Heading>Delete table?</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <p className="text-sm text-muted">
                                    Deleting this table will delete its fields and rows.
                                </p>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button variant="danger" onPress={() => void confirmDeleteTable()}>
                                    Delete
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </div>
    )
}
