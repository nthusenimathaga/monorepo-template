import { createFileRoute } from '@tanstack/react-router'
import { Button } from '@heroui/react'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { RunDetail } from '#/features/workflows/ui/run-detail'

export const Route = createFileRoute('/activity/$runId/')({
    validateSearch: (search: Record<string, unknown>) => ({
        automationId:
            typeof search.automationId === 'string' ? search.automationId : undefined,
    }),
    component: ActivityRunDetailPage,
})

function ActivityRunDetailPage() {
    const { runId } = Route.useParams()
    const { automationId } = Route.useSearch()

    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout>
                {automationId ? (
                    <RunDetail workflowId={automationId} runId={runId} />
                ) : (
                    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
                        <ThemedAlert
                            status="danger"
                            title="Activity link is incomplete"
                            description="Open this run from an automation so the activity view can include the automation context."
                        />
                        <Button
                            variant="outline"
                            className="w-fit"
                            onPress={() => history.back()}
                        >
                            Go back
                        </Button>
                    </div>
                )}
            </DashboardLayout>
        </AuthedRoute>
    )
}
