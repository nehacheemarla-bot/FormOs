import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FlaskConical,
  ShieldAlert,
} from 'lucide-react';
import { runSyntheticVerificationDemoFixture } from '../../engines/coachingVerificationEngine';
import type {
  CoachingVerificationOutcome,
  CoachingVerificationResult,
  CoachingVerificationSnapshot,
} from '../../engines/coachingVerificationTypes';
import { defaultWorkoutStorage } from '../../services/workoutStorage';
import { useAppStore } from '../../stores/appStore';

const OUTCOME_LABELS: Record<CoachingVerificationOutcome, string> = {
  improved_consistency: 'Improved consistency',
  no_meaningful_change: 'No meaningful change',
  worsened_consistency: 'Worsened consistency',
  insufficient_data: 'Insufficient data',
  interrupted: 'Interrupted comparison',
};

const OUTCOME_BADGE_STYLES: Record<CoachingVerificationOutcome, string> = {
  improved_consistency: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  no_meaningful_change: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  worsened_consistency: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  insufficient_data: 'border-slate-700 bg-slate-800/80 text-slate-300',
  interrupted: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

function formatStatusLabel(snapshot: CoachingVerificationSnapshot): string {
  switch (snapshot.state) {
    case 'idle':
      return 'Waiting for eligible repetitions';
    case 'collecting_baseline':
      return `Collecting baseline (${snapshot.baselineSamples.length}/3)`;
    case 'awaiting_coaching_delivery':
      return 'Baseline collected — waiting for eligible tempo cue';
    case 'collecting_post_coaching':
      return `Coaching instruction presented • Collecting subsequent reps (${snapshot.postSamples.length}/3)`;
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

function formatMsAsSec(ms: number | null | undefined, decimals = 2): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'Unavailable';
  return `${(ms / 1000).toFixed(decimals)}s`;
}

function formatDurationsList(msList: readonly number[]): string {
  if (msList.length === 0) return 'Unavailable';
  return msList.map((ms) => `${(ms / 1000).toFixed(2)}s`).join(', ');
}

export interface CoachingVerificationViewProps {
  snapshot: CoachingVerificationSnapshot;
  persistedResults: CoachingVerificationResult[];
  demoPreview: CoachingVerificationResult | null;
  onToggleDemoPreview: () => void;
}

/**
 * Pure presentational view for Phase 3E Deterministic Coaching Verification Engine.
 */
export function CoachingVerificationView({
  snapshot,
  persistedResults,
  demoPreview,
  onToggleDemoPreview,
}: CoachingVerificationViewProps) {
  const displayedResult =
    demoPreview ?? snapshot.latestResult ?? persistedResults[0] ?? null;
  const isDemoMode = demoPreview !== null;

  const activeBaselineMs = snapshot.baselineSamples.map((s) => s.durationMs);
  const activePostMs = snapshot.postSamples.map((s) => s.durationMs);

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <CheckCircle2 className="h-4 w-4 text-sky-400" />
            Coaching Verification Engine (Phase 3E — Tempo Consistency)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Deterministic before/after repetition duration comparison around eligible tempo cues
            (threshold: ±100 ms population std dev heuristic).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 font-mono text-xs text-slate-300">
            {formatStatusLabel(snapshot)}
          </span>
          <button
            type="button"
            onClick={onToggleDemoPreview}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-medium ${
              isDemoMode
                ? 'border-amber-500/40 bg-amber-600/20 text-amber-200 hover:bg-amber-600/30'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            {isDemoMode ? 'Exit Synthetic Demo' : 'Synthetic Fixture Preview'}
          </button>
        </div>
      </div>

      {isDemoMode && (
        <div className="mt-3 flex items-center gap-2 rounded border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            <strong>SYNTHETIC DEMO PREVIEW (ISOLATED):</strong> Showing Section 14 test fixture
            (1.8s, 3.4s, 2.2s vs 2.5s, 2.7s, 2.6s). Not saved to real workout history.
          </span>
        </div>
      )}

      {/* Live Status & Coaching Event */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Activity className="h-3.5 w-3.5 text-sky-400" />
            Current Verification Status
          </h3>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Lifecycle state</dt>
              <dd className="font-mono text-slate-200">{snapshot.state}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Baseline buffer</dt>
              <dd className="font-mono text-slate-200">
                {snapshot.baselineSamples.length}/3 ({formatDurationsList(activeBaselineMs)})
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Post-coaching buffer</dt>
              <dd className="font-mono text-slate-200">
                {snapshot.postSamples.length}/3 ({formatDurationsList(activePostMs)})
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Persisted verifications</dt>
              <dd className="font-mono text-slate-200">{persistedResults.length}</dd>
            </div>
          </dl>
          {snapshot.lastInterruptionReason && (
            <p className="mt-2 rounded border border-amber-500/30 bg-amber-950/20 px-2.5 py-1.5 text-[11px] text-amber-200">
              Interruption: {snapshot.lastInterruptionReason}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Clock className="h-3.5 w-3.5 text-emerald-400" />
            Coaching Event & Delivery Boundary
          </h3>
          {snapshot.activeCoachingEvent ? (
            <div className="mt-3 space-y-1.5 text-xs">
              <p className="text-slate-100">{snapshot.activeCoachingEvent.instruction}</p>
              <p className="font-mono text-[11px] text-slate-400">
                category: {snapshot.activeCoachingEvent.category} • channel:{' '}
                {snapshot.activeCoachingEvent.deliveryChannel} (
                {snapshot.activeCoachingEvent.deliveryStage})
              </p>
              <p className="font-mono text-[11px] text-slate-500">
                boundary:{' '}
                {new Date(snapshot.activeCoachingEvent.deliveryTimestampMs).toLocaleTimeString()}
              </p>
            </div>
          ) : displayedResult ? (
            <div className="mt-3 space-y-1.5 text-xs">
              <p className="text-slate-100">{displayedResult.coachingInstruction}</p>
              <p className="font-mono text-[11px] text-slate-400">
                category: {displayedResult.coachingCategory} • channel:{' '}
                {displayedResult.deliveryChannel} ({displayedResult.deliveryStage})
              </p>
              <p className="font-mono text-[11px] text-slate-500">
                finalized: {new Date(displayedResult.finalizedAtIso).toLocaleTimeString()}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              No eligible tempo coaching instruction recorded yet. Perform 3+ squats; if tempo
              varies, FORMOS triggers an eligible tempo cue and locks the baseline boundary.
            </p>
          )}
        </div>
      </div>

      {/* Before-and-After Comparison & Result */}
      <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <h3 className="text-xs font-semibold tracking-wider text-slate-300 uppercase">
            Before-and-After Comparison & Verification Result
          </h3>
          {displayedResult && (
            <span
              className={`rounded border px-2.5 py-0.5 font-mono text-xs ${OUTCOME_BADGE_STYLES[displayedResult.outcome]}`}
            >
              {OUTCOME_LABELS[displayedResult.outcome]}
            </span>
          )}
        </div>

        {!displayedResult ? (
          <p className="mt-3 text-xs text-slate-500">
            No finalized verification comparison yet. Complete a before/after tempo comparison or
            toggle &ldquo;Synthetic Fixture Preview&rdquo; above to inspect the calculation layout.
          </p>
        ) : (
          <div className="mt-3 space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-400 uppercase">
                  Before Coaching (n={displayedResult.baselineMeasurementsMs.length})
                </p>
                <p className="mt-1 font-mono text-slate-200">
                  {formatDurationsList(displayedResult.baselineMeasurementsMs)}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-400">
                  Mean: {formatMsAsSec(displayedResult.baselineStats?.meanMs)} • SD:{' '}
                  {formatMsAsSec(displayedResult.baselineStats?.populationStdDevMs)}
                </p>
                <p className="font-mono text-[11px] text-slate-500">
                  Range: {formatMsAsSec(displayedResult.baselineStats?.rangeMs)}
                </p>
              </div>

              <div className="rounded border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-400 uppercase">
                  After Coaching (n={displayedResult.postCoachingMeasurementsMs.length})
                </p>
                <p className="mt-1 font-mono text-slate-200">
                  {formatDurationsList(displayedResult.postCoachingMeasurementsMs)}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-400">
                  Mean: {formatMsAsSec(displayedResult.postCoachingStats?.meanMs)} • SD:{' '}
                  {formatMsAsSec(displayedResult.postCoachingStats?.populationStdDevMs)}
                </p>
                <p className="font-mono text-[11px] text-slate-500">
                  Range: {formatMsAsSec(displayedResult.postCoachingStats?.rangeMs)}
                </p>
              </div>

              <div className="rounded border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-400 uppercase">Variability Change (SD)</p>
                <p className="mt-1 font-mono text-base font-semibold text-sky-300">
                  {displayedResult.absoluteStdDevChangeMs !== null
                    ? `${displayedResult.absoluteStdDevChangeMs >= 0 ? '-' : '+'}${Math.abs(displayedResult.absoluteStdDevChangeMs).toFixed(1)} ms`
                    : 'Unavailable'}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-400">
                  Reduction:{' '}
                  {displayedResult.percentageStdDevReduction !== null
                    ? `${displayedResult.percentageStdDevReduction.toFixed(1)}%`
                    : 'Unavailable'}
                </p>
              </div>

              <div className="rounded border border-slate-800 bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-400 uppercase">Data Sufficiency</p>
                <p className="mt-1 font-mono text-base font-semibold text-slate-100">
                  {displayedResult.dataSufficiency}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-400">
                  Threshold: ±{displayedResult.minStdDevChangeThresholdMs} ms
                </p>
              </div>
            </div>

            <div className="rounded border border-slate-800/80 bg-slate-900/50 p-3">
              <p className="text-slate-100">{displayedResult.explanation}</p>
              {displayedResult.limitations.length > 0 && (
                <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
                  {displayedResult.limitations.map((lim, idx) => (
                    <li key={`${idx}-${lim.slice(0, 12)}`} className="flex items-start gap-1.5">
                      <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
                      <span>{lim}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function CoachingVerificationPanel() {
  const snapshot = useAppStore((s) => s.verificationSnapshot);
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const [demoPreview, setDemoPreview] = useState<CoachingVerificationResult | null>(null);

  const persistedResults = useMemo(() => {
    void lastSavedSessionId;
    return defaultWorkoutStorage
      .loadSessions()
      .flatMap((s) => s.coachingVerifications ?? []);
  }, [lastSavedSessionId]);

  return (
    <CoachingVerificationView
      snapshot={snapshot}
      persistedResults={persistedResults}
      demoPreview={demoPreview}
      onToggleDemoPreview={() =>
        setDemoPreview((prev) => (prev ? null : runSyntheticVerificationDemoFixture()))
      }
    />
  );
}
