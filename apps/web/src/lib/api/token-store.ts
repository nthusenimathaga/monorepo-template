import type { TokenStore } from '@neon-monorepo/api-client';

const REFRESH_TOKEN_KEY = 'bms.refresh.token';

function getStorage(): Storage | null {
    if (typeof window === 'undefined') {
        return null;
    }

    return window.localStorage;
}

export const webTokenStore: TokenStore = {
    async getRefreshToken(): Promise<string | null> {
        return getStorage()?.getItem(REFRESH_TOKEN_KEY) || null;
    },

    async setRefreshToken(token: string): Promise<void> {
        getStorage()?.setItem(REFRESH_TOKEN_KEY, token);
    },

    async clearRefreshToken(): Promise<void> {
        getStorage()?.removeItem(REFRESH_TOKEN_KEY);
    },
};
