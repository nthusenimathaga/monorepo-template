import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute(
    '/workflows/$workflowId/triggers/$triggerId/edit',
)({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/automations/$automationId/triggers/$triggerId/edit',
            params: { automationId: params.workflowId, triggerId: params.triggerId },
            replace: true,
        })
    },
})
