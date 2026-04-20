import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { CollectionsList } from '#/features/collections/ui/collections-list';

export const Route = createFileRoute('/collections/')({ component: CollectionsPage });

function CollectionsPage() {
    return (
        <AuthedRoute perm="collections:read">
            <DashboardLayout>
                <CollectionsList />
            </DashboardLayout>
        </AuthedRoute>
    );
}
