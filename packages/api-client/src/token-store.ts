export interface TokenStore {
    getRefreshToken(): Promise<string | null>;
    setRefreshToken(token: string): Promise<void>;
    clearRefreshToken(): Promise<void>;
}

export class MemoryTokenStore implements TokenStore {
    private refreshToken: string | null = null;

    async getRefreshToken(): Promise<string | null> {
        return this.refreshToken;
    }

    async setRefreshToken(token: string): Promise<void> {
        this.refreshToken = token;
    }

    async clearRefreshToken(): Promise<void> {
        this.refreshToken = null;
    }
}
