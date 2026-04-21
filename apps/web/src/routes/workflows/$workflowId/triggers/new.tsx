import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { TriggerForm } from '#/features/workflows/ui/trigger-form';

export const Route = createFileRoute('/workflows/$workflowId/triggers/new')({
    component: NewTriggerPage,
});

function NewTriggerPage() {
    const { workflowId } = Route.useParams();

    return (
        <AuthedRoute perm="workflow_triggers:create">
            <DashboardLayout>
                <TriggerForm workflowId={workflowId} />
            </DashboardLayout>
        </AuthedRoute>
    );
}
