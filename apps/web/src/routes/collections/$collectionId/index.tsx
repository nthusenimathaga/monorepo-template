import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/collections/$collectionId/')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/tables/$tableId',
            params: { tableId: params.collectionId },
            replace: true,
        })
    },
})
