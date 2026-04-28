import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiClient } from '#/lib/api/core/client'
import type { TenantSecret } from '#/lib/api/types/contracts'

export type IntegrationProviderId =
    | 'stripe'
    | 'sendgrid'
    | 'twilio'
    | 'google-sheets'
    | 'whatsapp'
    | 'openai'
    | 'custom'

export type IntegrationProviderDefinition = {
    id: IntegrationProviderId
    label: string
    description: string
    keyPrefixes: string[]
    suggestedKey: string
    accentClassName: string
}

export type IntegrationSummary = {
    provider: IntegrationProviderDefinition
    secrets: TenantSecret[]
    storedKeyCount: number
    isConnected: boolean
}

const PROVIDERS: IntegrationProviderDefinition[] = [
    {
        id: 'stripe',
        label: 'Stripe',
        description: 'Payments, subscriptions, and billing webhooks.',
        keyPrefixes: ['stripe_', 'stripe-'],
        suggestedKey: 'stripe_api_key',
        accentClassName: 'from-sky-500/20 via-cyan-500/10 to-transparent',
    },
    {
        id: 'sendgrid',
        label: 'SendGrid',
        description: 'Transactional email delivery and templates.',
        keyPrefixes: ['sendgrid_', 'sendgrid-'],
        suggestedKey: 'sendgrid_api_key',
        accentClassName: 'from-emerald-500/20 via-teal-500/10 to-transparent',
    },
    {
        id: 'twilio',
        label: 'Twilio',
        description: 'SMS, voice, and messaging credentials.',
        keyPrefixes: ['twilio_', 'twilio-'],
        suggestedKey: 'twilio_auth_token',
        accentClassName: 'from-rose-500/20 via-orange-500/10 to-transparent',
    },
    {
        id: 'google-sheets',
        label: 'Google Sheets',
        description: 'Sheets sync, imports, and service account keys.',
        keyPrefixes: ['google_sheets_', 'google-sheets_', 'gsheets_'],
        suggestedKey: 'google_sheets_service_account',
        accentClassName: 'from-amber-500/20 via-lime-500/10 to-transparent',
    },
    {
        id: 'whatsapp',
        label: 'WhatsApp',
        description: 'Cloud API and provider channel secrets.',
        keyPrefixes: ['whatsapp_', 'whatsapp-'],
        suggestedKey: 'whatsapp_access_token',
        accentClassName: 'from-green-500/20 via-emerald-500/10 to-transparent',
    },
    {
        id: 'openai',
        label: 'OpenAI',
        description: 'AI prompts, tools, and assistant credentials.',
        keyPrefixes: ['openai_', 'openai-'],
        suggestedKey: 'openai_api_key',
        accentClassName: 'from-indigo-500/20 via-blue-500/10 to-transparent',
    },
    {
        id: 'custom',
        label: 'Custom',
        description: 'Anything else your automations need.',
        keyPrefixes: [],
        suggestedKey: 'custom_api_key',
        accentClassName: 'from-slate-500/20 via-zinc-500/10 to-transparent',
    },
]

function detectProvider(secretKey: string): IntegrationProviderId {
    const normalized = secretKey.trim().toLowerCase()

    for (const provider of PROVIDERS) {
        if (provider.id === 'custom') continue
        if (provider.keyPrefixes.some((prefix) => normalized.startsWith(prefix))) {
            return provider.id
        }
    }

    return 'custom'
}

type UseIntegrationsResult = {
    integrations: IntegrationSummary[]
    secrets: TenantSecret[]
    loading: boolean
    error: string | null
    refetch: () => Promise<void>
}

export function useIntegrations(): UseIntegrationsResult {
    const [secrets, setSecrets] = useState<TenantSecret[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    const refetch = useCallback(async () => {
        setLoading(true)
        setError(null)

        try {
            const result = await apiClient.listSecrets()
            setSecrets(result.secrets)
        } catch {
            setError('Unable to load integrations right now.')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void refetch()
    }, [refetch])

    const integrations = useMemo(() => {
        const grouped = new Map<IntegrationProviderId, TenantSecret[]>()

        for (const secret of secrets) {
            const providerId = detectProvider(secret.key)
            const current = grouped.get(providerId) ?? []
            current.push(secret)
            grouped.set(providerId, current)
        }

        return PROVIDERS.map((provider) => {
            const providerSecrets = grouped.get(provider.id) ?? []
            return {
                provider,
                secrets: providerSecrets.sort((left, right) =>
                    left.key.localeCompare(right.key),
                ),
                storedKeyCount: providerSecrets.length,
                isConnected: providerSecrets.length > 0,
            }
        })
    }, [secrets])

    return { integrations, secrets, loading, error, refetch }
}

export function getIntegrationProviderById(
    providerId: IntegrationProviderId,
): IntegrationProviderDefinition {
    return PROVIDERS.find((provider) => provider.id === providerId) ?? PROVIDERS[PROVIDERS.length - 1]!
}