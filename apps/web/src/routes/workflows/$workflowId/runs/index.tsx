import { Navigate, createFileRoute } from '@tanstack/react-router';
import { useAuth } from '#/features/auth';
import { RunList } from '#/features/workflows/ui/run-list';

export const Route = createFileRoute('/workflows/$workflowId/runs/')({ component: RunHistoryPage });

function RunHistoryPage() {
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
        <main className="page-wrap min-h-screen bg-background px-4 py-8 sm:px-8">
            <RunList workflowId={workflowId} />
        </main>
    );
}
