import { useCallback, useEffect, useMemo, useState } from 'react'
import { Card } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import type { CollectionRecord, Field, FieldType } from '#/lib/api/types/contracts'
import { serializeCollectionForm } from '#/features/collections/lib/field-form'
import { buildEmptyRecordValues } from '../lib/table-utils'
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
    const canCreateRecords = has('records:create')
    const canUpdateRecords = has('records:update')
    const canDeleteRecords = has('records:delete')

    const { tables, loading: tablesLoading, error: tablesError, refetch } =
        useTables()
    const [activeTableId, setActiveTableId] = useState(selectedTableId)
    const [actionError, setActionError] = useState<string | null>(null)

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
        const nextName = window.prompt('Rename table', current?.name ?? '')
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
            await apiClient.updateCollection(tableId, {
                name: result.payload.name,
                description: result.payload.description ?? null,
            })
            await refetch()
            await refetchTable()
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to rename table.'))
        }
    }

    const deleteTable = async (tableId: string) => {
        if (!window.confirm('Deleting this table will delete its fields and rows. Continue?')) {
            return
        }

        setActionError(null)
        try {
            await apiClient.deleteCollection(tableId)
            await refetch()
            if (activeTableId === tableId) {
                setActiveTableId(undefined)
                void navigate({ to: '/tables' })
            }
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

    const addRecord = async () => {
        if (!activeTableId) return
        setActionError(null)
        try {
            await apiClient.createCollectionRecord(activeTableId, {
                values: buildEmptyRecordValues(fields),
            })
            await Promise.all([refetchTable(), refetch()])
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to add row.'))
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
        <div className="flex w-full flex-col gap-4">
            <div>
                <h1 className="font-display text-3xl font-extrabold text-foreground">
                    Tables
                </h1>
                <p className="mt-1 text-sm text-muted">
                    Manage rows and columns in a spreadsheet-style workspace.
                </p>
            </div>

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

            <Card className="overflow-hidden border border-border/80 bg-surface p-0">
                <div className="grid min-h-[620px] grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)]">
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
                        canCreateRecords={canCreateRecords}
                        canDeleteRecords={canDeleteRecords}
                        canUpdateColumns={canUpdateTables}
                        canUpdateRecords={canUpdateRecords}
                        error={error}
                        fields={fields}
                        loading={loading}
                        records={records}
                        table={table}
                        onAddField={addField}
                        onAddRecord={addRecord}
                        onCopyRecord={copyRecord}
                        onDeleteRecord={deleteRecord}
                        onUpdateCell={updateCell}
                    />
                </div>
            </Card>
        </div>
    )
}
