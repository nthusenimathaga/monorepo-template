import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/collections/$collectionId/fields/new')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/tables/$tableId/fields/new',
            params: { tableId: params.collectionId },
            replace: true,
        })
    },
})
