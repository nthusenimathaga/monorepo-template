import { Navigate, createFileRoute } from '@tanstack/react-router'
import { useAuth } from '#/features/auth'

export const Route = createFileRoute('/auth/register')({ component: RegisterPage })

function RegisterPage() {
    const { status } = useAuth()

    if (status === 'loading') {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">Restoring session...</p>
            </main>
        )
    }

    if (status === 'authenticated') {
        return <Navigate to="/dashboard" />
    }

    return <Navigate to="/auth/login" />
}