import { useEffect, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { useVoiceRuntime } from '../../app/AppRuntimeProvider';
import type { PendingConfirmationSummary } from '../../stores/appStore';
import { Badge, Button } from '../ui';

export interface GlobalConfirmationBannerViewProps {
  pendingConfirmation: PendingConfirmationSummary | null;
  nowMs?: number;
  onConfirm: () => void;
  onReject: () => void;
}

/** Pure presentational ConfirmationGate banner rendered inside ProductShell across routes. */
export function GlobalConfirmationBannerView({
  pendingConfirmation,
  nowMs = Date.now(),
  onConfirm,
  onReject,
}: GlobalConfirmationBannerViewProps) {
  if (!pendingConfirmation) {
    return null;
  }

  const remainingSec = Math.max(0, Math.ceil((pendingConfirmation.expiresAtMs - nowMs) / 1000));
  const isExpired = remainingSec <= 0;

  return (
    <div
      role="region"
      aria-label="Pending action confirmation"
      className="flex flex-wrap items-center justify-between gap-4 rounded-[16px] border border-warning/40 bg-warning/10 px-5 py-3.5"
    >
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-on-surface">
              Confirmation required
            </span>
            <Badge tone="warning">{pendingConfirmation.toolName}</Badge>
            <span className="text-xs font-semibold text-warning tabular-nums">
              {isExpired ? 'Expired' : `${remainingSec}s remaining`}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-on-surface-variant">
            {pendingConfirmation.summary} — confirm below or say &ldquo;yes&rdquo; to apply.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={isExpired}
          onClick={onConfirm}
          icon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Confirm
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={onReject}
          icon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}

/** Connected ConfirmationGate banner consuming singleton voice runtime. */
export function GlobalConfirmationBanner() {
  const { pendingConfirmation, confirmPendingAction, cancelPendingAction } = useVoiceRuntime();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!pendingConfirmation) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingConfirmation]);

  return (
    <GlobalConfirmationBannerView
      pendingConfirmation={pendingConfirmation}
      nowMs={nowMs}
      onConfirm={confirmPendingAction}
      onReject={cancelPendingAction}
    />
  );
}
