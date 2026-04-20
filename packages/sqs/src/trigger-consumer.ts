/**
 * Trigger queue consumer helpers.
 *
 * Wraps `ReceiveMessageCommand` / `DeleteMessageCommand` with a typed
 * contract for the workflow-trigger dispatcher. Kept in the shared `sqs`
 * package so consumers (apps/api worker) do not depend on
 * `@aws-sdk/client-sqs` directly.
 */

import {
    ReceiveMessageCommand,
    DeleteMessageCommand,
} from '@aws-sdk/client-sqs';
import { getSQSClient } from './client.js';
import type { TriggerQueueMessage } from './types.js';

export interface ReceivedTriggerMessage {
    body: TriggerQueueMessage;
    receiptHandle: string;
    messageId: string;
}

export interface ReceiveTriggerOptions {
    queueUrl: string;
    maxMessages?: number;
    waitTimeSeconds?: number;
}

export async function receiveTriggerMessages(
    opts: ReceiveTriggerOptions,
): Promise<ReceivedTriggerMessage[]> {
    const client = getSQSClient();
    const resp = await client.send(
        new ReceiveMessageCommand({
            QueueUrl: opts.queueUrl,
            MaxNumberOfMessages: Math.min(Math.max(opts.maxMessages ?? 10, 1), 10),
            WaitTimeSeconds: Math.min(Math.max(opts.waitTimeSeconds ?? 10, 0), 20),
            MessageAttributeNames: ['All'],
        }),
    );
    if (!resp.Messages || resp.Messages.length === 0) return [];

    const out: ReceivedTriggerMessage[] = [];
    for (const m of resp.Messages) {
        if (!m.Body || !m.ReceiptHandle || !m.MessageId) continue;
        try {
            out.push({
                body: JSON.parse(m.Body) as TriggerQueueMessage,
                receiptHandle: m.ReceiptHandle,
                messageId: m.MessageId,
            });
        } catch {
            // Malformed JSON — leave on the queue so DLQ policy handles it.
        }
    }
    return out;
}

export async function deleteTriggerMessage(queueUrl: string, receiptHandle: string): Promise<void> {
    const client = getSQSClient();
    await client.send(
        new DeleteMessageCommand({
            QueueUrl: queueUrl,
            ReceiptHandle: receiptHandle,
        }),
    );
}
