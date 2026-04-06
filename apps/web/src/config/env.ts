const defaultApiBaseUrl = 'http://localhost:4000';

export const env = {
    apiBaseUrl: import.meta.env.VITE_API_BASE_URL || defaultApiBaseUrl,
} as const;
