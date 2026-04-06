import type { Request, Response, NextFunction } from 'express';

/**
 * Checks whether a granted permission satisfies a required permission.
 *
 * Resolution order:
 *  1. `*`           — global wildcard, grants everything
 *  2. `resource:*`  — resource wildcard, e.g. `members:*` satisfies `members:create`
 *  3. exact match   — `members:read` satisfies `members:read`
 */
function granted(perms: string[], required: string): boolean {
    if (perms.includes('*')) return true;
    if (perms.includes(required)) return true;
    const resource = required.split(':')[0];
    if (resource && perms.includes(`${resource}:*`)) return true;
    return false;
}

/**
 * Route-level permission guard. Must be used after authMiddleware + tenantMiddleware.
 *
 * @example
 * router.delete('/resource', authMiddleware, tenantMiddleware, requirePermission('tenant:delete'), handler)
 */
export function requirePermission(
    permission: string,
): (req: Request, res: Response, next: NextFunction) => void {
    return (req: Request, res: Response, next: NextFunction): void => {
        if (!granted(req.tenantPermissions ?? [], permission)) {
            res.status(403).json({ error: 'Insufficient permissions' });
            return;
        }
        next();
    };
}

/**
 * Requires the user to have at least one of the given permissions.
 */
export function requireAnyPermission(
    ...permissions: string[]
): (req: Request, res: Response, next: NextFunction) => void {
    return (req: Request, res: Response, next: NextFunction): void => {
        const perms = req.tenantPermissions ?? [];
        if (!permissions.some((p) => granted(perms, p))) {
            res.status(403).json({ error: 'Insufficient permissions' });
            return;
        }
        next();
    };
}
