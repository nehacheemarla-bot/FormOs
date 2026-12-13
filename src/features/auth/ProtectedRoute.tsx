import { useEffect, type ReactNode } from 'react';
import { BrandLogo, Card } from '../../components/ui';
import { sanitizeInternalRedirectPath } from './authService';
import { useAuth } from './useAuth';

export interface ProtectedRouteProps {
  currentPath: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
  children: ReactNode;
}

/**
 * Guards authenticated FORMOS workspaces without ever mounting camera, microphone,
 * or AppRuntimeProvider until a valid Supabase session is confirmed.
 */
export function ProtectedRoute({
  currentPath,
  onNavigate,
  children,
}: ProtectedRouteProps) {
  const { status, configError } = useAuth();
  const safeRedirect = sanitizeInternalRedirectPath(currentPath, '/overview');

  useEffect(() => {
    if (status === 'unauthenticated' || status === 'misconfigured') {
      const target = `/login?redirect=${encodeURIComponent(safeRedirect)}`;
      onNavigate(target, { replace: true });
    }
  }, [status, safeRedirect, onNavigate]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface px-5 text-on-surface">
        <Card tone="low" padding="lg" className="flex w-full max-w-md flex-col items-center gap-4 text-center">
          <BrandLogo />
          <div
            className="h-8 w-8 animate-spin rounded-full border-2 border-outline border-t-primary"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-1">
            <p className="font-display text-base font-medium text-on-surface">
              Verifying session…
            </p>
            <p className="text-xs text-on-surface-variant">
              Checking your FORMOS account state before starting the training studio.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  if (status === 'unauthenticated' || status === 'misconfigured') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface px-5 text-on-surface">
        <Card tone="low" padding="lg" className="flex w-full max-w-md flex-col gap-3">
          <BrandLogo />
          <p className="font-display text-base font-medium text-on-surface">
            Authentication required
          </p>
          <p className="text-xs text-on-surface-variant">
            {configError ?? 'Redirecting you to sign in to access FORMOS.'}
          </p>
          <div>
            <a
              href={`/login?redirect=${encodeURIComponent(safeRedirect)}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(`/login?redirect=${encodeURIComponent(safeRedirect)}`, { replace: true });
              }}
              className="text-xs font-semibold text-primary underline underline-offset-4"
            >
              Continue to Sign In →
            </a>
          </div>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
