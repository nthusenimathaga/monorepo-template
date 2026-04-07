import type { AuthUser, LoginInput, RegisterInput, TenantContext } from '../../../lib/api/types/contracts';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../../lib/api/core/client';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
    status: AuthStatus;
    user: AuthUser | null;
    tenantContext: TenantContext | null;
    login: (input: LoginInput) => Promise<void>;
    register: (input: RegisterInput) => Promise<void>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [status, setStatus] = useState<AuthStatus>('loading');
    const [user, setUser] = useState<AuthUser | null>(null);
    const [tenantContext, setTenantContext] = useState<TenantContext | null>(null);

    useEffect(() => {
        let mounted = true;

        const bootstrap = async () => {
            const hydrated = await apiClient.initializeSession();
            if (!mounted) {
                return;
            }

            if (!hydrated) {
                setStatus('unauthenticated');
                return;
            }

            try {
                const me = await apiClient.getMe();
                if (!mounted) {
                    return;
                }
                setUser(me);
                setTenantContext(apiClient.getTenantContext());
                setStatus('authenticated');
            } catch {
                if (!mounted) {
                    return;
                }
                setUser(null);
                setTenantContext(null);
                setStatus('unauthenticated');
            }
        };

        void bootstrap();

        return () => {
            mounted = false;
        };
    }, []);

    const login = useCallback(async (input: LoginInput) => {
        const nextUser = await apiClient.login(input);
        setUser(nextUser);
        setTenantContext(apiClient.getTenantContext());
        setStatus('authenticated');
    }, []);

    const register = useCallback(async (input: RegisterInput) => {
        const nextUser = await apiClient.register(input);
        setUser(nextUser);
        setTenantContext(apiClient.getTenantContext());
        setStatus('authenticated');
    }, []);

    const logout = useCallback(async () => {
        await apiClient.logout();
        setUser(null);
        setTenantContext(null);
        setStatus('unauthenticated');
    }, []);

    const value = useMemo<AuthContextValue>(
        () => ({ status, user, tenantContext, login, register, logout }),
        [status, user, tenantContext, login, register, logout],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuthContext must be used within AuthProvider');
    }

    return context;
}
