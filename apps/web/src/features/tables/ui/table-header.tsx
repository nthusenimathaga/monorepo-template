import type { Header } from '@tanstack/react-table'
import { flexRender } from '@tanstack/react-table'

interface TableHeaderProps<TData> {
    header: Header<TData, unknown>
}

export function TableHeader<TData>({ header }: TableHeaderProps<TData>) {
    return (
        <th className="h-10 min-w-40 border-r border-border/70 bg-surface-secondary px-3 text-left text-xs font-semibold uppercase tracking-[0.12em] text-muted last:border-r-0">
            {header.isPlaceholder
                ? null
                : flexRender(header.column.columnDef.header, header.getContext())}
        </th>
    )
}