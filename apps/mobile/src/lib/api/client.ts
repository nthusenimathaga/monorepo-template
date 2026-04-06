import { ApiClient } from '@neon-monorepo/api-client';
import { env } from '../../config/env';
import { mobileTokenStore } from './token-store';

export const apiClient = new ApiClient({
    baseUrl: env.apiBaseUrl,
    tokenStore: mobileTokenStore,
});
