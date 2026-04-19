import { z } from 'zod';
import type { Request, Response } from 'express';

export const registerSchema = z.object({
    email: z.string().email('Invalid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    name: z.string().trim().min(1).max(100).optional(),
    registrationCode: z.string().trim().min(1, 'Registration code is required').optional(),
});

export const loginSchema = z.object({
    email: z.string().email('Invalid email address'),
    password: z.string().min(1, 'Password is required'),
});

export const refreshSchema = z.object({
    refreshToken: z.string().min(1).optional(),
});

export const forgotPasswordSchema = z.object({
    email: z.string().email('Invalid email address'),
});

export const resetPasswordSchema = z.object({
    token: z.string().min(16, 'Reset token is required'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
});

export const switchTenantSchema = z.object({
    tenantExternalOrgId: z.string().min(1, 'Tenant org ID is required'),
});

/**
 * Parses and validates req.body against a Zod schema.
 * Returns parsed data or sends a 400 and returns null.
 */
export function parseBody<T>(
    schema: z.ZodSchema<T>,
    req: Request,
    res: Response,
): T | null {
    const result = schema.safeParse(req.body);
    if (!result.success) {
        const message = result.error.issues[0]?.message ?? 'Invalid request body';
        res.status(400).json({ error: message });
        return null;
    }
    return result.data;
}
