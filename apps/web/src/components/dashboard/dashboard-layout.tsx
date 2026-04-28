import { DashboardSidebar } from './sidebar';
import { DashboardTopBar } from './top-bar';

export function DashboardLayout({
    children,
    noPadding = false,
}: {
    children: React.ReactNode;
    noPadding?: boolean;
}) {
    return (
        <div className="min-h-screen bg-background">
            <DashboardSidebar />
            <div className="flex h-screen min-h-0 flex-col lg:pl-64">
                <DashboardTopBar />
                <main
                    className={[
                        'flex min-h-0 flex-1 flex-col',
                        noPadding ? 'p-0' : 'px-4 py-6 sm:px-6 lg:px-8',
                    ].join(' ')}
                >
                    {children}
                </main>
            </div>
        </div>
    );
}
