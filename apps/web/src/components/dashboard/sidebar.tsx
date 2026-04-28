import { Button, Tooltip } from '@heroui/react'
import { Link, useLocation } from '@tanstack/react-router'
import {
    BarChart3,
    CreditCard,
    Database,
    LayoutDashboard,
    LifeBuoy,
    LogOut,
    Plug,
    Settings,
    ShieldCheck,
    Users2,
    Workflow,
} from 'lucide-react'
import { env } from '#/config/env'
import { useAuth } from '#/features/auth'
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
        <Tooltip delay={0}>
            <Link
                to={item.to}
                aria-label={item.label}
                className={[
                    'group flex h-11 w-11 items-center justify-center rounded-xl transition-colors',
                    active
                        ? 'bg-white text-black'
                        : 'text-white/60 hover:bg-white/10 hover:text-white',
                ].join(' ')}
            >
                <Icon size={20} />
            </Link>
            <Tooltip.Content placement="right" showArrow>
                <Tooltip.Arrow />
                <p>{item.label}</p>
            </Tooltip.Content>
        </Tooltip>
    )
}

export function DashboardSidebar() {
    const location = useLocation()
    const pathname = location.pathname
    const { has } = usePermissions()
    const { logout } = useAuth()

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
            className="fixed inset-y-0 left-0 z-40 hidden w-20 flex-col border-r border-white/10 bg-neutral-950 lg:flex"
        >
            {/* Brand */}
            <div className="flex h-16 shrink-0 items-center justify-center border-b border-white/10">
                <div
                    aria-label="BMS Core"
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500 text-lg font-extrabold text-white"
                >
                    B
                </div>
            </div>

            {/* Navigation (non-scrolling, user requested fixed-float sidebar that does not scroll) */}
            <nav className="flex flex-1 flex-col items-center gap-6 overflow-hidden py-5">
                <div className="flex flex-col items-center gap-2">
                    {visiblePrimaryNav.map((item) => (
                        <SidebarLink
                            key={item.label}
                            item={item}
                            active={isActive(item.to)}
                        />
                    ))}
                </div>

                {env.enableStubNav ? (
                    <div className="flex flex-col items-center gap-2">
                        {workspaceNav.map((item) => (
                            <SidebarLink key={item.label} item={item} active={false} />
                        ))}
                    </div>
                ) : null}

                {env.enableStubNav ? (
                    <div className="mt-auto flex flex-col items-center gap-2">
                        {bottomNav.map((item) => (
                            <SidebarLink key={item.label} item={item} active={false} />
                        ))}
                    </div>
                ) : null}
            </nav>

            <div className="flex shrink-0 justify-center border-t border-white/10 py-4">
                <Tooltip delay={0}>
                    <Button
                        isIconOnly
                        aria-label="Sign out"
                        className="h-11 w-11 min-w-11 rounded-xl text-white/60 hover:bg-white/10 hover:text-white"
                        variant="ghost"
                        onPress={() => void logout()}
                    >
                        <LogOut className="size-5" />
                    </Button>
                    <Tooltip.Content placement="right" showArrow>
                        <Tooltip.Arrow />
                        <p>Sign out</p>
                    </Tooltip.Content>
                </Tooltip>
            </div>
        </aside>
    )
}
