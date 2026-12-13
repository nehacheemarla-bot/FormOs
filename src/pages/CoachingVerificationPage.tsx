import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Mic,
  Play,
  ShieldAlert,
} from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import { runSyntheticVerificationDemoFixture } from '../engines/coachingVerificationEngine';
import type {
  CoachingVerificationOutcome,
  CoachingVerificationResult,
  CoachingVerificationSnapshot,
} from '../engines/coachingVerificationTypes';
import type { VoiceConnectionState } from '../features/voice/voiceTypes';
import { defaultWorkoutStorage } from '../services/workoutStorage';
import { useAppStore, type AgentActivityState } from '../stores/appStore';
import type { WorkoutStatus } from '../types/contracts';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  type BadgeTone,
} from '../components/ui';
import { TrainerOrb } from '../components/voice/TrainerOrb';

function getOutcomeMeta(outcome: CoachingVerificationOutcome): {
  label: string;
  tone: BadgeTone;
} {
  switch (outcome) {
    case 'improved_consistency':
      return { label: 'Improved consistency', tone: 'success' };
    case 'no_meaningful_change':
      return { label: 'No meaningful change', tone: 'neutral' };
    case 'worsened_consistency':
      return { label: 'Worsened consistency', tone: 'warning' };
    case 'insufficient_data':
      return { label: 'Insufficient data', tone: 'neutral' };
    case 'interrupted':
      return { label: 'Interrupted comparison', tone: 'error' };
  }
}

function formatMsAsSec(ms: number | null | undefined, decimals = 2): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'Unavailable';
  return `${(ms / 1000).toFixed(decimals)}s`;
}

function formatStatusSummary(snapshot: CoachingVerificationSnapshot): string {
  switch (snapshot.state) {
    case 'idle':
      return 'Waiting for eligible repetitions';
    case 'collecting_baseline':
      return `Collecting baseline (${snapshot.baselineSamples.length}/3)`;
    case 'awaiting_coaching_delivery':
      return 'Baseline ready (3/3) — awaiting tempo cue';
    case 'collecting_post_coaching':
      return `Cue delivered — collecting post-cue reps (${snapshot.postSamples.length}/3)`;
    case 'verified':
      return 'Verification completed';
    case 'insufficient_data':
      return 'Insufficient data';
    case 'interrupted':
      return 'Interrupted';
    case 'cancelled':
      return 'Cancelled';
  }
}

export interface CoachingVerificationPageViewProps {
  snapshot: CoachingVerificationSnapshot;
  persistedResults: CoachingVerificationResult[];
  demoPreview: CoachingVerificationResult | null;
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  workoutStatus: WorkoutStatus;
  onToggleDemoPreview: () => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Stitch-aligned Coaching Verification view.
 * Computes & displays before/after tempo statistics strictly from real CoachingVerificationEngine results,
 * keeping synthetic demonstration fixtures strictly separated from real history.
 */
export function CoachingVerificationPageView({
  snapshot,
  persistedResults,
  demoPreview,
  voiceStatus,
  agentActivity,
  workoutStatus,
  onToggleDemoPreview,
  onNavigate,
}: CoachingVerificationPageViewProps) {
  const realResult = snapshot.latestResult ?? persistedResults[0] ?? null;
  const displayedResult = demoPreview ?? realResult;
  const isSynthetic = demoPreview !== null;

  const outcomeMeta = displayedResult ? getOutcomeMeta(displayedResult.outcome) : null;

  const beforeBars = displayedResult?.baselineMeasurementsMs ?? [];
  const afterBars = displayedResult?.postCoachingMeasurementsMs ?? [];
  const maxDurationMs = Math.max(
    4500,
    ...beforeBars,
    ...afterBars,
  );

  const step1Text =
    snapshot.baselineSamples.length > 0
      ? `${snapshot.baselineSamples.length}/3 reps captured`
      : displayedResult
        ? `${displayedResult.baselineMeasurementsMs.length} valid baseline reps`
        : 'Waiting for 3 valid squats';

  const step2Text = displayedResult
    ? `“${displayedResult.coachingInstruction}” (${displayedResult.deliveryChannel})`
    : snapshot.activeCoachingEvent
      ? `“${snapshot.activeCoachingEvent.instruction}”`
      : 'Awaiting tempo cue delivery';

  const step3Text =
    snapshot.postSamples.length > 0
      ? `${snapshot.postSamples.length}/3 reps captured`
      : displayedResult
        ? `${displayedResult.postCoachingMeasurementsMs.length} subsequent reps`
        : 'Waiting after cue boundary';

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-outline pb-5 lg:flex-row lg:items-end">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Coaching verification · Bodyweight Squat</span>
          </div>
          <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface lg:text-4xl">
            Coaching that makes a difference.
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-on-surface-variant">
            Deterministic comparison of repetition tempo variability before and after an eligible
            coaching cue. Reports observed change honestly without claiming medical or causal proof.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigate('/live')}
            icon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Live Session
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate('/trainer')}
            icon={<Mic className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Ask AI Trainer
          </Button>
          <Button
            size="sm"
            variant={isSynthetic ? 'danger' : 'ghost'}
            onClick={onToggleDemoPreview}
            icon={<FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {isSynthetic ? 'Exit Synthetic Preview' : 'Preview Synthetic Fixture'}
          </Button>
        </div>
      </header>

      {isSynthetic && (
        <div
          role="note"
          className="flex items-center gap-2.5 rounded-[14px] border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning"
        >
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Isolated synthetic demo fixture active</strong> ([1.8s, 3.4s, 2.2s] before →
            [2.5s, 2.7s, 2.6s] after). Never mixed with persisted user workout history.
          </span>
        </div>
      )}

      {/* 5-Stage Coaching Intelligence Loop */}
      <section aria-label="Coaching intelligence loop" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-headline text-base font-semibold text-on-surface">
            Coaching intelligence loop
          </h2>
          <Badge tone="neutral">Live status: {formatStatusSummary(snapshot)}</Badge>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Card tone="low" padding="sm" className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted">01 · Baseline (≥3 reps)</span>
            <h3 className="text-sm font-semibold text-on-surface">Observation</h3>
            <p className="text-xs text-on-surface-variant">{step1Text}</p>
          </Card>

          <Card tone="low" padding="sm" className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-primary">02 · Coaching boundary</span>
            <h3 className="text-sm font-semibold text-on-surface">Instruction delivered</h3>
            <p className="text-xs text-on-surface-variant">{step2Text}</p>
          </Card>

          <Card tone="low" padding="sm" className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted">03 · Follow-up (≥3 reps)</span>
            <h3 className="text-sm font-semibold text-on-surface">Subsequent movement</h3>
            <p className="text-xs text-on-surface-variant">{step3Text}</p>
          </Card>

          <Card tone="low" padding="sm" className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted">04 · Population SD</span>
            <h3 className="text-sm font-semibold text-on-surface">Deterministic math</h3>
            <p className="text-xs text-on-surface-variant">
              {displayedResult?.baselineStats && displayedResult?.postCoachingStats
                ? `${formatMsAsSec(displayedResult.baselineStats.populationStdDevMs)} → ${formatMsAsSec(displayedResult.postCoachingStats.populationStdDevMs)} SD`
                : 'Awaiting 3+3 samples'}
            </p>
          </Card>

          <Card
            tone={displayedResult?.outcome === 'improved_consistency' ? 'default' : 'low'}
            padding="sm"
            className={
              displayedResult?.outcome === 'improved_consistency' ? 'border-primary/60' : ''
            }
          >
            <span className="text-[11px] font-semibold text-primary">05 · Outcome</span>
            <h3 className="text-sm font-semibold text-on-surface">
              {outcomeMeta ? outcomeMeta.label : 'Pending'}
            </h3>
            <p className="text-xs text-on-surface-variant">
              {displayedResult
                ? `Sufficiency: ${displayedResult.dataSufficiency}`
                : 'Complete reps during live set'}
            </p>
          </Card>
        </div>
      </section>

      {!displayedResult ? (
        <EmptyState
          title="No verified coaching comparison yet"
          description="Perform at least 3 valid bodyweight squats before an eligible tempo cue and 3 valid squats after within the same active set. You can also toggle Synthetic Preview above to inspect the deterministic math."
          action={
            <Button size="sm" variant="primary" onClick={() => onNavigate('/live')}>
              Go to Live Session
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          {/* Left 7 cols: Before & After Chart + Quantitative Stats */}
          <Card tone="low" padding="md" className="flex flex-col justify-between gap-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-headline text-base font-semibold text-on-surface">
                  Repetition duration comparison
                </h2>
                <p className="text-xs text-on-surface-variant">
                  {isSynthetic
                    ? 'Synthetic demonstration fixture (isolated)'
                    : `Measured seconds per repetition · Session ${displayedResult.sessionId}`}
                </p>
              </div>
              {outcomeMeta && <Badge tone={outcomeMeta.tone}>{outcomeMeta.label}</Badge>}
            </div>

            {beforeBars.length > 0 || afterBars.length > 0 ? (
              <div className="w-full overflow-x-auto rounded-[14px] border border-outline bg-surface p-4">
                <svg
                  viewBox="0 0 600 200"
                  className="h-auto w-full min-w-[420px]"
                  role="img"
                  aria-label="Before and after repetition duration bar chart"
                >
                  <line x1="40" y1="165" x2="580" y2="165" stroke="#2C302C" strokeWidth="1" />
                  <line
                    x1="305"
                    y1="20"
                    x2="305"
                    y2="165"
                    stroke="#2C302C"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                  />
                  <text
                    x="305"
                    y="14"
                    textAnchor="middle"
                    fill="#C7F950"
                    fontSize="11"
                    fontWeight="600"
                  >
                    Coaching cue boundary
                  </text>

                  {beforeBars.slice(0, 4).map((ms, idx) => {
                    const height = Math.max(8, Math.round((ms / maxDurationMs) * 125));
                    const x = 60 + idx * 60;
                    const y = 165 - height;
                    return (
                      <g key={`b-${idx}`}>
                        <rect x={x} y={y} width="38" height={height} rx="6" fill="#A3A7A0" />
                        <text x={x + 19} y={y - 6} textAnchor="middle" fill="#F5F5F5" fontSize="11">
                          {(ms / 1000).toFixed(2)}s
                        </text>
                        <text x={x + 19} y="185" textAnchor="middle" fill="#A3A7A0" fontSize="10">
                          Before {idx + 1}
                        </text>
                      </g>
                    );
                  })}

                  {afterBars.slice(0, 4).map((ms, idx) => {
                    const height = Math.max(8, Math.round((ms / maxDurationMs) * 125));
                    const x = 330 + idx * 60;
                    const y = 165 - height;
                    return (
                      <g key={`a-${idx}`}>
                        <rect x={x} y={y} width="38" height={height} rx="6" fill="#C7F950" />
                        <text x={x + 19} y={y - 6} textAnchor="middle" fill="#C7F950" fontSize="11">
                          {(ms / 1000).toFixed(2)}s
                        </text>
                        <text x={x + 19} y="185" textAnchor="middle" fill="#F5F5F5" fontSize="10">
                          After {idx + 1}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <div className="rounded-[14px] border border-outline bg-surface p-4 text-xs text-warning">
                Insufficient samples captured ({beforeBars.length} before, {afterBars.length} after).
                {displayedResult.interruptionReason
                  ? ` Interruption reason: ${displayedResult.interruptionReason}.`
                  : ''}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 border-t border-outline-variant pt-4 text-xs sm:grid-cols-4 tabular-nums">
              <div>
                <span className="block text-[11px] text-muted">Mean (before → after)</span>
                <span className="font-metric text-sm font-semibold text-on-surface">
                  {formatMsAsSec(displayedResult.baselineStats?.meanMs)} →{' '}
                  {formatMsAsSec(displayedResult.postCoachingStats?.meanMs)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-muted">Pop. SD (before → after)</span>
                <span className="font-metric text-sm font-semibold text-primary">
                  {formatMsAsSec(displayedResult.baselineStats?.populationStdDevMs)} →{' '}
                  {formatMsAsSec(displayedResult.postCoachingStats?.populationStdDevMs)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-muted">Duration range</span>
                <span className="font-metric text-sm font-semibold text-on-surface">
                  {formatMsAsSec(displayedResult.baselineStats?.rangeMs)} →{' '}
                  {formatMsAsSec(displayedResult.postCoachingStats?.rangeMs)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-muted">Variability delta</span>
                <span className="font-metric text-sm font-semibold text-on-surface">
                  {displayedResult.absoluteStdDevChangeMs !== null
                    ? `${Math.round(displayedResult.absoluteStdDevChangeMs)} ms`
                    : 'Unavailable'}
                  {displayedResult.percentageStdDevReduction !== null
                    ? ` (${displayedResult.percentageStdDevReduction.toFixed(1)}%)`
                    : ''}
                </span>
              </div>
            </div>
          </Card>

          {/* Right 5 cols: Non-Causal Explanation, Threshold & Limitations */}
          <Card tone="low" padding="md" className="flex flex-col justify-between gap-4 lg:col-span-5">
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <TrainerOrb
                  voiceStatus={voiceStatus}
                  agentActivity={agentActivity}
                  workoutStatus={workoutStatus}
                  size="sm"
                />
                <div>
                  <p className="text-xs font-semibold text-primary">Outcome summary</p>
                  <p className="text-[11px] text-muted">
                    Threshold heuristic: ±{displayedResult.minStdDevChangeThresholdMs} ms SD
                  </p>
                </div>
              </div>

              <div className="rounded-[14px] border border-outline bg-surface p-4 text-sm">
                <div className="flex items-center gap-2 font-semibold text-on-surface">
                  {displayedResult.outcome === 'improved_consistency' ? (
                    <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                  ) : displayedResult.outcome === 'interrupted' ? (
                    <ShieldAlert className="h-4 w-4 text-error" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
                  )}
                  <span>{outcomeMeta?.label}</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
                  {displayedResult.explanation}
                </p>
              </div>

              <div>
                <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">
                  Scientific &amp; measurement limitations
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs text-on-surface-variant">
                  {displayedResult.limitations.map((lim) => (
                    <li key={lim}>• {lim}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="border-t border-outline-variant pt-3 text-xs text-muted tabular-nums">
              Persisted real comparisons: {persistedResults.length}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

/** Connected /coaching/verification page loading persisted verifications cleanly. */
export function CoachingVerificationPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { voice } = useAppRuntime();
  const verificationSnapshot = useAppStore((s) => s.verificationSnapshot);
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const workoutStatus = useAppStore((s) => s.workout.status);
  const [demoPreview, setDemoPreview] = useState<CoachingVerificationResult | null>(null);

  const persistedResults = useMemo(() => {
    void lastSavedSessionId;
    const sessions = defaultWorkoutStorage.loadSessions();
    const collected: CoachingVerificationResult[] = [];
    for (const session of sessions) {
      if (session.coachingVerifications) {
        collected.push(...session.coachingVerifications);
      }
    }
    return collected;
  }, [lastSavedSessionId]);

  return (
    <CoachingVerificationPageView
      snapshot={verificationSnapshot}
      persistedResults={persistedResults}
      demoPreview={demoPreview}
      voiceStatus={voice.voiceStatus}
      agentActivity={voice.agentActivity}
      workoutStatus={workoutStatus}
      onToggleDemoPreview={() =>
        setDemoPreview((prev) => (prev ? null : runSyntheticVerificationDemoFixture()))
      }
      onNavigate={onNavigate}
    />
  );
}
