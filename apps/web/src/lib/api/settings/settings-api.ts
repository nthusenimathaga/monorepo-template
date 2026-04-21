import type { HttpClient } from '../core/http';
import type {
    AddWhatsappNumberInput,
    ApiRequestOptions,
    MessagingRateLimitsResponse,
    TenantIntegrationsResponse,
    WhatsappNumber,
} from '../types/contracts';

type JsonRequester = Pick<HttpClient, 'requestJson'> | {
    requestJson<T>(path: string, options?: ApiRequestOptions): Promise<T>;
};

export class TenantSettingsApi {
    constructor(private readonly http: JsonRequester) { }

    listWhatsappNumbers(): Promise<{ numbers: WhatsappNumber[] }> {
        return this.http.requestJson('/api/tenants/me/whatsapp-numbers');
    }

    addWhatsappNumber(body: AddWhatsappNumberInput): Promise<{ number: WhatsappNumber }> {
        return this.http.requestJson('/api/tenants/me/whatsapp-numbers', {
            method: 'POST',
            body,
        });
    }

    deleteWhatsappNumber(id: string): Promise<{ number: WhatsappNumber }> {
        return this.http.requestJson(`/api/tenants/me/whatsapp-numbers/${id}`, {
            method: 'DELETE',
        });
    }

    getRateLimits(): Promise<MessagingRateLimitsResponse> {
        return this.http.requestJson('/api/tenants/me/rate-limits');
    }

    getIntegrations(): Promise<TenantIntegrationsResponse> {
        return this.http.requestJson('/api/tenants/me/integrations');
    }
}
