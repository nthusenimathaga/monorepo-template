import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { TriggerForm } from '#/features/workflows/ui/trigger-form'
import { apiClient } from '#/lib/api/core/client'
import type { WorkflowTrigger } from '#/lib/api/types/contracts'

export const Route = createFileRoute(
    '/automations/$automationId/triggers/$triggerId/edit',
)({
    component: EditAutomationTriggerPage,
})

function EditAutomationTriggerPage() {
    const { automationId, triggerId } = Route.useParams()
    const [trigger, setTrigger] = useState<WorkflowTrigger | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        setLoading(true)
        setError(null)
        apiClient
            .getWorkflowTrigger(triggerId)
            .then((res) => {
                if (!cancelled) setTrigger(res.trigger)
            })
            .catch(() => {
                if (!cancelled) setError('Unable to load trigger details.')
            })
            .finally(() => {
                if (!cancelled) setLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [triggerId])

    return (
        <AuthedRoute perm="workflow_triggers:update">
            <DashboardLayout>
                {loading ? (
                    <p className="text-sm uppercase tracking-[0.14em] text-muted">
                        Loading...
                    </p>
                ) : error || !trigger ? (
                    <ThemedAlert
                        status="danger"
                        title="Load failed"
                        description={error ?? 'Trigger not found.'}
                    />
                ) : (
                    <TriggerForm
                        workflowId={automationId}
                        triggerId={triggerId}
                        existingTrigger={trigger}
                    />
                )}
            </DashboardLayout>
        </AuthedRoute>
    )
}
