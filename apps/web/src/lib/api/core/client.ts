import { ApiError, resolveErrorMessage } from './errors';
import { AuthApi } from '../auth/auth-api';
import { HttpClient, safeJson } from './http';
import type { TokenStore } from '../session/token-store';
import { webTokenStore } from '../session/token-store';
import type {
    ApiRequestOptions,
    AuthUser,
    ForgotPasswordInput,
    LoginInput,
    MessageResponse,
    RegisterInput,
    ResetPasswordInput,
    TenantContext,
} from '../types/contracts';
import { env } from '#/config/env';

export class ApiClient {
    private readonly http: HttpClient;
    private readonly authApi: AuthApi;
    private readonly tokenStore: TokenStore;

    private accessToken: string | null = null;
    private tenantContext: TenantContext | null = null;
    private refreshInFlight: Promise<boolean> | null = null;

    constructor(baseUrl: string, tokenStore: TokenStore) {
        this.http = new HttpClient(baseUrl);
        this.authApi = new AuthApi(this.http);
        this.tokenStore = tokenStore;
    }

    async initializeSession(): Promise<boolean> {
        // For web: cookie is sent automatically. For other runtimes: stored token is used as fallback.
        return this.refreshAccessToken();
    }

    async register(input: RegisterInput): Promise<AuthUser> {
        const result = await this.authApi.register(input);
        this.accessToken = result.accessToken;
        this.tenantContext = result.tenantContext;
        await this.tokenStore.setRefreshToken(result.refreshToken);
        return result.user;
    }

    async login(input: LoginInput): Promise<AuthUser> {
        const result = await this.authApi.login(input);
        this.accessToken = result.accessToken;
        this.tenantContext = result.tenantContext;
        await this.tokenStore.setRefreshToken(result.refreshToken);
        return result.user;
    }

    async getMe(): Promise<AuthUser> {
        const token = this.accessToken;
        if (!token) {
            throw new ApiError(401, 'Not authenticated');
        }

        const result = await this.authApi.me(token);
        this.tenantContext = result.tenantContext;
        return result.user;
    }

    getTenantContext(): TenantContext | null {
        return this.tenantContext;
    }

    getAccessToken(): string | null {
        return this.accessToken;
    }

    async logout(): Promise<void> {
        const currentRefreshToken = await this.tokenStore.getRefreshToken();

        if (this.accessToken) {
            try {
                await this.authApi.logout(this.accessToken, currentRefreshToken || undefined);
            } catch {
                // Best effort: always clear local session even if server revoke fails.
            }
        }

        await this.clearLocalSession();
    }

    async logoutAll(): Promise<void> {
        if (this.accessToken) {
            try {
                await this.authApi.logoutAll(this.accessToken);
            } catch {
                // Best effort: always clear local session even if server revoke fails.
            }
        }

        await this.clearLocalSession();
    }

    async forgotPassword(input: ForgotPasswordInput): Promise<MessageResponse> {
        return this.authApi.forgotPassword(input);
    }

    async resetPassword(input: ResetPasswordInput): Promise<MessageResponse> {
        return this.authApi.resetPassword(input);
    }

    async request<T>(path: string, options?: ApiRequestOptions): Promise<T> {
        const first = await this.authorizedRaw(path, options);
        if (first.status !== 401) {
            return this.parseResponse<T>(first);
        }

        const refreshed = await this.refreshAccessToken();
        if (!refreshed) {
            throw new ApiError(401, 'Session expired');
        }

        const retry = await this.authorizedRaw(path, options);
        return this.parseResponse<T>(retry);
    }

    private async authorizedRaw(path: string, options?: ApiRequestOptions): Promise<Response> {
        const headers: Record<string, string> = {
            ...(options?.headers || {}),
        };

        if (this.accessToken) {
            headers.Authorization = `Bearer ${this.accessToken}`;
        }

        if (this.tenantContext?.externalOrgId && !headers['x-tenant-id']) {
            headers['x-tenant-id'] = this.tenantContext.externalOrgId;
        }

        return this.http.requestRaw(path, {
            ...options,
            headers,
        });
    }

    private async parseResponse<T>(response: Response): Promise<T> {
        const payload = await safeJson(response);

        if (!response.ok) {
            throw new ApiError(response.status, resolveErrorMessage(payload, 'Request failed'), payload);
        }

        return payload as T;
    }

    private async refreshAccessToken(): Promise<boolean> {
        if (!this.refreshInFlight) {
            this.refreshInFlight = this.refreshAccessTokenInternal().finally(() => {
                this.refreshInFlight = null;
            });
        }

        return this.refreshInFlight;
    }

    private async refreshAccessTokenInternal(): Promise<boolean> {
        // For web: tokenStore is a no-op — the browser sends the httpOnly refresh cookie automatically.
        // For other runtimes (e.g. mobile SSR): fall back to stored token if present.
        const storedToken = await this.tokenStore.getRefreshToken();

        try {
            const result = await this.authApi.refresh(storedToken ?? undefined);
            this.accessToken = result.accessToken;
            this.tenantContext = result.tenantContext;
            if (result.refreshToken) {
                await this.tokenStore.setRefreshToken(result.refreshToken);
            }
            return true;
        } catch {
            await this.clearLocalSession();
            return false;
        }
    }

    private async clearLocalSession(): Promise<void> {
        this.accessToken = null;
        this.tenantContext = null;
        await this.tokenStore.clearRefreshToken();
    }
}

export const apiClient = new ApiClient(env.apiBaseUrl, webTokenStore);
