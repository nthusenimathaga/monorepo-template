export function toSlug(input: string): string {
    return input
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
}

export function ensureSlugSeed(input: string, fallback = 'workspace'): string {
    const slug = toSlug(input);
    return slug || fallback;
}
