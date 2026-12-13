import { getExerciseDefinition } from '../exercises/exerciseRegistry.js';
import type { SupportedExerciseId } from '../exercises/exerciseTypes.js';
import type { WorkoutStatus } from '../types/contracts.js';
import {
  COACHING_EVENT_TYPES,
  type CoachingCategory,
  type CoachingDecisionEvent,
  type CoachingEventType,
  type CoachingSeverity,
  type FeedbackFrequency,
} from './coachingTypes.js';
import type { ExerciseCoachingCandidate, ExerciseEngineSnapshot } from './exerciseEngineTypes.js';

export interface MultiExerciseCoachingInput {
  sessionId: string | null;
  workoutStatus: WorkoutStatus;
  timestampMs: number;
  sessionStartMs?: number | null;
  engineSnapshot: ExerciseEngineSnapshot;
  confidence: number | null;
  feedbackFrequency?: FeedbackFrequency;
}

const CANDIDATE_TYPE_MAP: Record<
  string,
  { eventType: CoachingEventType; category: CoachingCategory; priority: number }
> = {
  tracking_lost: { eventType: 'unstable_tracking', category: 'tracking', priority: 1 },
  body_alignment: { eventType: 'excessive_torso_lean', category: 'form_correction', priority: 2 },
  torso_alignment: { eventType: 'excessive_torso_lean', category: 'form_correction', priority: 2 },
  hip_alignment: { eventType: 'excessive_torso_lean', category: 'form_correction', priority: 2 },
  arm_elevation: { eventType: 'shallow_depth', category: 'form_correction', priority: 3 },
  hip_extension: { eventType: 'shallow_depth', category: 'form_correction', priority: 3 },
  incomplete_repetition: {
    eventType: 'incomplete_repetition',
    category: 'form_correction',
    priority: 3,
  },
};

const COOLDOWN_BY_TYPE_MS: Record<CoachingEventType, number> = {
  unstable_tracking: 5500,
  excessive_torso_lean: 7500,
  knee_alignment: 7500,
  movement_asymmetry: 7500,
  shallow_depth: 8500,
  inconsistent_tempo: 11_000,
  incomplete_repetition: 5500,
  positive_reinforcement: 12_000,
  workout_milestone: 0,
  recovery_suggestion: 15_000,
};

const FREQUENCY_MULTIPLIER: Record<FeedbackFrequency, number> = {
  low: 1.5,
  balanced: 1.0,
  high: 0.65,
};

function mapSeverity(raw: ExerciseCoachingCandidate['severity']): CoachingSeverity {
  if (raw === 'error') return 'critical';
  if (raw === 'warning') return 'warning';
  return 'info';
}

/**
 * Deterministic multi-exercise coaching evaluator consuming ExerciseEngineSnapshot
 * telemetry from any of the 10 exercise engines while applying cooldowns and deduplication.
 */
export class MultiExerciseCoachingEngine {
  private lastSessionId: string | null = null;
  private prevValidReps = 0;
  private prevHoldMilestoneSec = 0;
  private lastEmitAtByType = new Map<CoachingEventType, number>();
  private seenDedupKeys = new Set<string>();
  private eventSeq = 0;

  reset(): void {
    this.lastSessionId = null;
    this.prevValidReps = 0;
    this.prevHoldMilestoneSec = 0;
    this.lastEmitAtByType.clear();
    this.seenDedupKeys.clear();
  }

  evaluate(input: MultiExerciseCoachingInput): CoachingDecisionEvent | null {
    const {
      sessionId,
      workoutStatus,
      timestampMs,
      sessionStartMs,
      engineSnapshot,
      confidence,
      feedbackFrequency = 'balanced',
    } = input;

    if (!sessionId || workoutStatus !== 'active') {
      return null;
    }

    if (sessionId !== this.lastSessionId) {
      this.reset();
      this.lastSessionId = sessionId;
    }

    const mult = FREQUENCY_MULTIPLIER[feedbackFrequency];
    const exId: SupportedExerciseId = engineSnapshot.exerciseId;
    const def = getExerciseDefinition(exId);
    const relativeSessionMs =
      typeof sessionStartMs === 'number' && Number.isFinite(sessionStartMs)
        ? Math.max(0, Math.round(timestampMs - sessionStartMs))
        : 0;

    // 1. Tracking quality always takes top priority; suppress movement cues while confidence is low
    const trackingCandidate = engineSnapshot.coachingCandidates.find(
      (c) => c.code === 'tracking_lost',
    );
    const lowConfidence = confidence !== null && confidence < 0.45;
    if (trackingCandidate || engineSnapshot.movementState === 'tracking_lost' || lowConfidence) {
      const event = this.tryEmit({
        sessionId,
        exerciseId: exId,
        eventType: 'unstable_tracking',
        category: 'tracking',
        severity: 'warning',
        priority: 1,
        timestampMs,
        relativeSessionMs,
        message:
          trackingCandidate?.message ??
          `Tracking visibility is low during ${def.displayName}. Keep key joints clearly inside the frame.`,
        measuredValue: confidence,
        confidence,
        repNumber: engineSnapshot.validReps > 0 ? engineSnapshot.validReps : null,
        holdDurationMs:
          engineSnapshot.measurementType === 'timed_hold' ? engineSnapshot.holdDurationMs : null,
        cooldownMs: COOLDOWN_BY_TYPE_MS.unstable_tracking * mult,
        dedupKey: `${sessionId}:${exId}:tracking:${Math.floor(timestampMs / 5500)}`,
        triggeringMetric: 'tracking_confidence',
      });
      return event;
    }

    // 2. Form correction candidates from active engine measurements
    for (const candidate of engineSnapshot.coachingCandidates) {
      if (candidate.code === 'tracking_lost') continue;
      const mapped = CANDIDATE_TYPE_MAP[candidate.code] ?? {
        eventType: 'shallow_depth' as CoachingEventType,
        category: 'form_correction' as CoachingCategory,
        priority: 3,
      };
      const event = this.tryEmit({
        sessionId,
        exerciseId: exId,
        eventType: mapped.eventType,
        category: mapped.category,
        severity: mapSeverity(candidate.severity),
        priority: mapped.priority,
        timestampMs,
        relativeSessionMs,
        message: candidate.message,
        measuredValue: candidate.measuredValue,
        confidence,
        repNumber: engineSnapshot.validReps > 0 ? engineSnapshot.validReps : null,
        holdDurationMs:
          engineSnapshot.measurementType === 'timed_hold' ? engineSnapshot.holdDurationMs : null,
        cooldownMs: COOLDOWN_BY_TYPE_MS[mapped.eventType] * mult,
        dedupKey: `${sessionId}:${exId}:${candidate.code}:${engineSnapshot.validReps}:${String(candidate.measuredValue ?? 'na')}`,
        triggeringMetric: candidate.code,
      });
      if (event) return event;
    }

    // 3. Timed-hold progression milestones (e.g., Forearm Plank every 15s of valid hold)
    if (engineSnapshot.measurementType === 'timed_hold') {
      const holdSec = Math.floor(engineSnapshot.holdDurationMs / 1000);
      const milestoneSec = Math.floor(holdSec / 15) * 15;
      if (milestoneSec >= 15 && milestoneSec > this.prevHoldMilestoneSec) {
        this.prevHoldMilestoneSec = milestoneSec;
        const event = this.tryEmit({
          sessionId,
          exerciseId: exId,
          eventType: 'workout_milestone',
          category: 'milestone',
          severity: 'info',
          priority: 4,
          timestampMs,
          relativeSessionMs,
          message: `Strong ${def.displayName} alignment — ${milestoneSec}s valid hold reached.`,
          measuredValue: `${milestoneSec}s`,
          confidence,
          repNumber: null,
          holdDurationMs: engineSnapshot.holdDurationMs,
          cooldownMs: 0,
          dedupKey: `${sessionId}:${exId}:hold_milestone:${milestoneSec}`,
          triggeringMetric: 'valid_hold_seconds',
        });
        if (event) return event;
      }
      return null;
    }

    // 4. Repetition milestones & positive reinforcement when reps increase cleanly
    if (engineSnapshot.validReps > this.prevValidReps) {
      const newReps = engineSnapshot.validReps;
      this.prevValidReps = newReps;
      if (newReps === 5 || newReps === 10 || newReps === 15 || newReps === 20) {
        const event = this.tryEmit({
          sessionId,
          exerciseId: exId,
          eventType: 'workout_milestone',
          category: 'milestone',
          severity: 'info',
          priority: 4,
          timestampMs,
          relativeSessionMs,
          message: `${newReps} valid ${def.displayName} reps completed cleanly.`,
          measuredValue: newReps,
          confidence,
          repNumber: newReps,
          holdDurationMs: null,
          cooldownMs: 0,
          dedupKey: `${sessionId}:${exId}:rep_milestone:${newReps}`,
          triggeringMetric: 'valid_repetitions',
        });
        if (event) return event;
      } else if (newReps >= 2 && feedbackFrequency !== 'low') {
        const event = this.tryEmit({
          sessionId,
          exerciseId: exId,
          eventType: 'positive_reinforcement',
          category: 'reinforcement',
          severity: 'info',
          priority: 5,
          timestampMs,
          relativeSessionMs,
          message: `Good rhythm on rep #${newReps} of ${def.displayName}.`,
          measuredValue: newReps,
          confidence,
          repNumber: newReps,
          holdDurationMs: null,
          cooldownMs: COOLDOWN_BY_TYPE_MS.positive_reinforcement * mult,
          dedupKey: `${sessionId}:${exId}:reinforce:${newReps}`,
          triggeringMetric: 'valid_repetitions',
        });
        if (event) return event;
      }
    }

    return null;
  }

  private tryEmit(params: {
    sessionId: string;
    exerciseId: SupportedExerciseId;
    eventType: CoachingEventType;
    category: CoachingCategory;
    severity: CoachingSeverity;
    priority: number;
    timestampMs: number;
    relativeSessionMs: number;
    message: string;
    measuredValue: number | string | null;
    confidence: number | null;
    repNumber: number | null;
    holdDurationMs: number | null;
    cooldownMs: number;
    dedupKey: string;
    triggeringMetric: string;
  }): CoachingDecisionEvent | null {
    if (!COACHING_EVENT_TYPES.includes(params.eventType)) {
      return null;
    }
    if (this.seenDedupKeys.has(params.dedupKey)) {
      return null;
    }
    const lastAt = this.lastEmitAtByType.get(params.eventType);
    if (lastAt !== undefined && params.timestampMs - lastAt < params.cooldownMs) {
      return null;
    }

    this.seenDedupKeys.add(params.dedupKey);
    this.lastEmitAtByType.set(params.eventType, params.timestampMs);
    this.eventSeq += 1;

    return {
      id: `mc_${params.exerciseId}_${this.eventSeq}_${Math.round(params.timestampMs)}`,
      type: params.eventType,
      category: params.category,
      severity: params.severity,
      priority: params.priority,
      timestampMs: params.timestampMs,
      relativeSessionMs: params.relativeSessionMs,
      message: params.message,
      measuredValue: params.measuredValue,
      confidence: params.confidence,
      repNumber: params.repNumber,
      repIndex: params.repNumber,
      holdDurationMs: params.holdDurationMs,
      sessionId: params.sessionId,
      exerciseId: params.exerciseId,
      triggeringMetric: params.triggeringMetric,
      visualDeliveryStatus: 'presented',
      spokenDeliveryStatus: 'queued',
      spokenDeliveryState: 'queued',
    };
  }
}
