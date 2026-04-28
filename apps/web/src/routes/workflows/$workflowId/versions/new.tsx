import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/workflows/$workflowId/versions/new')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/automations/$automationId/versions/new',
            params: { automationId: params.workflowId },
            replace: true,
        })
    },
})
