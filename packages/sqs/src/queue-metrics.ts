/**
 * Queue depth metrics (Phase 8 hardening).
 *
 * Provides a cheap polling surface over `GetQueueAttributes` so operators
 * can alert on primary-queue backlog and DLQ accumulation without wiring
 * CloudWatch alarms directly into application code. The shape mirrors the
 * three attribute families SQS exposes:
 *
 *   - `ApproximateNumberOfMessages`            — visible in the queue
 *   - `ApproximateNumberOfMessagesNotVisible`  — in-flight (taken by a consumer)
 *   - `ApproximateNumberOfMessagesDelayed`     — invisible until delay expires
 *
 * These are "approximate" because SQS is eventually consistent, but they
 * are the canonical inputs for backlog alarms and DLQ dashboards.
 *
 * We deliberately keep the DLQ check as a second call: production queues
 * and their DLQs can live in different accounts/regions, and pairing them
 * at this layer keeps the caller blissfully unaware.
 */

import { GetQueueAttributesCommand, type SQSClient } from '@aws-sdk/client-sqs';

export interface QueueDepth {
    /** Visible messages ready to be received. */
    approximate: number;
    /** Messages currently in-flight with a consumer. */
    inFlight: number;
    /** Delayed (scheduled) messages not yet eligible for receive. */
    delayed: number;
}

export interface QueueDepthSnapshot {
    /** Primary queue depth. Never null — fails loud if the fetch errors. */
    primary: QueueDepth;
    /** DLQ depth. `null` when no DLQ url is configured. */
    dlq: QueueDepth | null;
}

export interface GetQueueDepthOptions {
    primaryQueueUrl: string;
    /** Optional DLQ URL; omit if the queue isn't paired with a DLQ. */
    dlqUrl?: string;
}

/** SQS client surface we actually use — makes the fn trivial to mock. */
export interface QueueAttributesClient {
    send: SQSClient['send'];
}

const ATTRIBUTE_NAMES = [
    'ApproximateNumberOfMessages',
    'ApproximateNumberOfMessagesNotVisible',
    'ApproximateNumberOfMessagesDelayed',
] as const;

async function fetchDepth(client: QueueAttributesClient, queueUrl: string): Promise<QueueDepth> {
    const cmd = new GetQueueAttributesCommand({
        QueueUrl: queueUrl,
        AttributeNames: [...ATTRIBUTE_NAMES],
    });
    const response = (await client.send(cmd as never)) as {
        Attributes?: Record<string, string | undefined>;
    };
    const attrs = response.Attributes ?? {};
    return {
        approximate: safeInt(attrs['ApproximateNumberOfMessages']),
        inFlight: safeInt(attrs['ApproximateNumberOfMessagesNotVisible']),
        delayed: safeInt(attrs['ApproximateNumberOfMessagesDelayed']),
    };
}

function safeInt(value: string | undefined): number {
    if (value == null) return 0;
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? n : 0;
}

/**
 * Read current depth for a queue (and optional DLQ) in a single call.
 *
 * Throws on the primary queue fetch so alarms don't quietly go green.
 * Swallows DLQ fetch failures and returns `null` for that side so a DLQ
 * outage does not mask the primary queue signal.
 */
export async function getQueueDepth(
    client: QueueAttributesClient,
    opts: GetQueueDepthOptions,
): Promise<QueueDepthSnapshot> {
    const primary = await fetchDepth(client, opts.primaryQueueUrl);
    let dlq: QueueDepth | null = null;
    if (opts.dlqUrl) {
        try {
            dlq = await fetchDepth(client, opts.dlqUrl);
        } catch {
            dlq = null;
        }
    }
    return { primary, dlq };
}

/**
 * Returns true when any threshold is breached. The caller is responsible
 * for logging or alerting — this fn stays pure so it's trivially testable.
 */
export function exceedsThreshold(
    snapshot: QueueDepthSnapshot,
    thresholds: {
        /** Alert if `primary.approximate + primary.inFlight >= backlog`. */
        primaryBacklog?: number;
        /** Alert if `dlq.approximate >= dlqMessages`. */
        dlqMessages?: number;
    },
): { breached: boolean; reasons: string[] } {
    const reasons: string[] = [];
    const { primary, dlq } = snapshot;
    if (thresholds.primaryBacklog != null) {
        const backlog = primary.approximate + primary.inFlight;
        if (backlog >= thresholds.primaryBacklog) {
            reasons.push(
                `primary backlog ${backlog} >= threshold ${thresholds.primaryBacklog}`,
            );
        }
    }
    if (thresholds.dlqMessages != null && dlq) {
        if (dlq.approximate >= thresholds.dlqMessages) {
            reasons.push(
                `dlq depth ${dlq.approximate} >= threshold ${thresholds.dlqMessages}`,
            );
        }
    }
    return { breached: reasons.length > 0, reasons };
}
