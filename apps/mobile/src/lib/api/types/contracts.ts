export interface ApiErrorPayload {
    error?: string;
    message?: string;
    code?: string;
    requestId?: string;
}

export interface ApiRequestOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    signal?: AbortSignal;
}

export interface AuthUser {
    id: string;
    email: string;
    name?: string;
}

export interface TenantContext {
    tenantDbName: string;
    externalOrgId: string;
    name: string;
    role: string;
}

export interface LoginInput {
    email: string;
    password: string;
}

export interface RegisterInput {
    email: string;
    password: string;
    name?: string;
}

export interface ForgotPasswordInput {
    email: string;
}

export interface ResetPasswordInput {
    token: string;
    password: string;
}

export interface LoginResponse {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
    tenantContext: TenantContext;
}

export interface RegisterResponse extends LoginResponse { }

export interface RefreshResponse {
    accessToken: string;
    refreshToken: string;
    tenantContext: TenantContext;
}

export interface MeResponse {
    user: AuthUser;
    tenantContext: TenantContext;
}

export interface MessageResponse {
    message: string;
}
