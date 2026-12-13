import type { CoachingDecisionEvent } from './coachingTypes';
import {
  CoachingVerificationConfigSchema,
  CoachingVerificationResultSchema,
  DEFAULT_VERIFICATION_CONFIG,
  type ActiveVerificationCoachingEvent,
  type CoachingDeliveryRecord,
  type CoachingDeliveryStage,
  type CoachingVerificationConfig,
  type CoachingVerificationLifecycleState,
  type CoachingVerificationOutcome,
  type CoachingVerificationResult,
  type CoachingVerificationSnapshot,
  type TempoSummaryStats,
  type VerificationRepSample,
} from './coachingVerificationTypes';
import type { TrackingStatus } from '../features/pose/poseMetrics';
import type { WorkoutStatus } from '../types/contracts';

const PRESENTED_STAGES = new Set<CoachingDeliveryStage>([
  'visual_presented',
  'voice_playback_started',
  'voice_playback_completed',
]);

export function validateVerificationConfig(
  overrides: Partial<CoachingVerificationConfig> = {},
): CoachingVerificationConfig {
  return CoachingVerificationConfigSchema.parse({
    ...DEFAULT_VERIFICATION_CONFIG,
    ...overrides,
  });
}

/**
 * Pure deterministic summary statistics over finite positive repetition durations (ms).
 * Uses population standard deviation and preserves unrounded floating-point values.
 */
export function computeTempoSummaryStats(
  durationsMs: readonly number[],
): TempoSummaryStats | null {
  if (durationsMs.length === 0) {
    return null;
  }

  const valid: number[] = [];
  for (const d of durationsMs) {
    if (typeof d !== 'number' || !Number.isFinite(d) || d <= 0) {
      return null;
    }
    valid.push(d);
  }

  const n = valid.length;
  const sum = valid.reduce((acc, v) => acc + v, 0);
  const meanMs = sum / n;
  const variance = valid.reduce((acc, v) => acc + (v - meanMs) ** 2, 0) / n;
  const populationStdDevMs = Math.sqrt(variance);
  const minMs = Math.min(...valid);
  const maxMs = Math.max(...valid);
  const rangeMs = maxMs - minMs;

  return {
    sampleCount: n,
    meanMs,
    populationStdDevMs,
    minMs,
    maxMs,
    rangeMs,
  };
}

/**
 * Classifies unrounded standard-deviation change between comparable baseline and post-coaching windows.
 */
export function classifyTempoVerificationOutcome(
  baselineStats: TempoSummaryStats,
  postStats: TempoSummaryStats,
  config: CoachingVerificationConfig = DEFAULT_VERIFICATION_CONFIG,
): {
  outcome: CoachingVerificationOutcome;
  absoluteStdDevChangeMs: number;
  percentageStdDevReduction: number | null;
  explanation: string;
} {
  // Positive delta means variability (std dev) decreased after coaching.
  const absoluteStdDevChangeMs =
    baselineStats.populationStdDevMs - postStats.populationStdDevMs;

  const percentageStdDevReduction =
    baselineStats.populationStdDevMs > config.stdDevEpsilonMs
      ? (absoluteStdDevChangeMs / baselineStats.populationStdDevMs) * 100
      : null;

  if (absoluteStdDevChangeMs >= config.minStdDevChangeMs) {
    return {
      outcome: 'improved_consistency',
      absoluteStdDevChangeMs,
      percentageStdDevReduction,
      explanation: `Observed improvement in repetition tempo consistency: duration standard deviation decreased by ${Math.round(absoluteStdDevChangeMs)} ms (from ${(baselineStats.populationStdDevMs / 1000).toFixed(2)}s to ${(postStats.populationStdDevMs / 1000).toFixed(2)}s) across ${baselineStats.sampleCount} before and ${postStats.sampleCount} after repetitions.`,
    };
  }

  if (absoluteStdDevChangeMs <= -config.minStdDevChangeMs) {
    return {
      outcome: 'worsened_consistency',
      absoluteStdDevChangeMs,
      percentageStdDevReduction,
      explanation: `Observed higher tempo variability after the instruction: duration standard deviation increased by ${Math.round(Math.abs(absoluteStdDevChangeMs))} ms (from ${(baselineStats.populationStdDevMs / 1000).toFixed(2)}s to ${(postStats.populationStdDevMs / 1000).toFixed(2)}s) across ${baselineStats.sampleCount} before and ${postStats.sampleCount} after repetitions.`,
    };
  }

  return {
    outcome: 'no_meaningful_change',
    absoluteStdDevChangeMs,
    percentageStdDevReduction,
    explanation: `No meaningful change in repetition tempo consistency (std dev delta ${Math.round(absoluteStdDevChangeMs)} ms was within the ±${config.minStdDevChangeMs} ms threshold).`,
  };
}

export interface VerificationLifecycleSyncInput {
  sessionId: string | null;
  exerciseId: string;
  setNumber: number;
  workoutStatus: WorkoutStatus;
  trackingStatus: TrackingStatus | 'camera_disconnected';
  timestampMs: number;
}

/**
 * Pure deterministic Coaching Verification Engine (Phase 3E).
 * Evaluates before/after squat repetition tempo consistency around eligible coaching instructions.
 */
export class CoachingVerificationEngine {
  private readonly config: CoachingVerificationConfig;

  private state: CoachingVerificationLifecycleState = 'idle';
  private sessionId: string | null = null;
  private exerciseId = 'bodyweight_squat';
  private setNumber = 1;
  private workoutStatus: WorkoutStatus = 'idle';

  private baselineBuffer: VerificationRepSample[] = [];
  private activeBaselineSnapshot: VerificationRepSample[] = [];
  private postSamples: VerificationRepSample[] = [];
  private seenRepIds = new Set<string>();
  private processedEventIds = new Set<string>();

  private activeCoachingEvent: ActiveVerificationCoachingEvent | null = null;
  private createdAtMs: number | null = null;
  private lastInterruptionReason: string | null = null;
  private latestResult: CoachingVerificationResult | null = null;
  private history: CoachingVerificationResult[] = [];
  private seq = 0;

  constructor(configOverrides: Partial<CoachingVerificationConfig> = {}) {
    this.config = validateVerificationConfig(configOverrides);
  }

  getConfig(): CoachingVerificationConfig {
    return { ...this.config };
  }

  resetSession(sessionId: string | null = null, exerciseId = 'bodyweight_squat'): void {
    this.state = sessionId ? 'collecting_baseline' : 'idle';
    this.sessionId = sessionId;
    this.exerciseId = exerciseId;
    this.setNumber = 1;
    this.baselineBuffer = [];
    this.activeBaselineSnapshot = [];
    this.postSamples = [];
    this.seenRepIds.clear();
    this.processedEventIds.clear();
    this.activeCoachingEvent = null;
    this.createdAtMs = null;
    this.lastInterruptionReason = null;
  }

  clearAll(): void {
    this.resetSession(null);
    this.workoutStatus = 'idle';
    this.latestResult = null;
    this.history = [];
  }

  isEligibleCoachingEvent(event: CoachingDecisionEvent): boolean {
    return (
      this.config.eligibleCategories.includes(event.category) &&
      this.config.eligibleEventTypes.includes(event.type)
    );
  }

  private buildLimitations(sampleCount: number): string[] {
    return [
      `Observational before/after comparison across ${sampleCount} repetition(s); does not prove causal effect of coaching.`,
      `Uses a ${this.config.minStdDevChangeMs} ms engineering threshold on tempo variability, not a clinical standard.`,
      'Tempo consistency measures repetition duration steadiness, not overall squat form or injury risk.',
    ];
  }

  private finalizeOutcome(params: {
    outcome: CoachingVerificationOutcome;
    dataSufficiency: 'sufficient' | 'insufficient' | 'interrupted';
    interruptionReason: string | null;
    explanation: string;
    finalizedAtMs: number;
    baselineSamples: VerificationRepSample[];
    postSamples: VerificationRepSample[];
    coachingEvent: ActiveVerificationCoachingEvent;
    nextState: CoachingVerificationLifecycleState;
  }): CoachingVerificationResult {
    const baselineDurations = params.baselineSamples.map((s) => s.durationMs);
    const postDurations = params.postSamples.map((s) => s.durationMs);
    const baselineStats = computeTempoSummaryStats(baselineDurations);
    const postCoachingStats = computeTempoSummaryStats(postDurations);

    let absoluteStdDevChangeMs: number | null = null;
    let percentageStdDevReduction: number | null = null;
    let finalOutcome = params.outcome;
    let explanation = params.explanation;

    if (
      params.dataSufficiency === 'sufficient' &&
      baselineStats &&
      postCoachingStats
    ) {
      const classified = classifyTempoVerificationOutcome(
        baselineStats,
        postCoachingStats,
        this.config,
      );
      finalOutcome = classified.outcome;
      absoluteStdDevChangeMs = classified.absoluteStdDevChangeMs;
      percentageStdDevReduction = classified.percentageStdDevReduction;
      explanation = classified.explanation;
    }

    const result = CoachingVerificationResultSchema.parse({
      verificationId: `ver-${params.coachingEvent.eventId}-${++this.seq}`,
      sessionId: this.sessionId ?? params.baselineSamples[0]?.sessionId ?? 'unknown-session',
      exerciseId: this.exerciseId,
      setNumber: this.setNumber,
      coachingEventId: params.coachingEvent.eventId,
      coachingCategory: params.coachingEvent.category,
      coachingEventType: params.coachingEvent.type,
      coachingInstruction: params.coachingEvent.instruction,
      deliveryChannel: params.coachingEvent.deliveryChannel,
      deliveryStage: params.coachingEvent.deliveryStage,
      deliveryTimestampMs: params.coachingEvent.deliveryTimestampMs,
      metric: 'tempo_consistency',
      baselineRepIds: params.baselineSamples.map((s) => s.repId),
      postCoachingRepIds: params.postSamples.map((s) => s.repId),
      baselineMeasurementsMs: baselineDurations,
      postCoachingMeasurementsMs: postDurations,
      baselineStats,
      postCoachingStats,
      absoluteStdDevChangeMs,
      percentageStdDevReduction,
      outcome: finalOutcome,
      minStdDevChangeThresholdMs: this.config.minStdDevChangeMs,
      dataSufficiency: params.dataSufficiency,
      interruptionReason: params.interruptionReason,
      explanation,
      limitations: this.buildLimitations(
        Math.min(baselineDurations.length, postDurations.length) ||
          baselineDurations.length,
      ),
      createdAtIso: new Date(this.createdAtMs ?? params.finalizedAtMs).toISOString(),
      finalizedAtIso: new Date(params.finalizedAtMs).toISOString(),
    });

    this.latestResult = result;
    if (!this.history.some((r) => r.verificationId === result.verificationId)) {
      this.history = [result, ...this.history].slice(0, 30);
    }

    this.state = params.nextState;
    this.lastInterruptionReason = params.interruptionReason;
    this.activeCoachingEvent = null;
    this.activeBaselineSnapshot = [];
    this.postSamples = [];
    this.createdAtMs = null;

    return result;
  }

  private interruptPendingComparison(reason: string, timestampMs: number): CoachingVerificationResult | null {
    if (this.state !== 'collecting_post_coaching' || !this.activeCoachingEvent) {
      return null;
    }

    return this.finalizeOutcome({
      outcome: 'interrupted',
      dataSufficiency: 'interrupted',
      interruptionReason: reason,
      explanation: `Tempo verification interrupted before collecting ${this.config.postSampleCount} comparable post-coaching repetitions: ${reason}`,
      finalizedAtMs: timestampMs,
      baselineSamples: this.activeBaselineSnapshot,
      postSamples: this.postSamples,
      coachingEvent: this.activeCoachingEvent,
      nextState: 'interrupted',
    });
  }

  syncWorkoutLifecycle(input: VerificationLifecycleSyncInput): CoachingVerificationResult | null {
    const prevSessionId = this.sessionId;
    const prevExerciseId = this.exerciseId;
    const prevSet = this.setNumber;
    this.workoutStatus = input.workoutStatus;

    if (input.sessionId !== prevSessionId || input.exerciseId !== prevExerciseId) {
      const interrupted = this.interruptPendingComparison(
        'Workout session or exercise changed during comparison.',
        input.timestampMs,
      );
      this.resetSession(input.sessionId, input.exerciseId);
      this.setNumber = input.setNumber;
      this.workoutStatus = input.workoutStatus;
      return interrupted;
    }

    if (input.workoutStatus === 'cancelled') {
      const pending = this.interruptPendingComparison(
        'Workout was cancelled before post-coaching verification completed.',
        input.timestampMs,
      );
      this.state = 'cancelled';
      return pending;
    }

    if (input.workoutStatus === 'completed') {
      if (this.state === 'collecting_post_coaching' && this.activeCoachingEvent) {
        return this.finalizeOutcome({
          outcome: 'insufficient_data',
          dataSufficiency: 'insufficient',
          interruptionReason: `Workout ended after ${this.postSamples.length}/${this.config.postSampleCount} post-coaching repetitions.`,
          explanation: `Insufficient post-coaching data: workout ended with ${this.postSamples.length} of ${this.config.postSampleCount} required post-coaching repetitions.`,
          finalizedAtMs: input.timestampMs,
          baselineSamples: this.activeBaselineSnapshot,
          postSamples: this.postSamples,
          coachingEvent: this.activeCoachingEvent,
          nextState: 'insufficient_data',
        });
      }
      return null;
    }

    if (this.state === 'collecting_post_coaching') {
      if (input.workoutStatus === 'paused') {
        return this.interruptPendingComparison(
          'Workout was paused during post-coaching measurement collection.',
          input.timestampMs,
        );
      }
      if (input.workoutStatus === 'resting') {
        return this.interruptPendingComparison(
          'Workout entered a rest period during post-coaching measurement collection.',
          input.timestampMs,
        );
      }
      if (input.trackingStatus === 'camera_disconnected' || input.trackingStatus === 'tracking_lost') {
        return this.interruptPendingComparison(
          `Tracking became unavailable (${input.trackingStatus}) during post-coaching collection.`,
          input.timestampMs,
        );
      }
      if (input.setNumber !== prevSet) {
        this.setNumber = input.setNumber;
        return this.interruptPendingComparison(
          'Workout set changed during post-coaching measurement collection.',
          input.timestampMs,
        );
      }
    }

    this.setNumber = input.setNumber;
    if (
      input.workoutStatus === 'active' &&
      this.sessionId &&
      (this.state === 'idle' || this.state === 'ready' as never)
    ) {
      this.state = 'collecting_baseline';
    }

    return null;
  }

  recordValidRepetition(
    rawSample: VerificationRepSample,
  ): { accepted: boolean; reason?: string; result?: CoachingVerificationResult } {
    if (this.workoutStatus !== 'active') {
      return { accepted: false, reason: 'Workout is not active.' };
    }
    if (!this.sessionId || rawSample.sessionId !== this.sessionId) {
      return { accepted: false, reason: 'Repetition session ID mismatch.' };
    }
    if (rawSample.exerciseId !== this.exerciseId || rawSample.setNumber !== this.setNumber) {
      return { accepted: false, reason: 'Repetition exercise or set mismatch.' };
    }
    if (
      typeof rawSample.durationMs !== 'number' ||
      !Number.isFinite(rawSample.durationMs) ||
      rawSample.durationMs <= 0
    ) {
      return { accepted: false, reason: 'Invalid non-positive or non-finite repetition duration.' };
    }
    if (rawSample.confidence !== null && rawSample.confidence < this.config.minConfidence) {
      return { accepted: false, reason: 'Insufficient tracking confidence for verification sample.' };
    }
    if (this.seenRepIds.has(rawSample.repId)) {
      return { accepted: false, reason: 'Duplicate repetition ID rejected.' };
    }

    if (this.state === 'collecting_post_coaching' && this.activeCoachingEvent) {
      const boundaryMs = this.activeCoachingEvent.deliveryTimestampMs;
      // Exclude reps that started before the coaching instruction was presented.
      if (rawSample.startedAtMs !== null && rawSample.startedAtMs < boundaryMs) {
        this.seenRepIds.add(rawSample.repId);
        return {
          accepted: false,
          reason: 'Repetition began before the coaching instruction intervention boundary.',
        };
      }
      if (rawSample.completedAtMs <= boundaryMs) {
        this.seenRepIds.add(rawSample.repId);
        return {
          accepted: false,
          reason: 'Repetition completed before or at the coaching instruction boundary.',
        };
      }

      this.seenRepIds.add(rawSample.repId);
      this.postSamples.push(rawSample);
      // Keep baseline buffer updated with latest clean reps for potential future windows.
      this.baselineBuffer = [...this.baselineBuffer, rawSample].slice(-this.config.baselineSampleCount);

      if (this.postSamples.length >= this.config.postSampleCount) {
        const result = this.finalizeOutcome({
          outcome: 'no_meaningful_change',
          dataSufficiency: 'sufficient',
          interruptionReason: null,
          explanation: 'Verification completed.',
          finalizedAtMs: rawSample.completedAtMs,
          baselineSamples: this.activeBaselineSnapshot,
          postSamples: this.postSamples,
          coachingEvent: this.activeCoachingEvent,
          nextState: 'verified',
        });
        return { accepted: true, result };
      }
      return { accepted: true };
    }

    this.seenRepIds.add(rawSample.repId);
    this.baselineBuffer = [...this.baselineBuffer, rawSample].slice(-this.config.baselineSampleCount);
    if (
      this.state === 'idle' ||
      this.state === 'verified' ||
      this.state === 'insufficient_data' ||
      this.state === 'interrupted'
    ) {
      this.state = 'collecting_baseline';
    }
    if (this.baselineBuffer.length >= this.config.baselineSampleCount && this.state === 'collecting_baseline') {
      this.state = 'awaiting_coaching_delivery';
    }
    return { accepted: true };
  }

  recordCoachingEventPresented(
    event: CoachingDecisionEvent,
    delivery: CoachingDeliveryRecord,
    nowMs = delivery.timestampMs,
  ): { initiated: boolean; reason?: string; result?: CoachingVerificationResult } {
    if (this.workoutStatus !== 'active' || !this.sessionId || event.sessionId !== this.sessionId) {
      return { initiated: false, reason: 'No matching active workout session.' };
    }
    if (!this.isEligibleCoachingEvent(event)) {
      return {
        initiated: false,
        reason: `Coaching event "${event.type}" (${event.category}) is not eligible for tempo verification.`,
      };
    }
    if (!PRESENTED_STAGES.has(delivery.stage) || delivery.eventId !== event.id) {
      return {
        initiated: false,
        reason: `Coaching event must be actually presented/played (got stage "${delivery.stage}").`,
      };
    }
    if (this.processedEventIds.has(event.id)) {
      return { initiated: false, reason: 'Duplicate coaching event ID suppressed.' };
    }
    if (this.state === 'collecting_post_coaching') {
      return {
        initiated: false,
        reason: 'Overlapping tempo verification window is already in progress.',
      };
    }

    this.processedEventIds.add(event.id);
    this.createdAtMs = nowMs;

    const coachingMeta: ActiveVerificationCoachingEvent = {
      eventId: event.id,
      type: event.type,
      category: event.category,
      instruction: event.message,
      deliveryChannel: delivery.channel,
      deliveryStage: delivery.stage,
      deliveryTimestampMs: delivery.timestampMs,
    };

    const baselineSnapshot = [...this.baselineBuffer];
    if (baselineSnapshot.length < this.config.baselineSampleCount) {
      const result = this.finalizeOutcome({
        outcome: 'insufficient_data',
        dataSufficiency: 'insufficient',
        interruptionReason: null,
        explanation: `Insufficient baseline data: only ${baselineSnapshot.length} of ${this.config.baselineSampleCount} eligible baseline repetitions existed before the coaching instruction.`,
        finalizedAtMs: nowMs,
        baselineSamples: baselineSnapshot,
        postSamples: [],
        coachingEvent: coachingMeta,
        nextState: 'insufficient_data',
      });
      return { initiated: false, reason: result.explanation, result };
    }

    this.activeBaselineSnapshot = baselineSnapshot;
    this.postSamples = [];
    this.activeCoachingEvent = coachingMeta;
    this.lastInterruptionReason = null;
    this.state = 'collecting_post_coaching';
    return { initiated: true };
  }

  getSnapshot(): CoachingVerificationSnapshot {
    return {
      state: this.state,
      sessionId: this.sessionId,
      exerciseId: this.exerciseId,
      setNumber: this.setNumber,
      baselineSamples: [...this.activeBaselineSnapshot.length > 0 ? this.activeBaselineSnapshot : this.baselineBuffer],
      postSamples: [...this.postSamples],
      activeCoachingEvent: this.activeCoachingEvent ? { ...this.activeCoachingEvent } : null,
      latestResult: this.latestResult,
      history: [...this.history],
      lastInterruptionReason: this.lastInterruptionReason,
    };
  }
}

/**
 * Isolated synthetic demonstration helper for Section 14 fixture verification.
 * Never persists to real workout history or mutates active store state.
 */
export function runSyntheticVerificationDemoFixture(): CoachingVerificationResult {
  const engine = new CoachingVerificationEngine({ minStdDevChangeMs: 100 });
  const baseTs = 1_765_440_000_000;
  engine.syncWorkoutLifecycle({
    sessionId: 'demo-fixture-session',
    exerciseId: 'bodyweight_squat',
    setNumber: 1,
    workoutStatus: 'active',
    trackingStatus: 'tracking',
    timestampMs: baseTs,
  });

  const beforeDurations = [1800, 3400, 2200];
  let cursor = baseTs + 1000;
  beforeDurations.forEach((d, idx) => {
    engine.recordValidRepetition({
      repId: `demo-before-${idx + 1}`,
      repNumber: idx + 1,
      sessionId: 'demo-fixture-session',
      exerciseId: 'bodyweight_squat',
      setNumber: 1,
      durationMs: d,
      confidence: 0.95,
      startedAtMs: cursor,
      completedAtMs: cursor + d,
    });
    cursor += d + 400;
  });

  const interventionTs = cursor;
  engine.recordCoachingEventPresented(
    {
      id: 'demo-coach-tempo-1',
      type: 'inconsistent_tempo',
      category: 'tempo',
      severity: 'info',
      priority: 4,
      timestampMs: interventionTs,
      message: 'Try maintaining a steady pace throughout each repetition.',
      measuredValue: 0.31,
      confidence: 0.95,
      repNumber: 3,
      sessionId: 'demo-fixture-session',
    },
    {
      eventId: 'demo-coach-tempo-1',
      stage: 'visual_presented',
      channel: 'visual',
      timestampMs: interventionTs,
    },
    interventionTs,
  );

  const afterDurations = [2500, 2700, 2600];
  cursor = interventionTs + 200;
  afterDurations.forEach((d, idx) => {
    engine.recordValidRepetition({
      repId: `demo-after-${idx + 1}`,
      repNumber: 4 + idx,
      sessionId: 'demo-fixture-session',
      exerciseId: 'bodyweight_squat',
      setNumber: 1,
      durationMs: d,
      confidence: 0.95,
      startedAtMs: cursor,
      completedAtMs: cursor + d,
    });
    cursor += d + 400;
  });

  return engine.getSnapshot().latestResult!;
}

/**
 * Synchronously finalizes an in-flight verification snapshot when a workout ends or cancels
 * before React effects run, ensuring persisted session records never miss a pending outcome.
 */
export function finalizePendingVerificationOnSessionEnd(
  snapshot: CoachingVerificationSnapshot,
  isCancelled: boolean,
  nowMs: number,
  minStdDevChangeMs = DEFAULT_VERIFICATION_CONFIG.minStdDevChangeMs,
): CoachingVerificationSnapshot {
  if (snapshot.state !== 'collecting_post_coaching' || !snapshot.activeCoachingEvent) {
    return snapshot;
  }

  const baselineDurations = snapshot.baselineSamples.map((s) => s.durationMs);
  const postDurations = snapshot.postSamples.map((s) => s.durationMs);
  const baselineStats = computeTempoSummaryStats(baselineDurations);
  const postCoachingStats = computeTempoSummaryStats(postDurations);
  const ev = snapshot.activeCoachingEvent;
  const isoNow = new Date(nowMs).toISOString();

  const finalized = CoachingVerificationResultSchema.parse({
    verificationId: `ver-${ev.eventId}-end-${nowMs}`,
    sessionId: snapshot.sessionId ?? 'unknown-session',
    exerciseId: snapshot.exerciseId,
    setNumber: snapshot.setNumber,
    coachingEventId: ev.eventId,
    coachingCategory: ev.category,
    coachingEventType: ev.type,
    coachingInstruction: ev.instruction,
    deliveryChannel: ev.deliveryChannel,
    deliveryStage: ev.deliveryStage,
    deliveryTimestampMs: ev.deliveryTimestampMs,
    metric: 'tempo_consistency',
    baselineRepIds: snapshot.baselineSamples.map((s) => s.repId),
    postCoachingRepIds: snapshot.postSamples.map((s) => s.repId),
    baselineMeasurementsMs: baselineDurations,
    postCoachingMeasurementsMs: postDurations,
    baselineStats,
    postCoachingStats,
    absoluteStdDevChangeMs: null,
    percentageStdDevReduction: null,
    outcome: isCancelled ? 'interrupted' : 'insufficient_data',
    minStdDevChangeThresholdMs: minStdDevChangeMs,
    dataSufficiency: isCancelled ? 'interrupted' : 'insufficient',
    interruptionReason: isCancelled
      ? 'Workout was cancelled before post-coaching verification completed.'
      : `Workout ended after ${snapshot.postSamples.length} post-coaching repetitions.`,
    explanation: isCancelled
      ? 'Tempo verification interrupted because the workout was cancelled.'
      : `Insufficient post-coaching data: workout ended with ${snapshot.postSamples.length} post-coaching repetitions.`,
    limitations: [
      'Observational comparison ended before collecting all post-coaching repetitions.',
      `Uses a ${minStdDevChangeMs} ms engineering threshold on tempo variability, not a clinical standard.`,
    ],
    createdAtIso: new Date(ev.deliveryTimestampMs).toISOString(),
    finalizedAtIso: isoNow,
  });

  const nextHistory = snapshot.history.some((h) => h.coachingEventId === ev.eventId)
    ? snapshot.history
    : [finalized, ...snapshot.history].slice(0, 30);

  return {
    ...snapshot,
    state: isCancelled ? 'cancelled' : 'insufficient_data',
    postSamples: [],
    activeCoachingEvent: null,
    latestResult: finalized,
    history: nextHistory,
    lastInterruptionReason: finalized.interruptionReason,
  };
}
