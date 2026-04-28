import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { TablesPage } from '#/features/tables/ui/tables-page'

export const Route = createFileRoute('/tables/')({ component: TablesRoutePage })

function TablesRoutePage() {
    return (
        <AuthedRoute perm="collections:read">
            <DashboardLayout noPadding>
                <TablesPage />
            </DashboardLayout>
        </AuthedRoute>
    )
}
