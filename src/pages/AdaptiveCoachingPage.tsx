import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Compass,
  History,
  Lock,
  Mic,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  RecommendationAnalytics,
  RecommendationCategory,
  RecommendationStatus,
  StoredRecommendationRecord,
  WorkoutRecommendation,
} from '../../server/recommendationTypes';
import type { TrainingProfile } from '../../server/trainingProfileTypes';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  SkeletonLoader,
  type BadgeTone,
} from '../components/ui';
import { TrainerOrb } from '../components/voice/TrainerOrb';
import {
  approveRecommendationInUI,
  classifyTrainingProfileError,
  dismissRecommendationInUI,
  fetchRecommendationAnalytics,
  fetchTrainingProfile,
  reconcileRecommendationWithStorage,
  type ClassifiedApiError,
} from '../features/profile/trainingProfileClient';
import type { VoiceConnectionState } from '../features/voice/voiceTypes';
import { defaultRecommendationStorage } from '../services/recommendationStorage';
import { useAppStore, type AgentActivityState } from '../stores/appStore';
import type { WorkoutStatus } from '../types/contracts';

function getCategoryLabel(category: RecommendationCategory): string {
  switch (category) {
    case 'progression':
      return 'Progression';
    case 'maintenance':
      return 'Maintenance';
    case 'reduced_target':
      return 'Reduced target';
    case 'recovery_consideration':
      return 'Recovery note';
    case 'beginner_starting_point':
      return 'Starting point';
    case 'insufficient_data':
      return 'Insufficient data';
  }
}

function getStatusTone(status: RecommendationStatus): BadgeTone {
  switch (status) {
    case 'approved':
      return 'success';
    case 'pending_approval':
      return 'primary';
    case 'dismissed':
      return 'warning';
    case 'superseded':
      return 'neutral';
  }
}

export interface AdaptiveCoachingViewProps {
  currentTargetReps: number;
  workoutStatus: WorkoutStatus;
  voiceStatus: VoiceConnectionState;
  agentActivity: AgentActivityState;
  profile: TrainingProfile | null;
  recommendation: StoredRecommendationRecord | WorkoutRecommendation | null;
  storedRecords: StoredRecommendationRecord[];
  analytics: RecommendationAnalytics | null;
  loading: boolean;
  suppressedDuplicate: boolean;
  error: string | null;
  errorInfo?: ClassifiedApiError | null;
  actionError: string | null;
  onRefresh: () => void;
  onReevaluate: () => void;
  onApprove: () => void;
  onDismiss: () => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Adaptive Coaching view aligned to Stitch `formos_adaptive_coaching`.
 * Preserves insufficient-data protection, RecommendationHistory, RecommendationAnalytics, and WORKOUT_ACTIVE_TARGET_LOCKED.
 */
export function AdaptiveCoachingView({
  currentTargetReps,
  workoutStatus,
  voiceStatus,
  agentActivity,
  profile,
  recommendation,
  storedRecords,
  analytics,
  loading,
  suppressedDuplicate,
  error,
  errorInfo,
  actionError,
  onRefresh,
  onReevaluate,
  onApprove,
  onDismiss,
  onNavigate,
}: AdaptiveCoachingViewProps) {
  const isTargetLocked = workoutStatus === 'active';
  const canResolve =
    recommendation !== null &&
    recommendation.recommendationStatus === 'pending_approval' &&
    !isTargetLocked;

  const resolvedError =
    errorInfo ?? (error ? classifyTrainingProfileError(error, 'adaptive') : null);
  const evidenceEntries = recommendation
    ? Object.entries(recommendation.supportingEvidence).filter(([, val]) => val !== null)
    : [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-outline pb-5">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            Adaptive coaching · Deterministic engine
          </span>
          <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface">
            Adaptive target recommendations
          </h1>
          <p className="mt-1 text-sm text-on-surface-variant">
            Conservative progression suggestions built from verified workout history (currently scoped
            to bodyweight squat progression). You remain in explicit approval control.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            onClick={onRefresh}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Refresh
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={loading}
            onClick={onReevaluate}
          >
            Re-evaluate
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onNavigate('/live')}
          >
            Live Session
          </Button>
        </div>
      </header>

      {resolvedError && (
        <ErrorState
          title={resolvedError.title}
          message={`${resolvedError.message} Previously stored local recommendations remain visible below.`}
          onRetry={onRefresh}
        />
      )}

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[14px] border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {suppressedDuplicate && (
        <div className="rounded-[14px] border border-outline bg-surface-container-low px-4 py-3 text-xs text-on-surface-variant">
          Identical dismissed recommendation suppressed cleanly so repeated dismissals are not
          re-prompted on unchanged history.
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left 5 cols: Explainable Intelligence & Analytics Summary */}
        <Card tone="low" padding="md" className="flex flex-col gap-5 lg:col-span-5">
          <div className="flex items-center gap-3">
            <TrainerOrb
              voiceStatus={voiceStatus}
              agentActivity={agentActivity}
              workoutStatus={workoutStatus}
              size="sm"
            />
            <div>
              <p className="text-xs font-semibold text-primary">FORMOS Intelligence</p>
              <p className="text-[11px] text-muted">
                {profile
                  ? `${profile.analyzedSessionCount} analyzed · Completeness: ${profile.dataCompleteness}`
                  : 'Local & backend analysis'}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-outline-variant pt-4 text-sm">
            <h2 className="text-xs font-semibold tracking-wider text-on-surface uppercase">
              Why this recommendation exists
            </h2>
            {loading && !recommendation ? (
              <SkeletonLoader lines={3} />
            ) : recommendation ? (
              <>
                <p className="leading-relaxed text-on-surface">{recommendation.rationale}</p>
                {recommendation.warnings.length > 0 && (
                  <ul className="space-y-1 text-xs text-warning">
                    {recommendation.warnings.map((w) => (
                      <li key={w}>• {w}</li>
                    ))}
                  </ul>
                )}
                {evidenceEntries.length > 0 && (
                  <dl className="mt-1 grid grid-cols-2 gap-2 rounded-[12px] border border-outline bg-surface p-3 text-xs">
                    {evidenceEntries.slice(0, 6).map(([key, value]) => (
                      <div key={key}>
                        <dt className="truncate text-[11px] text-muted">
                          {key.replace(/([A-Z])/g, ' $1').toLowerCase()}
                        </dt>
                        <dd className="font-semibold text-on-surface tabular-nums">
                          {String(value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </>
            ) : (
              <EmptyState
                title="No evaluated recommendation"
                description="Complete a workout session or click Re-evaluate once backend analysis is available."
              />
            )}
          </div>

          {analytics && (
            <div className="flex flex-col gap-2 border-t border-outline-variant pt-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-on-surface uppercase">
                  Decision analytics
                </span>
                <span className="text-muted tabular-nums">
                  {analytics.totalRecorded} tracked
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="rounded-lg border border-outline bg-surface p-2.5">
                  <span className="block text-[10px] text-muted">Approved</span>
                  <span className="font-metric text-base font-semibold text-success">
                    {analytics.approvedCount}
                  </span>
                </div>
                <div className="rounded-lg border border-outline bg-surface p-2.5">
                  <span className="block text-[10px] text-muted">Dismissed</span>
                  <span className="font-metric text-base font-semibold text-warning">
                    {analytics.dismissedCount}
                  </span>
                </div>
                <div className="rounded-lg border border-outline bg-surface p-2.5">
                  <span className="block text-[10px] text-muted">Superseded</span>
                  <span className="font-metric text-base font-semibold text-on-surface-variant">
                    {analytics.supersededCount}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-muted">
                Acceptance rate:{' '}
                {analytics.acceptanceRate !== null
                  ? `${Math.round(analytics.acceptanceRate * 100)}%`
                  : 'Unavailable (needs resolved decisions)'}
              </p>
            </div>
          )}
        </Card>

        {/* Right 7 cols: Before/After Target Comparison + Controls + Persisted History */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          <Card tone="low" padding="lg" className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-4">
              <div>
                <span className="block text-xs font-semibold text-primary">
                  {recommendation
                    ? getCategoryLabel(recommendation.recommendationCategory)
                    : 'Target configuration'}
                </span>
                <h2 className="mt-0.5 font-headline text-xl font-semibold text-on-surface">
                  Bodyweight Squat Target · Squat-only model
                </h2>
              </div>
              {recommendation && (
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">Confidence: {recommendation.confidence}</Badge>
                  <Badge tone={getStatusTone(recommendation.recommendationStatus)}>
                    {recommendation.recommendationStatus.replace(/_/g, ' ')}
                  </Badge>
                </div>
              )}
            </div>

            {/* Side-by-Side Original vs Suggested Grid */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-[16px] border border-outline bg-surface p-5">
                <span className="text-xs font-semibold text-muted">Current target</span>
                <p className="mt-2 font-metric text-4xl font-semibold text-on-surface tabular-nums">
                  {currentTargetReps} <span className="text-base text-muted">reps</span>
                </p>
                <p className="mt-1 text-xs text-on-surface-variant">
                  Active persisted workout target
                </p>
              </div>

              <div
                className={`rounded-[16px] border p-5 ${
                  recommendation?.recommendationStatus === 'pending_approval'
                    ? 'border-primary bg-surface'
                    : 'border-outline bg-surface'
                }`}
              >
                <span className="text-xs font-semibold text-primary">Suggested target</span>
                <p className="mt-2 font-metric text-4xl font-semibold text-primary tabular-nums">
                  {recommendation ? recommendation.suggestedRepTarget : '—'}{' '}
                  {recommendation && <span className="text-base text-on-surface-variant">reps</span>}
                </p>
                <p className="mt-1 text-xs text-on-surface-variant">
                  {recommendation
                    ? `Data completeness: ${recommendation.dataCompleteness}`
                    : 'Awaiting evaluation'}
                </p>
              </div>
            </div>

            {isTargetLocked && (
              <div className="flex items-center gap-2.5 rounded-[12px] border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-warning">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  <strong>WORKOUT_ACTIVE_TARGET_LOCKED:</strong> Pause or end the active workout
                  before applying target changes.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  disabled={!canResolve}
                  onClick={onApprove}
                  icon={<Check className="h-4 w-4" aria-hidden="true" />}
                >
                  Approve &amp; apply target
                </Button>
                <Button
                  variant="secondary"
                  disabled={
                    !recommendation || recommendation.recommendationStatus !== 'pending_approval'
                  }
                  onClick={onDismiss}
                  icon={<X className="h-4 w-4" aria-hidden="true" />}
                >
                  Dismiss
                </Button>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('/trainer')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-primary"
              >
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                Discuss with AI Trainer
              </button>
            </div>
          </Card>

          {/* Persisted Recommendation Lifecycle History */}
          <Card tone="low" padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 font-headline text-base font-semibold text-on-surface">
                <History className="h-4 w-4 text-primary" aria-hidden="true" />
                Recommendation lifecycle history
              </h2>
              <span className="text-xs text-muted tabular-nums">
                {storedRecords.length} record{storedRecords.length === 1 ? '' : 's'}
              </span>
            </div>

            {storedRecords.length === 0 ? (
              <EmptyState
                title="No recommendation history yet"
                description="Evaluated recommendations and your approve/dismiss decisions are persisted newest-first here."
              />
            ) : (
              <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
                {storedRecords.slice(0, 12).map((rec) => (
                  <li
                    key={rec.recommendationId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-outline bg-surface px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-on-surface">
                          {getCategoryLabel(rec.recommendationCategory)} → {rec.suggestedRepTarget}{' '}
                          reps
                        </span>
                        <Badge tone={getStatusTone(rec.recommendationStatus)}>
                          {rec.recommendationStatus.replace(/_/g, ' ')}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {new Date(rec.generatedAtIso).toLocaleString()} · Source:{' '}
                        {rec.resolutionSource ?? 'pending'}
                      </p>
                    </div>
                    <span className="text-[11px] text-on-surface-variant">
                      Confidence: {rec.confidence}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Connected /coaching/adaptive page synchronizing backend profile/recs/analytics with recommendationStorage. */
export function AdaptiveCoachingPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { voice } = useAppRuntime();
  const workout = useAppStore((s) => s.workout);
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const recommendationRevision = useAppStore((s) => s.recommendationRevision);
  const applyApprovedWorkoutTarget = useAppStore((s) => s.applyApprovedWorkoutTarget);
  const bumpRecommendationRevision = useAppStore((s) => s.bumpRecommendationRevision);

  const [profile, setProfile] = useState<TrainingProfile | null>(null);
  const [analytics, setAnalytics] = useState<RecommendationAnalytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [suppressedDuplicate, setSuppressedDuplicate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<ClassifiedApiError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const storedRecords = useMemo(() => {
    void recommendationRevision;
    return defaultRecommendationStorage.loadRecords();
  }, [recommendationRevision]);

  const syncAdaptiveState = useCallback(
    async (forceReevaluate = false) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setLoading(true);
      try {
        const nextProfile = await fetchTrainingProfile();
        setProfile(nextProfile);
        setError(null);
        setErrorInfo(null);

        const reconciled = await reconcileRecommendationWithStorage({
          profile: nextProfile,
          currentTargetReps: useAppStore.getState().workout.targetReps,
          forceReevaluate,
        });
        setSuppressedDuplicate(reconciled.suppressedDuplicate);

        const nextAnalytics = await fetchRecommendationAnalytics();
        setAnalytics(nextAnalytics);
        bumpRecommendationRevision();
      } catch (err) {
        const classified = classifyTrainingProfileError(err, 'adaptive');
        if (classified.diagnosticDetails) {
          useAppStore.getState().addDiagnostic({
            level: 'warn',
            subsystem: 'server',
            message: `Adaptive API (${classified.kind}): ${classified.diagnosticDetails}`,
          });
        }
        setErrorInfo(classified);
        setError(classified.message);
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [bumpRecommendationRevision],
  );

  useEffect(() => {
    void syncAdaptiveState(false);
  }, [lastSavedSessionId, syncAdaptiveState]);

  const latestRecommendation = storedRecords[0] ?? null;
  const analyzedCount = profile?.analyzedSessionCount ?? 0;

  function handleApprove() {
    if (!latestRecommendation) return;
    const res = approveRecommendationInUI({
      recommendation: latestRecommendation,
      analyzedSessionCount: analyzedCount,
      workoutStatus: workout.status,
      applyApprovedWorkoutTarget,
    });
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    setActionError(null);
    bumpRecommendationRevision();
  }

  function handleDismiss() {
    if (!latestRecommendation) return;
    const res = dismissRecommendationInUI({
      recommendation: latestRecommendation,
      analyzedSessionCount: analyzedCount,
      bumpRecommendationRevision,
    });
    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    setActionError(null);
  }

  return (
    <AdaptiveCoachingView
      currentTargetReps={workout.targetReps}
      workoutStatus={workout.status}
      voiceStatus={voice.voiceStatus}
      agentActivity={voice.agentActivity}
      profile={profile}
      recommendation={latestRecommendation}
      storedRecords={storedRecords}
      analytics={analytics}
      loading={loading}
      suppressedDuplicate={suppressedDuplicate}
      error={error}
      errorInfo={errorInfo}
      actionError={actionError}
      onRefresh={() => void syncAdaptiveState(false)}
      onReevaluate={() => void syncAdaptiveState(true)}
      onApprove={handleApprove}
      onDismiss={handleDismiss}
      onNavigate={onNavigate}
    />
  );
}
