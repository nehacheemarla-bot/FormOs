import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseEnvInput {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_GOOGLE_OAUTH_ENABLED?: string;
}

export interface SupabaseConfigStatus {
  configured: boolean;
  url: string | null;
  publishableKeyPresent: boolean;
  keySource: 'publishable' | 'anon' | null;
  googleOAuthEnabled: boolean;
  error: string | null;
}

let singletonClient: SupabaseClient | null = null;
let singletonFingerprint: string | null = null;

function readViteEnv(): SupabaseEnvInput {
  try {
    // Use direct literal property reads so Vite statically replaces VITE_* values in production builds.
    return {
      VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
      VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
      VITE_SUPABASE_GOOGLE_OAUTH_ENABLED: import.meta.env.VITE_SUPABASE_GOOGLE_OAUTH_ENABLED,
    };
  } catch {
    return {};
  }
}

function isSecretSupabaseKeyFormat(key: string): boolean {
  if (key.startsWith('sb_secret_')) {
    return true;
  }
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      if (typeof atob !== 'function') {
        return false;
      }
      const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payloadJson = atob(padded);
      const parsed = JSON.parse(payloadJson) as { role?: unknown };
      if (parsed.role === 'service_role') {
        return true;
      }
    } catch {
      // Non-JSON JWT payload or opaque publishable key; skip role inspection.
    }
  }
  return false;
}

function isValidSupabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      return parsed.hostname.length > 0;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates public Supabase Auth frontend configuration without ever logging keys
 * and explicitly blocking accidental service-role or secret keys in browser bundles.
 */
export function validateSupabaseConfig(
  rawEnv: SupabaseEnvInput = readViteEnv(),
): SupabaseConfigStatus & { resolvedKey: string | null } {
  const rawUrl = (rawEnv.VITE_SUPABASE_URL ?? '').trim();
  const publishable = (rawEnv.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  const anon = (rawEnv.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const resolvedKey = publishable || anon;
  const keySource: 'publishable' | 'anon' | null = publishable
    ? 'publishable'
    : anon
      ? 'anon'
      : null;
  const googleOAuthEnabled =
    (rawEnv.VITE_SUPABASE_GOOGLE_OAUTH_ENABLED ?? '').trim().toLowerCase() === 'true';

  if (!rawUrl && !resolvedKey) {
    return {
      configured: false,
      url: null,
      publishableKeyPresent: false,
      keySource: null,
      googleOAuthEnabled: false,
      resolvedKey: null,
      error:
        'Supabase Authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in .env and restart the Vite client.',
    };
  }

  if (!rawUrl) {
    return {
      configured: false,
      url: null,
      publishableKeyPresent: Boolean(resolvedKey),
      keySource,
      googleOAuthEnabled: false,
      resolvedKey: null,
      error: 'VITE_SUPABASE_URL is missing in environment configuration.',
    };
  }

  if (!isValidSupabaseUrl(rawUrl)) {
    return {
      configured: false,
      url: null,
      publishableKeyPresent: Boolean(resolvedKey),
      keySource,
      googleOAuthEnabled: false,
      resolvedKey: null,
      error:
        'VITE_SUPABASE_URL must be a valid https:// project URL (or http://localhost for local Supabase dev).',
    };
  }

  if (!resolvedKey) {
    return {
      configured: false,
      url: rawUrl,
      publishableKeyPresent: false,
      keySource: null,
      googleOAuthEnabled: false,
      resolvedKey: null,
      error:
        'VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) is missing in environment configuration.',
    };
  }

  if (isSecretSupabaseKeyFormat(resolvedKey)) {
    return {
      configured: false,
      url: null,
      publishableKeyPresent: false,
      keySource: null,
      googleOAuthEnabled: false,
      resolvedKey: null,
      error:
        'Unsafe credential rejected: service-role or secret keys must NEVER be exposed in VITE_ frontend configuration.',
    };
  }

  return {
    configured: true,
    url: rawUrl.replace(/\/+$/, ''),
    publishableKeyPresent: true,
    keySource,
    googleOAuthEnabled,
    resolvedKey,
    error: null,
  };
}

/** Public-safe status view (no raw keys). */
export function getSupabaseConfigStatus(
  rawEnv?: SupabaseEnvInput,
): SupabaseConfigStatus {
  const { resolvedKey: _omit, ...status } = validateSupabaseConfig(rawEnv);
  return status;
}

export function isGoogleOAuthEnabled(rawEnv?: SupabaseEnvInput): boolean {
  return getSupabaseConfigStatus(rawEnv).googleOAuthEnabled;
}

/**
 * Returns the single browser SupabaseClient instance when validly configured, or null cleanly.
 */
export function getSupabaseClient(): SupabaseClient | null {
  const validated = validateSupabaseConfig();
  if (!validated.configured || !validated.url || !validated.resolvedKey) {
    return null;
  }

  const fingerprint = `${validated.url}::${validated.resolvedKey}`;
  if (singletonClient && singletonFingerprint === fingerprint) {
    return singletonClient;
  }

  singletonClient = createClient(validated.url, validated.resolvedKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
      storageKey: 'formos.supabase.auth.v1',
    },
  });
  singletonFingerprint = fingerprint;
  return singletonClient;
}

export function resetSupabaseClientForTests(): void {
  singletonClient = null;
  singletonFingerprint = null;
}
