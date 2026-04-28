import { Button } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';

interface ForbiddenProps {
    /** Optional contextual message, e.g. "You can't activate workflows." */
    message?: string;
}

/**
 * Rendered when the authenticated user lacks the permissions required for
 * the current route. Provides a short explanation and a link back to the
 * dashboard. Unauthenticated users should be redirected to `/auth/login`
 * by the route guard, not shown this page.
 */
export function Forbidden({ message }: ForbiddenProps) {
    const navigate = useNavigate();

    return (
        <main className="page-wrap grid min-h-[60vh] place-items-center bg-background px-4 py-10">
            <div className="flex flex-col items-center gap-6 text-center">
                <p className="font-mono text-6xl font-extrabold text-muted/30">403</p>
                <div className="flex flex-col gap-2">
                    <h1 className="font-display text-2xl font-bold text-black">
                        You don&rsquo;t have access to this page
                    </h1>
                    <p className="max-w-md text-sm text-muted">
                        {message ??
                            'Your current role does not include the permissions required for this area. Ask an administrator if you need access.'}
                    </p>
                </div>
                <div className="flex gap-3">
                    <Button variant="outline" onPress={() => void navigate({ to: '/dashboard' })}>
                        Back to dashboard
                    </Button>
                </div>
            </div>
        </main>
    );
}
