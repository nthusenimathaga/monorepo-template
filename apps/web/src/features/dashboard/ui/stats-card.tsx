import { Card } from '@heroui/react';

interface StatsCardProps {
    label: string;
    value: string | number;
    subLabel?: string;
    isHighlight?: boolean;
    isDanger?: boolean;
    isWarning?: boolean;
}

export function StatsCard({
    label,
    value,
    subLabel,
    isHighlight = false,
    isDanger = false,
    isWarning = false,
}: StatsCardProps) {
    let colorClass = 'text-foreground';
    if (isDanger) {
        colorClass = 'text-danger';
    } else if (isWarning) {
        colorClass = 'text-warning';
    } else if (isHighlight) {
        colorClass = 'text-success';
    }

    return (
        <Card className="p-4 flex flex-col gap-1">
            <span className="text-xs text-foreground-500 uppercase tracking-wide">{label}</span>
            <span className={`text-3xl font-bold ${colorClass}`}>{value}</span>
            {subLabel && <span className="text-xs text-foreground-400">{subLabel}</span>}
        </Card>
    );
}
