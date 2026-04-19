import type { ForgotPasswordInput, LoginInput, RegisterInput, ResetPasswordInput } from '../types/contracts';

export const MIN_REGISTER_PASSWORD_LENGTH = 8;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface AuthFormErrors {
    name?: string;
    email?: string;
    token?: string;
    password?: string;
    confirmPassword?: string;
    terms?: string;
}

export interface LoginFormValues {
    email: string;
    password: string;
}

export interface RegisterFormValues extends LoginFormValues {
    name: string;
    agreedToTerms: boolean;
}

export interface ForgotPasswordFormValues {
    email: string;
}

export interface ResetPasswordFormValues {
    token: string;
    password: string;
    confirmPassword: string;
}

export function hasAuthFormErrors(errors: AuthFormErrors) {
    return Object.values(errors).some(Boolean);
}

export function validateLoginForm(values: LoginFormValues): AuthFormErrors {
    const errors: AuthFormErrors = {};
    const email = values.email.trim();

    if (!email) {
        errors.email = 'Email is required.';
    } else if (!EMAIL_PATTERN.test(email)) {
        errors.email = 'Enter a valid email address.';
    }

    if (!values.password) {
        errors.password = 'Password is required.';
    }

    return errors;
}

export function validateRegisterForm(values: RegisterFormValues): AuthFormErrors {
    const errors = validateLoginForm(values);
    const name = values.name.trim();

    if (name && name.length < 2) {
        errors.name = 'Name must be at least 2 characters.';
    } else if (name.length > 80) {
        errors.name = 'Name must be 80 characters or fewer.';
    }

    if (!values.password) {
        errors.password = 'Password is required.';
    } else if (values.password.length < MIN_REGISTER_PASSWORD_LENGTH) {
        errors.password = `Password must be at least ${MIN_REGISTER_PASSWORD_LENGTH} characters.`;
    }

    if (!values.agreedToTerms) {
        errors.terms = 'You must accept the terms to continue.';
    }

    return errors;
}

export function normalizeLoginInput(values: LoginFormValues): LoginInput {
    return {
        email: values.email.trim(),
        password: values.password,
    };
}

export function normalizeRegisterInput(values: RegisterFormValues, registrationCode?: string): RegisterInput {
    const name = values.name.trim();
    const normalizedCode = registrationCode?.trim();

    return {
        email: values.email.trim(),
        password: values.password,
        name: name || undefined,
        registrationCode: normalizedCode || undefined,
    };
}

export function validateForgotPasswordForm(values: ForgotPasswordFormValues): AuthFormErrors {
    const errors: AuthFormErrors = {};
    const email = values.email.trim();

    if (!email) {
        errors.email = 'Email is required.';
    } else if (!EMAIL_PATTERN.test(email)) {
        errors.email = 'Enter a valid email address.';
    }

    return errors;
}

export function normalizeForgotPasswordInput(values: ForgotPasswordFormValues): ForgotPasswordInput {
    return {
        email: values.email.trim(),
    };
}

export function validateResetPasswordForm(values: ResetPasswordFormValues): AuthFormErrors {
    const errors: AuthFormErrors = {};

    if (!values.token.trim()) {
        errors.token = 'Reset token is required.';
    }

    if (!values.password) {
        errors.password = 'Password is required.';
    } else if (values.password.length < MIN_REGISTER_PASSWORD_LENGTH) {
        errors.password = `Password must be at least ${MIN_REGISTER_PASSWORD_LENGTH} characters.`;
    }

    if (!values.confirmPassword) {
        errors.confirmPassword = 'Please confirm your password.';
    } else if (values.confirmPassword !== values.password) {
        errors.confirmPassword = 'Passwords do not match.';
    }

    return errors;
}

export function normalizeResetPasswordInput(values: ResetPasswordFormValues): ResetPasswordInput {
    return {
        token: values.token.trim(),
        password: values.password,
    };
}
