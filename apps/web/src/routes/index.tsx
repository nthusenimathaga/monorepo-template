import { createFileRoute } from '@tanstack/react-router'
import { AuthScreen } from '#/features/auth'

export const Route = createFileRoute('/')({ component: App })

function App() {
  return <AuthScreen />
}
