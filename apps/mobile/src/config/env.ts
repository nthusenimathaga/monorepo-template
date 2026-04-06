const defaultApiBaseUrl = 'http://localhost:4000';

export const env = {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || defaultApiBaseUrl,
} as const;
