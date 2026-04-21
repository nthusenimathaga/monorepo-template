import type { HttpClient } from '../core/http';
import type {
    ApiRequestOptions,
    TenantSecret,
    UpsertSecretInput,
    MessageResponse,
    SecretUsageResponse,
} from '../types/contracts';

type JsonRequester = Pick<HttpClient, 'requestJson'> | {
    requestJson<T>(path: string, options?: ApiRequestOptions): Promise<T>;
};

export class SecretsApi {
    constructor(private readonly http: JsonRequester) { }

    listSecrets(): Promise<{ secrets: TenantSecret[] }> {
        return this.http.requestJson('/api/secrets');
    }

    upsertSecret(body: UpsertSecretInput): Promise<{ secret: TenantSecret }> {
        return this.http.requestJson('/api/secrets', { method: 'POST', body });
    }

    deleteSecret(secretKey: string): Promise<MessageResponse> {
        return this.http.requestJson(`/api/secrets/${secretKey}`, { method: 'DELETE' });
    }

    listSecretUsages(secretKey: string): Promise<SecretUsageResponse> {
        return this.http.requestJson(`/api/secrets/${encodeURIComponent(secretKey)}/usages`);
    }
}
