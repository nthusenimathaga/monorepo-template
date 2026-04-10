const REFRESH_TOKEN_KEY = 'bms.refresh.token';

export interface TokenStore {
    getRefreshToken: () => Promise<string | null>;
    setRefreshToken: (token: string) => Promise<void>;
    clearRefreshToken: () => Promise<void>;
}

/**
 * Web token store is a no-op: the refresh token lives in an httpOnly cookie
 * managed by the browser. No JS access needed or desired.
 */
export const webTokenStore: TokenStore = {
    async getRefreshToken(): Promise<string | null> {
        return null;
    },

    async setRefreshToken(_token: string): Promise<void> {
        // no-op: browser manages the httpOnly cookie
    },

    async clearRefreshToken(): Promise<void> {
        // no-op: server clears the cookie on logout
    },
};

// Keep the key constant exported for potential migration/cleanup tooling.
export { REFRESH_TOKEN_KEY };
