import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, UserPlus } from 'lucide-react';
import { Badge, BrandLogo, Button, Card, ErrorState, Input } from '../components/ui';
import {
  validateEmailFormat,
  validatePasswordStrength,
} from '../features/auth/authService';
import { useAuth } from '../features/auth/useAuth';
import { isOnboardingCompleted } from './OnboardingPage';

export interface RegisterPageProps {
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

export function RegisterPage({ onNavigate }: RegisterPageProps) {
  const {
    status,
    user,
    configError,
    signUp,
    clearAuthNotices,
  } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});

  useEffect(() => {
    if (status === 'authenticated' && user) {
      onNavigate(isOnboardingCompleted(user.id) ? '/overview' : '/onboarding', { replace: true });
    }
  }, [status, user, onNavigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAuthNotices();
    setSubmitError(null);
    setConfirmationMessage(null);

    const nameErr =
      fullName.trim().length < 2
        ? 'Enter your full name (at least 2 characters).'
        : undefined;
    const emailErr = validateEmailFormat(email) ?? undefined;
    const passErr = validatePasswordStrength(password) ?? undefined;
    const confirmErr =
      confirmPassword !== password ? 'Passwords do not match.' : undefined;

    if (nameErr || emailErr || passErr || confirmErr) {
      setFieldErrors({
        fullName: nameErr,
        email: emailErr,
        password: passErr,
        confirmPassword: confirmErr,
      });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const res = await signUp({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
    });
    setSubmitting(false);

    if (!res.ok) {
      setSubmitError(res.error);
      return;
    }

    if (res.data?.requiresEmailConfirmation) {
      setConfirmationMessage(
        res.message ??
          'Please check your email inbox to confirm your account before signing in.',
      );
      return;
    }

    const uid = res.data?.user?.id ?? null;
    onNavigate(isOnboardingCompleted(uid) ? '/overview' : '/onboarding', { replace: true });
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
          <Badge tone="neutral">Account Setup</Badge>
        </div>

        <Card tone="low" padding="lg" className="flex flex-col gap-6 border-outline-strong">
          <div className="flex flex-col gap-2">
            <BrandLogo />
            <h1 className="mt-2 font-display text-2xl font-medium tracking-tight text-on-surface">
              Create your FORMOS account
            </h1>
            <p className="text-xs leading-relaxed text-on-surface-variant">
              Create an isolated athlete profile to separate workout history, onboarding preferences, and trainer memory.
            </p>
          </div>

          {isMisconfigured && configError && (
            <ErrorState title="Supabase configuration required" message={configError} />
          )}

          {submitError && <ErrorState title="Registration error" message={submitError} />}

          {confirmationMessage ? (
            <div className="flex flex-col gap-4 rounded-[14px] border border-primary/40 bg-primary-container/30 p-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-semibold text-on-surface">
                    Check your email
                  </p>
                  <p className="text-xs leading-relaxed text-on-surface-variant">
                    {confirmationMessage}
                  </p>
                </div>
              </div>
              <Button
                variant="primary"
                size="md"
                onClick={() => onNavigate('/login')}
              >
                Go to Sign In
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <Input
                id="register-fullname"
                type="text"
                autoComplete="name"
                label="Full name"
                placeholder="Alex Rivera"
                value={fullName}
                error={fieldErrors.fullName}
                disabled={submitting || isMisconfigured}
                onChange={(e) => setFullName(e.target.value)}
              />

              <Input
                id="register-email"
                type="email"
                autoComplete="email"
                label="Email address"
                placeholder="alex@example.com"
                value={email}
                error={fieldErrors.email}
                disabled={submitting || isMisconfigured}
                onChange={(e) => setEmail(e.target.value)}
              />

              <div className="relative">
                <Input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  label="Password"
                  placeholder="At least 8 chars, letter + number"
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
                  className="absolute top-8 right-3 text-muted hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="relative">
                <Input
                  id="register-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  label="Confirm password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  error={fieldErrors.confirmPassword}
                  disabled={submitting || isMisconfigured}
                  className="pr-10"
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute top-8 right-3 text-muted hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                loading={submitting || status === 'loading'}
                disabled={isMisconfigured}
                icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}
              >
                Create Account
              </Button>
            </form>
          )}

          <div className="flex items-center justify-between border-t border-outline pt-4 text-xs text-on-surface-variant">
            <span>Already have an account?</span>
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/login');
              }}
              className="font-semibold text-primary hover:underline"
            >
              Sign in →
            </a>
          </div>
        </Card>
      </div>
    </div>
  );
}
