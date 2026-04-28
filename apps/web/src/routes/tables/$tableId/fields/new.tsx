import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { AuthedRoute } from '#/features/auth'
import { FieldForm } from '#/features/collections/ui/field-form'

export const Route = createFileRoute('/tables/$tableId/fields/new')({
    component: NewTableFieldPage,
})

function NewTableFieldPage() {
    const { tableId } = Route.useParams()

    return (
        <AuthedRoute perm="collections:update">
            <DashboardLayout>
                <FieldForm collectionId={tableId} />
            </DashboardLayout>
        </AuthedRoute>
    )
}
