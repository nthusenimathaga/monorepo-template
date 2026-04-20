import type { ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useAuth } from '../model/use-auth';
import { usePermissions } from '../model/use-permissions';
import { Forbidden } from './forbidden';

interface AuthedRouteProps {
    /**
     * If supplied, an authenticated user lacking this permission (or any
     * of the permissions if multiple passed via `perms`) will see the
     * Forbidden page instead of being redirected.
     */
    perm?: string;
    /** Permissions requiring *any* of, ORed together. */
    perms?: readonly string[];
    children: ReactNode;
}

/**
 * Gate a route behind authentication and, optionally, a permission check.
 *
 * - `loading`: renders a lightweight splash.
 * - `unauthenticated`: redirects to `/auth/login`.
 * - `authenticated` but missing permission: renders `<Forbidden />`.
 * - `authenticated` with permission: renders children.
 */
export function AuthedRoute({ perm, perms, children }: AuthedRouteProps) {
    const { status, user } = useAuth();
    const { has, hasAny } = usePermissions();

    if (status === 'loading') {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">
                    Restoring session...
                </p>
            </main>
        );
    }

    if (status !== 'authenticated' || !user) {
        return <Navigate to="/auth/login" />;
    }

    if (perm && !has(perm)) {
        return <Forbidden />;
    }

    if (perms && perms.length > 0 && !hasAny(perms)) {
        return <Forbidden />;
    }

    return <>{children}</>;
}
