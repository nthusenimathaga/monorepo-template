import { Navigate, createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { useAuth } from '#/features/auth';
import { VersionBuilder } from '#/features/workflows/ui/version-builder';

export const Route = createFileRoute('/workflows/$workflowId/versions/new')({ component: NewVersionPage });

function NewVersionPage() {
    const { status, user } = useAuth();
    const { workflowId } = Route.useParams();

    if (status === 'loading') {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">Restoring session...</p>
            </main>
        );
    }

    if (status !== 'authenticated' || !user) {
        return <Navigate to="/auth/login" />;
    }

    return (
        <DashboardLayout>
            <VersionBuilder workflowId={workflowId} />
        </DashboardLayout>
    );
}
