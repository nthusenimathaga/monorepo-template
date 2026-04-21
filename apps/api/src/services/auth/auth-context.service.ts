import { and, eq } from 'drizzle-orm';
import { controlDb } from '../../db/control/client.js';
import { tenants, userTenants, users } from '../../db/control/schema.js';
import type { userTenantRoleEnum } from '../../db/control/schema.js';

export type TenantRole = (typeof userTenantRoleEnum.enumValues)[number];

/**
 * Permission format: `resource:action`
 * Actions: create | read | update | delete
 * Wildcards:
 *   `*`            — grants every permission (owner)
 *   `resource:*`   — grants all actions on that resource
 */
const ROLE_PERMISSIONS: Record<TenantRole, string[]> = {
    // Full access to everything
    owner: ['*'],

    // Full CRUD on members, projects, and workflows; can read/update roles; read-only billing and tenant
    admin: [
        'members:*',
        'projects:*',
        'workflows:*',
        'secrets:*',
        'collections:*',
        'records:*',
        'workflow_triggers:*',
        'roles:read',
        'roles:update',
        'billing:read',
        'tenant:read',
        'tenant:settings:read',
        'tenant:settings:write',
    ],

    // Read-only + can trigger workflows
    member: [
        'members:read',
        'projects:read',
        'workflows:read',
        'workflows:trigger',
        'secrets:read',
        'collections:read',
        'records:read',
        'workflow_triggers:read',
        'roles:read',
        'tenant:read',
        'tenant:settings:read',
    ],
};

export interface TenantContext {
    tenantId: string;
    externalOrgId: string;
    name: string;
    slug: string;
    status: string;
    role: TenantRole;
    permissions: string[];
}

interface MembershipRecord {
    tenantId: string;
    role: TenantRole;
}

async function findMembership(userId: string, tenantId: string): Promise<MembershipRecord | null> {
    const membership = await controlDb.query.userTenants.findFirst({
        where: and(eq(userTenants.userId, userId), eq(userTenants.tenantId, tenantId)),
        columns: {
            tenantId: true,
            role: true,
        },
    });

    if (!membership) {
        return null;
    }

    return {
        tenantId: membership.tenantId,
        role: membership.role,
    };
}

async function findFirstMembership(userId: string): Promise<MembershipRecord | null> {
    const membership = await controlDb.query.userTenants.findFirst({
        where: eq(userTenants.userId, userId),
        columns: {
            tenantId: true,
            role: true,
        },
    });

    if (!membership) {
        return null;
    }

    return {
        tenantId: membership.tenantId,
        role: membership.role,
    };
}

export async function resolveTenantContext(userId: string): Promise<TenantContext | null> {
    const user = await controlDb.query.users.findFirst({
        where: eq(users.id, userId),
        columns: {
            id: true,
            lastActiveTenantId: true,
        },
    });

    if (!user) {
        return null;
    }

    let membership: MembershipRecord | null = null;

    if (user.lastActiveTenantId) {
        membership = await findMembership(user.id, user.lastActiveTenantId);
    }

    if (!membership) {
        membership = await findFirstMembership(user.id);
    }

    if (!membership) {
        return null;
    }

    const tenant = await controlDb.query.tenants.findFirst({
        where: eq(tenants.id, membership.tenantId),
        columns: {
            id: true,
            externalOrgId: true,
            name: true,
            slug: true,
            status: true,
        },
    });

    if (!tenant || !tenant.externalOrgId) {
        return null;
    }

    if (user.lastActiveTenantId !== tenant.id) {
        await controlDb
            .update(users)
            .set({ lastActiveTenantId: tenant.id, updatedAt: new Date() })
            .where(eq(users.id, user.id));
    }

    return {
        tenantId: tenant.id,
        externalOrgId: tenant.externalOrgId,
        name: tenant.name,
        slug: tenant.slug,
        status: tenant.status,
        role: membership.role,
        permissions: ROLE_PERMISSIONS[membership.role] || [],
    };
}

export function getPermissionsForRole(role: TenantRole): string[] {
    return ROLE_PERMISSIONS[role] || [];
}
