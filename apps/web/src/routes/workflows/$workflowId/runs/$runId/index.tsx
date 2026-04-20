import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { RunDetail } from '#/features/workflows/ui/run-detail';

export const Route = createFileRoute('/workflows/$workflowId/runs/$runId/')({ component: RunDetailPage });

function RunDetailPage() {
    const { workflowId, runId } = Route.useParams();

    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout>
                <RunDetail workflowId={workflowId} runId={runId} />
            </DashboardLayout>
        </AuthedRoute>
    );
}
