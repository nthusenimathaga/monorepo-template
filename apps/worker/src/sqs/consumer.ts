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
                MessageAttributeNames: ['All'],
            });

            const response = await client.send(command);

            if (!response.Messages || response.Messages.length === 0) {
                logger.debug('No messages received');
                continue;
            }

            logger.info({ count: response.Messages.length }, 'Received messages from SQS');

            // Process each message
            for (const sqsMessage of response.Messages) {
                if (!sqsMessage.Body || !sqsMessage.ReceiptHandle) {
                    logger.warn({ messageId: sqsMessage.MessageId }, 'Invalid message structure');
                    continue;
                }

                try {
                    const message = JSON.parse(sqsMessage.Body) as WorkflowStepMessage;
                    logger.info(
                        {
                            messageId: sqsMessage.MessageId,
                            workflowRunId: message.workflowRunId,
                            stepKey: message.stepKey,
                        },
                        'Processing workflow message',
                    );

                    // Call the message handler
                    await onMessage(message);

                    // Delete message from queue on success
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
                    // Leave message in queue for retry (SQS will move to DLQ after max receives)
                }
            }
        } catch (error) {
            logger.error({ error }, 'Error polling SQS');
            // Wait before retrying
            await new Promise((resolve) => setTimeout(resolve, 5000));
        }
    }
}

/**
 * Look up tenant connection string from control DB and decrypt it.
 * Returns null if tenant project not found or connection string is missing.
 */
export async function getDecryptedTenantConnString(
    controlDb: ReturnType<typeof createControlDb>,
    tenantId: string,
): Promise<string | null> {
    const [project] = await controlDb
        .select({
            encryptedConnString: controlSchema.tenantProjects.encryptedConnString,
            connStringIv: controlSchema.tenantProjects.connStringIv,
            connStringTag: controlSchema.tenantProjects.connStringTag,
        })
        .from(controlSchema.tenantProjects)
        .where(eq(controlSchema.tenantProjects.tenantId, tenantId))
        .limit(1);

    if (!project?.encryptedConnString || !project.connStringIv || !project.connStringTag) {
        logger.warn({ tenantId }, 'Tenant project or connection string not found in control DB');
        return null;
    }

    return decrypt(project.encryptedConnString, project.connStringIv, project.connStringTag);
}
