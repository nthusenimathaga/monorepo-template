import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Button } from '@heroui/react'
import { useAuth } from '#/features/auth'
import { AuthCard } from '#/features/auth/ui/auth-card'

export const Route = createFileRoute('/')({ component: App })

function App() {
  const { status, user, logout } = useAuth()
  const navigate = useNavigate()

  if (status === 'loading') {
    return (
      <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
        <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">Restoring session...</p>
      </main>
    )
  }

  return (
    <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
      <AuthCard title="BMS Control" subtitle="Choose your next step">
        <div className="space-y-5">
          {status === 'authenticated' && user ? (
            <>
              <p className="text-sm leading-7 text-foreground">
                Signed in as <strong>{user.email}</strong>
              </p>
              <Button variant="primary" className="w-full" onPress={() => void navigate({ to: '/dashboard' })}>
                Open dashboard
              </Button>
              <Button variant="outline" className="w-full" onPress={() => void logout()}>
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" className="w-full" onPress={() => void navigate({ to: '/auth/login' })}>
                Go to login
              </Button>
              <Button variant="outline" className="w-full" onPress={() => void navigate({ to: '/auth/register' })}>
                Go to register
              </Button>
            </>
          )}
        </div>
      </AuthCard>
    </main>
  )
}
