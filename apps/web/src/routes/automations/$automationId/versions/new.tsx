import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { VersionBuilder } from '#/features/workflows/ui/version-builder'

export const Route = createFileRoute('/automations/$automationId/versions/new')(
    { component: NewAutomationVersionPage },
)

function NewAutomationVersionPage() {
    const { automationId } = Route.useParams()

    return (
        <AuthedRoute perm="workflows:create">
            <DashboardLayout>
                <VersionBuilder workflowId={automationId} />
            </DashboardLayout>
        </AuthedRoute>
    )
}
