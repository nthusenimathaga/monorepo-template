import { MoveLeft } from 'lucide-react'
import { Navigate, createFileRoute } from '@tanstack/react-router'
import { useAuth } from '#/features/auth'
import { AuthCard } from '#/features/auth/ui/auth-card'
import { RegisterForm } from '#/features/auth/ui/register-form'

type RegisterSearch = {
    code?: string
}

export const Route = createFileRoute('/auth/register')({
    validateSearch: (search: Record<string, unknown>): RegisterSearch => ({
        code: typeof search.code === 'string' ? search.code : undefined,
    }),
    component: RegisterPage,
})

function RegisterPage() {
    const { status } = useAuth()
    const { code } = Route.useSearch()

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

    return (
        <main className="page-wrap min-h-screen bg-background px-4 py-6 sm:px-8 sm:py-8">
            <div className="mx-auto flex w-full max-w-7xl items-start">
                <a
                    href="https://bmsventurelabs.com"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-foreground"
                >
                    <MoveLeft size={16} />
                    <span>Back To Home</span>
                </a>
            </div>

            <div className="grid min-h-[calc(100vh-5rem)] place-items-center py-8">
                <AuthCard title="Create account" subtitle="Invitation required">
                    <RegisterForm registrationCode={code} />
                </AuthCard>
            </div>
        </main>
    )
}