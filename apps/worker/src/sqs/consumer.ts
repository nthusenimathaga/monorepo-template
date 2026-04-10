import {
    ReceiveMessageCommand,
    DeleteMessageCommand,
} from '@aws-sdk/client-sqs';
import { getSQSClient } from '@neon-monorepo/sqs';
import { controlSchema } from '@neon-monorepo/db';
import type { createControlDb } from '@neon-monorepo/db';
import { eq } from 'drizzle-orm';
import { decrypt } from '../utils/encryption.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';
import type { WorkflowStepMessage } from '@neon-monorepo/sqs';

/**
 * Long-poll SQS for workflow step messages
 */
export async function pollWorkflowMessages(
    onMessage: (message: WorkflowStepMessage) => Promise<void>,
): Promise<void> {
    const client = getSQSClient(env.aws.region);

    while (true) {
        try {
            logger.debug('Polling SQS for workflow messages');

            const command = new ReceiveMessageCommand({
                QueueUrl: env.sqs.workflowQueueUrl,
                MaxNumberOfMessages: 10,
                WaitTimeSeconds: Math.ceil(env.worker.pollIntervalMs / 1000),
                import {
                    ReceiveMessageCommand,
                    DeleteMessageCommand,
                } from '@aws-sdk/client-sqs';
                import { getSQSClient } from '@neon-monorepo/sqs';
                import { controlSchema } from '@neon-monorepo/db';
                import type { createControlDb } from '@neon-monorepo/db';
                import { eq } from 'drizzle-orm';
                import { decrypt } from '../utils/encryption.js';
                import { logger } from '../config/logger.js';
                import { env } from '../config/env.js';
                import type { WorkflowStepMessage } from '@neon-monorepo/sqs';
                import type { TenantConcurrencyLimiter } from '../utils/tenant-concurrency.js';

                /**
                 * Long-poll SQS for workflow step messages and process them concurrently.
                 */
                export async function pollWorkflowMessages(
                    onMessage: (message: WorkflowStepMessage) => Promise<void>,
                    concurrencyLimiter: TenantConcurrencyLimiter,
                ): Promise<void> {
                    const client = getSQSClient(env.aws.region);

                    while (true) {
                        try {
                            logger.debug('Polling SQS for workflow messages');

                            const command = new ReceiveMessageCommand({
                                QueueUrl: env.sqs.workflowQueueUrl,
                                MaxNumberOfMessages: 10,
                                WaitTimeSeconds: Math.ceil(env.worker.pollIntervalMs / 1000),
                                MessageAttributeNames: ['All'],
                            });

                            const response = await client.send(command);

                            if (!response.Messages || response.Messages.length === 0) {
                                logger.debug('No messages received');
                                continue;
                            }

                            logger.info({ count: response.Messages.length }, 'Received messages from SQS');

                            // Process all messages concurrently
                            await Promise.all(
                                response.Messages.map(async (sqsMessage) => {
                                    if (!sqsMessage.Body || !sqsMessage.ReceiptHandle) {
                                        logger.warn({ messageId: sqsMessage.MessageId }, 'Invalid message structure');
                                        return;
                                    }

                                    let message: WorkflowStepMessage;
                                    try {
                                        message = JSON.parse(sqsMessage.Body) as WorkflowStepMessage;
                                    } catch {
                                        logger.warn({ messageId: sqsMessage.MessageId }, 'Failed to parse message body');
                                        return;
                                    }

                                    // Per-tenant fairness: skip if tenant is at concurrency cap
                                    if (!concurrencyLimiter.canProcess(message.tenantId)) {
                                        logger.warn(
                                            { tenantId: message.tenantId, inFlight: concurrencyLimiter.getInFlight(message.tenantId) },
                                            'Tenant at concurrency limit — leaving message for next poll',
                                        );
                                        return;
                                    }

                                    concurrencyLimiter.acquire(message.tenantId);
                                    try {
                                        logger.info(
                                            { messageId: sqsMessage.MessageId, workflowRunId: message.workflowRunId, stepKey: message.stepKey },
                                            'Processing workflow message',
                                        );

                                        await onMessage(message);

                                        const deleteCmd = new DeleteMessageCommand({
                                            QueueUrl: env.sqs.workflowQueueUrl,
                                            ReceiptHandle: sqsMessage.ReceiptHandle,
                                        });
                                        await client.send(deleteCmd);

                                        logger.info({ messageId: sqsMessage.MessageId }, 'Message processed and deleted');
                                    } catch (error) {
                                        logger.error(
                                            { messageId: sqsMessage.MessageId, error },
                                            'Failed to process message, will retry',
                                        );
                                        // Leave message in queue for retry (SQS moves to DLQ after max receives)
                                    } finally {
                                        concurrencyLimiter.release(message.tenantId);
                                    }
                                }),
                            );
                        } catch (error) {
                            logger.error({ error }, 'Error polling SQS');
                            await new Promise((resolve) => setTimeout(resolve, 5000));
                        }
                    }
                }

                /**
                 * Poll the DLQ once and return all messages found (non-blocking, no long-poll).
                 */
                export async function pollDlqMessages(): Promise<Array<{ message: WorkflowStepMessage; receiptHandle: string }>> {
                    if (!env.sqs.workflowDlqUrl) {
                        return [];
                    }

                    const client = getSQSClient(env.aws.region);

                    const command = new ReceiveMessageCommand({
                        QueueUrl: env.sqs.workflowDlqUrl,
                        MaxNumberOfMessages: 10,
                        WaitTimeSeconds: 0, // non-blocking
                        MessageAttributeNames: ['All'],
                    });

                    const response = await client.send(command);
                    if (!response.Messages?.length) return [];

                    const results: Array<{ message: WorkflowStepMessage; receiptHandle: string }> = [];

                    for (const sqsMessage of response.Messages) {
                        if (!sqsMessage.Body || !sqsMessage.ReceiptHandle) continue;
                        try {
                            const message = JSON.parse(sqsMessage.Body) as WorkflowStepMessage;
                            results.push({ message, receiptHandle: sqsMessage.ReceiptHandle });
                        } catch {
                            logger.warn({ messageId: sqsMessage.MessageId }, 'Failed to parse DLQ message body — skipping');
                        }
                    }

                    return results;
                }

                export async function deleteDlqMessage(receiptHandle: string): Promise<void> {
                    if (!env.sqs.workflowDlqUrl) return;
                    const client = getSQSClient(env.aws.region);
                    await client.send(new DeleteMessageCommand({ QueueUrl: env.sqs.workflowDlqUrl, ReceiptHandle: receiptHandle }));
                }
