import { View, Text } from 'react-native';
import { Fragment, type ReactNode } from 'react';
import { usePermissions } from '../model/use-permissions';

interface RequirePermissionProps {
    perm?: string;
    all?: readonly string[];
    any?: readonly string[];
    children: ReactNode;
    fallback?: ReactNode;
}

/**
 * Renders `children` only when the current user satisfies the declared
 * permission requirement. Server-side RBAC remains authoritative.
 */
export function RequirePermission({
    perm,
    all,
    any,
    children,
    fallback = null,
}: RequirePermissionProps) {
    const { has, hasAll, hasAny } = usePermissions();

    const granted =
        (perm ? has(perm) : true) &&
        (all ? hasAll(all) : true) &&
        (any ? hasAny(any) : true);

    return <Fragment>{granted ? children : fallback}</Fragment>;
}

interface ForbiddenProps {
    message?: string;
}

/**
 * Mobile equivalent of the web Forbidden screen, for routes where the
 * authenticated user lacks the required permissions.
 */
export function Forbidden({ message }: ForbiddenProps) {
    return (
        <View className="flex-1 items-center justify-center bg-background px-6">
            <Text className="font-sans text-4xl font-extrabold text-muted/40">403</Text>
            <Text className="mt-4 text-center font-sans text-base font-semibold text-foreground">
                You don&rsquo;t have access to this page
            </Text>
            <Text className="mt-2 max-w-xs text-center font-sans text-sm text-muted">
                {message ??
                    'Your current role does not include the permissions required for this area. Ask an administrator if you need access.'}
            </Text>
        </View>
    );
}
