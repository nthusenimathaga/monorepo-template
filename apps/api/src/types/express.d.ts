import type { AccessTokenPayload } from '../utils/tokens.js';
import type { TenantDb } from '../db/tenant/client.js';

interface TenantContextShape {
    id: string;
    externalOrgId: string | null;
    name: string;
    slug: string;
    status: string;
    region: string | null;
    createdAt: Date;
    updatedAt: Date;
}

declare global {
    namespace Express {
        interface Request {
            user?: AccessTokenPayload;
            tenantDb?: TenantDb;
            tenant?: TenantContextShape;
            tenantRole?: 'owner' | 'admin' | 'member';
            tenantPermissions?: string[];
            cookies: Record<string, string>;
        }
    }
}

export { };
