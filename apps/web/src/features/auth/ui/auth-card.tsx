import { Card } from '@heroui/react';
import { Lock } from 'lucide-react';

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
        <Card className="mx-auto w-full max-w-[360px] border border-border/80 bg-surface p-6 shadow-[0_18px_40px_rgba(17,24,39,0.12)]">
            <Card.Header className="pb-0 text-center">
                <div className="mx-auto mb-5 grid size-14 place-items-center bg-black text-white">
                    <Lock size={22} strokeWidth={2.2} />
                </div>
                <Card.Title className="text-center text-3xl font-display font-extrabold text-black capitalize tracking-tight">
                    {title}
                </Card.Title>
                <Card.Description className="mt-2 text-sm text-muted">
                    {subtitle}
                </Card.Description>
            </Card.Header>
            <Card.Content className="pt-6">{children}</Card.Content>
        </Card>
    );
}
