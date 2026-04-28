import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/workflows/$workflowId/runs/$runId/')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/activity/$runId',
            params: { runId: params.runId },
            search: { automationId: params.workflowId },
            replace: true,
        })
    },
})
