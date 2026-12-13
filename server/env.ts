import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

export const ServerEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  ALLOWED_ORIGINS: z.string().optional().default('http://localhost:4173'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_API_KEYS: z.string().optional().default(''),
  GEMINI_LIVE_MODEL: z.string().trim().min(1).default('gemini-3.8-live'),
  GEMINI_LIVE_VOICE: z.string().trim().min(1).default('Puck'),
  EXERCISEDB_API_BASE_URL: z.string().url().default('https://oss.exercisedb.dev/api/v1'),
  EXERCISEDB_API_KEY: z.string().optional().default(''),
  EXERCISEDB_API_HOST: z.string().optional().default(''),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_PUBLISHABLE_KEY: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  VITE_SUPABASE_URL: z.string().optional().default(''),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().optional().default(''),
  VITE_SUPABASE_ANON_KEY: z.string().optional().default(''),
  REQUIRE_SUPABASE_AUTH: z.string().optional().default('false'),
});

export function getAllowedOrigins(env: ServerEnv): string[] {
  const extra = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const vercelOrigins: string[] = [];
  if (typeof process !== 'undefined' && process.env) {
    if (process.env.VERCEL_URL) {
      vercelOrigins.push(`https://${process.env.VERCEL_URL.trim()}`);
    }
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
      vercelOrigins.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`);
    }
  }
  return Array.from(new Set([env.CLIENT_ORIGIN, ...extra, ...vercelOrigins]));
}

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

/**
 * Resolves ordered unique Gemini API keys from GEMINI_API_KEYS (primary first)
 * plus backward-compatible single GEMINI_API_KEY without logging or exposing values.
 */
export function resolveGeminiApiKeys(env: ServerEnv): string[] {
  const fromList = (env.GEMINI_API_KEYS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const single = (env.GEMINI_API_KEY || '').trim();
  const ordered = fromList.length > 0 ? [...fromList, ...(single ? [single] : [])] : single ? [single] : [];
  return Array.from(new Set(ordered));
}

/**
 * Parses a local .env file without overriding already-set process environment variables
 * and without logging any secret values.
 */
export function readDotEnvDefaults(dotEnvPath = resolve(process.cwd(), '.env')): Record<string, string> {
  if (!existsSync(dotEnvPath)) {
    return {};
  }

  const parsed: Record<string, string> = {};
  const lines = readFileSync(dotEnvPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) {
      parsed[key] = value;
    }
  }
  return parsed;
}

export function loadServerEnv(
  rawEnv: Record<string, string | undefined>,
  options: { loadDotEnv?: boolean } = {},
): ServerEnv {
  const fileDefaults = options.loadDotEnv ? readDotEnvDefaults() : {};
  return ServerEnvSchema.parse({
    ...fileDefaults,
    ...rawEnv,
  });
}

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('formos-server'),
  geminiConfigured: z.boolean(),
  supabaseAuthConfigured: z.boolean().optional(),
  backendAuthEnforced: z.boolean().optional(),
  timestamp: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/**
 * Scrubs any accidental API key, bearer token, or query key tokens before forwarding
 * upstream error text to clients.
 */
export function sanitizeServerErrorMessage(rawMessage: string): string {
  return rawMessage
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/([?&](?:key|api_key|token)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]');
}
