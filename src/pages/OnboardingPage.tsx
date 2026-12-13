import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Mic,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import { useAppRuntime } from '../app/AppRuntimeProvider';
import { getConfirmedPreferences, MEMORY_CATEGORY_LABELS } from '../engines/trainerMemoryEngine';
import {
  DEFAULT_LOCAL_PROFILE_ID,
  MAX_WORKOUT_DURATION_MIN,
  MIN_WORKOUT_DURATION_MIN,
  type CoachingFrequencyValue,
  type CoachingStyleValue,
  type EquipmentItem,
  type ExperienceLevelValue,
  type FitnessGoalValue,
  type TrainerMemoryCategory,
  type TrainerMemoryRecord,
} from '../engines/trainerMemoryTypes';
import { useAuth } from '../features/auth/useAuth';
import {
  LEGACY_ONBOARDING_COMPLETED_STORAGE_KEY,
  resolveScopedStorageKey,
  USER_DATA_DOMAIN,
} from '../services/userStorageScope';
import { MAX_REST_SECONDS, MIN_REST_SECONDS } from '../engines/workoutLifecycle';
import { runManualSavePreference } from '../features/agent/workoutLifecycleActions';
import type { CameraErrorInfo, CameraStatus } from '../features/camera/cameraLifecycle';
import type { VoiceConnectionState, VoiceErrorInfo } from '../features/voice/voiceTypes';
import { useAppStore, type ServerHealthStatus } from '../stores/appStore';
import { Badge, BrandLogo, Button, Card, ErrorState, Input } from '../components/ui';

export const ONBOARDING_COMPLETED_STORAGE_KEY = LEGACY_ONBOARDING_COMPLETED_STORAGE_KEY;

function isStorageLike(value: unknown): value is Storage {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as Storage).getItem === 'function' &&
    typeof (value as Storage).setItem === 'function'
  );
}

export function isOnboardingCompleted(
  userIdOrStorage?: string | Storage | null,
  storageArg?: Storage | null,
): boolean {
  const userId = isStorageLike(userIdOrStorage) ? undefined : userIdOrStorage;
  const storage = isStorageLike(userIdOrStorage)
    ? userIdOrStorage
    : (storageArg ?? getDefaultStorage());
  if (!storage) return false;
  try {
    const key = resolveScopedStorageKey(USER_DATA_DOMAIN.onboardingCompleted, userId);
    return storage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

export function setOnboardingCompleted(
  completed: boolean,
  userIdOrStorage?: string | Storage | null,
  storageArg?: Storage | null,
): void {
  const userId = isStorageLike(userIdOrStorage) ? undefined : userIdOrStorage;
  const storage = isStorageLike(userIdOrStorage)
    ? userIdOrStorage
    : (storageArg ?? getDefaultStorage());
  if (!storage) return;
  try {
    const key = resolveScopedStorageKey(USER_DATA_DOMAIN.onboardingCompleted, userId);
    if (completed) {
      storage.setItem(key, 'true');
    } else {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage quota / security errors cleanly
  }
}

function getDefaultStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface OnboardingDraft {
  fitness_goal: FitnessGoalValue;
  experience_level: ExperienceLevelValue;
  equipment: EquipmentItem[];
  preferred_workout_duration_min: number;
  preferred_rest_duration_sec: number;
  coaching_style: CoachingStyleValue;
  coaching_frequency: CoachingFrequencyValue;
}

const GOAL_OPTIONS: Array<{ value: FitnessGoalValue; label: string; detail: string }> = [
  { value: 'general_fitness', label: 'General fitness', detail: 'Balanced daily movement & bodyweight consistency.' },
  { value: 'strength', label: 'Strength', detail: 'Controlled tempo, full range of motion, and structured progression.' },
  { value: 'endurance', label: 'Endurance', detail: 'Sustained repetition and timed-hold pacing with steady rest cadence.' },
  { value: 'consistency', label: 'Consistency', detail: 'Build a repeatable local habit at manageable targets.' },
];

const EXPERIENCE_OPTIONS: Array<{ value: ExperienceLevelValue; label: string; detail: string }> = [
  { value: 'beginner', label: 'Beginner', detail: 'Focused form cues and foundational bodyweight targets.' },
  { value: 'intermediate', label: 'Intermediate', detail: 'Consistent movement control and moderate tempo targets.' },
  { value: 'advanced', label: 'Advanced', detail: 'Tighter cadence tracking and higher stamina readiness.' },
  { value: 'unspecified', label: 'Prefer not to say', detail: 'Keep defaults neutral until adaptive evidence builds.' },
];

const EQUIPMENT_OPTIONS: Array<{ value: EquipmentItem; label: string; detail: string }> = [
  { value: 'bodyweight', label: 'Bodyweight', detail: 'Fully supported across 10 MediaPipe tracked exercises.' },
  { value: 'dumbbells', label: 'Dumbbells', detail: 'Saved to profile context; CV tracks bodyweight movements.' },
  { value: 'resistance_bands', label: 'Resistance bands', detail: 'Saved to profile context; no band-load estimation.' },
];

const STYLE_OPTIONS: Array<{ value: CoachingStyleValue; label: string; detail: string }> = [
  { value: 'concise', label: 'Concise', detail: 'Short, direct cues with minimal spoken chatter.' },
  { value: 'encouraging', label: 'Encouraging', detail: 'Supportive athletic reinforcement alongside form notes.' },
  { value: 'detailed', label: 'Detailed', detail: 'Clearer breakdowns when explaining form or recommendations.' },
  { value: 'neutral', label: 'Neutral', detail: 'Calm, matter-of-fact measurements and prompts.' },
];

const FREQUENCY_OPTIONS: Array<{ value: CoachingFrequencyValue; label: string; detail: string }> = [
  { value: 'essential', label: 'Essential only', detail: 'Speak mainly for safety, posture & tracking alerts.' },
  { value: 'standard', label: 'Standard', detail: 'Balanced real-time tempo and depth cues with cooldown.' },
  { value: 'frequent', label: 'More frequent', detail: 'Shorter cooldown between eligible deterministic cues.' },
];

export function buildInitialOnboardingDraft(records: TrainerMemoryRecord[]): OnboardingDraft {
  const confirmed = getConfirmedPreferences(records);
  const byCat = new Map<TrainerMemoryCategory, TrainerMemoryRecord>();
  for (const r of confirmed) {
    byCat.set(r.category, r);
  }
  const eqVal = byCat.get('equipment')?.value;
  return {
    fitness_goal: (byCat.get('fitness_goal')?.value as FitnessGoalValue | undefined) ?? 'general_fitness',
    experience_level:
      (byCat.get('experience_level')?.value as ExperienceLevelValue | undefined) ?? 'beginner',
    equipment:
      Array.isArray(eqVal) && eqVal.length > 0 ? (eqVal as EquipmentItem[]) : ['bodyweight'],
    preferred_workout_duration_min:
      (byCat.get('preferred_workout_duration_min')?.value as number | undefined) ?? 20,
    preferred_rest_duration_sec:
      (byCat.get('preferred_rest_duration_sec')?.value as number | undefined) ?? 60,
    coaching_style:
      (byCat.get('coaching_style')?.value as CoachingStyleValue | undefined) ?? 'encouraging',
    coaching_frequency:
      (byCat.get('coaching_frequency')?.value as CoachingFrequencyValue | undefined) ?? 'standard',
  };
}

export interface OnboardingViewProps {
  existingRecords: TrainerMemoryRecord[];
  cameraStatus: CameraStatus;
  cameraError: CameraErrorInfo | null;
  voiceStatus: VoiceConnectionState;
  voiceError: VoiceErrorInfo | null;
  serverHealth: ServerHealthStatus;
  saving: boolean;
  saveError: string | null;
  onStartCameraCheck: () => void;
  onStopCameraCheck: () => void;
  onConnectVoiceCheck: () => void;
  onDisconnectVoiceCheck: () => void;
  onConfirmAndSave: (draft: OnboardingDraft, destination: '/overview' | '/trainer' | '/workouts') => void;
  onSkip: () => void;
}

const TOTAL_STEPS = 4;

/**
 * Pure presentational Stitch-aligned Personalized Onboarding view (`formos_personalized_onboarding`).
 * Collects all 7 validated TrainerMemory categories via explicit confirmation, checks hardware
 * readiness on demand only, and never writes preferences if skipped.
 */
export function OnboardingView({
  existingRecords,
  cameraStatus,
  cameraError,
  voiceStatus,
  voiceError,
  serverHealth,
  saving,
  saveError,
  onStartCameraCheck,
  onStopCameraCheck,
  onConnectVoiceCheck,
  onDisconnectVoiceCheck,
  onConfirmAndSave,
  onSkip,
}: OnboardingViewProps) {
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<OnboardingDraft>(() =>
    buildInitialOnboardingDraft(existingRecords),
  );
  const [validationMessage, setValidationMessage] = useState<string | null>(null);

  const toggleEquipment = (item: EquipmentItem) => {
    setDraft((prev) => {
      const exists = prev.equipment.includes(item);
      if (exists && prev.equipment.length === 1) {
        return prev; // EquipmentValueSchema requires min 1 item
      }
      const next = exists
        ? prev.equipment.filter((x) => x !== item)
        : [...prev.equipment, item];
      return { ...prev, equipment: next };
    });
  };

  const validateNumericBounds = (): boolean => {
    if (
      !Number.isInteger(draft.preferred_workout_duration_min) ||
      draft.preferred_workout_duration_min < MIN_WORKOUT_DURATION_MIN ||
      draft.preferred_workout_duration_min > MAX_WORKOUT_DURATION_MIN
    ) {
      setValidationMessage(
        `Workout duration must be an integer between ${MIN_WORKOUT_DURATION_MIN} and ${MAX_WORKOUT_DURATION_MIN} minutes.`,
      );
      return false;
    }
    if (
      !Number.isInteger(draft.preferred_rest_duration_sec) ||
      draft.preferred_rest_duration_sec < MIN_REST_SECONDS ||
      draft.preferred_rest_duration_sec > MAX_REST_SECONDS
    ) {
      setValidationMessage(
        `Rest duration must be an integer between ${MIN_REST_SECONDS} and ${MAX_REST_SECONDS} seconds.`,
      );
      return false;
    }
    if (draft.equipment.length === 0) {
      setValidationMessage('Select at least one equipment option.');
      return false;
    }
    setValidationMessage(null);
    return true;
  };

  const handleNext = () => {
    if (step === 2 && !validateNumericBounds()) return;
    setStep((s) => Math.min(TOTAL_STEPS, s + 1));
  };

  const isVoiceConnected =
    voiceStatus === 'connected' || voiceStatus === 'listening' || voiceStatus === 'speaking';

  return (
    <div className="min-h-screen bg-background px-4 py-8 text-on-surface sm:px-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-outline pb-5">
          <div className="flex items-center gap-3">
            <BrandLogo />
            <Badge tone="primary">Local profile · {DEFAULT_LOCAL_PROFILE_ID}</Badge>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-on-surface-variant tabular-nums">
              Step {step} of {TOTAL_STEPS}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={onSkip}
              icon={<SkipForward className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Skip setup
            </Button>
          </div>
        </header>

        {/* Progress indicator */}
        <div className="grid grid-cols-4 gap-2" aria-label="Onboarding progress">
          {[1, 2, 3, 4].map((index) => (
            <div
              key={index}
              className={`h-1.5 rounded-full transition-colors ${
                index <= step ? 'bg-primary' : 'bg-surface-elevated'
              }`}
            />
          ))}
        </div>

        {(validationMessage || saveError) && (
          <ErrorState
            title="Could not validate or save preferences"
            message={validationMessage ?? saveError ?? 'Invalid value'}
          />
        )}

        {/* Step 1: Goal & Experience */}
        {step === 1 && (
          <Card tone="low" padding="lg" className="flex flex-col gap-6">
            <div>
              <p className="text-xs font-semibold tracking-wide text-primary uppercase">
                Personalized training profile
              </p>
              <h1 className="mt-1 font-display text-2xl font-medium tracking-tight text-on-surface sm:text-3xl">
                What are you training for right now?
              </h1>
              <p className="mt-2 text-sm text-on-surface-variant">
                Confirmed preferences guide FORMOS&apos;s trainer memory, adaptive context, and rest defaults inside this browser profile. No account or cloud upload is required.
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold tracking-wide text-on-surface-variant uppercase">
                {MEMORY_CATEGORY_LABELS.fitness_goal}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {GOAL_OPTIONS.map((opt) => {
                  const selected = draft.fitness_goal === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, fitness_goal: opt.value }))}
                      aria-pressed={selected}
                      className={`flex flex-col items-start gap-1 rounded-[16px] border p-4 text-left transition-colors ${
                        selected
                          ? 'border-primary bg-surface-elevated text-on-surface'
                          : 'border-outline bg-surface text-on-surface-variant hover:border-outline-strong'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between text-sm font-semibold text-on-surface">
                        {opt.label}
                        {selected && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                      </span>
                      <span className="text-xs text-on-surface-variant">{opt.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold tracking-wide text-on-surface-variant uppercase">
                {MEMORY_CATEGORY_LABELS.experience_level}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {EXPERIENCE_OPTIONS.map((opt) => {
                  const selected = draft.experience_level === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, experience_level: opt.value }))}
                      aria-pressed={selected}
                      className={`flex flex-col items-start gap-1 rounded-[16px] border p-4 text-left transition-colors ${
                        selected
                          ? 'border-primary bg-surface-elevated text-on-surface'
                          : 'border-outline bg-surface text-on-surface-variant hover:border-outline-strong'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between text-sm font-semibold text-on-surface">
                        {opt.label}
                        {selected && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                      </span>
                      <span className="text-xs text-on-surface-variant">{opt.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>
        )}

        {/* Step 2: Equipment & Durations */}
        {step === 2 && (
          <Card tone="low" padding="lg" className="flex flex-col gap-6">
            <div>
              <p className="text-xs font-semibold tracking-wide text-primary uppercase">
                Session defaults &amp; environment
              </p>
              <h1 className="mt-1 font-display text-2xl font-medium tracking-tight text-on-surface sm:text-3xl">
                Equipment and session pacing
              </h1>
              <p className="mt-2 text-sm text-on-surface-variant">
                Note: Automatic computer-vision tracking supports{' '}
                <strong className="text-on-surface">10 bodyweight exercises</strong>. Selecting dumbbells or bands stores context for coaching conversation only.
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold tracking-wide text-on-surface-variant uppercase">
                {MEMORY_CATEGORY_LABELS.equipment} (select one or more)
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {EQUIPMENT_OPTIONS.map((opt) => {
                  const selected = draft.equipment.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleEquipment(opt.value)}
                      aria-pressed={selected}
                      className={`flex flex-col items-start gap-1 rounded-[16px] border p-4 text-left transition-colors ${
                        selected
                          ? 'border-primary bg-surface-elevated text-on-surface'
                          : 'border-outline bg-surface text-on-surface-variant hover:border-outline-strong'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between text-sm font-semibold text-on-surface">
                        {opt.label}
                        {selected && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                      </span>
                      <span className="text-xs text-on-surface-variant">{opt.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label={`${MEMORY_CATEGORY_LABELS.preferred_workout_duration_min} (${MIN_WORKOUT_DURATION_MIN}–${MAX_WORKOUT_DURATION_MIN} min)`}
                type="number"
                min={MIN_WORKOUT_DURATION_MIN}
                max={MAX_WORKOUT_DURATION_MIN}
                value={String(draft.preferred_workout_duration_min)}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    preferred_workout_duration_min: Number.parseInt(e.target.value, 10) || 0,
                  }))
                }
              />
              <Input
                label={`${MEMORY_CATEGORY_LABELS.preferred_rest_duration_sec} (${MIN_REST_SECONDS}–${MAX_REST_SECONDS} sec)`}
                type="number"
                min={MIN_REST_SECONDS}
                max={MAX_REST_SECONDS}
                value={String(draft.preferred_rest_duration_sec)}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    preferred_rest_duration_sec: Number.parseInt(e.target.value, 10) || 0,
                  }))
                }
              />
            </div>
          </Card>
        )}

        {/* Step 3: Coaching Style & Frequency */}
        {step === 3 && (
          <Card tone="low" padding="lg" className="flex flex-col gap-6">
            <div>
              <p className="text-xs font-semibold tracking-wide text-primary uppercase">
                Coaching personalization
              </p>
              <h1 className="mt-1 font-display text-2xl font-medium tracking-tight text-on-surface sm:text-3xl">
                How should FORMOS coach you?
              </h1>
              <p className="mt-2 text-sm text-on-surface-variant">
                Coaching style guides Gemini Live tone. Coaching frequency adjusts the deterministic cue cooldown while always preserving safety and tracking-loss warnings.
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold tracking-wide text-on-surface-variant uppercase">
                {MEMORY_CATEGORY_LABELS.coaching_style}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {STYLE_OPTIONS.map((opt) => {
                  const selected = draft.coaching_style === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, coaching_style: opt.value }))}
                      aria-pressed={selected}
                      className={`flex flex-col items-start gap-1 rounded-[16px] border p-4 text-left transition-colors ${
                        selected
                          ? 'border-primary bg-surface-elevated text-on-surface'
                          : 'border-outline bg-surface text-on-surface-variant hover:border-outline-strong'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between text-sm font-semibold text-on-surface">
                        {opt.label}
                        {selected && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                      </span>
                      <span className="text-xs text-on-surface-variant">{opt.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h2 className="text-xs font-semibold tracking-wide text-on-surface-variant uppercase">
                {MEMORY_CATEGORY_LABELS.coaching_frequency}
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {FREQUENCY_OPTIONS.map((opt) => {
                  const selected = draft.coaching_frequency === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, coaching_frequency: opt.value }))}
                      aria-pressed={selected}
                      className={`flex flex-col items-start gap-1 rounded-[16px] border p-4 text-left transition-colors ${
                        selected
                          ? 'border-primary bg-surface-elevated text-on-surface'
                          : 'border-outline bg-surface text-on-surface-variant hover:border-outline-strong'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between text-sm font-semibold text-on-surface">
                        {opt.label}
                        {selected && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
                      </span>
                      <span className="text-xs text-on-surface-variant">{opt.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>
        )}

        {/* Step 4: Hardware readiness & explicit save confirmation */}
        {step === 4 && (
          <div className="flex flex-col gap-6">
            <Card tone="low" padding="lg" className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold tracking-wide text-primary uppercase">
                    Confirm profile &amp; optional hardware check
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-medium tracking-tight text-on-surface sm:text-3xl">
                    Review &amp; confirm preferences
                  </h1>
                </div>
                <Badge tone="neutral">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Stored locally only
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-[12px] border border-outline bg-surface p-3.5 text-xs">
                  <span className="text-muted">Fitness Goal</span>
                  <p className="mt-1 font-semibold text-on-surface capitalize">
                    {draft.fitness_goal.replace('_', ' ')}
                  </p>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5 text-xs">
                  <span className="text-muted">Experience Level</span>
                  <p className="mt-1 font-semibold text-on-surface capitalize">
                    {draft.experience_level}
                  </p>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5 text-xs">
                  <span className="text-muted">Equipment</span>
                  <p className="mt-1 font-semibold text-on-surface capitalize">
                    {draft.equipment.map((x) => x.replace('_', ' ')).join(', ')}
                  </p>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5 text-xs tabular-nums">
                  <span className="text-muted">Preferred Duration</span>
                  <p className="mt-1 font-semibold text-on-surface">
                    {draft.preferred_workout_duration_min} min
                  </p>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5 text-xs tabular-nums">
                  <span className="text-muted">Preferred Rest</span>
                  <p className="mt-1 font-semibold text-on-surface">
                    {draft.preferred_rest_duration_sec}s
                  </p>
                </div>
                <div className="rounded-[12px] border border-outline bg-surface p-3.5 text-xs">
                  <span className="text-muted">Coaching Style &amp; Frequency</span>
                  <p className="mt-1 font-semibold text-on-surface capitalize">
                    {draft.coaching_style} · {draft.coaching_frequency}
                  </p>
                </div>
              </div>
            </Card>

            {/* Optional Manual Hardware Preparation */}
            <Card tone="default" padding="md" className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="font-display text-base font-medium text-on-surface">
                  Optional hardware check (only requested when you click)
                </h2>
              </div>
              <p className="text-xs text-on-surface-variant">
                FORMOS never enables your webcam or microphone automatically during setup. You can verify permissions now or skip directly to the dashboard.
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-3 rounded-[12px] border border-outline bg-surface-low p-3.5">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-on-surface">Camera (MediaPipe)</span>
                      <Badge tone={cameraStatus === 'active' ? 'success' : cameraStatus === 'error' ? 'error' : 'neutral'}>
                        {cameraStatus}
                      </Badge>
                    </div>
                    {cameraError && (
                      <p className="mt-1 text-[11px] text-error">{cameraError.message}</p>
                    )}
                  </div>
                  {cameraStatus === 'active' ? (
                    <Button variant="secondary" size="sm" onClick={onStopCameraCheck}>
                      Stop Camera Test
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onStartCameraCheck}
                      icon={<Camera className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Test Camera Access
                    </Button>
                  )}
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-[12px] border border-outline bg-surface-low p-3.5">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-on-surface">Gemini Live Voice</span>
                      <Badge tone={isVoiceConnected ? 'success' : voiceStatus === 'error' ? 'error' : 'neutral'}>
                        {voiceStatus}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-muted">
                      Backend: {serverHealth.status} · Gemini:{' '}
                      {serverHealth.geminiConfigured ? 'configured' : 'not configured'}
                    </p>
                    {voiceError && (
                      <p className="mt-1 text-[11px] text-error">{voiceError.message}</p>
                    )}
                  </div>
                  {isVoiceConnected ? (
                    <Button variant="secondary" size="sm" onClick={onDisconnectVoiceCheck}>
                      Disconnect Voice Test
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onConnectVoiceCheck}
                      disabled={serverHealth.status === 'unreachable'}
                      icon={<Mic className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Test Voice Connection
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          </div>
        )}

        {/* Footer step actions */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-outline pt-5">
          <div>
            {step > 1 && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setValidationMessage(null);
                  setStep((s) => Math.max(1, s - 1));
                }}
                icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              >
                Back
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {step < TOTAL_STEPS ? (
              <Button
                variant="primary"
                size="md"
                onClick={handleNext}
              >
                <span>Continue</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="md"
                  loading={saving}
                  onClick={() => onConfirmAndSave(draft, '/overview')}
                >
                  Save &amp; Go to Overview
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  loading={saving}
                  onClick={() => onConfirmAndSave(draft, '/trainer')}
                  icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                >
                  Confirm &amp; Meet Trainer
                </Button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

/** Connected Personalized Onboarding page persisting validated preferences via shared action helpers. */
export function OnboardingPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user } = useAuth();
  const { camera, voice, serverHealth } = useAppRuntime();
  const trainerMemoryRecords = useAppStore((s) => s.trainerMemoryRecords);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleConfirmAndSave = (
    draft: OnboardingDraft,
    destination: '/overview' | '/trainer' | '/workouts',
  ) => {
    setSaving(true);
    setSaveError(null);
    const entries: Array<[TrainerMemoryCategory, unknown]> = [
      ['fitness_goal', draft.fitness_goal],
      ['experience_level', draft.experience_level],
      ['equipment', draft.equipment],
      ['preferred_workout_duration_min', draft.preferred_workout_duration_min],
      ['preferred_rest_duration_sec', draft.preferred_rest_duration_sec],
      ['coaching_style', draft.coaching_style],
      ['coaching_frequency', draft.coaching_frequency],
    ];

    for (const [category, value] of entries) {
      const res = runManualSavePreference(category, value);
      if (!res.ok) {
        setSaving(false);
        setSaveError(res.error);
        return;
      }
    }

    setOnboardingCompleted(true, user?.id);
    setSaving(false);
    onNavigate(destination);
  };

  return (
    <OnboardingView
      existingRecords={trainerMemoryRecords}
      cameraStatus={camera.cameraStatus}
      cameraError={camera.cameraError}
      voiceStatus={voice.voiceStatus}
      voiceError={voice.voiceError}
      serverHealth={serverHealth}
      saving={saving}
      saveError={saveError}
      onStartCameraCheck={() => {
        void camera.startCamera();
      }}
      onStopCameraCheck={() => {
        camera.stopCamera();
      }}
      onConnectVoiceCheck={() => {
        void voice.connect();
      }}
      onDisconnectVoiceCheck={() => {
        void voice.disconnect();
      }}
      onConfirmAndSave={handleConfirmAndSave}
      onSkip={() => onNavigate('/overview')}
    />
  );
}
