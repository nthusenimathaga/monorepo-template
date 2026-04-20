import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { getSQSClient } from './client.js';
import type { TriggerQueueMessage } from './types.js';

/**
 * Publish a trigger-ingestion event to the dedicated SQS trigger queue.
 *
 * This queue is separate from the workflow step execution queue so ingestion
 * spikes (cron / webhook / record events) do not starve active workflow-step
 * processing.
 *
 * Tenant identity is carried via MessageAttributes so consumers can route
 * before parsing the body.
 */
export async function sendTriggerMessage(
    message: TriggerQueueMessage,
    queueUrl: string,
): Promise<string | undefined> {
    const client = getSQSClient();

    const command = new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify(message),
        MessageAttributes: {
            tenantId: {
                DataType: 'String',
                StringValue: message.tenantId,
            },
            kind: {
                DataType: 'String',
                StringValue: message.kind,
            },
            eventType: {
                DataType: 'String',
                StringValue: message.eventType,
            },
        },
    });

    const response = await client.send(command);
    return response.MessageId;
}
