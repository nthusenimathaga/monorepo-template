import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { CollectionDetail } from '#/features/collections/ui/collection-detail';

export const Route = createFileRoute('/collections/$collectionId/')({ component: CollectionPage });

function CollectionPage() {
    const { collectionId } = Route.useParams();

    return (
        <AuthedRoute perm="collections:read">
            <DashboardLayout>
                <CollectionDetail collectionId={collectionId} />
            </DashboardLayout>
        </AuthedRoute>
    );
}
