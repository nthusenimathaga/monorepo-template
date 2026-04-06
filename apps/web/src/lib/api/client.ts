import { ApiClient } from '@neon-monorepo/api-client';
import { env } from '#/config/env';
import { webTokenStore } from './token-store';

export const apiClient = new ApiClient({
    baseUrl: env.apiBaseUrl,
    tokenStore: webTokenStore,
});
