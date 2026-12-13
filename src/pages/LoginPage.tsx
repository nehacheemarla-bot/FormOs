import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, LogIn, ShieldAlert } from 'lucide-react';
import { Badge, BrandLogo, Button, Card, ErrorState, Input } from '../components/ui';
import { sanitizeInternalRedirectPath, validateEmailFormat } from '../features/auth/authService';
import { useAuth } from '../features/auth/useAuth';
import { isOnboardingCompleted } from './OnboardingPage';

export interface LoginPageProps {
  redirectParam?: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

export function LoginPage({ redirectParam, onNavigate }: LoginPageProps) {
  const {
    status,
    user,
    configError,
    authError,
    notice,
    googleOAuthEnabled,
    signInWithPassword,
    signInWithGoogle,
    clearAuthNotices,
  } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const hasExplicitRedirect = Boolean(redirectParam && redirectParam.trim().length > 0);
  const safeRedirect = sanitizeInternalRedirectPath(redirectParam, '/overview');

  useEffect(() => {
    if (status === 'authenticated' && user) {
      const target = hasExplicitRedirect
        ? safeRedirect
        : isOnboardingCompleted(user.id)
          ? '/overview'
          : '/onboarding';
      onNavigate(target, { replace: true });
    }
  }, [status, user, hasExplicitRedirect, safeRedirect, onNavigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAuthNotices();
    setSubmitError(null);

    const emailErr = validateEmailFormat(email);
    const passwordErr = password.length === 0 ? 'Password is required.' : undefined;
    if (emailErr || passwordErr) {
      setFieldErrors({
        email: emailErr ?? undefined,
        password: passwordErr,
      });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const res = await signInWithPassword({ email, password });
    setSubmitting(false);

    if (!res.ok) {
      setSubmitError(res.error);
      return;
    }

    const signedInUserId = res.data?.id ?? null;
    const target = hasExplicitRedirect
      ? safeRedirect
      : isOnboardingCompleted(signedInUserId)
        ? '/overview'
        : '/onboarding';
    onNavigate(target, { replace: true });
  };

  const handleGoogleSignIn = async () => {
    setSubmitError(null);
    setSubmitting(true);
    const res = await signInWithGoogle(safeRedirect);
    if (!res.ok) {
      setSubmitting(false);
      setSubmitError(res.error);
    }
  };

  const isMisconfigured = status === 'misconfigured';

  return (
    <div className="min-h-screen bg-surface px-5 py-8 text-on-surface">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <div className="flex items-center justify-between">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </a>
          <Badge tone="neutral">Supabase Auth</Badge>
        </div>

        <Card tone="low" padding="lg" className="flex flex-col gap-6 border-outline-strong">
          <div className="flex flex-col gap-2">
            <BrandLogo />
            <h1 className="mt-2 font-display text-2xl font-medium tracking-tight text-on-surface">
              Sign in to FORMOS
            </h1>
            <p className="text-xs leading-relaxed text-on-surface-variant">
              Access your personal workouts, trainer memory, adaptive coaching, and local computer vision studio.
            </p>
          </div>

          {isMisconfigured && configError && (
            <ErrorState title="Supabase configuration required" message={configError} />
          )}

          {!isMisconfigured && notice && (
            <div
              role="status"
              className="rounded-[12px] border border-primary/40 bg-primary-container/40 px-3.5 py-2.5 text-xs text-primary"
            >
              {notice}
            </div>
          )}

          {(submitError || authError) && (
            <ErrorState
              title="Unable to sign in"
              message={submitError ?? authError ?? 'Sign-in failed.'}
            />
          )}

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              label="Email address"
              placeholder="you@example.com"
              value={email}
              error={fieldErrors.email}
              disabled={submitting || isMisconfigured}
              onChange={(e) => setEmail(e.target.value)}
            />

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="text-xs font-semibold text-on-surface-variant"
                >
                  Password
                </label>
                <a
                  href="/forgot-password"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/forgot-password');
                  }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Forgot password?
                </a>
              </div>

              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  error={fieldErrors.password}
                  disabled={submitting || isMisconfigured}
                  className="pr-10"
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-2.5 right-3 text-muted hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              loading={submitting || status === 'loading'}
              disabled={isMisconfigured}
              icon={<LogIn className="h-4 w-4" aria-hidden="true" />}
            >
              Sign In
            </Button>
          </form>

          {googleOAuthEnabled && !isMisconfigured && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 text-[11px] text-muted">
                <span className="h-px flex-1 bg-outline" />
                <span>OR</span>
                <span className="h-px flex-1 bg-outline" />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="md"
                className="w-full"
                disabled={submitting}
                onClick={handleGoogleSignIn}
              >
                Continue with Google
              </Button>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-outline pt-4 text-xs text-on-surface-variant">
            <span>New to FORMOS?</span>
            <a
              href="/register"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/register');
              }}
              className="font-semibold text-primary hover:underline"
            >
              Create account →
            </a>
          </div>
        </Card>

        <div className="flex items-start gap-2 rounded-[12px] border border-outline bg-surface-container-low px-3.5 py-3 text-[11px] text-muted">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Camera and microphone stay off on login. Local browser data is isolated per account under user-scoped storage keys.
          </span>
        </div>
      </div>
    </div>
  );
}
