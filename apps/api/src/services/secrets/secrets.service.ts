import { and, eq } from 'drizzle-orm';
import { controlSchema } from '@neon-monorepo/db';
import type { createControlDb } from '@neon-monorepo/db';
import { encrypt, decrypt } from '../../utils/encryption.js';

type ControlDb = ReturnType<typeof createControlDb>;

export interface CreateSecretInput {
    tenantId: string;
    key: string;
    value: string;
    description?: string;
}

export interface SecretSummary {
    id: string;
    key: string;
    description: string | null;
    createdAt: Date;
    updatedAt: Date;
}

const SECRET_KEY_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

function validateKey(key: string): void {
    if (!SECRET_KEY_PATTERN.test(key)) {
        throw new Error('Secret key must match /^[a-zA-Z0-9_-]{1,64}$/');
    }
}

export async function upsertTenantSecret(
    controlDb: ControlDb,
    input: CreateSecretInput,
): Promise<SecretSummary> {
    validateKey(input.key);
    if (!input.value || input.value.length === 0) {
        throw new Error('Secret value must be a non-empty string');
    }
    if (input.value.length > 8_192) {
        throw new Error('Secret value exceeds max length of 8192 chars');
    }

    const { encrypted, iv, tag } = encrypt(input.value);
    const now = new Date();

    const [existing] = await controlDb
        .select({ id: controlSchema.tenantSecrets.id })
        .from(controlSchema.tenantSecrets)
        .where(
            and(
                eq(controlSchema.tenantSecrets.tenantId, input.tenantId),
                eq(controlSchema.tenantSecrets.key, input.key),
            ),
        )
        .limit(1);

    if (existing) {
        const [row] = await controlDb
            .update(controlSchema.tenantSecrets)
            .set({
                encryptedValue: encrypted,
                valueIv: iv,
                valueTag: tag,
                description: input.description ?? null,
                updatedAt: now,
            })
            .where(eq(controlSchema.tenantSecrets.id, existing.id))
            .returning({
                id: controlSchema.tenantSecrets.id,
                key: controlSchema.tenantSecrets.key,
                description: controlSchema.tenantSecrets.description,
                createdAt: controlSchema.tenantSecrets.createdAt,
                updatedAt: controlSchema.tenantSecrets.updatedAt,
            });
        return row!;
    }

    const [row] = await controlDb
        .insert(controlSchema.tenantSecrets)
        .values({
            tenantId: input.tenantId,
            key: input.key,
            encryptedValue: encrypted,
            valueIv: iv,
            valueTag: tag,
            description: input.description ?? null,
        })
        .returning({
            id: controlSchema.tenantSecrets.id,
            key: controlSchema.tenantSecrets.key,
            description: controlSchema.tenantSecrets.description,
            createdAt: controlSchema.tenantSecrets.createdAt,
            updatedAt: controlSchema.tenantSecrets.updatedAt,
        });
    return row!;
}

export async function listTenantSecrets(
    controlDb: ControlDb,
    tenantId: string,
): Promise<SecretSummary[]> {
    const rows = await controlDb
        .select({
            id: controlSchema.tenantSecrets.id,
            key: controlSchema.tenantSecrets.key,
            description: controlSchema.tenantSecrets.description,
            createdAt: controlSchema.tenantSecrets.createdAt,
            updatedAt: controlSchema.tenantSecrets.updatedAt,
        })
        .from(controlSchema.tenantSecrets)
        .where(eq(controlSchema.tenantSecrets.tenantId, tenantId));
    return rows;
}

export async function deleteTenantSecret(
    controlDb: ControlDb,
    tenantId: string,
    key: string,
): Promise<boolean> {
    validateKey(key);
    const deleted = await controlDb
        .delete(controlSchema.tenantSecrets)
        .where(
            and(
                eq(controlSchema.tenantSecrets.tenantId, tenantId),
                eq(controlSchema.tenantSecrets.key, key),
            ),
        )
        .returning({ id: controlSchema.tenantSecrets.id });
    return deleted.length > 0;
}

/**
 * Resolve a tenant secret by key and return the decrypted plaintext value.
 * Returns `null` when no secret matches. Used by the public webhook
 * endpoint to validate HMAC signatures (see `routes/webhooks.ts`).
 * Callers MUST NOT log the return value.
 */
export async function resolveTenantSecret(
    controlDb: ControlDb,
    tenantId: string,
    key: string,
): Promise<string | null> {
    if (!tenantId || !key) return null;
    if (!SECRET_KEY_PATTERN.test(key)) return null;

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
    } catch {
        return null;
    }
}
