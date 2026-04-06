import { Card } from '@heroui/react';

export function AuthCard({
    title,
    subtitle,
    children,
}: {
    title: string;
    subtitle: string;
    children: React.ReactNode;
}) {
    return (
        <Card className="mx-auto w-full max-w-md border border-border/60 bg-surface p-6">
            <Card.Header className="pb-0">
                <Card.Title className="font-heading text-4xl font-bold leading-tight text-foreground">
                    {title}
                </Card.Title>
                <Card.Description className="text-sm uppercase tracking-[0.2em] text-muted">
                    {subtitle}
                </Card.Description>
            </Card.Header>
            <Card.Content className="pt-6">{children}</Card.Content>
        </Card>
    );
}
