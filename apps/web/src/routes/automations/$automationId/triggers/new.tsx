import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { TriggerForm } from '#/features/workflows/ui/trigger-form'

export const Route = createFileRoute('/automations/$automationId/triggers/new')(
    {
        component: NewAutomationTriggerPage,
    },
)

function NewAutomationTriggerPage() {
    const { automationId } = Route.useParams()

    return (
        <AuthedRoute perm="workflow_triggers:create">
            <DashboardLayout>
                <TriggerForm workflowId={automationId} />
            </DashboardLayout>
        </AuthedRoute>
    )
}
