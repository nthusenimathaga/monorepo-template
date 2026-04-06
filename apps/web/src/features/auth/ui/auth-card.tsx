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
        <section className="island-shell mx-auto w-full max-w-md border border-border/60 bg-surface/90 p-8 backdrop-blur-sm">
            <header className="mb-8 space-y-2">
                <h1 className="font-heading text-4xl font-bold leading-tight text-foreground">{title}</h1>
                <p className="text-sm uppercase tracking-[0.2em] text-muted">{subtitle}</p>
            </header>
            {children}
        </section>
    );
}
