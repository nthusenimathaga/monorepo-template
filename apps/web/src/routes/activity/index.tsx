import { createFileRoute } from '@tanstack/react-router'
import { DashboardLayout } from '#/components/dashboard/dashboard-layout'
import { ErrorBoundary } from '#/components/error-boundary'
import { AuthedRoute } from '#/features/auth'
import { ActivityPage } from '#/features/activity/ui/activity-page'
import {
    parseActivitySearch,
    serializeActivityFilters,
} from '#/features/activity/lib/activity-filters'

export const Route = createFileRoute('/activity/')({
    validateSearch: parseActivitySearch,
    component: ActivityRoutePage,
})

function ActivityRoutePage() {
    const filters = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
        <AuthedRoute perm="workflows:read">
            <DashboardLayout>
                <ErrorBoundary>
                    <ActivityPage
                        filters={filters}
                        onChangeFilters={(nextFilters) =>
                            void navigate({
                                to: '/activity',
                                search: serializeActivityFilters(nextFilters),
                                replace: true,
                            })
                        }
                    />
                </ErrorBoundary>
            </DashboardLayout>
        </AuthedRoute>
    )
}
