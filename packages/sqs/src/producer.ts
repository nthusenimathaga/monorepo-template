import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { getSQSClient } from './client.js';
import type { WorkflowStepMessage } from './types.js';

/**
 * Send a workflow step execution message to SQS
 * Standard fair queue with MessageGroupId = tenantId for tenant-level fairness
 */
export async function sendWorkflowStepMessage(
    message: WorkflowStepMessage,
    queueUrl: string,
) {
    const client = getSQSClient();

    const command = new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify(message),
        MessageGroupId: message.tenantId,
        MessageDeduplicationId: `${message.workflowRunId}-${message.stepKey}-${message.attempt ?? 1}`,
        ...(message.delaySeconds !== undefined ? { DelaySeconds: message.delaySeconds } : {}),
        MessageAttributes: {
            tenantId: {
                DataType: 'String',
                StringValue: message.tenantId,
            },
            workflowRunId: {
                DataType: 'String',
                StringValue: message.workflowRunId,
            },
            stepKey: {
                DataType: 'String',
                StringValue: message.stepKey,
            },
            stepType: {
                DataType: 'String',
                StringValue: message.stepType,
            },
        },
    });

    const response = await client.send(command);
    return response.MessageId;
}

/**
 * Send multiple workflow step messages in batch
 */
export async function sendWorkflowStepMessagesBatch(
    messages: WorkflowStepMessage[],
    queueUrl: string,
) {
    // SQS batch send has 10 message limit per request
    const batches = [];
    for (let i = 0; i < messages.length; i += 10) {
        batches.push(messages.slice(i, i + 10));
    }

    const results = await Promise.all(
        batches.map(async (batch) => {
            const client = getSQSClient();
            const { SendMessageBatchCommand } = await import('@aws-sdk/client-sqs');

            const command = new SendMessageBatchCommand({
                QueueUrl: queueUrl,
                Entries: batch.map((msg) => ({
                    Id: `${msg.workflowRunId}-${msg.stepKey}`,
                    MessageBody: JSON.stringify(msg),
                    MessageGroupId: msg.tenantId,
                    MessageDeduplicationId: `${msg.workflowRunId}-${msg.stepKey}-${msg.attempt ?? 1}`,
                    ...(msg.delaySeconds !== undefined ? { DelaySeconds: msg.delaySeconds } : {}),
                    MessageAttributes: {
                        tenantId: {
                            DataType: 'String',
                            StringValue: msg.tenantId,
                        },
                        workflowRunId: {
                            DataType: 'String',
                            StringValue: msg.workflowRunId,
                        },
                        stepKey: {
                            DataType: 'String',
                            StringValue: msg.stepKey,
                        },
                        stepType: {
                            DataType: 'String',
                            StringValue: msg.stepType,
                        },
                    },
                })),
            });

            return client.send(command);
        }),
    );

    const failed = results.flatMap((r) => r.Failed ?? []);
    if (failed.length > 0) {
        const preview = failed.slice(0, 3).map((f) => `${f.Id}:${f.Code}:${f.Message}`).join('; ');
        throw new Error(`SQS batch send failed for ${failed.length} message(s): ${preview}`);
    }

    return results.flatMap((r) => r.Successful?.map((s) => s.MessageId) ?? []);
}
