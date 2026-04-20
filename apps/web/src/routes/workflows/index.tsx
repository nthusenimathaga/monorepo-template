import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { WorkflowList } from '#/features/workflows/ui/workflow-list';

export const Route = createFileRoute('/workflows/')({ component: WorkflowsPage });

function WorkflowsPage() {
    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout>
                <WorkflowList />
            </DashboardLayout>
        </AuthedRoute>
    );
}
