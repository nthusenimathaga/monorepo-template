import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { ErrorBoundary } from '#/components/error-boundary'
import { AuthedRoute } from '#/features/auth'
import { IntegrationsPage } from '#/features/integrations/ui/integrations-page'

export const Route = createFileRoute('/integrations/')({
    component: IntegrationsRoutePage,
})

function IntegrationsRoutePage() {
    return (
        <AuthedRoute perm="secrets:read">
            <DashboardLayout>
                <ErrorBoundary>
                    <IntegrationsPage />
                </ErrorBoundary>
            </DashboardLayout>
        </AuthedRoute>
    )
}
