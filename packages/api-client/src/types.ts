export interface AuthUser {
    id: string;
    email: string;
    name: string | null;
    lastActiveTenantId?: string | null;
    isActive?: boolean;
    createdAt?: string;
}

export interface TenantContext {
    tenantId: string;
    externalOrgId: string;
    name: string;
    slug: string;
    status: string;
    role: 'owner' | 'admin' | 'member';
    permissions: string[];
}

export interface RegisterInput {
    email: string;
    password: string;
    name?: string;
}

export interface LoginInput {
    email: string;
    password: string;
}

export interface LoginResponse {
    accessToken: string;
    refreshToken: string;
    user: AuthUser;
    tenantContext: TenantContext | null;
}

export interface RefreshResponse {
    accessToken: string;
    refreshToken: string;
    tenantContext: TenantContext | null;
}

export interface RegisterResponse {
    accessToken: string;
    refreshToken: string;
    user: AuthUser;
    tenantContext: TenantContext | null;
}

export interface MeResponse {
    user: AuthUser;
    tenantContext: TenantContext | null;
}

export interface ApiErrorPayload {
    error?: string;
    message?: string;
}

export interface ApiRequestOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    headers?: Record<string, string>;
    body?: unknown;
    signal?: AbortSignal;
}

export type FetchLike = typeof fetch;
