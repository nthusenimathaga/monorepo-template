import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { VersionBuilder } from '#/features/workflows/ui/version-builder';

export const Route = createFileRoute('/workflows/$workflowId/versions/new')({ component: NewVersionPage });

function NewVersionPage() {
    const { workflowId } = Route.useParams();

    return (
        <AuthedRoute perm="workflows:create">
            <DashboardLayout>
                <VersionBuilder workflowId={workflowId} />
            </DashboardLayout>
        </AuthedRoute>
    );
}
