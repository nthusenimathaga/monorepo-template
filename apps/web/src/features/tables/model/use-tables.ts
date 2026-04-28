import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import type { Collection } from '#/lib/api/types/contracts'

export interface TableSummary extends Collection {
    rowCount: number | null
    rowCountIsEstimate: boolean
}

interface UseTablesResult {
    tables: TableSummary[]
    loading: boolean
    error: string | null
    refetch: () => Promise<void>
}

export function useTables(): UseTablesResult {
    const [tables, setTables] = useState<TableSummary[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    const refetch = useCallback(async () => {
        setLoading(true)
        setError(null)
        try {
            const result = await apiClient.listCollections({ limit: 100 })
            const summaries = await Promise.all(
                result.collections.map(async (collection) => {
                    try {
                        const records = await apiClient.listCollectionRecords(collection.id, {
                            limit: 100,
                        })
                        return {
                            ...collection,
                            rowCount: records.records.length,
                            rowCountIsEstimate: records.records.length === 100,
                        }
                    } catch {
                        return {
                            ...collection,
                            rowCount: null,
                            rowCountIsEstimate: false,
                        }
                    }
                }),
            )
            setTables(summaries)
        } catch (err) {
            setError(getApiErrorMessage(err, 'Unable to load tables right now.'))
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void refetch()
    }, [refetch])

    const sorted = useMemo(
        () => [...tables].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        [tables],
    )

    return { tables: sorted, loading, error, refetch }
}