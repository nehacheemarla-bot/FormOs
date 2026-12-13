import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Dumbbell,
  Eye,
  Lock,
  Mic,
  Play,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import type {
  StoredRecommendationRecord,
  WorkoutRecommendation,
} from '../../server/recommendationTypes';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import {
  formatPreferenceValue,
  getConfirmedPreference,
  MEMORY_CATEGORY_LABELS,
  resolveEffectiveRestSeconds,
} from '../engines/trainerMemoryEngine';
import type { TrainerMemoryRecord } from '../engines/trainerMemoryTypes';
import { DEFAULT_REST_SECONDS } from '../engines/workoutLifecycle';
import { selectExerciseDemoAsset } from '../exercises/exerciseRegistry';
import type {
  EnrichedExerciseDefinition,
  SupportedExerciseId,
} from '../exercises/exerciseTypes';
import type { CameraStatus } from '../features/camera/cameraLifecycle';
import {
  fetchTrainingProfile,
  reconcileRecommendationWithStorage,
} from '../features/profile/trainingProfileClient';
import type { VoiceConnectionState } from '../features/voice/voiceTypes';
import {
  fetchExerciseCatalog,
  getOfflineFallbackCatalog,
} from '../services/exerciseCatalogClient';
import { defaultRecommendationStorage } from '../services/recommendationStorage';
import { useAppStore } from '../stores/appStore';
import type { WorkoutState } from '../types/contracts';
import { Exercise3DViewer } from '../components/fitness/Exercise3DViewer';
import { Badge, Button, Card } from '../components/ui';

export interface WorkoutPlannerViewProps {
  workout: WorkoutState;
  cameraStatus: CameraStatus;
  voiceStatus: VoiceConnectionState;
  effectiveRestSeconds: number;
  effectiveRestFromPreference: boolean;
  confirmedPreferences: TrainerMemoryRecord[];
  latestRecommendation: StoredRecommendationRecord | WorkoutRecommendation | null;
  exercises?: EnrichedExerciseDefinition[];
  catalogSource?: 'exercisedb_v1' | 'local_catalogue';
  catalogAttribution?: string | null;
  selectedExerciseId?: SupportedExerciseId;
  onSelectExercise?: (id: SupportedExerciseId) => void;
  onUpdateTargetReps?: (reps: number) => void;
  onUpdateHoldTargetSeconds?: (seconds: number) => void;
  onStartCamera: () => void;
  onStartWorkout: () => void;
  onNavigate: (path: string) => void;
}

/**
 * Pure presentational Stitch-aligned Workout Planner and 10-Exercise Library.
 * Allows inspecting all 10 exercises cleanly (with ExerciseDB live enrichment or offline
 * curated fallback) while allowing automatic camera tracking ONLY where an implemented
 * tracking engine exists (`bodyweight_squat` today).
 */
export function WorkoutPlannerView({
  workout,
  cameraStatus,
  voiceStatus,
  effectiveRestSeconds,
  effectiveRestFromPreference,
  confirmedPreferences,
  latestRecommendation,
  exercises,
  catalogSource = 'local_catalogue',
  catalogAttribution = null,
  selectedExerciseId: controlledSelectedId,
  onSelectExercise,
  onUpdateTargetReps,
  onUpdateHoldTargetSeconds,
  onStartCamera,
  onStartWorkout,
  onNavigate,
}: WorkoutPlannerViewProps) {
  const [internalSelectedId, setInternalSelectedId] =
    useState<SupportedExerciseId>('bodyweight_squat');
  const [showInstructions, setShowInstructions] = useState(false);
  const [show3DDemo, setShow3DDemo] = useState(false);

  const catalogList = useMemo(
    () => exercises ?? getOfflineFallbackCatalog().exercises,
    [exercises],
  );

  const selectedId = controlledSelectedId ?? internalSelectedId;
  const selectExercise = (id: SupportedExerciseId) => {
    setInternalSelectedId(id);
    onSelectExercise?.(id);
  };

  const selectedExercise =
    catalogList.find((e) => e.exerciseId === selectedId) ?? catalogList[0];
  const selectedDemoAsset = selectedExercise
    ? selectExerciseDemoAsset(selectedExercise)
    : null;

  const experiencePref = getConfirmedPreference(confirmedPreferences, 'experience_level');
  const durationPref = getConfirmedPreference(
    confirmedPreferences,
    'preferred_workout_duration_min',
  );
  const equipmentPref = getConfirmedPreference(confirmedPreferences, 'equipment');

  const isTargetLocked = workout.status === 'active';
  const isTrackingSupported = Boolean(selectedExercise?.trackingEngineAvailable);
  const canStartImmediately =
    isTrackingSupported &&
    cameraStatus === 'active' &&
    (workout.status === 'ready' || workout.status === 'idle');

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 border-b border-outline pb-5 lg:flex-row lg:items-end">
        <div>
          <span className="text-xs font-semibold text-primary">
            Multi-exercise library · 10 tracked exercises + procedural 3D form trainer
          </span>
          <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-on-surface lg:text-4xl">
            {selectedExercise?.displayName ?? 'Bodyweight Squat'} Session
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Clock className="h-4 w-4 text-muted" aria-hidden="true" />
              {durationPref
                ? formatPreferenceValue('preferred_workout_duration_min', durationPref.value)
                : 'Open duration'}
            </span>
            <span>
              Level:{' '}
              {experiencePref
                ? formatPreferenceValue('experience_level', experiencePref.value)
                : 'Not set'}
            </span>
            <span>
              Equipment:{' '}
              {equipmentPref
                ? formatPreferenceValue('equipment', equipmentPref.value)
                : 'Bodyweight'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            onClick={() => onNavigate('/trainer')}
            icon={<Mic className="h-4 w-4 text-primary" aria-hidden="true" />}
          >
            Discuss with FORMOS
          </Button>

          {!isTrackingSupported ? (
            <Button variant="secondary" disabled icon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}>
              Demonstration Only
            </Button>
          ) : canStartImmediately ? (
            <Button
              variant="primary"
              onClick={() => {
                onSelectExercise?.(selectedExercise.exerciseId);
                onStartWorkout();
                onNavigate(`/live?exercise=${encodeURIComponent(selectedExercise.exerciseId)}`);
              }}
              icon={<Play className="h-4 w-4" aria-hidden="true" />}
            >
              Open Live Workout
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => {
                onSelectExercise?.(selectedExercise.exerciseId);
                onNavigate(`/live?exercise=${encodeURIComponent(selectedExercise.exerciseId)}`);
              }}
              icon={<Play className="h-4 w-4" aria-hidden="true" />}
            >
              Open Live Workout
            </Button>
          )}
        </div>
      </header>

      {/* Readiness & Protection Status Banner */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card tone="low" padding="sm" className="flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-muted">Camera readiness</span>
            <p className="text-sm font-semibold text-on-surface">{cameraStatus}</p>
          </div>
          {cameraStatus !== 'active' ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={onStartCamera}
              icon={<Camera className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Enable
            </Button>
          ) : (
            <Badge tone="success">Ready</Badge>
          )}
        </Card>

        <Card tone="low" padding="sm" className="flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-muted">Gemini Live voice</span>
            <p className="text-sm font-semibold text-on-surface">{voiceStatus}</p>
          </div>
          <Badge tone={voiceStatus === 'listening' || voiceStatus === 'connected' ? 'success' : 'neutral'}>
            {voiceStatus}
          </Badge>
        </Card>

        <Card tone="low" padding="sm" className="flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-muted">Workout state</span>
            <p className="text-sm font-semibold text-on-surface">
              {workout.status} (Set {String(workout.currentSet).padStart(2, '0')})
            </p>
          </div>
          {isTargetLocked && (
            <Badge tone="warning">
              <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
              Locked
            </Badge>
          )}
        </Card>
      </div>

      {/* Latest Adaptive Recommendation Banner */}
      <Card tone="low" padding="md" className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold text-primary">
              Adaptive Coaching Recommendation
            </span>
            {latestRecommendation && (
              <Badge tone="neutral">
                Confidence: {latestRecommendation.confidence}
              </Badge>
            )}
          </div>

          {latestRecommendation ? (
            <p className="mt-1.5 text-sm text-on-surface">
              Suggested target: <strong>{latestRecommendation.suggestedRepTarget} reps</strong> (
              {latestRecommendation.recommendationStatus.replace(/_/g, ' ')}) —{' '}
              <span className="text-on-surface-variant">{latestRecommendation.rationale}</span>
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-on-surface-variant">
              Using current saved target ({workout.targetReps} reps). Complete sessions to generate
              personalized target recommendations.
            </p>
          )}
        </div>

        <Button
          size="sm"
          variant="secondary"
          onClick={() => onNavigate('/coaching/adaptive')}
        >
          Review in Adaptive Coaching →
        </Button>
      </Card>

      {/* Selected Exercise Inspector */}
      {selectedExercise && (
        <Card tone="low" padding="md" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-container font-metric text-lg font-semibold text-primary">
                {String(
                  catalogList.findIndex((x) => x.exerciseId === selectedExercise.exerciseId) + 1,
                ).padStart(2, '0')}
              </span>
              <div className="max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-headline text-lg font-semibold text-on-surface">
                    {selectedExercise.displayName}
                  </h2>
                  <Badge tone={selectedExercise.trackingEngineAvailable ? 'primary' : 'warning'}>
                    {selectedExercise.trackingEngineAvailable
                      ? 'Auto camera tracking'
                      : 'Demonstration only · Tracking pending'}
                  </Badge>
                  <Badge tone="neutral">
                    {selectedExercise.measurementType === 'timed_hold' ? 'Timed hold' : 'Repetitions'}
                  </Badge>
                  <Badge tone="neutral">{selectedExercise.difficulty}</Badge>
                </div>
                <p className="mt-1 text-sm text-on-surface-variant">
                  {selectedExercise.description}
                </p>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
                  <span>Targets: {selectedExercise.targetMuscles.join(', ')}</span>
                  <span>Secondary: {selectedExercise.secondaryMuscles.join(', ')}</span>
                  <span>Equipment: {selectedExercise.requiredEquipment.join(', ')}</span>
                  <span>Camera: {selectedExercise.recommendedCameraOrientation.replace(/_/g, ' ')}</span>
                </div>
              </div>
            </div>

            {isTrackingSupported ? (
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                {selectedExercise.measurementType === 'timed_hold' ? (
                  <div className="rounded-xl border border-outline bg-surface px-4 py-2.5">
                    <span className="block text-[11px] text-muted">Hold target</span>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className="font-metric text-xl font-semibold text-primary">
                        {workout.holdTargetSeconds ?? 30}s
                      </span>
                      {onUpdateHoldTargetSeconds && !isTargetLocked && (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateHoldTargetSeconds(Math.max(10, (workout.holdTargetSeconds ?? 30) - 5))
                            }
                            className="rounded border border-outline px-1.5 text-xs hover:border-primary"
                          >
                            -5s
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateHoldTargetSeconds(Math.min(300, (workout.holdTargetSeconds ?? 30) + 5))
                            }
                            className="rounded border border-outline px-1.5 text-xs hover:border-primary"
                          >
                            +5s
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-outline bg-surface px-4 py-2.5">
                    <span className="block text-[11px] text-muted">Target reps</span>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className="font-metric text-xl font-semibold text-primary">
                        {workout.targetReps}
                      </span>
                      {onUpdateTargetReps && !isTargetLocked && (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => onUpdateTargetReps(Math.max(1, workout.targetReps - 2))}
                            className="rounded border border-outline px-1.5 text-xs hover:border-primary"
                          >
                            -2
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateTargetReps(Math.min(100, workout.targetReps + 2))}
                            className="rounded border border-outline px-1.5 text-xs hover:border-primary"
                          >
                            +2
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <div className="rounded-xl border border-outline bg-surface px-4 py-2.5">
                  <span className="block text-[11px] text-muted">Rest duration</span>
                  <span className="font-metric text-xl font-semibold text-on-surface">
                    {effectiveRestSeconds}s
                    {effectiveRestFromPreference ? (
                      <span className="ml-1 text-xs font-normal text-primary">(pref)</span>
                    ) : null}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant={show3DDemo ? 'primary' : 'secondary'}
                  onClick={() => setShow3DDemo((d) => !d)}
                >
                  {show3DDemo ? 'Hide 3D Demo' : 'View 3D Demo'}
                </Button>
              </div>
            ) : (
              <div className="max-w-xs rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
                Automatic camera tracking is unavailable for {selectedExercise.displayName}. Select another tracked exercise from the studio catalogue.
              </div>
            )}
          </div>

          {show3DDemo && (
            <Exercise3DViewer
              exerciseId={selectedExercise.exerciseId}
              referenceMediaUrl={selectedDemoAsset?.assetUrl ?? null}
              referenceAttribution={selectedDemoAsset?.attribution ?? null}
            />
          )}

          {selectedDemoAsset?.assetUrl && (
            <div className="flex flex-wrap items-center gap-4 rounded-[12px] border border-outline bg-surface p-3">
              <img
                src={selectedDemoAsset.assetUrl}
                alt={`${selectedExercise.displayName} reference demonstration`}
                className="h-24 w-24 rounded-lg border border-outline object-cover"
              />
              <div className="text-xs text-on-surface-variant">
                <p className="font-semibold text-on-surface">
                  Reference Demonstration ({selectedDemoAsset.assetType.toUpperCase()} · 2D preview)
                </p>
                {selectedDemoAsset.attribution && (
                  <p className="mt-1 text-[11px] text-muted">{selectedDemoAsset.attribution}</p>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3">
            <button
              type="button"
              onClick={() => setShowInstructions((p) => !p)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface"
            >
              {showInstructions ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
              Instructions, coaching tips &amp; safety notes
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/memory')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
            >
              <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
              Adjust preferences in Trainer Memory
            </button>
          </div>

          {showInstructions && (
            <div className="grid grid-cols-1 gap-4 rounded-[12px] border border-outline bg-surface p-4 text-xs leading-relaxed text-on-surface-variant md:grid-cols-2">
              <div>
                <h3 className="font-semibold text-on-surface">Step-by-step instructions</h3>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  {selectedExercise.instructions.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
              <div className="space-y-3">
                <div>
                  <h3 className="font-semibold text-on-surface">Coaching tips</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {selectedExercise.coachingTips.map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold text-warning">Safety &amp; scope</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {selectedExercise.safetyConsiderations.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Ten-Exercise Catalogue Grid */}
      <section aria-label="FORMOS exercise catalogue" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-base font-semibold text-on-surface">
              Exercise Library ({catalogList.length} exercises)
            </h2>
            <p className="text-xs text-muted">
              Metadata source:{' '}
              {catalogSource === 'exercisedb_v1'
                ? 'ExerciseDB v1 + local registry'
                : 'Curated local registry (offline safe)'}
              {catalogAttribution ? ` · ${catalogAttribution}` : ''}
            </p>
          </div>
          <Badge tone="neutral">10 tracked · 3D demos ready</Badge>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {catalogList.map((item, idx) => {
            const isSelected = item.exerciseId === selectedExercise?.exerciseId;
            const demo = selectExerciseDemoAsset(item);
            return (
              <Card
                key={item.exerciseId}
                tone="low"
                padding="md"
                className={`flex flex-col justify-between gap-3 border transition-colors ${
                  isSelected ? 'border-primary' : 'border-outline'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {demo.assetUrl ? (
                      <img
                        src={demo.assetUrl}
                        alt={item.displayName}
                        className="h-12 w-12 shrink-0 rounded-lg border border-outline object-cover"
                      />
                    ) : (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-container-high font-metric text-sm font-semibold text-on-surface">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-headline text-sm font-semibold text-on-surface">
                          {item.displayName}
                        </h3>
                        <Badge tone={item.trackingEngineAvailable ? 'primary' : 'neutral'}>
                          {item.trackingEngineAvailable ? 'Tracked' : 'Demo only'}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-on-surface-variant">
                        {item.targetMuscles.join(', ')} · {item.requiredEquipment.join(', ')}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        Metric: {item.measurementType === 'timed_hold' ? 'Timed hold' : 'Repetitions'} · Camera:{' '}
                        {item.recommendedCameraOrientation.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-2.5 text-xs">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        selectExercise(item.exerciseId);
                        setShow3DDemo(true);
                      }}
                      className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      View 3D Demo
                    </button>
                  </div>

                  {item.trackingEngineAvailable ? (
                    <button
                      type="button"
                      onClick={() => {
                        selectExercise(item.exerciseId);
                        onNavigate(`/live?exercise=${encodeURIComponent(item.exerciseId)}`);
                      }}
                      className="font-semibold text-success hover:underline"
                    >
                      Open Live Workout →
                    </button>
                  ) : (
                    <span className="text-[11px] text-muted">Demo only</span>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Active Confirmed Preferences Summary */}
      <Card tone="low" padding="md" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 font-headline text-sm font-semibold text-on-surface">
            <Dumbbell className="h-4 w-4 text-primary" aria-hidden="true" />
            Confirmed training context
          </h2>
          <span className="text-xs text-muted">{confirmedPreferences.length} saved preferences</span>
        </div>

        {confirmedPreferences.length === 0 ? (
          <p className="text-xs text-on-surface-variant">
            No confirmed preferences stored yet. Visit Onboarding or Trainer Memory to save your
            rest duration, goal, or coaching style.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {confirmedPreferences.map((pref) => (
              <Badge key={pref.id} tone="neutral">
                {MEMORY_CATEGORY_LABELS[pref.category]}:{' '}
                {formatPreferenceValue(pref.category, pref.value)}
              </Badge>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/** Connected /workouts page binding live store, memory preferences, camera, recs & ExerciseDB catalogue. */
export function WorkoutPlannerPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { voice, camera, workoutRuntime } = useAppRuntime();
  const workout = useAppStore((s) => s.workout);
  const selectExerciseStore = useAppStore((s) => s.selectExercise);
  const setTargetReps = useAppStore((s) => s.setTargetReps);
  const setHoldTargetSeconds = useAppStore((s) => s.setHoldTargetSeconds);
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const recommendationRevision = useAppStore((s) => s.recommendationRevision);
  const lastSavedSessionId = useAppStore((s) => s.lastSavedSessionId);
  const bumpRecommendationRevision = useAppStore((s) => s.bumpRecommendationRevision);

  const [catalogData, setCatalogData] = useState(() => getOfflineFallbackCatalog());

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();

    fetchExerciseCatalog({ signal: ctrl.signal })
      .then((res) => {
        if (!cancelled) setCatalogData(res);
      })
      .catch(() => undefined);

    fetchTrainingProfile({ signal: ctrl.signal })
      .then((profile) =>
        reconcileRecommendationWithStorage({
          profile,
          currentTargetReps: useAppStore.getState().workout.targetReps,
          signal: ctrl.signal,
        }),
      )
      .then(() => {
        if (!cancelled) bumpRecommendationRevision();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [lastSavedSessionId, bumpRecommendationRevision]);

  const storedRecommendations = useMemo(() => {
    void recommendationRevision;
    return defaultRecommendationStorage.loadRecords();
  }, [recommendationRevision]);

  const effectiveRest = resolveEffectiveRestSeconds({
    records: trainerMemoryRecords,
    defaultSeconds: DEFAULT_REST_SECONDS,
  });

  const confirmedPreferences = trainerMemoryRecords.filter(
    (r) => r.confirmationStatus === 'confirmed',
  );

  return (
    <WorkoutPlannerView
      workout={workout}
      cameraStatus={camera.cameraStatus}
      voiceStatus={voice.voiceStatus}
      effectiveRestSeconds={effectiveRest.seconds}
      effectiveRestFromPreference={effectiveRest.source === 'confirmed_preference'}
      confirmedPreferences={confirmedPreferences}
      latestRecommendation={storedRecommendations[0] ?? null}
      exercises={catalogData.exercises}
      catalogSource={catalogData.source}
      catalogAttribution={catalogData.attribution}
      selectedExerciseId={workout.exerciseId as SupportedExerciseId}
      onSelectExercise={(id) => {
        selectExerciseStore(id);
      }}
      onUpdateTargetReps={setTargetReps}
      onUpdateHoldTargetSeconds={setHoldTargetSeconds}
      onStartCamera={() => void camera.startCamera()}
      onStartWorkout={() => void workoutRuntime.startWorkout()}
      onNavigate={onNavigate}
    />
  );
}
