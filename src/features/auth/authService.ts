import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  getSupabaseClient,
  getSupabaseConfigStatus,
  isGoogleOAuthEnabled,
} from '../../lib/supabaseClient';
import type {
  AuthActionResult,
  AuthServiceAdapter,
  AuthSessionSnapshot,
  AuthStateChangePayload,
  AuthUserProfile,
  LoginCredentialsInput,
  RegisterCredentialsInput,
} from './authTypes';

const AUTH_PUBLIC_REDIRECT_LOOP_PATHS = new Set([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/auth/callback',
]);

let latestAccessToken: string | null = null;

export function getLatestAccessToken(): string | null {
  return latestAccessToken;
}

export function setLatestAccessToken(token: string | null): void {
  latestAccessToken = token && token.trim().length > 0 ? token.trim() : null;
}

export function computeInitials(fullName: string, email: string): string {
  const cleaned = fullName.trim();
  if (cleaned.length > 0) {
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase();
  }
  const emailHandle = email.split('@')[0] ?? 'U';
  return emailHandle.slice(0, 2).toUpperCase() || 'U';
}

export function validateEmailFormat(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) {
    return 'Email address is required.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

/**
 * Prevents open redirects by accepting strictly relative in-app paths starting with `/`,
 * rejecting external protocols, protocol-relative URLs (`//`), backslashes, and auth loop paths.
 */
export function sanitizeInternalRedirectPath(
  rawPath: string | null | undefined,
  fallbackPath = '/overview',
): string {
  if (!rawPath || typeof rawPath !== 'string') {
    return fallbackPath;
  }
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/')) {
    return fallbackPath;
  }
  if (trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('\n') || trimmed.includes('\r')) {
    return fallbackPath;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('/http:') ||
    lower.startsWith('/https:') ||
    lower.includes('://') ||
    lower.startsWith('/javascript:')
  ) {
    return fallbackPath;
  }
  const basePathname = trimmed.split('?')[0]?.split('#')[0] ?? '/';
  if (AUTH_PUBLIC_REDIRECT_LOOP_PATHS.has(basePathname)) {
    return fallbackPath;
  }
  return trimmed;
}

export function mapSupabaseUserToProfile(user: User): AuthUserProfile {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawFullName =
    typeof meta.full_name === 'string' && meta.full_name.trim().length > 0
      ? meta.full_name.trim()
      : typeof meta.name === 'string' && meta.name.trim().length > 0
        ? meta.name.trim()
        : '';
  const email = user.email ?? '';
  const displayName = rawFullName || email.split('@')[0] || 'FORMOS Athlete';
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
  const provider =
    typeof appMeta.provider === 'string' && appMeta.provider.length > 0
      ? appMeta.provider
      : 'email';

  return {
    id: user.id,
    email,
    fullName: displayName,
    initials: computeInitials(displayName, email),
    provider,
    emailConfirmed: Boolean(user.email_confirmed_at),
  };
}

export function sessionToSnapshot(
  session: Session | null,
  options: {
    configError?: string | null;
    authError?: string | null;
    notice?: string | null;
    isPasswordRecovery?: boolean;
  } = {},
): AuthSessionSnapshot {
  if (options.configError) {
    return {
      status: 'misconfigured',
      user: null,
      accessToken: null,
      expiresAtSec: null,
      configError: options.configError,
      authError: options.authError ?? null,
      notice: options.notice ?? null,
      isPasswordRecovery: false,
    };
  }
  if (!session || !session.user) {
    return {
      status: 'unauthenticated',
      user: null,
      accessToken: null,
      expiresAtSec: null,
      configError: null,
      authError: options.authError ?? null,
      notice: options.notice ?? null,
      isPasswordRecovery: false,
    };
  }
  return {
    status: 'authenticated',
    user: mapSupabaseUserToProfile(session.user),
    accessToken: session.access_token,
    expiresAtSec: session.expires_at ?? null,
    configError: null,
    authError: options.authError ?? null,
    notice: options.notice ?? null,
    isPasswordRecovery: Boolean(options.isPasswordRecovery),
  };
}

function classifySupabaseAuthError(error: unknown, context: 'login' | 'register' | 'reset' | 'general'): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error ?? 'Authentication error.');

  const lower = message.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('load failed') ||
    lower.includes('fetch') ||
    lower.includes('timeout')
  ) {
    return 'Unable to reach Supabase authentication servers. Check your network connection and retry.';
  }
  if (context === 'login') {
    if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
      return 'Incorrect email or password.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Please confirm your email address via the link sent to your inbox before signing in.';
    }
    if (lower.includes('too many requests') || lower.includes('rate limit')) {
      return 'Too many sign-in attempts. Please wait a moment and try again.';
    }
  }
  if (context === 'register') {
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Too many registration requests right now. Please wait before trying again.';
    }
    if (lower.includes('password')) {
      return 'Password does not meet security requirements (minimum 8 characters with letters and numbers).';
    }
  }
  if (lower.includes('expired') || lower.includes('invalid_grant')) {
    return 'Your authentication link or session has expired. Please try again.';
  }
  return message || 'Authentication request failed.';
}

function buildAppOriginUrl(path: string): string {
  if (typeof window === 'undefined' || !window.location) {
    return `http://localhost:5173${path}`;
  }
  return `${window.location.origin}${path}`;
}

/**
 * Creates the production Supabase Auth service adapter backed by the singleton SupabaseClient.
 */
export function createSupabaseAuthService(
  deps: {
    getClient?: () => SupabaseClient | null;
    getConfigStatus?: typeof getSupabaseConfigStatus;
    isGoogleEnabled?: typeof isGoogleOAuthEnabled;
  } = {},
): AuthServiceAdapter {
  const resolveClient = deps.getClient ?? getSupabaseClient;
  const resolveConfig = deps.getConfigStatus ?? getSupabaseConfigStatus;
  const resolveGoogle = deps.isGoogleEnabled ?? isGoogleOAuthEnabled;

  return {
    getConfigStatus() {
      const cfg = resolveConfig();
      return {
        configured: cfg.configured,
        googleOAuthEnabled: cfg.googleOAuthEnabled,
        error: cfg.error,
      };
    },

    async getInitialSession(): Promise<AuthSessionSnapshot> {
      const cfg = resolveConfig();
      const client = resolveClient();
      if (!cfg.configured || !client) {
        setLatestAccessToken(null);
        return sessionToSnapshot(null, { configError: cfg.error });
      }

      try {
        const { data, error } = await client.auth.getSession();
        if (error) {
          setLatestAccessToken(null);
          return sessionToSnapshot(null, {
            authError: classifySupabaseAuthError(error, 'general'),
          });
        }

        const session = data.session;
        if (!session) {
          setLatestAccessToken(null);
          return sessionToSnapshot(null);
        }

        // Proactively refresh if token is expired or within 30s of expiry
        const nowSec = Math.floor(Date.now() / 1000);
        if (session.expires_at && session.expires_at <= nowSec + 30) {
          const refreshed = await client.auth.refreshSession();
          if (refreshed.error || !refreshed.data.session) {
            await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
            setLatestAccessToken(null);
            return sessionToSnapshot(null, {
              notice: 'Your previous session expired. Please sign in again.',
            });
          }
          setLatestAccessToken(refreshed.data.session.access_token);
          return sessionToSnapshot(refreshed.data.session);
        }

        setLatestAccessToken(session.access_token);
        return sessionToSnapshot(session);
      } catch (err) {
        setLatestAccessToken(null);
        return sessionToSnapshot(null, {
          authError: classifySupabaseAuthError(err, 'general'),
        });
      }
    },

    onAuthStateChange(listener: (payload: AuthStateChangePayload) => void): () => void {
      const client = resolveClient();
      if (!client) {
        return () => undefined;
      }
      const { data } = client.auth.onAuthStateChange((event, session) => {
        setLatestAccessToken(session?.access_token ?? null);
        const mappedEvent =
          event === 'INITIAL_SESSION' ||
          event === 'SIGNED_IN' ||
          event === 'SIGNED_OUT' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED' ||
          event === 'PASSWORD_RECOVERY'
            ? event
            : session
              ? 'SIGNED_IN'
              : 'SIGNED_OUT';

        const notice =
          mappedEvent === 'PASSWORD_RECOVERY'
            ? 'Password recovery session verified. Choose a new password below.'
            : null;
        listener({
          event: mappedEvent,
          snapshot: sessionToSnapshot(session, {
            isPasswordRecovery: mappedEvent === 'PASSWORD_RECOVERY',
            notice,
          }),
        });
      });

      return () => {
        data.subscription.unsubscribe();
      };
    },

    async signUp(input: RegisterCredentialsInput) {
      const client = resolveClient();
      const cfg = resolveConfig();
      if (!cfg.configured || !client) {
        return { ok: false, error: cfg.error ?? 'Supabase Auth is not configured.' };
      }

      try {
        const cleanName = input.fullName.trim();
        const cleanEmail = input.email.trim();
        const { data, error } = await client.auth.signUp({
          email: cleanEmail,
          password: input.password,
          options: {
            emailRedirectTo: buildAppOriginUrl('/auth/callback'),
            data: {
              full_name: cleanName,
            },
          },
        });

        // Prevent leaking existing email registration details (both explicit error and Supabase obfuscated identities)
        if (error) {
          const lower = error.message.toLowerCase();
          if (lower.includes('already registered') || lower.includes('user already exists')) {
            return {
              ok: true,
              data: { requiresEmailConfirmation: true, user: null },
              message:
                'If this email is eligible, a confirmation link has been dispatched. Check your inbox or sign in if you already registered.',
            };
          }
          return {
            ok: false,
            error: classifySupabaseAuthError(error, 'register'),
            code: error.code,
          };
        }

        const identitiesCount = Array.isArray(data.user?.identities)
          ? data.user.identities.length
          : 1;
        if (data.user && identitiesCount === 0) {
          return {
            ok: true,
            data: { requiresEmailConfirmation: true, user: null },
            message:
              'If this email is eligible, a confirmation link has been dispatched. Check your inbox or sign in if you already registered.',
          };
        }

        if (data.session?.access_token) {
          setLatestAccessToken(data.session.access_token);
        }

        const requiresConfirmation = !data.session;
        return {
          ok: true,
          data: {
            requiresEmailConfirmation: requiresConfirmation,
            user: data.user ? mapSupabaseUserToProfile(data.user) : null,
          },
          message: requiresConfirmation
            ? 'Account created. Please check your email inbox to confirm your address before signing in.'
            : 'Account created and signed in.',
        };
      } catch (err) {
        return {
          ok: false,
          error: classifySupabaseAuthError(err, 'register'),
        };
      }
    },

    async signInWithPassword(input: LoginCredentialsInput) {
      const client = resolveClient();
      const cfg = resolveConfig();
      if (!cfg.configured || !client) {
        return { ok: false, error: cfg.error ?? 'Supabase Auth is not configured.' };
      }

      try {
        const { data, error } = await client.auth.signInWithPassword({
          email: input.email.trim(),
          password: input.password,
        });

        if (error || !data.user || !data.session) {
          return {
            ok: false,
            error: classifySupabaseAuthError(
              error ?? new Error('Unable to establish authenticated session.'),
              'login',
            ),
            code: error?.code,
          };
        }

        setLatestAccessToken(data.session.access_token);
        return {
          ok: true,
          data: mapSupabaseUserToProfile(data.user),
        };
      } catch (err) {
        return {
          ok: false,
          error: classifySupabaseAuthError(err, 'login'),
        };
      }
    },

    async signOut(): Promise<AuthActionResult> {
      const client = resolveClient();
      setLatestAccessToken(null);
      if (!client) {
        return { ok: true };
      }
      try {
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error) {
          return {
            ok: false,
            error: classifySupabaseAuthError(error, 'general'),
          };
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: classifySupabaseAuthError(err, 'general'),
        };
      }
    },

    async sendPasswordResetEmail(email: string): Promise<AuthActionResult> {
      const client = resolveClient();
      const cfg = resolveConfig();
      if (!cfg.configured || !client) {
        return { ok: false, error: cfg.error ?? 'Supabase Auth is not configured.' };
      }
      try {
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: buildAppOriginUrl('/reset-password'),
        });
        if (error) {
          return {
            ok: false,
            error: classifySupabaseAuthError(error, 'reset'),
          };
        }
        return {
          ok: true,
          message:
            'If an account exists for that email address, a password recovery link has been sent.',
        };
      } catch (err) {
        return {
          ok: false,
          error: classifySupabaseAuthError(err, 'reset'),
        };
      }
    },

    async updatePassword(newPassword: string): Promise<AuthActionResult> {
      const client = resolveClient();
      const cfg = resolveConfig();
      if (!cfg.configured || !client) {
        return { ok: false, error: cfg.error ?? 'Supabase Auth is not configured.' };
      }
      try {
        const { error } = await client.auth.updateUser({ password: newPassword });
        if (error) {
          return {
            ok: false,
            error: classifySupabaseAuthError(error, 'reset'),
          };
        }
        return {
          ok: true,
          message: 'Your password has been updated successfully.',
        };
      } catch (err) {
        return {
          ok: false,
          error: classifySupabaseAuthError(err, 'reset'),
        };
      }
    },

    async signInWithGoogle(redirectPath?: string): Promise<AuthActionResult> {
      const client = resolveClient();
      const cfg = resolveConfig();
      if (!cfg.configured || !client) {
        return { ok: false, error: cfg.error ?? 'Supabase Auth is not configured.' };
      }
      if (!resolveGoogle()) {
        return {
          ok: false,
          error: 'Google OAuth is not enabled in this environment configuration.',
        };
      }
      try {
        const safeNext = sanitizeInternalRedirectPath(redirectPath, '/overview');
        const callbackUrl = `${buildAppOriginUrl('/auth/callback')}?redirect=${encodeURIComponent(safeNext)}`;
        const { error } = await client.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: callbackUrl,
          },
        });
        if (error) {
          return {
            ok: false,
            error: classifySupabaseAuthError(error, 'login'),
          };
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: classifySupabaseAuthError(err, 'login'),
        };
      }
    },

    async exchangeCodeForSession(code: string): Promise<AuthActionResult> {
      const client = resolveClient();
      const cfg = resolveConfig();
      if (!cfg.configured || !client) {
        return { ok: false, error: cfg.error ?? 'Supabase Auth is not configured.' };
      }
      try {
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error) {
          return {
            ok: false,
            error: classifySupabaseAuthError(error, 'general'),
          };
        }
        setLatestAccessToken(data.session?.access_token ?? null);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: classifySupabaseAuthError(err, 'general'),
        };
      }
    },
  };
}

export const defaultAuthService: AuthServiceAdapter = createSupabaseAuthService();
