export { getSQSClient, closeSQSClient } from './client.js';
export { sendWorkflowStepMessage, sendWorkflowStepMessagesBatch } from './producer.js';
export { sendTriggerMessage } from './trigger-producer.js';
export { receiveTriggerMessages, deleteTriggerMessage } from './trigger-consumer.js';
export type { ReceivedTriggerMessage, ReceiveTriggerOptions } from './trigger-consumer.js';
export { getQueueDepth, exceedsThreshold } from './queue-metrics.js';
export type {
    QueueDepth,
    QueueDepthSnapshot,
    GetQueueDepthOptions,
    QueueAttributesClient,
} from './queue-metrics.js';
export type {
    WorkflowStepMessage,
    SQSWorkflowMessage,
    TriggerQueueMessage,
    TriggerMessageKind,
    TriggerMessageEventType,
} from './types.js';
