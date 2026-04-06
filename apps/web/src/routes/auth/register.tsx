import { Navigate, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Button } from '@heroui/react'
import { useAuth } from '#/features/auth'
import { AuthCard } from '#/features/auth/ui/auth-card'
import { RegisterForm } from '#/features/auth/ui/register-form'

export const Route = createFileRoute('/auth/register')({ component: RegisterPage })

function RegisterPage() {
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
            <AuthCard title="Create account" subtitle="BMS control portal">
                <div className="space-y-4">
                    <RegisterForm onSwitch={() => navigate({ to: '/auth/login' })} />
                    <Button variant="ghost" className="w-full" onPress={() => void navigate({ to: '/auth/login' })}>
                        Already have access? Login
                    </Button>
                </div>
            </AuthCard>
        </main>
    )
}