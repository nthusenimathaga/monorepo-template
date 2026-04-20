import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { WorkflowDetail } from '#/features/workflows/ui/workflow-detail';

export const Route = createFileRoute('/workflows/$workflowId/')({ component: WorkflowDetailPage });

function WorkflowDetailPage() {
    const { workflowId } = Route.useParams();

    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout>
                <WorkflowDetail workflowId={workflowId} />
            </DashboardLayout>
        </AuthedRoute>
    );
}
