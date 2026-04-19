import { DashboardSidebar } from './sidebar';
import { DashboardTopBar } from './top-bar';

export function DashboardLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-screen bg-background">
            <DashboardSidebar />
            <div className="flex min-h-screen flex-col lg:pl-64">
                <DashboardTopBar />
                <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
            </div>
        </div>
    );
}
