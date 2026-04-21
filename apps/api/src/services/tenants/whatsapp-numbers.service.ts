/**
 * Tenant-facing WhatsApp number management (Phase 7 admin surface).
 *
 * The webhook route (`routes/whatsapp-webhooks.ts`) resolves inbound Cloud
 * API webhooks by scanning every tenant for a matching
 * `whatsapp_channel_state` row. Phase 8 introduced `whatsappTenantCache` in
 * front of that scan. When an operator adds or removes a number via the
 * Settings UI, we must keep that cache consistent:
 *   - on add: no invalidation needed (a fresh miss re-scans and caches).
 *   - on delete: invalidate the positive entry AND clear any stale
 *     negative entry recorded while the number was provisioned in Meta but
 *     not yet linked in our DB.
 */

import { and, eq } from 'drizzle-orm';
import { tenantSchema } from '@neon-monorepo/db';
import type { getTenantDb } from '../../db/tenant/client.js';
import { whatsappTenantCache } from '../whatsapp/tenant-cache.js';

type TenantDb = ReturnType<typeof getTenantDb>;

export type WhatsappProvider = 'cloud_api' | 'infobip';
export type WhatsappChannelStatus = 'pending' | 'active' | 'disabled' | 'failed';

export interface WhatsappNumberSummary {
    id: string;
    provider: WhatsappProvider;
    wabaId: string | null;
    phoneNumberId: string;
    displayNumber: string | null;
    verifiedName: string | null;
    qualityRating: string | null;
    status: WhatsappChannelStatus;
    lastError: string | null;
    lastSyncAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface AddWhatsappNumberInput {
    provider: WhatsappProvider;
    phoneNumberId: string;
    wabaId?: string | null;
    displayNumber?: string | null;
    verifiedName?: string | null;
    status?: WhatsappChannelStatus;
}

function toSummary(row: typeof tenantSchema.whatsappChannelState.$inferSelect): WhatsappNumberSummary {
    return {
        id: row.id,
        provider: row.provider,
        wabaId: row.wabaId,
        phoneNumberId: row.phoneNumberId,
        displayNumber: row.displayNumber,
        verifiedName: row.verifiedName,
        qualityRating: row.qualityRating,
        status: row.status,
        lastError: row.lastError,
        lastSyncAt: row.lastSyncAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}

export async function listWhatsappNumbers(db: TenantDb): Promise<WhatsappNumberSummary[]> {
    const rows = await db
        .select()
        .from(tenantSchema.whatsappChannelState)
        .orderBy(tenantSchema.whatsappChannelState.createdAt);
    return rows.map(toSummary);
}

export async function addWhatsappNumber(
    db: TenantDb,
    input: AddWhatsappNumberInput,
): Promise<WhatsappNumberSummary> {
    const [row] = await db
        .insert(tenantSchema.whatsappChannelState)
        .values({
            provider: input.provider,
            phoneNumberId: input.phoneNumberId,
            wabaId: input.wabaId ?? null,
            displayNumber: input.displayNumber ?? null,
            verifiedName: input.verifiedName ?? null,
            status: input.status ?? 'pending',
        })
        .returning();
    if (!row) throw new Error('Failed to insert whatsapp number');

    // A negative cache entry may exist if this phone_number_id previously
    // webhook'd in before being registered. Drop it so the next webhook
    // resolves via the scan and re-caches positively.
    whatsappTenantCache.invalidate(input.phoneNumberId);
    return toSummary(row);
}

/**
 * Deletes the `whatsapp_channel_state` row by id and invalidates the
 * phone-number → tenant cache so inbound Cloud API webhooks stop resolving
 * to this tenant.
 *
 * Returns the deleted row's phone number id (for telemetry / 404 signalling)
 * or `null` if no row matched.
 */
export async function deleteWhatsappNumber(
    db: TenantDb,
    id: string,
): Promise<WhatsappNumberSummary | null> {
    const [row] = await db
        .delete(tenantSchema.whatsappChannelState)
        .where(eq(tenantSchema.whatsappChannelState.id, id))
        .returning();
    if (!row) return null;

    whatsappTenantCache.invalidate(row.phoneNumberId);
    return toSummary(row);
}

/**
 * Look up a single number by `(provider, phoneNumberId)`. Used by the POST
 * handler to surface a 409 before hitting the unique constraint.
 */
export async function findWhatsappNumber(
    db: TenantDb,
    provider: WhatsappProvider,
    phoneNumberId: string,
): Promise<WhatsappNumberSummary | null> {
    const [row] = await db
        .select()
        .from(tenantSchema.whatsappChannelState)
        .where(
            and(
                eq(tenantSchema.whatsappChannelState.provider, provider),
                eq(tenantSchema.whatsappChannelState.phoneNumberId, phoneNumberId),
            ),
        )
        .limit(1);
    return row ? toSummary(row) : null;
}
