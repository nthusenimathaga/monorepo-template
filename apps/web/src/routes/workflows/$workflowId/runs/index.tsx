import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { RunList } from '#/features/workflows/ui/run-list';

export const Route = createFileRoute('/workflows/$workflowId/runs/')({ component: RunHistoryPage });

function RunHistoryPage() {
    const { workflowId } = Route.useParams();

    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout>
                <RunList workflowId={workflowId} />
            </DashboardLayout>
        </AuthedRoute>
    );
}
