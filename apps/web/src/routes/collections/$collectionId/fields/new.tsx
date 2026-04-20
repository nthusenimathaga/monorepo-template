import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { FieldForm } from '#/features/collections/ui/field-form';

export const Route = createFileRoute('/collections/$collectionId/fields/new')({
    component: NewFieldPage,
});

function NewFieldPage() {
    const { collectionId } = Route.useParams();

    return (
        <AuthedRoute perm="collections:update">
            <DashboardLayout>
                <FieldForm collectionId={collectionId} />
            </DashboardLayout>
        </AuthedRoute>
    );
}
