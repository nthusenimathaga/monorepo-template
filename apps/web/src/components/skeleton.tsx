/**
 * Simple skeleton / shimmer placeholder used while data is loading.
 * Accepts an optional className for sizing (e.g. "h-12 w-full").
 */
export function Skeleton({ className }: { className?: string }) {
    return (
        <div
            aria-hidden
            className={`animate-pulse rounded-xl bg-foreground-100 ${className ?? ''}`}
        />
    );
}
