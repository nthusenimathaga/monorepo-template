import * as SecureStore from 'expo-secure-store';

const REFRESH_TOKEN_KEY = 'bms.refresh.token';

export interface TokenStore {
    getRefreshToken: () => Promise<string | null>;
    setRefreshToken: (token: string) => Promise<void>;
    clearRefreshToken: () => Promise<void>;
}

export const mobileTokenStore: TokenStore = {
    async getRefreshToken(): Promise<string | null> {
        return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    },

    async setRefreshToken(token: string): Promise<void> {
        await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
    },

    async clearRefreshToken(): Promise<void> {
        await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
    },
};
