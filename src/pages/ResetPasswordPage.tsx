import { useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { BrandLogo, Button, Card, ErrorState, Input } from '../components/ui';
import { validatePasswordStrength } from '../features/auth/authService';
import { useAuth } from '../features/auth/useAuth';

export interface ResetPasswordPageProps {
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

export function ResetPasswordPage({ onNavigate }: ResetPasswordPageProps) {
  const { status, configError, notice, updatePassword } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    password?: string;
    confirmPassword?: string;
  }>({});

  const isMisconfigured = status === 'misconfigured';
  const hasRecoveryOrAuthSession = status === 'authenticated';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const passErr = validatePasswordStrength(newPassword) ?? undefined;
    const confirmErr =
      confirmPassword !== newPassword ? 'Passwords do not match.' : undefined;
    if (passErr || confirmErr) {
      setFieldErrors({ password: passErr, confirmPassword: confirmErr });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const res = await updatePassword(newPassword);
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }

    setSuccessMsg(res.message ?? 'Password updated. You can now continue into FORMOS.');
  };

  return (
    <div className="min-h-screen bg-surface px-5 py-8 text-on-surface">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <Card tone="low" padding="lg" className="flex flex-col gap-6 border-outline-strong">
          <div className="flex flex-col gap-2">
            <BrandLogo />
            <h1 className="mt-2 font-display text-2xl font-medium tracking-tight text-on-surface">
              Choose a new password
            </h1>
            <p className="text-xs leading-relaxed text-on-surface-variant">
              Complete password recovery for your FORMOS account.
            </p>
          </div>

          {isMisconfigured && configError && (
            <ErrorState title="Supabase configuration required" message={configError} />
          )}

          {notice && !errorMsg && !successMsg && (
            <div className="rounded-[12px] border border-primary/40 bg-primary-container/30 px-3.5 py-2.5 text-xs text-primary">
              {notice}
            </div>
          )}

          {errorMsg && <ErrorState title="Unable to update password" message={errorMsg} />}

          {successMsg ? (
            <div className="flex flex-col gap-4 rounded-[14px] border border-primary/40 bg-primary-container/30 p-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-xs text-on-surface">{successMsg}</p>
              </div>
              <Button
                variant="primary"
                size="md"
                onClick={() => onNavigate('/overview', { replace: true })}
              >
                Continue to Dashboard
              </Button>
            </div>
          ) : !hasRecoveryOrAuthSession && status !== 'loading' ? (
            <div className="flex flex-col gap-4">
              <ErrorState
                title="Recovery session unavailable"
                message="Open this page directly from your Supabase password reset email link, or request a new reset link."
              />
              <Button variant="secondary" size="md" onClick={() => onNavigate('/forgot-password')}>
                Request New Reset Link
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <div className="relative">
                <Input
                  id="reset-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  label="New password"
                  placeholder="At least 8 chars, letter + number"
                  value={newPassword}
                  error={fieldErrors.password}
                  disabled={submitting || isMisconfigured || status === 'loading'}
                  className="pr-10"
                  onChange={(e) => setNewPassword(e.target.value)}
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

              <Input
                id="reset-confirm-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                label="Confirm new password"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                error={fieldErrors.confirmPassword}
                disabled={submitting || isMisconfigured || status === 'loading'}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                loading={submitting || status === 'loading'}
                disabled={isMisconfigured}
                icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
              >
                Update Password
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
