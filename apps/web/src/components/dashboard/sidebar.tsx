import { Button, Separator } from '@heroui/react'
import { Link, useLocation } from '@tanstack/react-router'
import {
    BarChart3,
    CreditCard,
    Database,
    LayoutDashboard,
    LifeBuoy,
    Plug,
    Settings,
    ShieldCheck,
    Users2,
    Workflow,
} from 'lucide-react'
import { env } from '#/config/env'
import { usePermissions } from '#/features/auth/model/use-permissions'

type NavItem = {
    to: string
    label: string
    icon: React.ComponentType<{ className?: string; size?: number }>
    permission?: string
}

const primaryNav: Array<NavItem> = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
    {
        to: '/automations',
        label: 'Automations',
        icon: Workflow,
        permission: 'workflows:read',
    },
    {
        to: '/tables',
        label: 'Tables',
        icon: Database,
        permission: 'collections:read',
    },
    {
        to: '/integrations',
        label: 'Integrations',
        icon: Plug,
        permission: 'secrets:read',
    },
    {
        to: '/settings',
        label: 'Settings',
        icon: Settings,
        permission: 'tenant:settings:read',
    },
]

const workspaceNav: Array<NavItem> = [
    { to: '/dashboard', label: 'Analytics', icon: BarChart3 },
    { to: '/dashboard', label: 'Team', icon: Users2 },
    { to: '/dashboard', label: 'Billing', icon: CreditCard },
    { to: '/dashboard', label: 'Compliance', icon: ShieldCheck },
]

const bottomNav: Array<NavItem> = [
    { to: '/dashboard', label: 'Settings', icon: Settings },
    { to: '/dashboard', label: 'Support', icon: LifeBuoy },
]

function SidebarLink({ item, active }: { item: NavItem; active: boolean }) {
    const Icon = item.icon

    return (
        <Link
            to={item.to}
            className={[
                'group flex items-center gap-3 px-3 py-2 text-sm font-medium transition-colors',
                active
                    ? 'bg-black text-white'
                    : 'text-foreground hover:bg-surface-secondary',
            ].join(' ')}
        >
            <Icon
                className={
                    active ? 'text-white' : 'text-muted group-hover:text-foreground'
                }
                size={18}
            />
            <span className="truncate">{item.label}</span>
        </Link>
    )
}

function SidebarSectionLabel({ children }: { children: React.ReactNode }) {
    return (
        <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            {children}
        </p>
    )
}

export function DashboardSidebar() {
    const location = useLocation()
    const pathname = location.pathname
    const { has } = usePermissions()

    const visiblePrimaryNav = primaryNav.filter(
        (item) => !item.permission || has(item.permission),
    )

    const isActive = (to: string) => {
        if (to === '/dashboard') return pathname === '/dashboard'
        return pathname === to || pathname.startsWith(`${to}/`)
    }

    return (
        <aside
            aria-label="Primary navigation"
            className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-border bg-surface lg:flex"
        >
            {/* Brand */}
            <div className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-5">
                <img
                    src="/bms-logo.png"
                    alt="BMS Core"
                    className="h-9 w-9 shrink-0 object-contain"
                />
                <div className="flex flex-col leading-tight">
                    <span className="font-display text-sm font-extrabold tracking-tight text-foreground">
                        BMS Core
                    </span>
                </div>
            </div>

            {/* Navigation (non-scrolling, user requested fixed-float sidebar that does not scroll) */}
            <nav className="flex flex-1 flex-col gap-6 overflow-hidden px-3 py-5">
                <div className="flex flex-col gap-1">
                    <SidebarSectionLabel>Platform</SidebarSectionLabel>
                    {visiblePrimaryNav.map((item) => (
                        <SidebarLink
                            key={item.label}
                            item={item}
                            active={isActive(item.to)}
                        />
                    ))}
                </div>

                {env.enableStubNav ? (
                    <div className="flex flex-col gap-1">
                        <SidebarSectionLabel>Workspace</SidebarSectionLabel>
                        {workspaceNav.map((item) => (
                            <SidebarLink key={item.label} item={item} active={false} />
                        ))}
                    </div>
                ) : null}

                {env.enableStubNav ? (
                    <div className="mt-auto flex flex-col gap-1">
                        <Separator className="mb-3" />
                        {bottomNav.map((item) => (
                            <SidebarLink key={item.label} item={item} active={false} />
                        ))}
                    </div>
                ) : null}
            </nav>

            {/* Upgrade / Tenant card */}
            <div className="shrink-0 border-t border-border p-4">
                <div className="flex flex-col gap-2 bg-surface-secondary p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                        Growth plan
                    </p>
                    <p className="text-sm font-medium leading-5 text-foreground">
                        Unlock unlimited automations and POPIA audit exports.
                    </p>
                    <Button size="sm" variant="primary" className="mt-1 w-full">
                        Upgrade
                    </Button>
                </div>
            </div>
        </aside>
    )
}
