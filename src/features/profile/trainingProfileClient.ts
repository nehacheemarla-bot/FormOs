import {
  captureStorageWriteToken,
  isStorageWriteTokenCurrent,
} from '../../services/userStorageScope';
import type { z } from 'zod';
import { getLatestAccessToken } from '../auth/authService';
import { buildApiUrl } from '../../app/runtimeConfig';
import {
  RecommendationAnalyticsResponseSchema,
  WorkoutRecommendationSchema,
  type RecommendationAnalytics,
  type RecommendationConfigInput,
  type StoredRecommendationRecord,
  type WorkoutRecommendation,
} from '../../../server/recommendationTypes';
import {
  MAX_ANALYSIS_SESSIONS,
  TrainingProfileSchema,
  type TrainingProfile,
} from '../../../server/trainingProfileTypes';
import {
  defaultRecommendationStorage,
  recordEvaluatedRecommendation,
  transitionRecommendationLifecycle,
  type RecommendationStorageAdapter,
} from '../../services/recommendationStorage';
import {
  defaultWorkoutStorage,
  type StoredWorkoutSession,
  type WorkoutStorageAdapter,
} from '../../services/workoutStorage';

export const TRAINING_PROFILE_ANALYZE_URL = '/api/training-profile/analyze';
export const RECOMMENDATION_EVALUATE_URL = '/api/recommendations/evaluate';
export const RECOMMENDATION_ANALYTICS_URL = '/api/recommendations/analytics';

export type TrainingProfileErrorKind =
  | 'network_error'
  | 'backend_unavailable'
  | 'validation_error'
  | 'invalid_workout_record'
  | 'unsupported_exercise_analysis'
  | 'insufficient_history'
  | 'server_error';

export class TrainingProfileApiError extends Error {
  readonly kind: TrainingProfileErrorKind;
  readonly status: number | null;
  readonly code: string | null;
  readonly diagnosticDetails: string | null;

  constructor(params: {
    kind: TrainingProfileErrorKind;
    message: string;
    status?: number | null;
    code?: string | null;
    diagnosticDetails?: string | null;
  }) {
    super(params.message);
    this.name = 'TrainingProfileApiError';
    this.kind = params.kind;
    this.status = params.status ?? null;
    this.code = params.code ?? null;
    this.diagnosticDetails = params.diagnosticDetails ?? null;
  }
}

export interface ClassifiedApiError {
  kind: TrainingProfileErrorKind;
  title: string;
  message: string;
  diagnosticDetails: string | null;
}

export function classifyTrainingProfileError(
  error: unknown,
  surface: 'overview' | 'progress' | 'adaptive' = 'overview',
): ClassifiedApiError {
  if (error instanceof TrainingProfileApiError) {
    const title =
      error.kind === 'network_error' || error.kind === 'backend_unavailable'
        ? surface === 'progress'
          ? 'Backend training profile unavailable'
          : surface === 'adaptive'
            ? 'Recommendation service unreachable'
            : 'Backend profile service unreachable'
        : error.kind === 'unsupported_exercise_analysis'
          ? 'Unsupported exercise analysis'
          : error.kind === 'invalid_workout_record'
            ? 'Invalid stored workout record'
            : error.kind === 'validation_error'
              ? 'Training profile request validation error'
              : error.kind === 'insufficient_history'
                ? 'Insufficient training history'
                : 'Backend profile processing error';

    return {
      kind: error.kind,
      title,
      message: error.message,
      diagnosticDetails: error.diagnosticDetails,
    };
  }

  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Unable to reach training profile service.';

  const lower = raw.toLowerCase();
  if (lower.includes('unsupported exercise') || lower.includes('invalid_exercise_id')) {
    return {
      kind: 'unsupported_exercise_analysis',
      title: 'Unsupported exercise analysis',
      message: 'One or more records reference an unsupported exercise ID for backend analysis.',
      diagnosticDetails: raw,
    };
  }
  if (lower.includes('sessions.') || lower.includes('invalid_request') || lower.includes('validation')) {
    return {
      kind: 'validation_error',
      title: 'Training profile request validation error',
      message: 'Stored workout payload failed backend schema validation.',
      diagnosticDetails: raw,
    };
  }
  if (lower.includes('http 5') || lower.includes('internal_error') || lower.includes('server error')) {
    return {
      kind: 'server_error',
      title: 'Backend profile processing error',
      message: 'The backend encountered a server-side error while analyzing sessions.',
      diagnosticDetails: raw,
    };
  }

  return {
    kind: 'backend_unavailable',
    title:
      surface === 'progress'
        ? 'Backend training profile unavailable'
        : surface === 'adaptive'
          ? 'Recommendation service unreachable'
          : 'Backend profile service unreachable',
    message: raw,
    diagnosticDetails: null,
  };
}

function classifyHttpFailure(
  label: string,
  status: number,
  code: string | null,
  rawMessage: string | null,
): TrainingProfileApiError {
  const details = [code ? `[${code}]` : null, rawMessage].filter(Boolean).join(' ') || `HTTP ${status}`;
  const lower = `${code ?? ''} ${rawMessage ?? ''}`.toLowerCase();

  if (status === 401 || status === 403) {
    return new TrainingProfileApiError({
      kind: 'validation_error',
      status,
      code: code ?? 'UNAUTHORIZED',
      diagnosticDetails: details,
      message:
        rawMessage ??
        'Your session token expired or failed authorization. Please sign in again.',
    });
  }

  if (status === 502 || status === 503 || status === 504) {
    return new TrainingProfileApiError({
      kind: 'backend_unavailable',
      status,
      code,
      diagnosticDetails: details,
      message: `${label} backend service is temporarily unavailable (HTTP ${status}).`,
    });
  }

  if (status >= 500) {
    return new TrainingProfileApiError({
      kind: 'server_error',
      status,
      code,
      diagnosticDetails: details,
      message: `${label} backend encountered a server error while processing your request.`,
    });
  }

  if (code === 'INVALID_EXERCISE_ID' || lower.includes('exerciseid') || lower.includes('unsupported exercise')) {
    return new TrainingProfileApiError({
      kind: 'unsupported_exercise_analysis',
      status,
      code,
      diagnosticDetails: details,
      message: `One or more exercises are not supported by this ${label.toLowerCase()} analysis endpoint.`,
    });
  }

  if (lower.includes('sessions.') || lower.includes('validreps') || lower.includes('timestampiso')) {
    return new TrainingProfileApiError({
      kind: 'invalid_workout_record',
      status,
      code,
      diagnosticDetails: details,
      message: 'One or more stored workout records did not pass validation.',
    });
  }

  return new TrainingProfileApiError({
    kind: 'validation_error',
    status,
    code,
    diagnosticDetails: details,
    message: `${label} request failed validation (HTTP ${status}).`,
  });
}

async function postValidatedJson<TSchema extends z.ZodTypeAny>(params: {
  url: string;
  body: unknown;
  responseSchema: TSchema;
  label: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<z.infer<TSchema>> {
  const fetchFn = params.fetchImpl ?? fetch;
  const accessToken = getLatestAccessToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  let response: Response;
  try {
    response = await fetchFn(params.url, {
      method: 'POST',
      headers,
      signal: params.signal,
      body: JSON.stringify(params.body),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    const detail = error instanceof Error && error.message ? error.message : String(error);
    throw new TrainingProfileApiError({
      kind: 'network_error',
      diagnosticDetails: detail,
      message: `Unable to connect to the ${params.label.toLowerCase()} service (${detail}). Verify the backend server is reachable.`,
    });
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) {
      throw classifyHttpFailure(params.label, response.status, null, `HTTP ${response.status}`);
    }
    throw new TrainingProfileApiError({
      kind: 'server_error',
      status: response.status,
      diagnosticDetails: `Unreadable JSON response from HTTP ${response.status}`,
      message: `${params.label} service returned an unreadable response.`,
    });
  }

  if (!response.ok) {
    const errObj =
      payload && typeof payload === 'object' ? (payload as { message?: string; error?: string }) : {};
    throw classifyHttpFailure(
      params.label,
      response.status,
      errObj.error ?? null,
      errObj.message ?? errObj.error ?? null,
    );
  }

  const parsed = params.responseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new TrainingProfileApiError({
      kind: 'validation_error',
      status: response.status,
      diagnosticDetails: parsed.error.issues
        .map((i) => `${i.path.join('.') || 'payload'}: ${i.message}`)
        .join('; '),
      message: `Invalid ${params.label.toLowerCase()} response shape received from backend.`,
    });
  }

  return parsed.data;
}

export interface FetchTrainingProfileOptions {
  storage?: WorkoutStorageAdapter;
  fetchImpl?: typeof fetch;
  recentWindowSize?: number;
  referenceNowIso?: string;
  signal?: AbortSignal;
}

/**
 * Retrieves bounded pre-aggregated workout summaries from the active storage adapter
 * without passing unbounded history payloads to the analysis endpoint.
 */
export function loadBoundedTrainingSummaries(
  storage: WorkoutStorageAdapter = defaultWorkoutStorage,
  maxSessions = MAX_ANALYSIS_SESSIONS,
): StoredWorkoutSession[] {
  const safeLimit = Math.max(1, Math.min(MAX_ANALYSIS_SESSIONS, Math.floor(maxSessions)));
  return storage.loadSessions().slice(0, safeLimit);
}

/**
 * Calls the deterministic backend training profile analysis endpoint and validates the response with Zod.
 */
export async function fetchTrainingProfile(
  options: FetchTrainingProfileOptions = {},
): Promise<TrainingProfile> {
  const storage = options.storage ?? defaultWorkoutStorage;
  const sessions = loadBoundedTrainingSummaries(storage, MAX_ANALYSIS_SESSIONS);

  return postValidatedJson({
    url: buildApiUrl(TRAINING_PROFILE_ANALYZE_URL),
    label: 'Training profile',
    responseSchema: TrainingProfileSchema,
    fetchImpl: options.fetchImpl,
    signal: options.signal,
    body: {
      sessions,
      recentWindowSize: options.recentWindowSize ?? 5,
      ...(options.referenceNowIso ? { referenceNowIso: options.referenceNowIso } : {}),
    },
  });
}

export interface FetchWorkoutRecommendationOptions {
  fetchImpl?: typeof fetch;
  config?: RecommendationConfigInput;
  referenceNowIso?: string;
  signal?: AbortSignal;
}

/**
 * Evaluates a conservative workout target recommendation via the backend
 * deterministic recommendation endpoint and validates the response with Zod.
 */
export async function fetchWorkoutRecommendation(
  trainingProfile: TrainingProfile,
  currentTargetReps: number,
  options: FetchWorkoutRecommendationOptions = {},
): Promise<WorkoutRecommendation> {
  return postValidatedJson({
    url: buildApiUrl(RECOMMENDATION_EVALUATE_URL),
    label: 'Recommendation',
    responseSchema: WorkoutRecommendationSchema,
    fetchImpl: options.fetchImpl,
    signal: options.signal,
    body: {
      trainingProfile,
      currentTargetReps,
      ...(options.config ? { config: options.config } : {}),
      ...(options.referenceNowIso ? { referenceNowIso: options.referenceNowIso } : {}),
    },
  });
}

export interface FetchRecommendationAnalyticsOptions {
  recommendationStorage?: RecommendationStorageAdapter;
  workoutStorage?: WorkoutStorageAdapter;
  fetchImpl?: typeof fetch;
  referenceNowIso?: string;
  signal?: AbortSignal;
}

/**
 * Retrieves bounded recommendation lifecycle records and workout sessions, then calls
 * POST /api/recommendations/analytics and validates the deterministic response with Zod.
 */
export async function fetchRecommendationAnalytics(
  options: FetchRecommendationAnalyticsOptions = {},
): Promise<RecommendationAnalytics> {
  const recStorage = options.recommendationStorage ?? defaultRecommendationStorage;
  const workoutStorage = options.workoutStorage ?? defaultWorkoutStorage;

  const records = recStorage.loadRecords().slice(0, 100);
  const sessions = loadBoundedTrainingSummaries(workoutStorage, MAX_ANALYSIS_SESSIONS);

  return postValidatedJson({
    url: buildApiUrl(RECOMMENDATION_ANALYTICS_URL),
    label: 'Recommendation analytics',
    responseSchema: RecommendationAnalyticsResponseSchema,
    fetchImpl: options.fetchImpl,
    signal: options.signal,
    body: {
      records,
      sessions,
      ...(options.referenceNowIso ? { referenceNowIso: options.referenceNowIso } : {}),
    },
  });
}

export interface ReconcileRecommendationOptions {
  profile: TrainingProfile;
  currentTargetReps: number;
  recStorage?: RecommendationStorageAdapter;
  fetchImpl?: typeof fetch;
  referenceNowIso?: string;
  signal?: AbortSignal;
  forceReevaluate?: boolean;
}

export interface ReconcileRecommendationResult {
  activeRecommendation: StoredRecommendationRecord | WorkoutRecommendation;
  records: StoredRecommendationRecord[];
  suppressedDuplicate: boolean;
}

/**
 * Coordinates recommendation evaluation with persistent lifecycle storage:
 * - Suppresses duplicate pending recommendations for unchanged dismissed history.
 * - Preserves existing approved/dismissed records without silently reverting them.
 * - Supersedes older pending recommendations when new workout data arrives.
 */
export async function reconcileRecommendationWithStorage(
  options: ReconcileRecommendationOptions,
): Promise<ReconcileRecommendationResult> {
  const recStorage = options.recStorage ?? defaultRecommendationStorage;
  const existingRecords = recStorage.loadRecords();
  const sessionCount = options.profile.analyzedSessionCount;

  if (!options.forceReevaluate) {
    const existingPending = existingRecords.find(
      (r) =>
        r.recommendationStatus === 'pending_approval' &&
        r.analyzedSessionCount === sessionCount &&
        (r.previousRepTarget === null || r.previousRepTarget === options.currentTargetReps),
    );
    if (existingPending) {
      return {
        activeRecommendation: existingPending,
        records: existingRecords,
        suppressedDuplicate: false,
      };
    }

    const existingDismissed = existingRecords.find(
      (r) =>
        r.recommendationStatus === 'dismissed' && r.analyzedSessionCount === sessionCount,
    );
    if (existingDismissed) {
      return {
        activeRecommendation: existingDismissed,
        records: existingRecords,
        suppressedDuplicate: true,
      };
    }
  }

  const scopeToken = captureStorageWriteToken();
  const evaluated = await fetchWorkoutRecommendation(
    options.profile,
    options.currentTargetReps,
    {
      fetchImpl: options.fetchImpl,
      referenceNowIso: options.referenceNowIso,
      signal: options.signal,
    },
  );

  // Prevent an account switch or sign-out during an inflight request from writing into the new account's scope.
  if (!options.recStorage && !isStorageWriteTokenCurrent(scopeToken)) {
    return {
      activeRecommendation: evaluated,
      records: recStorage.loadRecords(),
      suppressedDuplicate: false,
    };
  }

  // Even on explicit re-evaluation, never duplicate or revive an identical dismissed recommendation.
  const matchingDismissed = existingRecords.find(
    (r) =>
      r.recommendationStatus === 'dismissed' &&
      r.analyzedSessionCount === sessionCount &&
      r.recommendationCategory === evaluated.recommendationCategory &&
      r.suggestedRepTarget === evaluated.suggestedRepTarget,
  );
  if (matchingDismissed) {
    return {
      activeRecommendation: matchingDismissed,
      records: existingRecords,
      suppressedDuplicate: true,
    };
  }

  const matchingApproved = existingRecords.find(
    (r) =>
      r.recommendationStatus === 'approved' &&
      r.analyzedSessionCount === sessionCount &&
      r.recommendationCategory === evaluated.recommendationCategory &&
      r.suggestedRepTarget === evaluated.suggestedRepTarget,
  );
  if (matchingApproved) {
    return {
      activeRecommendation: matchingApproved,
      records: existingRecords,
      suppressedDuplicate: false,
    };
  }

  const saved = recordEvaluatedRecommendation(
    recStorage,
    evaluated,
    sessionCount,
    options.referenceNowIso ?? evaluated.generatedAtIso,
  );

  return {
    activeRecommendation: saved.ok ? saved.record : evaluated,
    records: recStorage.loadRecords(),
    suppressedDuplicate: saved.ok ? saved.alreadyExists : false,
  };
}

export type UILifecycleResolutionResult =
  | {
      ok: true;
      record: StoredRecommendationRecord | WorkoutRecommendation;
      records: StoredRecommendationRecord[];
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Approves a pending recommendation from the UI: validates target bounds via
 * applyApprovedWorkoutTarget, persists resolutionSource='ui', and preserves workout state.
 */
export function approveRecommendationInUI(params: {
  recommendation: StoredRecommendationRecord | WorkoutRecommendation;
  analyzedSessionCount: number;
  workoutStatus?: string;
  recStorage?: RecommendationStorageAdapter;
  applyApprovedWorkoutTarget: (rec: WorkoutRecommendation) => boolean;
  nowIso?: string;
}): UILifecycleResolutionResult {
  const { recommendation, analyzedSessionCount, workoutStatus, applyApprovedWorkoutTarget } = params;
  const recStorage = params.recStorage ?? defaultRecommendationStorage;

  if (workoutStatus === 'active') {
    return {
      ok: false,
      error:
        'WORKOUT_ACTIVE_TARGET_LOCKED: Cannot update workout target repetitions while a workout is active. Pause or end the current workout first.',
    };
  }

  if (recommendation.recommendationStatus !== 'pending_approval') {
    return {
      ok: false,
      error: `Cannot approve recommendation while status is "${recommendation.recommendationStatus}".`,
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  // Ensure record exists in storage before transitioning if panel started before persistence finished.
  recordEvaluatedRecommendation(recStorage, recommendation, analyzedSessionCount, nowIso);

  const transition = transitionRecommendationLifecycle(
    recStorage,
    recommendation.recommendationId,
    'approved',
    'ui',
    nowIso,
  );
  if (!transition.ok) {
    return { ok: false, error: transition.error };
  }

  const applied = applyApprovedWorkoutTarget(recommendation);
  if (!applied) {
    return {
      ok: false,
      error: 'Could not apply recommendation target: validation or approval check failed.',
    };
  }

  return {
    ok: true,
    record: transition.record,
    records: recStorage.loadRecords(),
  };
}

/**
 * Dismisses a pending recommendation from the UI without modifying workout target reps.
 */
export function dismissRecommendationInUI(params: {
  recommendation: StoredRecommendationRecord | WorkoutRecommendation;
  analyzedSessionCount: number;
  recStorage?: RecommendationStorageAdapter;
  bumpRecommendationRevision: () => void;
  nowIso?: string;
}): UILifecycleResolutionResult {
  const { recommendation, analyzedSessionCount, bumpRecommendationRevision } = params;
  const recStorage = params.recStorage ?? defaultRecommendationStorage;

  if (recommendation.recommendationStatus !== 'pending_approval') {
    return {
      ok: false,
      error: `Cannot dismiss recommendation while status is "${recommendation.recommendationStatus}".`,
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  recordEvaluatedRecommendation(recStorage, recommendation, analyzedSessionCount, nowIso);

  const transition = transitionRecommendationLifecycle(
    recStorage,
    recommendation.recommendationId,
    'dismissed',
    'ui',
    nowIso,
  );
  if (!transition.ok) {
    return { ok: false, error: transition.error };
  }

  bumpRecommendationRevision();
  return {
    ok: true,
    record: transition.record,
    records: recStorage.loadRecords(),
  };
}
