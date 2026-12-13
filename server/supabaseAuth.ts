import type { IncomingMessage } from 'node:http';
import { sanitizeServerErrorMessage, type ServerEnv } from './env.js';

export interface VerifiedSupabaseUser {
  userId: string;
  email: string | null;
}

export type SupabaseTokenVerificationResult =
  | {
      ok: true;
      user: VerifiedSupabaseUser;
    }
  | {
      ok: false;
      status: 401 | 503;
      code: 'UNAUTHORIZED' | 'TOKEN_EXPIRED' | 'AUTH_SERVICE_UNAVAILABLE';
      message: string;
    };

export type AccessTokenVerifier = (
  token: string,
  env: ServerEnv,
) => Promise<SupabaseTokenVerificationResult>;

export function resolveServerSupabaseConfig(env: Partial<ServerEnv>): {
  url: string;
  key: string;
  requireAuthFlag: boolean;
} {
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (
    env.SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const requireAuthFlag =
    typeof env.REQUIRE_SUPABASE_AUTH === 'boolean'
      ? env.REQUIRE_SUPABASE_AUTH
      : String(env.REQUIRE_SUPABASE_AUTH ?? '').toLowerCase() === 'true';
  return { url, key, requireAuthFlag };
}

export function isSupabaseServerAuthConfigured(env: Partial<ServerEnv>): boolean {
  const cfg = resolveServerSupabaseConfig(env);
  return cfg.url.length > 0 && cfg.key.length > 0;
}

export function isBackendAuthRequired(env: Partial<ServerEnv>): boolean {
  const cfg = resolveServerSupabaseConfig(env);
  return cfg.requireAuthFlag || (cfg.url.length > 0 && cfg.key.length > 0);
}

export function extractBearerToken(req: Pick<IncomingMessage, 'headers'>): string | null {
  const header = req.headers.authorization;
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match && match[1] ? match[1].trim() : null;
}

function readJwtExpSeconds(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(json) as { exp?: unknown };
    return typeof parsed.exp === 'number' && Number.isFinite(parsed.exp) ? parsed.exp : null;
  } catch {
    return null;
  }
}

/**
 * Verifies a Supabase user access token server-side via Supabase Auth `/auth/v1/user`
 * using ONLY the public project URL and publishable/anon key (no service-role secret).
 */
export async function verifySupabaseAccessToken(
  token: string,
  env: Partial<ServerEnv>,
  fetchImpl: typeof fetch = fetch,
): Promise<SupabaseTokenVerificationResult> {
  const trimmed = token.trim();
  if (!trimmed || trimmed.split('.').length !== 3) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Invalid or malformed Supabase access token.',
    };
  }

  const expSec = readJwtExpSeconds(trimmed);
  if (expSec !== null && expSec <= Math.floor(Date.now() / 1000)) {
    return {
      ok: false,
      status: 401,
      code: 'TOKEN_EXPIRED',
      message: 'Supabase access token has expired. Please refresh your session or sign in again.',
    };
  }

  const cfg = resolveServerSupabaseConfig(env);
  if (!cfg.url || !cfg.key) {
    return {
      ok: false,
      status: 503,
      code: 'AUTH_SERVICE_UNAVAILABLE',
      message:
        'Backend Supabase token verification is required but SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY is not configured.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(`${cfg.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmed}`,
        apikey: cfg.key,
      },
      signal: controller.signal,
    });

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Supabase access token rejected or expired.',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: 503,
        code: 'AUTH_SERVICE_UNAVAILABLE',
        message: `Supabase authentication check failed with HTTP ${response.status}.`,
      };
    }

    const payload = (await response.json()) as { id?: unknown; sub?: unknown; email?: unknown };
    const userId =
      typeof payload.id === 'string' && payload.id.trim().length > 0
        ? payload.id.trim()
        : typeof payload.sub === 'string' && payload.sub.trim().length > 0
          ? payload.sub.trim()
          : '';

    if (!userId) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Supabase user response did not contain a verified user ID.',
      };
    }

    return {
      ok: true,
      user: {
        userId,
        email: typeof payload.email === 'string' ? payload.email : null,
      },
    };
  } catch (err) {
    const msg = sanitizeServerErrorMessage(
      err instanceof Error ? err.message : 'Network error verifying Supabase session.',
    );
    return {
      ok: false,
      status: 503,
      code: 'AUTH_SERVICE_UNAVAILABLE',
      message: `Unable to reach Supabase authentication endpoint (${msg}).`,
    };
  } finally {
    clearTimeout(timeout);
  }
}
