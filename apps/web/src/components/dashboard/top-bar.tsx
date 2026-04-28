import {
    Button,
    Avatar,
    Badge,
    Dropdown,
    Header,
    Input,
    Label,
    Separator,
} from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { Bell, LogOut, Search, Settings, UserRound } from 'lucide-react'
import { useAuth } from '#/features/auth'

function getInitials(name: string | undefined, email: string): string {
    if (name && name.trim().length > 0) {
        const parts = name.trim().split(/\s+/)
        const first = parts[0]?.[0] ?? ''
        const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : ''
        return (first + last).toUpperCase() || email[0]!.toUpperCase()
    }
    return email.slice(0, 2).toUpperCase()
}

export function DashboardTopBar() {
    const { user, tenantContext, logout } = useAuth()
    const navigate = useNavigate()

    if (!user) return null

    const displayName = user.name?.trim() ? user.name : user.email.split('@')[0]!
    const initials = getInitials(user.name, user.email)

    return (
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-border bg-background/95 px-4 backdrop-blur">
            {/* Search */}
            <div className="flex min-w-0 flex-1 items-center">
                <div className="relative w-full max-w-[320px] min-w-0">
                    <Search
                        className="pointer-events-none absolute left-4 top-1/2 z-10 size-4 -translate-y-1/2 text-muted"
                        aria-hidden
                    />
                    <Input
                        aria-label="Search workspace"
                        placeholder="Search"
                        variant="secondary"
                        className="h-10 w-full pl-10 pr-16"
                    />
                    <div className="pointer-events-none absolute right-3 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1 rounded-full border border-border bg-background px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                        <span>cmd</span>
                        <span>K</span>
                    </div>
                </div>
            </div>

            {/* Right controls */}
            <div className="flex shrink-0 items-center gap-2">
                {/* Notifications */}
                <Dropdown>
                    <Dropdown.Trigger>
                        <Badge.Anchor>
                            <Button
                                isIconOnly
                                aria-label="Open notifications"
                                className="relative h-10 w-10 min-w-10 rounded-full border border-border bg-surface text-foreground hover:bg-surface-secondary"
                                variant="ghost"
                            >
                                <Bell className="size-4" />
                                <Badge color="danger" size="sm" placement="top-right">
                                    3
                                </Badge>
                            </Button>
                        </Badge.Anchor>
                    </Dropdown.Trigger>
                    <Dropdown.Popover className="min-w-[340px]">
                        <div className="flex items-center justify-between px-3 pt-3 pb-2">
                            <p className="text-sm font-semibold text-foreground">
                                Notifications
                            </p>
                            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
                                3 new
                            </span>
                        </div>
                        <Separator />
                        <Dropdown.Menu>
                            <Dropdown.Section>
                                <Header>Today</Header>
                                <Dropdown.Item
                                    id="notif-popia"
                                    textValue="POPIA audit export ready"
                                >
                                    <div className="flex flex-col gap-0.5 py-1">
                                        <Label>POPIA audit export ready</Label>
                                        <span className="text-xs text-muted">
                                            Q1 2026 report available for download · 2m ago
                                        </span>
                                    </div>
                                </Dropdown.Item>
                                <Dropdown.Item id="notif-payment" textValue="Payment received">
                                    <div className="flex flex-col gap-0.5 py-1">
                                        <Label>Payment received · R 12 480.00</Label>
                                        <span className="text-xs text-muted">
                                            Standard Bank EFT · 24m ago
                                        </span>
                                    </div>
                                </Dropdown.Item>
                                <Dropdown.Item
                                    id="notif-workflow"
                                    textValue="Workflow completed"
                                >
                                    <div className="flex flex-col gap-0.5 py-1">
                                        <Label>Onboarding workflow completed</Label>
                                        <span className="text-xs text-muted">
                                            Tenant · Sasol Secunda · 1h ago
                                        </span>
                                    </div>
                                </Dropdown.Item>
                            </Dropdown.Section>
                            <Separator />
                            <Dropdown.Item
                                id="notif-view-all"
                                textValue="View all notifications"
                            >
                                <Label className="w-full text-center text-accent">
                                    View all notifications
                                </Label>
                            </Dropdown.Item>
                        </Dropdown.Menu>
                    </Dropdown.Popover>
                </Dropdown>

                {/* Avatar menu */}
                <Dropdown>
                    <Dropdown.Trigger>
                        <Button
                            isIconOnly
                            aria-label="Open account menu"
                            className="h-10 w-10 min-w-10 rounded-full border border-border bg-surface p-0 hover:bg-surface-secondary"
                            variant="ghost"
                        >
                            <Avatar size="sm">
                                <Avatar.Fallback className="bg-black text-white">
                                    {initials}
                                </Avatar.Fallback>
                            </Avatar>
                        </Button>
                    </Dropdown.Trigger>
                    <Dropdown.Popover className="min-w-[260px]">
                        <div className="px-3 pt-3 pb-2">
                            <div className="flex items-center gap-3">
                                <Avatar size="md">
                                    <Avatar.Fallback className="bg-black text-white">
                                        {initials}
                                    </Avatar.Fallback>
                                </Avatar>
                                <div className="flex min-w-0 flex-col">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                        {displayName}
                                    </p>
                                    <p className="truncate text-xs text-muted">{user.email}</p>
                                    {tenantContext ? (
                                        <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.14em] text-muted">
                                            {tenantContext.name} · {tenantContext.role}
                                        </p>
                                    ) : null}
                                </div>
                            </div>
                        </div>
                        <Separator />
                        <Dropdown.Menu
                            onAction={(key) => {
                                if (key === 'logout') {
                                    void logout()
                                    return
                                }
                                if (key === 'profile') {
                                    void navigate({ to: '/dashboard' })
                                    return
                                }
                                if (key === 'settings') {
                                    void navigate({ to: '/settings' })
                                }
                            }}
                        >
                            <Dropdown.Item id="profile" textValue="Profile">
                                <UserRound className="size-4 shrink-0 text-muted" />
                                <Label>Profile</Label>
                            </Dropdown.Item>
                            <Dropdown.Item id="settings" textValue="Settings">
                                <Settings className="size-4 shrink-0 text-muted" />
                                <Label>Workspace settings</Label>
                            </Dropdown.Item>
                            <Separator />
                            <Dropdown.Item id="logout" textValue="Sign out" variant="danger">
                                <LogOut className="size-4 shrink-0 text-danger" />
                                <Label>Sign out</Label>
                            </Dropdown.Item>
                        </Dropdown.Menu>
                    </Dropdown.Popover>
                </Dropdown>
            </div>
        </header>
    )
}
