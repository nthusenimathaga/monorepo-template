import { useMemo, useState } from 'react'
import { Pagination, Table, cn } from '@heroui/react'
import type { SortDescriptor } from '@heroui/react'
import {
    flexRender,
    getCoreRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    useReactTable,
} from '@tanstack/react-table'
import type { ColumnDef, Row, SortingState } from '@tanstack/react-table'
import { ChevronUp } from 'lucide-react'

type SortDirection = 'ascending' | 'descending'

interface SortableColumnHeaderProps {
    children: React.ReactNode
    sortDirection?: SortDirection
}

function SortableColumnHeader({ children, sortDirection }: SortableColumnHeaderProps) {
    return (
        <span className="flex items-center justify-between gap-2">
            <span className="truncate">{children}</span>
            {!!sortDirection && (
                <ChevronUp
                    className={cn(
                        'size-3 shrink-0 transform transition-transform duration-100 ease-out',
                        sortDirection === 'descending' ? 'rotate-180' : '',
                    )}
                />
            )}
        </span>
    )
}

function toSortDescriptor(sorting: SortingState): SortDescriptor | undefined {
    const first = sorting[0]
    if (!first) return undefined

    return {
        column: first.id,
        direction: first.desc ? 'descending' : 'ascending',
    }
}

function toSortingState(descriptor: SortDescriptor): SortingState {
    return [{ desc: descriptor.direction === 'descending', id: String(descriptor.column) }]
}

interface TanstackTableProps<TData> {
    ariaLabel: string
    data: TData[]
    columns: Array<ColumnDef<TData, unknown>>
    pageSize?: number
    minWidthClassName?: string
    rowClassName?: (row: Row<TData>) => string | undefined
    rowOnClick?: (row: Row<TData>) => void
}

export function TanstackTable<TData>({
    ariaLabel,
    data,
    columns,
    pageSize = 10,
    minWidthClassName = 'min-w-[720px]',
    rowClassName,
    rowOnClick,
}: TanstackTableProps<TData>) {
    const [sorting, setSorting] = useState<SortingState>([])

    // eslint-disable-next-line react-hooks/incompatible-library
    const table = useReactTable({
        columns,
        data,
        getCoreRowModel: getCoreRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        getSortedRowModel: getSortedRowModel(),
        initialState: { pagination: { pageSize } },
        onSortingChange: setSorting,
        state: { sorting },
    })

    const sortDescriptor = useMemo(() => toSortDescriptor(sorting), [sorting])

    const { pageIndex } = table.getState().pagination
    const pageCount = table.getPageCount()
    const pages = Array.from({ length: pageCount }, (_, i) => i + 1)
    const start = data.length === 0 ? 0 : pageIndex * pageSize + 1
    const end = Math.min((pageIndex + 1) * pageSize, data.length)

    return (
        <Table>
            <Table.ScrollContainer>
                <Table.Content
                    aria-label={ariaLabel}
                    className={minWidthClassName}
                    sortDescriptor={sortDescriptor}
                    onSortChange={(descriptor) => setSorting(toSortingState(descriptor))}
                >
                    <Table.Header>
                        {table.getHeaderGroups()[0]?.headers.map((header) => (
                            <Table.Column
                                key={header.id}
                                allowsSorting={header.column.getCanSort()}
                                id={header.id}
                            >
                                {({ sortDirection }) => (
                                    <SortableColumnHeader sortDirection={sortDirection}>
                                        {header.isPlaceholder
                                            ? null
                                            : flexRender(
                                                header.column.columnDef.header,
                                                header.getContext(),
                                            )}
                                    </SortableColumnHeader>
                                )}
                            </Table.Column>
                        ))}
                    </Table.Header>
                    <Table.Body>
                        {table.getRowModel().rows.map((row) => (
                            <Table.Row
                                key={row.id}
                                id={row.id}
                                className={rowClassName?.(row)}
                                onClick={rowOnClick ? () => rowOnClick(row) : undefined}
                            >
                                {row.getVisibleCells().map((cell) => (
                                    <Table.Cell key={cell.id}>
                                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                    </Table.Cell>
                                ))}
                            </Table.Row>
                        ))}
                    </Table.Body>
                </Table.Content>
            </Table.ScrollContainer>
            <Table.Footer>
                <Pagination size="sm">
                    <Pagination.Summary>
                        {start} to {end} of {data.length} results
                    </Pagination.Summary>
                    <Pagination.Content>
                        <Pagination.Item>
                            <Pagination.Previous
                                isDisabled={!table.getCanPreviousPage()}
                                onPress={() => table.previousPage()}
                            >
                                <Pagination.PreviousIcon />
                                Prev
                            </Pagination.Previous>
                        </Pagination.Item>
                        {pages.map((page) => (
                            <Pagination.Item key={page}>
                                <Pagination.Link
                                    isActive={page === pageIndex + 1}
                                    onPress={() => table.setPageIndex(page - 1)}
                                >
                                    {page}
                                </Pagination.Link>
                            </Pagination.Item>
                        ))}
                        <Pagination.Item>
                            <Pagination.Next
                                isDisabled={!table.getCanNextPage()}
                                onPress={() => table.nextPage()}
                            >
                                Next
                                <Pagination.NextIcon />
                            </Pagination.Next>
                        </Pagination.Item>
                    </Pagination.Content>
                </Pagination>
            </Table.Footer>
        </Table>
    )
}
