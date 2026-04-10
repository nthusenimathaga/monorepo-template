import type { HttpClient } from '../core/http';
import type {
    ForgotPasswordInput,
    LoginInput,
    LoginResponse,
    MessageResponse,
    MeResponse,
    RefreshResponse,
    ResetPasswordInput,
    RegisterInput,
    RegisterResponse,
} from '../types/contracts';

export class AuthApi {
    constructor(private readonly http: HttpClient) { }

    register(input: RegisterInput): Promise<RegisterResponse> {
        return this.http.requestJson<RegisterResponse>('/auth/register', {
            method: 'POST',
            body: input,
        });
    }

    login(input: LoginInput): Promise<LoginResponse> {
        return this.http.requestJson<LoginResponse>('/auth/login', {
            method: 'POST',
            body: input,
        });
    }

    refresh(refreshToken?: string): Promise<RefreshResponse> {
        return this.http.requestJson<RefreshResponse>('/auth/refresh', {
            method: 'POST',
            body: refreshToken ? { refreshToken } : {},
        });
    }

    me(accessToken: string): Promise<MeResponse> {
        return this.http.requestJson<MeResponse>('/auth/me', {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
        });
    }

    logout(accessToken: string, refreshToken?: string): Promise<{ message: string }> {
        return this.http.requestJson<{ message: string }>('/auth/logout', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
            body: refreshToken ? { refreshToken } : {},
        });
    }

    logoutAll(accessToken: string): Promise<{ message: string }> {
        return this.http.requestJson<{ message: string }>('/auth/logout-all', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
        });
    }

    forgotPassword(input: ForgotPasswordInput): Promise<MessageResponse> {
        return this.http.requestJson<MessageResponse>('/auth/forgot-password', {
            method: 'POST',
            body: input,
        });
    }

    resetPassword(input: ResetPasswordInput): Promise<MessageResponse> {
        return this.http.requestJson<MessageResponse>('/auth/reset-password', {
            method: 'POST',
            body: input,
        });
    }
}
