import { computeSquatSessionSummary } from '../engines/squatAnalysis';
import {
  LEGACY_WORKOUT_STORAGE_KEY,
  resolveScopedStorageKey,
  USER_DATA_DOMAIN,
} from './userStorageScope';
import { isSupportedExerciseId } from '../exercises/exerciseRegistry';
import type { ExerciseEngineSnapshot } from '../engines/exerciseEngineTypes';
import type { ExerciseMeasurementType, SupportedExerciseId } from '../exercises/exerciseTypes';
import type { CoachingDecisionEvent } from '../engines/coachingTypes';
import {
  CoachingVerificationResultSchema,
  type CoachingVerificationResult,
} from '../engines/coachingVerificationTypes';
import {
  classifyWorkoutSessionStatus,
  type SessionCompletionClassification,
} from '../engines/workoutLifecycle';
import type {
  FormIssueCode,
  SquatDepthClass,
  SquatLiveSnapshot,
  SquatSessionSummary,
} from '../engines/squatTypes';

export interface StoredCoachingEventSummary {
  id: string;
  type: string;
  category: string;
  severity: string;
  message: string;
  timestampMs: number;
  exerciseId?: SupportedExerciseId;
  repIndex?: number | null;
  triggeringMetric?: string | null;
  visualDeliveryStatus?: 'presented' | 'suppressed' | 'not_presented';
  spokenDeliveryStatus?: 'delivered' | 'queued' | 'skipped' | 'failed';
  relativeSessionMs?: number;
  holdDurationMs?: number | null;
  spokenDeliveryState?:
    | 'queued'
    | 'playing'
    | 'completed'
    | 'interrupted'
    | 'failed'
    | 'disabled';
  deliveryProvider?: 'gemini_live' | 'browser_speech_synthesis' | 'visual_only';
}

export interface StoredRecommendationDecisionRef {
  recommendationId: string;
  status: string;
  suggestedRepTarget: number;
}

export interface StoredWorkoutSession {
  id: string;
  timestampIso: string;
  startedAtIso?: string | null;
  endedAtIso?: string | null;
  exerciseId?: SupportedExerciseId;
  workoutType: string;
  measurementType?: ExerciseMeasurementType;
  targetReps?: number;
  holdTargetSeconds?: number;
  completedSets?: number;
  validReps: number;
  incompleteReps: number;
  totalRepetitions: number;
  validHoldDurationMs?: number;
  durationSec: number;
  repDurationsMs?: number[];
  averageTempoNotation: string | null;
  averageRepDurationSec: number | null;
  averageDepth: SquatDepthClass | null;
  exerciseMetricsSnapshot?: Record<string, number | string | null>;
  feedbackFrequency: Record<FormIssueCode, number>;
  coachingEvents?: StoredCoachingEventSummary[];
  coachingVerifications?: CoachingVerificationResult[];
  recommendationDecisions?: StoredRecommendationDecisionRef[];
  status: SessionCompletionClassification;
  notes: string[];
}

export type PersonalRecordMetric =
  | 'max_repetitions'
  | 'best_session'
  | 'best_squat_depth'
  | 'longest_hold_sec';

export interface PersonalRecordResult {
  metric: PersonalRecordMetric;
  hasRecord: boolean;
  value: number | string | null;
  sessionId: string | null;
  achievedAtIso: string | null;
  details: string;
}

export interface WorkoutStorageAdapter {
  loadSessions: () => StoredWorkoutSession[];
  saveSession: (session: StoredWorkoutSession) => void;
  appendSessionNote: (sessionId: string, note: string) => StoredWorkoutSession;
}

export const WORKOUT_STORAGE_KEY = LEGACY_WORKOUT_STORAGE_KEY;

const DEPTH_RANK: Record<SquatDepthClass, number> = {
  Shallow: 1,
  Moderate: 2,
  Deep: 3,
};

function sanitizeCoachingVerifications(
  raw: unknown,
): CoachingVerificationResult[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seenIds = new Set<string>();
  const valid: CoachingVerificationResult[] = [];
  for (const item of raw) {
    const parsed = CoachingVerificationResultSchema.safeParse(item);
    if (!parsed.success || seenIds.has(parsed.data.verificationId)) {
      continue;
    }
    seenIds.add(parsed.data.verificationId);
    valid.push(parsed.data);
  }
  return valid.length > 0 ? valid : undefined;
}

function isValidStoredSession(value: unknown): value is StoredWorkoutSession {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<StoredWorkoutSession>;
  return (
    typeof s.id === 'string' &&
    typeof s.timestampIso === 'string' &&
    typeof s.workoutType === 'string' &&
    s.workoutType.length > 0 &&
    typeof s.validReps === 'number' &&
    typeof s.incompleteReps === 'number' &&
    typeof s.totalRepetitions === 'number' &&
    typeof s.durationSec === 'number' &&
    (s.status === 'completed' || s.status === 'incomplete' || s.status === 'cancelled') &&
    Array.isArray(s.notes)
  );
}

export function resolveSessionExerciseId(
  session: Pick<StoredWorkoutSession, 'exerciseId' | 'workoutType'>,
): SupportedExerciseId {
  if (session.exerciseId && isSupportedExerciseId(session.exerciseId)) {
    return session.exerciseId;
  }
  return session.workoutType === 'squat' ? 'bodyweight_squat' : 'bodyweight_squat';
}

/**
 * Safely normalizes legacy localStorage squat sessions lacking `exerciseId` without
 * deleting or mutating any existing persisted history.
 */
export function migrateLegacyWorkoutSession(session: StoredWorkoutSession): StoredWorkoutSession {
  return {
    ...session,
    exerciseId: resolveSessionExerciseId(session),
    coachingVerifications: sanitizeCoachingVerifications(session.coachingVerifications),
  };
}

/**
 * Browser LocalStorage persistence adapter with user-scoped key resolution and explicit write error propagation.
 */
export class LocalStorageWorkoutAdapter implements WorkoutStorageAdapter {
  private readonly explicitKey: string | null;

  constructor(key?: string) {
    this.explicitKey = key ?? null;
  }

  private getStorageKey(): string {
    return (
      this.explicitKey ?? resolveScopedStorageKey(USER_DATA_DOMAIN.workoutSessions)
    );
  }

  loadSessions(): StoredWorkoutSession[] {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    try {
      const raw = window.localStorage.getItem(this.getStorageKey());
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isValidStoredSession).map(migrateLegacyWorkoutSession);
    } catch {
      return [];
    }
  }

  saveSession(session: StoredWorkoutSession): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      throw new Error('Browser localStorage is unavailable.');
    }
    const key = this.getStorageKey();
    const existing = this.loadSessions();
    if (existing.some((item) => item.id === session.id)) {
      return;
    }
    const updated = [session, ...existing].slice(0, 100);
    window.localStorage.setItem(key, JSON.stringify(updated));
  }

  appendSessionNote(sessionId: string, note: string): StoredWorkoutSession {
    if (typeof window === 'undefined' || !window.localStorage) {
      throw new Error('Browser localStorage is unavailable.');
    }
    const key = this.getStorageKey();
    const existing = this.loadSessions();
    const index = existing.findIndex((item) => item.id === sessionId);
    if (index === -1) {
      throw new Error(`Workout session "${sessionId}" not found in storage.`);
    }
    const target = existing[index];
    const updatedSession: StoredWorkoutSession = {
      ...target,
      notes: [...target.notes, note],
    };
    const nextList = [...existing];
    nextList[index] = updatedSession;
    window.localStorage.setItem(key, JSON.stringify(nextList));
    return updatedSession;
  }
}

/**
 * Deterministic in-memory storage adapter for isolated unit testing.
 */
export class InMemoryWorkoutStorageAdapter implements WorkoutStorageAdapter {
  private sessions: StoredWorkoutSession[];

  constructor(initialSessions: StoredWorkoutSession[] = []) {
    this.sessions = initialSessions.map((s) => ({ ...s, notes: [...s.notes] }));
  }

  loadSessions(): StoredWorkoutSession[] {
    return this.sessions.map((s) => ({ ...s, notes: [...s.notes] }));
  }

  saveSession(session: StoredWorkoutSession): void {
    if (this.sessions.some((item) => item.id === session.id)) {
      return;
    }
    this.sessions = [{ ...session, notes: [...session.notes] }, ...this.sessions];
  }

  appendSessionNote(sessionId: string, note: string): StoredWorkoutSession {
    const index = this.sessions.findIndex((item) => item.id === sessionId);
    if (index === -1) {
      throw new Error(`Workout session "${sessionId}" not found in storage.`);
    }
    const updated: StoredWorkoutSession = {
      ...this.sessions[index],
      notes: [...this.sessions[index].notes, note],
    };
    this.sessions[index] = updated;
    return { ...updated, notes: [...updated.notes] };
  }
}

/**
 * Deterministically computes a personal record from actual stored workout sessions.
 */
export function computePersonalRecord(
  sessions: StoredWorkoutSession[],
  metric: PersonalRecordMetric,
  exerciseId: SupportedExerciseId = 'bodyweight_squat',
): PersonalRecordResult {
  const completed = sessions.filter(
    (s) =>
      s.status === 'completed' &&
      resolveSessionExerciseId(s) === exerciseId &&
      (s.validReps > 0 || (s.validHoldDurationMs ?? 0) >= 3000),
  );
  if (completed.length === 0) {
    return {
      metric,
      hasRecord: false,
      value: null,
      sessionId: null,
      achievedAtIso: null,
      details: `No completed "${exerciseId}" workout sessions have been saved yet.`,
    };
  }

  switch (metric) {
    case 'longest_hold_sec': {
      const holds = completed.filter((s) => (s.validHoldDurationMs ?? 0) > 0);
      if (holds.length === 0) {
        return {
          metric,
          hasRecord: false,
          value: null,
          sessionId: null,
          achievedAtIso: null,
          details: `No timed-hold records saved yet for "${exerciseId}".`,
        };
      }
      const best = holds.reduce((acc, cur) =>
        (cur.validHoldDurationMs ?? 0) > (acc.validHoldDurationMs ?? 0) ? cur : acc,
      );
      const sec = Math.round(((best.validHoldDurationMs ?? 0) / 1000) * 10) / 10;
      return {
        metric,
        hasRecord: true,
        value: `${sec}s hold`,
        sessionId: best.id,
        achievedAtIso: best.timestampIso,
        details: `Longest valid "${exerciseId}" hold: ${sec}s.`,
      };
    }

    case 'max_repetitions': {
      if (exerciseId === 'forearm_plank') {
        return {
          metric,
          hasRecord: false,
          value: null,
          sessionId: null,
          achievedAtIso: null,
          details: 'Forearm plank measures timed hold duration rather than repetitions.',
        };
      }
      const withReps = completed.filter((s) => s.validReps > 0);
      if (withReps.length === 0) {
        return {
          metric,
          hasRecord: false,
          value: null,
          sessionId: null,
          achievedAtIso: null,
          details: 'No sessions with valid repetitions recorded yet.',
        };
      }
      const best = withReps.reduce((acc, cur) =>
        cur.validReps > acc.validReps ? cur : acc,
      );
      return {
        metric,
        hasRecord: true,
        value: best.validReps,
        sessionId: best.id,
        achievedAtIso: best.timestampIso,
        details: `Maximum ${best.validReps} valid repetitions in a session.`,
      };
    }

    case 'best_session': {
      if (exerciseId === 'forearm_plank') {
        const holds = completed.filter((s) => (s.validHoldDurationMs ?? 0) > 0);
        if (holds.length === 0) {
          return {
            metric,
            hasRecord: false,
            value: null,
            sessionId: null,
            achievedAtIso: null,
            details: 'No completed plank hold sessions recorded yet.',
          };
        }
        const best = holds.reduce((acc, cur) =>
          (cur.validHoldDurationMs ?? 0) > (acc.validHoldDurationMs ?? 0) ? cur : acc,
        );
        const holdSec = Math.round(((best.validHoldDurationMs ?? 0) / 1000) * 10) / 10;
        return {
          metric,
          hasRecord: true,
          value: `${holdSec}s valid hold (${best.durationSec}s session)`,
          sessionId: best.id,
          achievedAtIso: best.timestampIso,
          details: `Best plank hold: ${holdSec}s.`,
        };
      }
      const withReps = completed.filter((s) => s.validReps > 0);
      if (withReps.length === 0) {
        return {
          metric,
          hasRecord: false,
          value: null,
          sessionId: null,
          achievedAtIso: null,
          details: 'No completed sessions with valid repetitions recorded yet.',
        };
      }
      const best = withReps.reduce((acc, cur) => {
        if (cur.validReps !== acc.validReps) {
          return cur.validReps > acc.validReps ? cur : acc;
        }
        if (exerciseId === 'bodyweight_squat') {
          const curRank = cur.averageDepth ? DEPTH_RANK[cur.averageDepth] : 0;
          const accRank = acc.averageDepth ? DEPTH_RANK[acc.averageDepth] : 0;
          if (curRank !== accRank) {
            return curRank > accRank ? cur : acc;
          }
        }
        return cur.durationSec > acc.durationSec ? cur : acc;
      });
      return {
        metric,
        hasRecord: true,
        value:
          exerciseId === 'bodyweight_squat'
            ? `${best.validReps} reps (${best.averageDepth ?? 'n/a'} depth, ${best.durationSec}s)`
            : `${best.validReps} reps (${best.durationSec}s)`,
        sessionId: best.id,
        achievedAtIso: best.timestampIso,
        details: `Best session: ${best.validReps} valid reps in ${best.durationSec}s.`,
      };
    }

    case 'best_squat_depth': {
      if (exerciseId !== 'bodyweight_squat') {
        return {
          metric,
          hasRecord: false,
          value: null,
          sessionId: null,
          achievedAtIso: null,
          details: 'Squat depth applies exclusively to Bodyweight Squat sessions.',
        };
      }
      const withDepth = completed.filter(
        (s): s is StoredWorkoutSession & { averageDepth: SquatDepthClass } =>
          s.averageDepth !== null && s.validReps > 0,
      );
      if (withDepth.length === 0) {
        return {
          metric,
          hasRecord: false,
          value: null,
          sessionId: null,
          achievedAtIso: null,
          details: 'No comparable squat depth records saved yet.',
        };
      }
      const best = withDepth.reduce((acc, cur) => {
        const curRank = DEPTH_RANK[cur.averageDepth];
        const accRank = DEPTH_RANK[acc.averageDepth];
        if (curRank !== accRank) {
          return curRank > accRank ? cur : acc;
        }
        return cur.validReps > acc.validReps ? cur : acc;
      });
      return {
        metric,
        hasRecord: true,
        value: best.averageDepth,
        sessionId: best.id,
        achievedAtIso: best.timestampIso,
        details: `Deepest session average depth: ${best.averageDepth} (${best.validReps} valid reps).`,
      };
    }
  }
}

export const defaultWorkoutStorage = new LocalStorageWorkoutAdapter();

export interface CompletedSessionPersistInput {
  sessionId: string | null;
  exerciseId?: SupportedExerciseId;
  measurementType?: ExerciseMeasurementType;
  holdTargetSeconds?: number;
  squatSnapshot: SquatLiveSnapshot;
  engineSnapshot?: ExerciseEngineSnapshot | null;
  activeDurationMs: number;
  notes: string[];
  lastSavedSessionId: string | null;
  nowMs: number;
  startedAtMs?: number | null;
  targetReps?: number;
  completedSets?: number;
  isCancelled?: boolean;
  coachingEvents?: readonly CoachingDecisionEvent[];
  coachingVerifications?: readonly CoachingVerificationResult[];
  recommendationDecisions?: readonly StoredRecommendationDecisionRef[];
}

export type PersistCompletedSessionResult =
  | {
      ok: true;
      session: StoredWorkoutSession;
      summary: SquatSessionSummary;
      alreadySaved: boolean;
    }
  | {
      ok: false;
      code: 'NO_SESSION' | 'PERSISTENCE_FAILED';
      message: string;
      session: StoredWorkoutSession | null;
      summary: SquatSessionSummary;
    };

/**
 * Shared idempotent persistence helper reused by both ActionExecutor (end_workout tool)
 * and manual SquatLabPanel End & Summarize clicks. Preserves session ID, notes, and metrics,
 * avoids duplicate saves, and reports storage failures honestly without altering active state.
 */
export function persistCompletedSquatSession(
  storage: WorkoutStorageAdapter,
  input: CompletedSessionPersistInput,
  markSaved: (sessionId: string) => void,
): PersistCompletedSessionResult {
  const exerciseId: SupportedExerciseId =
    input.exerciseId ?? input.engineSnapshot?.exerciseId ?? 'bodyweight_squat';
  const isSquat = exerciseId === 'bodyweight_squat';
  const measurementType: ExerciseMeasurementType =
    input.measurementType ??
    input.engineSnapshot?.measurementType ??
    (exerciseId === 'forearm_plank' ? 'timed_hold' : 'repetitions');

  const summary = computeSquatSessionSummary(input.squatSnapshot, input.activeDurationMs);
  const validReps = isSquat
    ? summary.validRepetitions
    : (input.engineSnapshot?.validReps ?? 0);
  const incompleteReps = isSquat
    ? summary.incompleteRepetitions
    : (input.engineSnapshot?.incompleteReps ?? 0);
  const totalRepetitions = validReps + incompleteReps;
  const validHoldDurationMs =
    input.engineSnapshot?.holdDurationMs ?? 0;

  if (!input.sessionId) {
    return {
      ok: false,
      code: 'NO_SESSION',
      message: 'No active or completed workout session ID is available to save.',
      session: null,
      summary,
    };
  }

  const status = classifyWorkoutSessionStatus(
    validReps,
    Boolean(input.isCancelled),
    validHoldDurationMs,
    measurementType,
  );
  const endedAtIso = new Date(input.nowMs).toISOString();
  const startedAtIso =
    typeof input.startedAtMs === 'number' && Number.isFinite(input.startedAtMs)
      ? new Date(input.startedAtMs).toISOString()
      : null;

  const repDurationsMs = isSquat
    ? input.squatSnapshot.completedReps
        .map((rep) => rep.tempo.totalMs)
        .filter((ms) => typeof ms === 'number' && Number.isFinite(ms) && ms > 0)
    : (input.engineSnapshot?.validRepEvents ?? [])
        .map((r) => r.durationMs)
        .filter((ms) => typeof ms === 'number' && Number.isFinite(ms) && ms > 0);

  const avgRepSec =
    repDurationsMs.length > 0
      ? Math.round((repDurationsMs.reduce((a, b) => a + b, 0) / repDurationsMs.length / 1000) * 100) /
        100
      : null;

  const coachingEvents: StoredCoachingEventSummary[] | undefined = input.coachingEvents
    ? input.coachingEvents.slice(0, 60).map((ev) => ({
        id: ev.id,
        type: ev.type,
        category: ev.category,
        severity: ev.severity,
        message: ev.message,
        timestampMs: ev.timestampMs,
        exerciseId: ev.exerciseId ?? exerciseId,
        repIndex: ev.repIndex ?? ev.repNumber ?? null,
        triggeringMetric: ev.triggeringMetric ?? null,
        visualDeliveryStatus: ev.visualDeliveryStatus,
        spokenDeliveryStatus: ev.spokenDeliveryStatus,
        relativeSessionMs: ev.relativeSessionMs,
        holdDurationMs: ev.holdDurationMs ?? null,
        spokenDeliveryState: ev.spokenDeliveryState,
        deliveryProvider: ev.deliveryProvider,
      }))
    : undefined;

  const sanitizedVerifications = sanitizeCoachingVerifications(input.coachingVerifications);

  const sessionRecord: StoredWorkoutSession = {
    id: input.sessionId,
    timestampIso: endedAtIso,
    startedAtIso,
    endedAtIso,
    exerciseId,
    workoutType: isSquat ? 'squat' : exerciseId,
    measurementType,
    ...(typeof input.targetReps === 'number' ? { targetReps: input.targetReps } : {}),
    ...(typeof input.holdTargetSeconds === 'number' ? { holdTargetSeconds: input.holdTargetSeconds } : {}),
    ...(typeof input.completedSets === 'number' ? { completedSets: input.completedSets } : {}),
    validReps,
    incompleteReps,
    totalRepetitions,
    ...(validHoldDurationMs > 0 ? { validHoldDurationMs } : {}),
    durationSec: summary.sessionDurationSec,
    ...(repDurationsMs.length > 0 ? { repDurationsMs } : {}),
    averageTempoNotation: isSquat ? summary.averageTempoNotation : null,
    averageRepDurationSec: isSquat ? summary.averageRepDurationSec : avgRepSec,
    averageDepth: isSquat ? summary.averageDepth : null,
    ...(input.engineSnapshot && Object.keys(input.engineSnapshot.measurements).length > 0
      ? { exerciseMetricsSnapshot: { ...input.engineSnapshot.measurements } }
      : {}),
    feedbackFrequency: summary.feedbackFrequency,
    ...(coachingEvents && coachingEvents.length > 0 ? { coachingEvents } : {}),
    ...(sanitizedVerifications ? { coachingVerifications: sanitizedVerifications } : {}),
    ...(input.recommendationDecisions && input.recommendationDecisions.length > 0
      ? { recommendationDecisions: [...input.recommendationDecisions] }
      : {}),
    status,
    notes: [...input.notes],
  };

  if (input.lastSavedSessionId === input.sessionId) {
    return {
      ok: true,
      session: sessionRecord,
      summary,
      alreadySaved: true,
    };
  }

  try {
    const existing = storage.loadSessions().find((item) => item.id === input.sessionId);
    if (existing) {
      markSaved(input.sessionId);
      return {
        ok: true,
        session: existing,
        summary,
        alreadySaved: true,
      };
    }

    storage.saveSession(sessionRecord);
    markSaved(input.sessionId);
    return {
      ok: true,
      session: sessionRecord,
      summary,
      alreadySaved: false,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Storage write error';
    return {
      ok: false,
      code: 'PERSISTENCE_FAILED',
      message: `The workout ended (${summary.validRepetitions} valid reps), but saving to storage failed: ${reason}`,
      session: sessionRecord,
      summary,
    };
  }
}
