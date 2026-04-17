import { eq, and } from 'drizzle-orm';
import { controlSchema, type createControlDb } from '@neon-monorepo/db';
import { decrypt } from '../../utils/encryption.js';
import { logger } from '../../config/logger.js';

type ControlDb = ReturnType<typeof createControlDb>;

/**
 * Resolve a tenant secret by key. Returns the decrypted plaintext value or null
 * if no secret is registered under that key for the tenant. Never logs the value.
 */
export async function resolveTenantSecret(
    controlDb: ControlDb,
    tenantId: string,
    key: string,
): Promise<string | null> {
    if (!tenantId || !key) return null;

    const [row] = await controlDb
        .select({
            encryptedValue: controlSchema.tenantSecrets.encryptedValue,
            valueIv: controlSchema.tenantSecrets.valueIv,
            valueTag: controlSchema.tenantSecrets.valueTag,
        })
        .from(controlSchema.tenantSecrets)
        .where(
            and(
                eq(controlSchema.tenantSecrets.tenantId, tenantId),
                eq(controlSchema.tenantSecrets.key, key),
            ),
        )
        .limit(1);

    if (!row) return null;

    try {
        return decrypt(row.encryptedValue, row.valueIv, row.valueTag);
    } catch (err) {
        logger.error(
            { tenantId, key, err: err instanceof Error ? err.message : String(err) },
            'Failed to decrypt tenant secret',
        );
        return null;
    }
}

/**
 * Build a per-invocation secret resolver bound to a single tenant.
 */
export function createSecretResolver(
    controlDb: ControlDb,
    tenantId: string,
): (key: string) => Promise<string | null> {
    return (key: string) => resolveTenantSecret(controlDb, tenantId, key);
}
