import { useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { BrandLogo, Button, Card, ErrorState, Input } from '../components/ui';
import { validateEmailFormat } from '../features/auth/authService';
import { useAuth } from '../features/auth/useAuth';

export interface ForgotPasswordPageProps {
  onNavigate: (path: string) => void;
}

export function ForgotPasswordPage({ onNavigate }: ForgotPasswordPageProps) {
  const { status, configError, sendPasswordResetEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  const isMisconfigured = status === 'misconfigured';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSentMessage(null);

    const err = validateEmailFormat(email);
    if (err) {
      setEmailError(err);
      return;
    }

    setEmailError(undefined);
    setSubmitting(true);
    const res = await sendPasswordResetEmail(email);
    setSubmitting(false);

    if (!res.ok) {
      setSubmitError(res.error);
      return;
    }

    setSentMessage(
      res.message ??
        'If an account exists for that email address, a password recovery link has been sent.',
    );
  };

  return (
    <div className="min-h-screen bg-surface px-5 py-8 text-on-surface">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <a
          href="/login"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/login');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Sign In</span>
        </a>

        <Card tone="low" padding="lg" className="flex flex-col gap-6 border-outline-strong">
          <div className="flex flex-col gap-2">
            <BrandLogo />
            <h1 className="mt-2 font-display text-2xl font-medium tracking-tight text-on-surface">
              Reset your password
            </h1>
            <p className="text-xs leading-relaxed text-on-surface-variant">
              Enter your registered email address and Supabase will send a password recovery link redirecting to FORMOS.
            </p>
          </div>

          {isMisconfigured && configError && (
            <ErrorState title="Supabase configuration required" message={configError} />
          )}

          {submitError && <ErrorState title="Reset request failed" message={submitError} />}

          {sentMessage ? (
            <div className="flex flex-col gap-4 rounded-[14px] border border-primary/40 bg-primary-container/30 p-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-on-surface">{sentMessage}</p>
              </div>
              <Button variant="secondary" size="md" onClick={() => onNavigate('/login')}>
                Return to Sign In
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                label="Email address"
                placeholder="you@example.com"
                value={email}
                error={emailError}
                disabled={submitting || isMisconfigured}
                onChange={(e) => setEmail(e.target.value)}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                loading={submitting}
                disabled={isMisconfigured}
                icon={<Mail className="h-4 w-4" aria-hidden="true" />}
              >
                Send Reset Link
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
