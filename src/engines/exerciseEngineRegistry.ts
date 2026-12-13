import { isSupportedExerciseId } from '../exercises/exerciseRegistry.js';
import type { SupportedExerciseId } from '../exercises/exerciseTypes.js';
import { computeAverageLandmarkVisibility } from '../features/pose/poseMetrics.js';
import type { PoseFrame } from '../types/contracts.js';
import { CalfRaiseEngine } from './calfRaiseEngine.js';
import { CrunchEngine } from './crunchEngine.js';
import type {
  ExerciseCoachingCandidate,
  ExerciseEngineSnapshot,
  ExerciseIncompleteRepEvent,
  ExerciseRepetitionEvent,
  ExerciseTrackingEngine,
} from './exerciseEngineTypes.js';
import { GluteBridgeEngine } from './gluteBridgeEngine.js';
import { HighKneesEngine } from './highKneesEngine.js';
import { JumpingJackEngine } from './jumpingJackEngine.js';
import { LungeEngine } from './lungeEngine.js';
import { MountainClimberEngine } from './mountainClimberEngine.js';
import { PlankEngine } from './plankEngine.js';
import { PushUpEngine } from './pushUpEngine.js';
import { SquatEngine } from './squatEngine.js';
import type { SquatConfig, SquatLiveSnapshot } from './squatTypes.js';

/**
 * Adapts the verified deterministic SquatEngine to the shared ExerciseTrackingEngine contract
 * without modifying squat thresholds, hysteresis, smoothing, or repetition math.
 */
export class SquatExerciseTrackingAdapter implements ExerciseTrackingEngine {
  readonly exerciseId: SupportedExerciseId = 'bodyweight_squat';
  private readonly inner: SquatEngine;
  private paused = false;
  private lastConfidence: number | null = null;
  private lastTimestampMs = 0;
  private prevIncompleteCount = 0;
  private incompleteEvents: ExerciseIncompleteRepEvent[] = [];

  constructor(engineOrConfig?: SquatEngine | Partial<SquatConfig>) {
    this.inner =
      engineOrConfig instanceof SquatEngine ? engineOrConfig : new SquatEngine(engineOrConfig);
  }

  getSquatEngine(): SquatEngine {
    return this.inner;
  }

  processFrame(frame: PoseFrame, imageAspectRatio = 16 / 9): ExerciseEngineSnapshot {
    this.lastTimestampMs = frame.timestampMs;
    this.lastConfidence = computeAverageLandmarkVisibility(frame.landmarks);

    if (this.paused) {
      return this.toSnapshot(this.inner.getSnapshot(frame.timestampMs), frame.timestampMs);
    }

    const snap = this.inner.processFrame(frame, imageAspectRatio);
    if (snap.incompleteReps > this.prevIncompleteCount) {
      const incompleteEvent: ExerciseIncompleteRepEvent = {
        attemptIndex: snap.incompleteReps,
        exerciseId: 'bodyweight_squat',
        timestampMs: frame.timestampMs,
        reason: 'Incomplete squat cycle before reaching depth threshold.',
      };
      this.incompleteEvents = [incompleteEvent, ...this.incompleteEvents].slice(0, 50);
      this.prevIncompleteCount = snap.incompleteReps;
    }

    return this.toSnapshot(snap, frame.timestampMs);
  }

  reset(): ExerciseEngineSnapshot {
    this.paused = false;
    this.lastConfidence = null;
    this.lastTimestampMs = 0;
    this.prevIncompleteCount = 0;
    this.incompleteEvents = [];
    return this.toSnapshot(this.inner.reset(), 0);
  }

  pause(): ExerciseEngineSnapshot {
    this.paused = true;
    return this.toSnapshot(this.inner.stopTracking(), this.lastTimestampMs);
  }

  resume(): ExerciseEngineSnapshot {
    this.paused = false;
    return this.toSnapshot(this.inner.getSnapshot(this.lastTimestampMs), this.lastTimestampMs);
  }

  handleTrackingLoss(timestampMs = this.lastTimestampMs): ExerciseEngineSnapshot {
    const snap = this.inner.processFrame(
      { timestampMs, landmarks: [], trackingOk: false, inferenceMs: 0, fps: 0 },
      16 / 9,
    );
    return this.toSnapshot(snap, timestampMs);
  }

  stopTracking(): ExerciseEngineSnapshot {
    return this.toSnapshot(this.inner.stopTracking(), this.lastTimestampMs);
  }

  getSnapshot(nowMs = this.lastTimestampMs): ExerciseEngineSnapshot {
    return this.toSnapshot(this.inner.getSnapshot(nowMs), nowMs);
  }

  private toSnapshot(snap: SquatLiveSnapshot, timestampMs: number): ExerciseEngineSnapshot {
    const validRepEvents: ExerciseRepetitionEvent[] = snap.completedReps.map((rep) => ({
      repNumber: rep.repNumber,
      exerciseId: 'bodyweight_squat',
      timestampMs: rep.timestampMs,
      durationMs: rep.tempo.totalMs,
      metrics: {
        minKneeAngleDeg: rep.minKneeAngleDeg,
        depth: rep.depth,
        tempoNotation: rep.tempo.notation,
        maxTorsoInclinationDeg: rep.maxTorsoInclinationDeg,
        maxAsymmetryDeg: rep.maxAsymmetryDeg,
      },
    }));

    const coachingCandidates: ExerciseCoachingCandidate[] = snap.liveFeedback.map((fb) => ({
      id: fb.id,
      exerciseId: 'bodyweight_squat',
      code: fb.code,
      message: `${fb.issue}: ${fb.correction}`,
      severity: fb.severity,
      measuredValue: fb.measurement,
      timestampMs: fb.timestampMs,
    }));

    return {
      exerciseId: 'bodyweight_squat',
      measurementType: 'repetitions',
      timestampMs,
      trackingConfidence: this.lastConfidence,
      movementState: snap.state,
      trackingPaused: this.paused || snap.trackingPaused,
      validReps: snap.validReps,
      incompleteReps: snap.incompleteReps,
      holdDurationMs: 0,
      validRepEvents,
      incompleteRepEvents: this.incompleteEvents,
      measurements: {
        leftKneeAngleDeg: snap.leftKneeAngleDeg,
        rightKneeAngleDeg: snap.rightKneeAngleDeg,
        smoothedKneeAngleDeg: snap.smoothedKneeAngleDeg,
        leftHipAngleDeg: snap.leftHipAngleDeg,
        rightHipAngleDeg: snap.rightHipAngleDeg,
        torsoInclinationDeg: snap.torsoInclinationDeg,
        currentDepth: snap.currentDepth,
        latestTempoNotation: snap.latestTempo?.notation ?? null,
      },
      coachingCandidates,
    };
  }
}

export type ExerciseEngineFactory = () => ExerciseTrackingEngine;

export type CreateExerciseEngineResult =
  | { ok: true; engine: ExerciseTrackingEngine }
  | {
      ok: false;
      code: 'TRACKING_ENGINE_NOT_IMPLEMENTED' | 'UNKNOWN_EXERCISE';
      exerciseId: string;
      message: string;
    };

/**
 * Registry mapping supported exercises to deterministic ExerciseTrackingEngine factories.
 * Prevents unsupported exercises from silently falling back to squat tracking logic.
 */
export class ExerciseEngineRegistry {
  private readonly factories = new Map<SupportedExerciseId, ExerciseEngineFactory>();

  register(exerciseId: SupportedExerciseId, factory: ExerciseEngineFactory): void {
    this.factories.set(exerciseId, factory);
  }

  hasEngine(exerciseId: SupportedExerciseId): boolean {
    return this.factories.has(exerciseId);
  }

  getRegisteredExerciseIds(): SupportedExerciseId[] {
    return Array.from(this.factories.keys());
  }

  createEngine(exerciseId: string): CreateExerciseEngineResult {
    if (!isSupportedExerciseId(exerciseId)) {
      return {
        ok: false,
        code: 'UNKNOWN_EXERCISE',
        exerciseId,
        message: `Exercise "${exerciseId}" is not in the FORMOS exercise registry.`,
      };
    }

    const factory = this.factories.get(exerciseId);
    if (!factory) {
      return {
        ok: false,
        code: 'TRACKING_ENGINE_NOT_IMPLEMENTED',
        exerciseId,
        message: `Automatic pose tracking for "${exerciseId}" is not implemented yet. Demonstration-only mode applies.`,
      };
    }

    return { ok: true, engine: factory() };
  }
}

export const defaultExerciseEngineRegistry = new ExerciseEngineRegistry();
defaultExerciseEngineRegistry.register(
  'bodyweight_squat',
  () => new SquatExerciseTrackingAdapter(),
);
defaultExerciseEngineRegistry.register('push_up', () => new PushUpEngine());
defaultExerciseEngineRegistry.register('forward_lunge', () => new LungeEngine());
defaultExerciseEngineRegistry.register('forearm_plank', () => new PlankEngine());
defaultExerciseEngineRegistry.register('jumping_jack', () => new JumpingJackEngine());
defaultExerciseEngineRegistry.register('high_knees', () => new HighKneesEngine());
defaultExerciseEngineRegistry.register('mountain_climber', () => new MountainClimberEngine());
defaultExerciseEngineRegistry.register('crunch', () => new CrunchEngine());
defaultExerciseEngineRegistry.register('glute_bridge', () => new GluteBridgeEngine());
defaultExerciseEngineRegistry.register('calf_raise', () => new CalfRaiseEngine());
