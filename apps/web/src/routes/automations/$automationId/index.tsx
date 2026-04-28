import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { BuilderPage } from '#/features/automations/ui/builder/builder-page'

export const Route = createFileRoute('/automations/$automationId/')({
    component: AutomationDetailPage,
})

function AutomationDetailPage() {
    const { automationId } = Route.useParams()

    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout noPadding>
                <BuilderPage automationId={automationId} />
            </DashboardLayout>
        </AuthedRoute>
    )
}
