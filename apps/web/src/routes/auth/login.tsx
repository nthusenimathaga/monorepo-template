import { Navigate, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Button } from '@heroui/react'
import { useAuth } from '#/features/auth'
import { AuthCard } from '#/features/auth/ui/auth-card'
import { LoginForm } from '#/features/auth/ui/login-form'

export const Route = createFileRoute('/auth/login')({ component: LoginPage })

function LoginPage() {
    const { status } = useAuth()
    const navigate = useNavigate()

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
        <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
            <AuthCard title="Sign in" subtitle="BMS control portal">
                <div className="space-y-4">
                    <LoginForm onSwitch={() => navigate({ to: '/auth/register' })} />
                    <Button variant="ghost" className="w-full" onPress={() => void navigate({ to: '/auth/register' })}>
                        New here? Register
                    </Button>
                </div>
            </AuthCard>
        </main>
    )
}