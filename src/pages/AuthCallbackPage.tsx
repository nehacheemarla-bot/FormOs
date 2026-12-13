import { useEffect, useState } from 'react';
import { BrandLogo, Button, Card, ErrorState } from '../components/ui';
import { sanitizeInternalRedirectPath } from '../features/auth/authService';
import { useAuth } from '../features/auth/useAuth';
import { isOnboardingCompleted } from './OnboardingPage';

export interface AuthCallbackPageProps {
  query: Record<string, string>;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

/**
 * Handles Supabase PKCE code exchange and OAuth / email confirmation callbacks cleanly
 * without risking open redirects or leaving users stuck on blank callback views.
 */
export function AuthCallbackPage({ query, onNavigate }: AuthCallbackPageProps) {
  const { status, user, isPasswordRecovery, exchangeCodeForSession } = useAuth();
  const [callbackError, setCallbackError] = useState<string | null>(
    query.error_description ?? query.error ?? null,
  );
  const [exchanged, setExchanged] = useState(false);

  const code = query.code;
  const safeRedirect = query.redirect
    ? sanitizeInternalRedirectPath(query.redirect, '/overview')
    : null;

  useEffect(() => {
    if (!code || exchanged || callbackError) return;
    let cancelled = false;
    setExchanged(true);
    void exchangeCodeForSession(code).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setCallbackError(res.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [code, exchanged, callbackError, exchangeCodeForSession]);

  useEffect(() => {
    if (callbackError) return;
    if (isPasswordRecovery) {
      onNavigate('/reset-password', { replace: true });
      return;
    }
    if (status === 'authenticated' && user) {
      const target =
        safeRedirect ?? (isOnboardingCompleted(user.id) ? '/overview' : '/onboarding');
      onNavigate(target, { replace: true });
    }
  }, [callbackError, isPasswordRecovery, status, user, safeRedirect, onNavigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface px-5 text-on-surface">
      <Card tone="low" padding="lg" className="flex w-full max-w-md flex-col gap-4 border-outline-strong">
        <BrandLogo />
        {callbackError ? (
          <>
            <ErrorState title="Authentication callback failed" message={callbackError} />
            <Button variant="primary" size="md" onClick={() => onNavigate('/login', { replace: true })}>
              Return to Sign In
            </Button>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <div
              className="h-8 w-8 animate-spin rounded-full border-2 border-outline border-t-primary"
              aria-hidden="true"
            />
            <p className="font-display text-base font-medium text-on-surface">
              Completing sign-in…
            </p>
            <p className="text-xs text-on-surface-variant">
              Validating your Supabase authentication callback safely.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
