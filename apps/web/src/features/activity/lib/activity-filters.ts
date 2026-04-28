import type { RunStatus } from '#/lib/api/types/contracts'
import type { ActivityItem } from '../model/use-activity'

export type ActivityFilters = {
    automationId?: string
    status?: RunStatus
    from?: string
    to?: string
}

const RUN_STATUS_VALUES = new Set<RunStatus>([
    'pending',
    'running',
    'completed',
    'failed',
    'cancelled',
])

function normalizeDate(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined
}

export function parseActivitySearch(
    search: Record<string, unknown>,
): ActivityFilters {
    const status =
        typeof search.status === 'string' && RUN_STATUS_VALUES.has(search.status as RunStatus)
            ? (search.status as RunStatus)
            : undefined

    return {
        automationId:
            typeof search.automationId === 'string' ? search.automationId : undefined,
        status,
        from: normalizeDate(search.from),
        to: normalizeDate(search.to),
    }
}

export function serializeActivityFilters(
    filters: ActivityFilters,
): Record<string, string | undefined> {
    return {
        automationId: filters.automationId,
        status: filters.status,
        from: filters.from,
        to: filters.to,
    }
}

export function applyActivityFilters(
    items: ActivityItem[],
    filters: ActivityFilters,
): ActivityItem[] {
    return items.filter((item) => {
        if (filters.automationId && item.workflowId !== filters.automationId) return false
        if (filters.status && item.run.status !== filters.status) return false

        const timestamp = new Date(item.run.startedAt ?? item.run.createdAt).getTime()
        if (filters.from) {
            const fromTimestamp = new Date(`${filters.from}T00:00:00`).getTime()
            if (timestamp < fromTimestamp) return false
        }

        if (filters.to) {
            const toTimestamp = new Date(`${filters.to}T23:59:59.999`).getTime()
            if (timestamp > toTimestamp) return false
        }

        return true
    })
}

export function hasActivityFilters(filters: ActivityFilters): boolean {
    return Boolean(filters.automationId || filters.status || filters.from || filters.to)
}