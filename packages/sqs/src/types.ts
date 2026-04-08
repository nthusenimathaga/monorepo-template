/**
 * Message sent to SQS for workflow step execution
 */
export interface WorkflowStepMessage {
    tenantId: string;
    workflowRunId: string;
    stepKey: string;
    stepType: string;
    attempt: number;
    context: Record<string, unknown>;
    delaySeconds?: number;
}

/**
 * SQS message attributes and body wrapper
 */
export interface SQSWorkflowMessage {
    body: string; // JSON stringified WorkflowStepMessage
    messageAttributes?: {
        tenantId: { DataType: 'String'; StringValue: string };
        workflowRunId: { DataType: 'String'; StringValue: string };
    };
}
