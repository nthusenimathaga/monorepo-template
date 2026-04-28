import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/workflows/$workflowId/runs/')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/activity',
            search: { automationId: params.workflowId },
            replace: true,
        })
    },
})
