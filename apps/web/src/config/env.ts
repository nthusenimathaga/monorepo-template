const defaultApiBaseUrl = 'http://localhost:4000';

function parseBool(raw: unknown, fallback: boolean): boolean {
    if (typeof raw !== 'string') return fallback;
    const v = raw.trim().toLowerCase();
    if (v === 'true' || v === '1' || v === 'yes') return true;
    if (v === 'false' || v === '0' || v === 'no' || v === '') return false;
    return fallback;
}

export const env = {
    apiBaseUrl: import.meta.env.VITE_API_BASE_URL || defaultApiBaseUrl,
    /**
     * When false (default in production), placeholder sidebar entries
     * (Analytics / Team / Billing / Compliance / Settings / Support) that
     * link to the dashboard are hidden. Enable via `VITE_ENABLE_STUB_NAV=true`
     * for preview builds.
     */
    enableStubNav: parseBool(import.meta.env.VITE_ENABLE_STUB_NAV, false),
} as const;
