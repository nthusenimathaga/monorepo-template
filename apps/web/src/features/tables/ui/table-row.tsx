import type { Row } from '@tanstack/react-table'
import { flexRender } from '@tanstack/react-table'
import type { CollectionRecord } from '#/lib/api/types/contracts'

interface TableRowProps {
    row: Row<CollectionRecord>
}

export function TableRow({ row }: TableRowProps) {
    return (
        <tr className="group border-b border-border/50 bg-background last:border-b-0 hover:bg-surface/70">
            {row.getVisibleCells().map((cell) => (
                <td
                    key={cell.id}
                    className="h-10 min-w-40 border-r border-border/50 p-0 text-sm text-foreground last:border-r-0"
                >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
            ))}
        </tr>
    )
}