import { Button } from '@heroui/react'
import { Navigate, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useAuth } from '#/features/auth'
import { AuthCard } from '#/features/auth/ui/auth-card'

export const Route = createFileRoute('/dashboard')({ component: DashboardPage })

function DashboardPage() {
    const { status, user, tenantContext, logout } = useAuth()
    const navigate = useNavigate()

    if (status === 'loading') {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">Restoring session...</p>
            </main>
        )
    }

    if (status !== 'authenticated' || !user) {
        return <Navigate to="/auth/login" />
    }

    return (
        <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
            <AuthCard title="Dashboard" subtitle="Authenticated session active">
                <div className="space-y-5">
                    <p className="text-sm leading-7 text-foreground">
                        Signed in as <strong>{user.email}</strong>
                    </p>
                    {tenantContext ? (
                        <p className="text-xs uppercase tracking-[0.14em] text-muted">
                            Active tenant: {tenantContext.name} ({tenantContext.role})
                        </p>
                    ) : null}
                    <div className="grid grid-cols-2 gap-3">
                        <Button variant="outline" className="w-full" onPress={() => void navigate({ to: '/workflows' })}>
                            Workflows
                        </Button>
                        <Button variant="outline" className="w-full" onPress={() => void navigate({ to: '/secrets' })}>
                            Secrets
                        </Button>
                    </div>
                    <Button variant="outline" className="w-full" onPress={() => void navigate({ to: '/' })}>
                        Back to home
                    </Button>
                    <Button variant="primary" className="w-full" onPress={() => void logout()}>
                        Sign out
                    </Button>
                </div>
            </AuthCard>
        </main>
    )
}
