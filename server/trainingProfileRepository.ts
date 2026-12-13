import { tryGetExerciseDefinition } from '../src/exercises/exerciseRegistry.js';
import type { ExerciseMeasurementType, SupportedExerciseId } from '../src/exercises/exerciseTypes.js';
import {
  MAX_ANALYSIS_SESSIONS,
  StoredSessionInputSchema,
  type ProfileDepthClass,
  type ProfileFormIssueCode,
  type ProfileWorkoutType,
} from './trainingProfileTypes.js';

export interface NormalizedWorkoutSession {
  id: string;
  timestampIso: string;
  timestampMs: number;
  workoutType: ProfileWorkoutType;
  exerciseId: SupportedExerciseId;
  measurementType: ExerciseMeasurementType;
  validReps: number;
  incompleteReps: number;
  totalRepetitions: number;
  validHoldDurationMs: number;
  /** Positive measured duration in seconds; null when duration was unrecorded or 0. */
  durationSec: number | null;
  averageTempoNotation: string | null;
  averageRepDurationSec: number | null;
  averageDepth: ProfileDepthClass | null;
  /** Defined issue breakdown map; null if historical record lacked form frequency data. */
  feedbackFrequency: Record<ProfileFormIssueCode, number> | null;
  totalFormIssues: number | null;
  notes: string[];
}

export interface NormalizedSessionCollection {
  sessions: NormalizedWorkoutSession[];
  droppedCount: number;
  incompleteCount?: number;
  cancelledCount?: number;
}

const DEFAULT_ISSUES: Record<ProfileFormIssueCode, number> = {
  excessive_torso_lean: 0,
  knee_alignment_deviation: 0,
  left_right_asymmetry: 0,
  incomplete_depth: 0,
  unstable_tracking: 0,
};

function normalizeFeedbackFrequency(
  raw: unknown,
): { map: Record<ProfileFormIssueCode, number>; total: number } | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const source = raw as Record<string, unknown>;
  const map: Record<ProfileFormIssueCode, number> = { ...DEFAULT_ISSUES };
  let sawNumericKey = false;
  let total = 0;

  for (const key of Object.keys(DEFAULT_ISSUES) as ProfileFormIssueCode[]) {
    const val = source[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      map[key] = Math.round(val);
      total += map[key];
      sawNumericKey = true;
    }
  }

  return sawNumericKey ? { map, total } : null;
}

/**
 * Separates raw storage retrieval and sanitization from deterministic profile math.
 * Filters corrupted or incomplete legacy records, preserves unavailable metrics as null,
 * deduplicates session IDs, enforces the 100-session cap, and sorts oldest -> newest.
 */
export function normalizeSessionHistory(
  rawRecords: readonly unknown[],
  maxSessions = MAX_ANALYSIS_SESSIONS,
): NormalizedSessionCollection {
  const safeMax = Math.max(1, Math.min(MAX_ANALYSIS_SESSIONS, Math.floor(maxSessions)));
  const seenIds = new Set<string>();
  const normalized: NormalizedWorkoutSession[] = [];
  let droppedCount = 0;
  let incompleteCount = 0;
  let cancelledCount = 0;

  for (const record of rawRecords) {
    const parsed = StoredSessionInputSchema.safeParse(record);
    if (!parsed.success) {
      droppedCount += 1;
      continue;
    }

    const s = parsed.data;
    const timestampMs = Date.parse(s.timestampIso);
    if (Number.isNaN(timestampMs) || seenIds.has(s.id)) {
      droppedCount += 1;
      continue;
    }
    seenIds.add(s.id);

    if (s.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }

    const exerciseId: SupportedExerciseId =
      s.exerciseId ?? (s.workoutType === 'squat' ? 'bodyweight_squat' : s.workoutType);
    const def = tryGetExerciseDefinition(exerciseId);
    const measurementType: ExerciseMeasurementType =
      s.measurementType ?? def?.measurementType ?? (exerciseId === 'forearm_plank' ? 'timed_hold' : 'repetitions');

    const validHoldDurationMs =
      typeof s.validHoldDurationMs === 'number' && Number.isFinite(s.validHoldDurationMs) && s.validHoldDurationMs >= 0
        ? Math.round(s.validHoldDurationMs)
        : 0;

    // A duration <= 0 in stored summaries indicates missing/unmeasured duration rather than a 0-second set.
    const durationSec =
      typeof s.durationSec === 'number' && Number.isFinite(s.durationSec) && s.durationSec > 0
        ? Number(s.durationSec.toFixed(1))
        : null;

    const isTimedHold = measurementType === 'timed_hold';
    const hasValidWork = isTimedHold
      ? validHoldDurationMs >= 3000 || (durationSec ?? 0) >= 3
      : s.validReps > 0;

    if (s.status === 'incomplete' || !hasValidWork) {
      incompleteCount += 1;
      continue;
    }

    const feedback = normalizeFeedbackFrequency(s.feedbackFrequency);
    const safeValidReps = isTimedHold ? 0 : s.validReps;
    const safeIncompleteReps = isTimedHold ? 0 : s.incompleteReps;
    const derivedTotalReps = safeValidReps + safeIncompleteReps;
    const totalRepetitions = isTimedHold
      ? 0
      : typeof s.totalRepetitions === 'number'
        ? Math.max(s.totalRepetitions, derivedTotalReps)
        : derivedTotalReps;

    const repDurationSec =
      !isTimedHold &&
      typeof s.averageRepDurationSec === 'number' &&
      Number.isFinite(s.averageRepDurationSec) &&
      s.averageRepDurationSec > 0
        ? Number(s.averageRepDurationSec.toFixed(2))
        : null;

    const notes = s.notes
      .map((note) => note.trim())
      .filter((note) => note.length > 0);

    normalized.push({
      id: s.id,
      timestampIso: new Date(timestampMs).toISOString(),
      timestampMs,
      workoutType: s.workoutType,
      exerciseId,
      measurementType,
      validReps: safeValidReps,
      incompleteReps: safeIncompleteReps,
      totalRepetitions,
      validHoldDurationMs,
      durationSec,
      averageTempoNotation: isTimedHold ? null : (s.averageTempoNotation ?? null),
      averageRepDurationSec: repDurationSec,
      averageDepth: exerciseId === 'bodyweight_squat' ? (s.averageDepth ?? null) : null,
      feedbackFrequency: feedback ? feedback.map : null,
      totalFormIssues: feedback ? feedback.total : null,
      notes,
    });
  }

  // Chronological order (oldest -> newest), then keep the most recent bounded window.
  normalized.sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id));
  const bounded =
    normalized.length > safeMax
      ? normalized.slice(normalized.length - safeMax)
      : normalized;

  return {
    sessions: bounded,
    droppedCount,
    incompleteCount,
    cancelledCount,
  };
}

export interface WorkoutHistoryRepository {
  getNormalizedSessions: (maxSessions?: number) => NormalizedSessionCollection;
}

/**
 * In-memory bounded summary repository backed by pre-normalized summary input records.
 */
export class BoundedSummaryRepository implements WorkoutHistoryRepository {
  private readonly rawRecords: readonly unknown[];

  constructor(rawRecords: readonly unknown[]) {
    this.rawRecords = rawRecords;
  }

  getNormalizedSessions(maxSessions = MAX_ANALYSIS_SESSIONS): NormalizedSessionCollection {
    return normalizeSessionHistory(this.rawRecords, maxSessions);
  }
}
