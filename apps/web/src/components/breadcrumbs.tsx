import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';

/**
 * Controlled breadcrumb component.
 *
 * Kept intentionally "dumb" — callers pass in the trail explicitly so that
 * dynamic labels (workflow name, run id, collection name, etc.) can be
 * rendered from the data the page already holds, without reaching into the
 * router match tree.
 */

export interface BreadcrumbItem {
    label: string;
    /** Target route. Omit on the last item to render it as the current page. */
    to?: string;
    /** Path params object passed through to the TanStack Router `<Link />`. */
    params?: Record<string, string>;
    /** Search params object passed through to the TanStack Router `<Link />`. */
    search?: Record<string, unknown>;
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
    if (items.length === 0) return null;

    return (
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
            <ol className="flex flex-wrap items-center gap-1.5">
                {items.map((item, index) => {
                    const isLast = index === items.length - 1;
                    return (
                        <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
                            {index > 0 ? (
                                <ChevronRight className="size-3.5 text-muted/70" aria-hidden />
                            ) : null}
                            {isLast || !item.to ? (
                                <span
                                    aria-current={isLast ? 'page' : undefined}
                                    className="font-medium text-foreground"
                                >
                                    {item.label}
                                </span>
                            ) : (
                                <Link
                                    // Cast is required because TanStack Router's `<Link />`
                                    // has highly specific per-route param/search types;
                                    // the controlled breadcrumb API accepts the generic
                                    // shape and lets the consumer ensure correctness.
                                    to={item.to as never}
                                    params={item.params as never}
                                    search={item.search as never}
                                    className="transition-colors hover:text-foreground"
                                >
                                    {item.label}
                                </Link>
                            )}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
