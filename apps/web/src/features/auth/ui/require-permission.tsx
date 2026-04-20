import type { ReactNode } from 'react';
import { usePermissions } from '../model/use-permissions';

interface RequirePermissionProps {
    /** Required permission (e.g. `workflows:create`). */
    perm?: string;
    /** Require all of these permissions. Mutually exclusive with `any`. */
    all?: readonly string[];
    /** Require any one of these permissions. Mutually exclusive with `all`. */
    any?: readonly string[];
    /** Rendered when the permission is granted. */
    children: ReactNode;
    /** Rendered when the permission is not granted. Defaults to `null`. */
    fallback?: ReactNode;
}

/**
 * Renders `children` only when the current user satisfies the declared
 * permission requirement. Unauthenticated users always see `fallback`.
 *
 * Server-side RBAC remains the source of truth; this guard is a UX
 * concession to avoid rendering actions the API would reject with 403.
 */
export function RequirePermission({
    perm,
    all,
    any,
    children,
    fallback = null,
}: RequirePermissionProps) {
    const { has, hasAll, hasAny } = usePermissions();

    const granted =
        (perm ? has(perm) : true) &&
        (all ? hasAll(all) : true) &&
        (any ? hasAny(any) : true);

    return <>{granted ? children : fallback}</>;
}
