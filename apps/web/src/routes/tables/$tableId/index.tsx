import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { TablesPage } from '#/features/tables/ui/tables-page'

export const Route = createFileRoute('/tables/$tableId/')({
    component: TableDetailPage,
})

function TableDetailPage() {
    const { tableId } = Route.useParams()

    return (
        <AuthedRoute perm="collections:read">
            <DashboardLayout noPadding>
                <TablesPage selectedTableId={tableId} />
            </DashboardLayout>
        </AuthedRoute>
    )
}
