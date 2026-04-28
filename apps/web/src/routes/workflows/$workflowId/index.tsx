import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/workflows/$workflowId/')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/automations/$automationId',
            params: { automationId: params.workflowId },
            replace: true,
        })
    },
})
