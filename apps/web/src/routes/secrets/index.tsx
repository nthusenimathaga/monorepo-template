import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/secrets/')({
    beforeLoad: () => {
        throw redirect({ to: '/integrations', replace: true })
    },
})
