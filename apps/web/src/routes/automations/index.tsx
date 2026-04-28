import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { ErrorBoundary } from '#/components/error-boundary'
import { AuthedRoute } from '#/features/auth'
import { AutomationsListPage } from '#/features/automations/ui/automations-list-page'

export const Route = createFileRoute('/automations/')({
    component: AutomationsPage,
})

function AutomationsPage() {
    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout>
                <ErrorBoundary>
                    <AutomationsListPage />
                </ErrorBoundary>
            </DashboardLayout>
        </AuthedRoute>
    )
}
