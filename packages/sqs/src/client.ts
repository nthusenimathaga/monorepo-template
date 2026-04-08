import { SQSClient } from '@aws-sdk/client-sqs';

let sqsClient: SQSClient | null = null;

/**
 * Get or create SQS client singleton
 */
export function getSQSClient(region?: string): SQSClient {
    if (!sqsClient) {
        sqsClient = new SQSClient({
            region: region || process.env['AWS_REGION'] || 'us-east-1',
            ...(process.env['AWS_ACCESS_KEY_ID'] && process.env['AWS_SECRET_ACCESS_KEY']
                ? {
                    credentials: {
                        accessKeyId: process.env['AWS_ACCESS_KEY_ID'],
                        secretAccessKey: process.env['AWS_SECRET_ACCESS_KEY'],
                    },
                }
                : {}),
        });
    }
    return sqsClient;
}

/**
 * Close SQS client
 */
export async function closeSQSClient(): Promise<void> {
    if (sqsClient) {
        await sqsClient.destroy();
        sqsClient = null;
    }
}
