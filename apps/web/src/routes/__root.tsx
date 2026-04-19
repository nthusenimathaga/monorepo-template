import { HeadContent, Scripts, createRootRoute, useRouter } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { AuthProvider } from '#/features/auth'

import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'TanStack Start Starter',
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFound,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="font-sans antialiased [overflow-wrap:anywhere] selection:bg-[rgba(242,114,0,0.26)]">
        <AuthProvider>{children}</AuthProvider>
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}

function NotFound() {
  const router = useRouter()

  return (
    <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="flex flex-col items-center gap-6 text-center">
        <p className="font-mono text-6xl font-extrabold text-muted/30">404</p>
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-bold text-black">Page not found</h1>
          <p className="text-sm text-muted">The page you're looking for doesn't exist or has been moved.</p>
        </div>
        <button
          type="button"
          onClick={() => router.history.back()}
          className="rounded-lg border border-border/80 bg-surface px-5 py-2 text-sm font-medium text-black hover:bg-muted/5"
        >
          Go back
        </button>
      </div>
    </main>
  )
}
