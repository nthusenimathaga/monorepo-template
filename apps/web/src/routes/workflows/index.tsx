import { Navigate, createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { useAuth } from '#/features/auth';
import { WorkflowList } from '#/features/workflows/ui/workflow-list';

export const Route = createFileRoute('/workflows/')({ component: WorkflowsPage });

function WorkflowsPage() {
    const { status, user } = useAuth();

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
            <WorkflowList />
        </DashboardLayout>
    );
}
