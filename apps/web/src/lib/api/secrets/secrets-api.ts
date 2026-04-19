import type { HttpClient } from '../core/http';
import type {
    ApiRequestOptions,
    TenantSecret,
    UpsertSecretInput,
    MessageResponse,
} from '../types/contracts';

type JsonRequester = Pick<HttpClient, 'requestJson'> | {
    requestJson<T>(path: string, options?: ApiRequestOptions): Promise<T>;
};

export class SecretsApi {
    constructor(private readonly http: JsonRequester) { }

    listSecrets(): Promise<{ secrets: TenantSecret[] }> {
        return this.http.requestJson('/secrets');
    }

    upsertSecret(body: UpsertSecretInput): Promise<{ secret: TenantSecret }> {
        return this.http.requestJson('/secrets', { method: 'POST', body });
    }

    deleteSecret(secretId: string): Promise<MessageResponse> {
        return this.http.requestJson(`/secrets/${secretId}`, { method: 'DELETE' });
    }
}
