interface AlertBannerProps {
    message: string;
    onDismiss?: () => void;
}

export function AlertBanner({ message, onDismiss }: AlertBannerProps) {
    return (
        <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg bg-danger/10 border border-danger/30 px-4 py-3 text-sm text-danger"
        >
            <span className="font-medium">{message}</span>
            {onDismiss && (
                <button
                    type="button"
                    aria-label="Dismiss alert"
                    onClick={onDismiss}
                    className="ml-auto shrink-0 text-danger/70 hover:text-danger focus:outline-none"
                >
                    ✕
                </button>
            )}
        </div>
    );
}
