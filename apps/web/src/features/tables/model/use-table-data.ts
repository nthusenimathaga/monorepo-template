import { useCallback, useEffect, useState } from 'react'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import type {
    Collection,
    CollectionRecord,
    Field,
} from '#/lib/api/types/contracts'

interface UseTableDataResult {
    table: Collection | null
    fields: Field[]
    records: CollectionRecord[]
    loading: boolean
    error: string | null
    refetch: () => Promise<void>
}

export function useTableData(tableId: string | undefined): UseTableDataResult {
    const [table, setTable] = useState<Collection | null>(null)
    const [fields, setFields] = useState<Field[]>([])
    const [records, setRecords] = useState<CollectionRecord[]>([])
    const [loading, setLoading] = useState(Boolean(tableId))
    const [error, setError] = useState<string | null>(null)

    const refetch = useCallback(async () => {
        if (!tableId) {
            setTable(null)
            setFields([])
            setRecords([])
            setLoading(false)
            return
        }

        setLoading(true)
        setError(null)
        try {
            const [tableResult, recordResult] = await Promise.all([
                apiClient.getCollection(tableId),
                apiClient.listCollectionRecords(tableId, { limit: 100 }),
            ])
            setTable(tableResult.collection)
            setFields(tableResult.fields)
            setRecords(recordResult.records)
        } catch (err) {
            setError(getApiErrorMessage(err, 'Unable to load this table right now.'))
        } finally {
            setLoading(false)
        }
    }, [tableId])

    useEffect(() => {
        void refetch()
    }, [refetch])

    return { table, fields, records, loading, error, refetch }
}