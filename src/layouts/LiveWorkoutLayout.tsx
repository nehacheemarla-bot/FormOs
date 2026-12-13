import type { ReactNode } from 'react';
import { ArrowLeft, Timer } from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import { Badge, BrandLogo, Button } from '../components/ui';
import { GlobalConfirmationBanner } from '../components/voice/GlobalConfirmationBanner';

export interface LiveWorkoutLayoutProps {
  badgeLabel: string;
  sessionTitle: string;
  elapsedSeconds?: number;
  backLabel?: string;
  backPath?: string;
  onNavigate: (path: string) => void;
  children: ReactNode;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Focused, distraction-free Stitch layout for /live and /rest routes.
 * Collapses the desktop sidebar while preserving GlobalConfirmationBanner and voice connectivity state.
 */
export function LiveWorkoutLayout({
  badgeLabel,
  sessionTitle,
  elapsedSeconds = 0,
  backLabel = 'Overview',
  backPath = '/overview',
  onNavigate,
  children,
}: LiveWorkoutLayoutProps) {
  const { voice } = useAppRuntime();
  const isVoiceActive =
    voice.voiceStatus === 'connected' ||
    voice.voiceStatus === 'listening' ||
    voice.voiceStatus === 'speaking';

  return (
    <div className="flex min-h-screen w-full flex-col bg-surface text-on-surface">
      <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-outline bg-surface-container-low px-5 lg:px-8">
        <div className="flex items-center gap-5">
          <a
            href="/overview"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/overview');
            }}
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <BrandLogo compact />
          </a>

          <div className="hidden items-center gap-3 border-l border-outline pl-5 sm:flex">
            <Badge tone="primary" dot pulseDot>
              {badgeLabel}
            </Badge>
            <span className="text-sm font-semibold text-on-surface">{sessionTitle}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Badge
            tone={
              isVoiceActive
                ? 'success'
                : voice.voiceStatus === 'reconnecting'
                  ? 'warning'
                  : voice.voiceStatus === 'error'
                    ? 'error'
                    : 'neutral'
            }
            dot
            pulseDot={isVoiceActive || voice.voiceStatus === 'reconnecting'}
            className="hidden md:inline-flex"
          >
            {voice.voiceStatus === 'speaking'
              ? 'FORMOS speaking'
              : voice.voiceStatus === 'listening'
                ? 'Voice listening'
                : voice.voiceStatus === 'connected'
                  ? 'Voice connected'
                  : voice.voiceStatus === 'reconnecting'
                    ? 'Reconnecting Gemini'
                    : 'Voice offline'}
          </Badge>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-outline bg-surface px-3 py-1.5 text-sm font-semibold text-on-surface tabular-nums">
            <Timer className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
            <span className="font-metric">{formatClock(elapsedSeconds)}</span>
          </div>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate(backPath)}
            icon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {backLabel}
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-screen-2xl flex-1 flex-col gap-5 px-5 py-6 lg:px-8">
        <GlobalConfirmationBanner />
        {children}
      </main>
    </div>
  );
}
