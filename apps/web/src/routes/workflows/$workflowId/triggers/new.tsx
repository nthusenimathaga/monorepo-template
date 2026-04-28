import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/workflows/$workflowId/triggers/new')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/automations/$automationId/triggers/new',
            params: { automationId: params.workflowId },
            replace: true,
        })
    },
})
