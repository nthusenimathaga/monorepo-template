import React from 'react';

interface ErrorBoundaryProps {
    children: React.ReactNode;
    /** Custom fallback UI. Defaults to a simple inline error message. */
    fallback?: React.ReactNode;
}

interface ErrorBoundaryState {
    hasError: boolean;
    error: Error | null;
}

/**
 * Generic React error boundary that catches unhandled render errors in the
 * subtree and shows a fallback UI instead of crashing the whole page.
 *
 * Usage:
 *   <ErrorBoundary>
 *     <MyFeatureComponent />
 *   </ErrorBoundary>
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
    state: ErrorBoundaryState = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): ErrorBoundaryState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        // In production this would go to your error-tracking service.
        console.error('[ErrorBoundary]', error, info.componentStack);
    }

    handleRetry = () => {
        this.setState({ hasError: false, error: null });
    };

    render() {
        if (this.state.hasError) {
            if (this.props.fallback) {
                return this.props.fallback;
            }

            return (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-danger/20 bg-danger/5 p-8 text-center">
                    <p className="text-sm font-medium text-danger">
                        Something went wrong loading this section.
                    </p>
                    <button
                        onClick={this.handleRetry}
                        className="text-xs text-muted underline hover:text-foreground"
                    >
                        Try again
                    </button>
                </div>
            );
        }

        return this.props.children;
    }
}
