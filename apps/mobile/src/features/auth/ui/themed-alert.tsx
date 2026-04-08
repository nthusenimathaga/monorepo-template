import type { ReactNode } from 'react';
import { Alert } from 'heroui-native';

type ThemedAlertStatus = 'danger' | 'success' | 'warning';

const toneStyles: Record<ThemedAlertStatus, { container: string; description: string }> = {
    danger: {
        container: 'border border-danger/20 bg-danger/8',
        description: 'text-danger',
    },
    success: {
        container: 'border border-success/20 bg-success/10',
        description: 'text-success',
    },
    warning: {
        container: 'border border-warning/20 bg-warning/10',
        description: 'text-warning',
    },
};

export function ThemedAlert({ status, title, description }: { status: ThemedAlertStatus; title: string; description: ReactNode }) {
    return (
        <Alert status={status} className={toneStyles[status].container}>
            <Alert.Content>
                <Alert.Title className="text-foreground">{title}</Alert.Title>
                <Alert.Description className={toneStyles[status].description}>{description}</Alert.Description>
            </Alert.Content>
        </Alert>
    );
}