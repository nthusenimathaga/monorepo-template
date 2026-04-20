import { useCallback, useMemo } from 'react';
import { useAuth } from './use-auth';

/**
 * Checks whether a granted permission set satisfies a required permission.
 *
 * Resolution rules mirror `apps/api/src/middleware/permission.middleware.ts`:
 *  1. `*`          — global wildcard, grants everything
 *  2. `resource:*` — resource wildcard, e.g. `workflows:*` satisfies `workflows:create`
 *  3. exact match  — `workflows:read` satisfies `workflows:read`
 */
export function permissionGranted(perms: readonly string[], required: string): boolean {
    if (perms.includes('*')) return true;
    if (perms.includes(required)) return true;
    const resource = required.split(':')[0];
    if (resource && perms.includes(`${resource}:*`)) return true;
    return false;
}

export interface UsePermissionsResult {
    permissions: readonly string[];
    /** True iff the session is authenticated AND the permission is granted. */
    has: (permission: string) => boolean;
    /** True iff all listed permissions are granted. */
    hasAll: (permissions: readonly string[]) => boolean;
    /** True iff at least one listed permission is granted. */
    hasAny: (permissions: readonly string[]) => boolean;
}

export function usePermissions(): UsePermissionsResult {
    const { status, tenantContext } = useAuth();

    const permissions = useMemo<readonly string[]>(() => {
        if (status !== 'authenticated') return [];
        return tenantContext?.permissions ?? [];
    }, [status, tenantContext]);

    const has = useCallback(
        (permission: string): boolean => {
            if (status !== 'authenticated') return false;
            return permissionGranted(permissions, permission);
        },
        [permissions, status],
    );

    const hasAll = useCallback(
        (required: readonly string[]): boolean => {
            if (status !== 'authenticated') return false;
            return required.every((p) => permissionGranted(permissions, p));
        },
        [permissions, status],
    );

    const hasAny = useCallback(
        (required: readonly string[]): boolean => {
            if (status !== 'authenticated') return false;
            return required.some((p) => permissionGranted(permissions, p));
        },
        [permissions, status],
    );

    return { permissions, has, hasAll, hasAny };
}
