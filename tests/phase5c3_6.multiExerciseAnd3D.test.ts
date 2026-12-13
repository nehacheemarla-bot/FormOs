import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';
import { App } from '../src/App';
import { Exercise3DViewer } from '../src/components/fitness/Exercise3DViewer';
import { TrainerFeedbackPanel } from '../src/components/fitness/TrainerFeedbackPanel';
import { sampleProceduralExercisePose } from '../src/components/three/exercise3DAnimations';
import { EXERCISE_3D_ASSET_MANIFEST } from '../src/components/three/exercise3DAssetManifest';
import { CalfRaiseEngine } from '../src/engines/calfRaiseEngine';
import { CrunchEngine } from '../src/engines/crunchEngine';
import { defaultExerciseEngineRegistry } from '../src/engines/exerciseEngineRegistry';
import { GluteBridgeEngine } from '../src/engines/gluteBridgeEngine';
import { HighKneesEngine } from '../src/engines/highKneesEngine';
import { JumpingJackEngine } from '../src/engines/jumpingJackEngine';
import { LungeEngine } from '../src/engines/lungeEngine';
import { MountainClimberEngine } from '../src/engines/mountainClimberEngine';
import { MultiExerciseCoachingEngine } from '../src/engines/multiExerciseCoachingEngine';
import { PlankEngine } from '../src/engines/plankEngine';
import { PushUpEngine } from '../src/engines/pushUpEngine';
import { SUPPORTED_EXERCISE_IDS } from '../src/exercises/exerciseTypes';
import { ActionExecutor } from '../src/features/agent/actionExecutor';
import { ConfirmationGate } from '../src/features/agent/confirmationGate';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import { extractWorkoutContext } from '../src/features/agent/workoutContext';
import { VoiceCoachingDispatcher } from '../src/features/voice/voiceCoachingDispatcher';
import { AutoExerciseRecognizer } from '../src/ml/autoExerciseRecognizer';
import { RECOGNITION_CLASS_LABELS } from '../src/ml/exerciseRecognitionTypes';
import {
  predictWindowWithRandomForest,
  type ExportedRandomForestArtifact,
} from '../src/ml/randomForestBrowserInference';
import { WINDOW_FEATURE_MANIFEST } from '../src/ml/temporalWindowing';
import { LiveSessionView } from '../src/pages/LiveSessionPage';
import { WorkoutReportView } from '../src/pages/WorkoutReportPage';
import { InMemoryRecommendationStorageAdapter } from '../src/services/recommendationStorage';
import { InMemoryTrainerMemoryStorageAdapter } from '../src/services/trainerMemoryStorage';
import {
  computePersonalRecord,
  InMemoryWorkoutStorageAdapter,
  persistCompletedSquatSession,
} from '../src/services/workoutStorage';
import { initialSquatSnapshot, useAppStore } from '../src/stores/appStore';
import type { PoseFrame, PoseLandmark } from '../src/types/contracts';

function blankLandmarks(vis = 0.95): PoseLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: vis }));
}

function pointAtAngle(origin: { x: number; y: number }, length: number, angleDegFromNegY: number) {
  // 0° points straight up (0, -1); +90° points right (+1, 0); +180° points straight down (0, +1)
  const rad = (angleDegFromNegY * Math.PI) / 180;
  return {
    x: origin.x + Math.sin(rad) * length,
    y: origin.y - Math.cos(rad) * length,
    z: 0,
    visibility: 0.96,
  };
}

function makeElbowPose(timestampMs: number, elbowDeg: number, hipDropY = 0.5): PoseFrame {
  const lm = blankLandmarks();
  // Horizontal body in 16:9 image space
  lm[11] = { x: 0.35, y: 0.5, z: 0, visibility: 0.96 };
  lm[12] = { x: 0.35, y: 0.5, z: 0, visibility: 0.96 };
  lm[23] = { x: 0.55, y: hipDropY, z: 0, visibility: 0.96 };
  lm[24] = { x: 0.55, y: hipDropY, z: 0, visibility: 0.96 };
  lm[27] = { x: 0.75, y: 0.5, z: 0, visibility: 0.96 };
  lm[28] = { x: 0.75, y: 0.5, z: 0, visibility: 0.96 };

  // Elbow directly below/behind shoulder, wrist angled so interior angle == elbowDeg
  lm[13] = { x: 0.35, y: 0.65, z: 0, visibility: 0.96 };
  lm[14] = { x: 0.35, y: 0.65, z: 0, visibility: 0.96 };
  const wrist = pointAtAngle({ x: 0.35, y: 0.65 }, 0.14, elbowDeg);
  lm[15] = { ...wrist, x: wrist.x / (16 / 9) + 0.16 }; // scale aspect-safe fallback roughly
  // Exact 16:9 image space angle helper: shoulder->elbow vector (0, +0.15); place wrist cleanly by aspect ratio!
  const ar = 1; // pass aspectRatio = 1 to engine for clean 2D geometry tests
  lm[13] = { x: 0.35, y: 0.65, z: 0, visibility: 0.96 };
  lm[14] = { x: 0.35, y: 0.65, z: 0, visibility: 0.96 };
  const rad = (elbowDeg * Math.PI) / 180;
  lm[15] = {
    x: 0.35 + Math.sin(rad) * 0.14,
    y: 0.65 - Math.cos(rad) * 0.14,
    z: 0,
    visibility: 0.96,
  };
  lm[16] = { ...lm[15]! };
  void ar;
  return { timestampMs, landmarks: lm, trackingOk: true, inferenceMs: 5, fps: 15 };
}

function makeLungePose(timestampMs: number, leftKneeDeg: number, rightKneeDeg: number): PoseFrame {
  const lm = blankLandmarks();
  lm[11] = { x: 0.48, y: 0.2, z: 0, visibility: 0.95 };
  lm[12] = { x: 0.52, y: 0.2, z: 0, visibility: 0.95 };
  lm[23] = { x: 0.48, y: 0.45, z: 0, visibility: 0.95 };
  lm[24] = { x: 0.52, y: 0.45, z: 0, visibility: 0.95 };
  lm[25] = { x: 0.48, y: 0.65, z: 0, visibility: 0.95 };
  lm[26] = { x: 0.52, y: 0.65, z: 0, visibility: 0.95 };
  lm[27] = pointAtAngle({ x: 0.48, y: 0.65 }, 0.2, leftKneeDeg);
  lm[28] = pointAtAngle({ x: 0.52, y: 0.65 }, 0.2, rightKneeDeg);
  return { timestampMs, landmarks: lm, trackingOk: true, inferenceMs: 5, fps: 15 };
}

function makeHipAnglePose(timestampMs: number, hipAngleDeg: number, noseOffsetY = 0): PoseFrame {
  const lm = blankLandmarks();
  // Hip at (0.5, 0.7), Knee straight ahead at (0.7, 0.7) => hip->knee vector (+0.2, 0).
  // Shoulder relative to hip at angle hipAngleDeg counterclockwise up from hip->knee:
  const rad = (hipAngleDeg * Math.PI) / 180;
  lm[23] = { x: 0.5, y: 0.7, z: 0, visibility: 0.95 };
  lm[24] = { x: 0.5, y: 0.7, z: 0, visibility: 0.95 };
  lm[25] = { x: 0.7, y: 0.7, z: 0, visibility: 0.95 };
  lm[26] = { x: 0.7, y: 0.7, z: 0, visibility: 0.95 };
  lm[11] = {
    x: 0.5 + Math.cos(rad) * 0.22,
    y: 0.7 - Math.sin(rad) * 0.22,
    z: 0,
    visibility: 0.95,
  };
  lm[12] = { ...lm[11]! };
  lm[0] = { x: lm[11]!.x, y: lm[11]!.y + noseOffsetY, z: 0, visibility: 0.95 };
  return { timestampMs, landmarks: lm, trackingOk: true, inferenceMs: 5, fps: 15 };
}

describe('Phase 5C.3–5C.6 — Multi-Exercise Tracking, 3D Viewer, Coaching & ML Inference', () => {
  it('1–3. registers all 10 engines and tracks Push-Up, Forward Lunge (L/R), Forearm Plank hold, Jumping Jack, and Calf Raise visibility', () => {
    for (const id of SUPPORTED_EXERCISE_IDS) {
      expect(defaultExerciseEngineRegistry.hasEngine(id)).toBe(true);
    }

    // Push-up: extended (170°) -> bottom (85°) -> extended (170°)
    const pushUp = new PushUpEngine();
    let ts = 1000;
    for (let i = 0; i < 4; i++) pushUp.processFrame(makeElbowPose((ts += 150), 170), 1);
    for (let i = 0; i < 6; i++) pushUp.processFrame(makeElbowPose((ts += 150), 85), 1);
    for (let i = 0; i < 6; i++) pushUp.processFrame(makeElbowPose((ts += 150), 170), 1);
    expect(pushUp.getSnapshot(ts).validReps).toBe(1);

    // Pause prevents extra reps
    pushUp.pause();
    for (let i = 0; i < 5; i++) pushUp.processFrame(makeElbowPose((ts += 150), 85), 1);
    for (let i = 0; i < 5; i++) pushUp.processFrame(makeElbowPose((ts += 150), 170), 1);
    expect(pushUp.getSnapshot(ts).validReps).toBe(1);

    // Forward Lunge tracks Left & Right reps separately
    const lunge = new LungeEngine();
    let tl = 1000;
    for (let i = 0; i < 4; i++) lunge.processFrame(makeLungePose((tl += 150), 172, 172), 1);
    for (let i = 0; i < 6; i++) lunge.processFrame(makeLungePose((tl += 150), 92, 170), 1);
    for (let i = 0; i < 6; i++) lunge.processFrame(makeLungePose((tl += 150), 172, 172), 1);
    for (let i = 0; i < 6; i++) lunge.processFrame(makeLungePose((tl += 150), 170, 92), 1);
    for (let i = 0; i < 6; i++) lunge.processFrame(makeLungePose((tl += 150), 172, 172), 1);
    const lSnap = lunge.getSnapshot(tl);
    expect(lSnap.validReps).toBe(2);
    expect(lSnap.measurements.leftReps).toBe(1);
    expect(lSnap.measurements.rightReps).toBe(1);

    // Forearm Plank counts valid aligned hold ms ONLY while aligned and tracked
    const plank = new PlankEngine();
    let tp = 1000;
    for (let i = 0; i < 5; i++) plank.processFrame(makeElbowPose((tp += 250), 90, 0.5), 1);
    const alignedHoldMs = plank.getSnapshot(tp).holdDurationMs;
    expect(alignedHoldMs).toBeGreaterThanOrEqual(750);
    // Moderate sagging hip alignment pauses hold timer without losing horizontal posture
    for (let i = 0; i < 4; i++) plank.processFrame(makeElbowPose((tp += 250), 90, 0.59), 1);
    expect(plank.getSnapshot(tp).movementState).toBe('alignment_deviation');
    expect(plank.getSnapshot(tp).holdDurationMs).toBe(alignedHoldMs);

    // Jumping Jack full open -> close cycle
    const jj = new JumpingJackEngine();
    let tj = 1000;
    const makeJJ = (stamp: number, open: boolean): PoseFrame => {
      const lm = blankLandmarks();
      lm[11] = { x: 0.45, y: 0.3, z: 0, visibility: 0.95 };
      lm[12] = { x: 0.55, y: 0.3, z: 0, visibility: 0.95 };
      lm[23] = { x: 0.45, y: 0.6, z: 0, visibility: 0.95 };
      lm[24] = { x: 0.55, y: 0.6, z: 0, visibility: 0.95 };
      lm[15] = { x: 0.4, y: open ? 0.12 : 0.48, z: 0, visibility: 0.95 };
      lm[16] = { x: 0.6, y: open ? 0.12 : 0.48, z: 0, visibility: 0.95 };
      lm[27] = { x: open ? 0.32 : 0.46, y: 0.9, z: 0, visibility: 0.95 };
      lm[28] = { x: open ? 0.68 : 0.54, y: 0.9, z: 0, visibility: 0.95 };
      return { timestampMs: stamp, landmarks: lm, trackingOk: true, inferenceMs: 5, fps: 15 };
    };
    for (let i = 0; i < 4; i++) jj.processFrame(makeJJ((tj += 150), false), 1);
    for (let i = 0; i < 5; i++) jj.processFrame(makeJJ((tj += 150), true), 1);
    for (let i = 0; i < 5; i++) jj.processFrame(makeJJ((tj += 150), false), 1);
    expect(jj.getSnapshot(tj).validReps).toBe(1);

    // Calf raise reports insufficient foot visibility rather than inventing lift when heels hidden
    const calf = new CalfRaiseEngine();
    const hiddenFootFrame: PoseFrame = {
      timestampMs: 1000,
      landmarks: blankLandmarks(0.95).map((lm, i) =>
        i >= 29 ? { ...lm, visibility: 0.1 } : lm,
      ),
      trackingOk: true,
      inferenceMs: 5,
      fps: 15,
    };
    const cSnap = calf.processFrame(hiddenFootFrame, 1);
    expect(cSnap.movementState).toBe('insufficient_foot_visibility');
    expect(cSnap.measurements.heelElevationNormDelta).toBeNull();
  });

  it('4. validates High Knees, Mountain Climber, Glute Bridge, and ensures Crunch ignores isolated head movement', () => {
    // High knees alternating left/right
    const hk = new HighKneesEngine();
    const makeHK = (stamp: number, lLift: boolean, rLift: boolean): PoseFrame => {
      const lm = blankLandmarks();
      lm[11] = { x: 0.45, y: 0.25, z: 0, visibility: 0.95 };
      lm[12] = { x: 0.55, y: 0.25, z: 0, visibility: 0.95 };
      lm[23] = { x: 0.45, y: 0.5, z: 0, visibility: 0.95 };
      lm[24] = { x: 0.55, y: 0.5, z: 0, visibility: 0.95 };
      lm[25] = { x: 0.45, y: lLift ? 0.46 : 0.72, z: 0, visibility: 0.95 };
      lm[26] = { x: 0.55, y: rLift ? 0.46 : 0.72, z: 0, visibility: 0.95 };
      return { timestampMs: stamp, landmarks: lm, trackingOk: true, inferenceMs: 5, fps: 15 };
    };
    let thk = 1000;
    for (let i = 0; i < 4; i++) hk.processFrame(makeHK((thk += 100), true, false), 1);
    for (let i = 0; i < 4; i++) hk.processFrame(makeHK((thk += 100), false, false), 1);
    for (let i = 0; i < 4; i++) hk.processFrame(makeHK((thk += 100), false, true), 1);
    for (let i = 0; i < 4; i++) hk.processFrame(makeHK((thk += 100), false, false), 1);
    expect(hk.getSnapshot(thk).validReps).toBe(2);

    // Mountain climber horizontal plank + alternating hip drive
    const mc = new MountainClimberEngine();
    const makeMC = (stamp: number, lHipDeg: number, rHipDeg: number): PoseFrame => {
      const lm = blankLandmarks();
      lm[11] = { x: 0.3, y: 0.5, z: 0, visibility: 0.95 };
      lm[12] = { x: 0.3, y: 0.5, z: 0, visibility: 0.95 };
      lm[23] = { x: 0.55, y: 0.52, z: 0, visibility: 0.95 };
      lm[24] = { x: 0.55, y: 0.52, z: 0, visibility: 0.95 };
      // hip->shoulder points (-0.25, -0.02); drive leg to acute shoulder-hip-knee angle
      const lRad = (lHipDeg * Math.PI) / 180;
      const rRad = (rHipDeg * Math.PI) / 180;
      lm[25] = { x: 0.55 - Math.cos(lRad) * 0.2, y: 0.52 + Math.sin(lRad) * 0.2, z: 0, visibility: 0.95 };
      lm[26] = { x: 0.55 - Math.cos(rRad) * 0.2, y: 0.52 + Math.sin(rRad) * 0.2, z: 0, visibility: 0.95 };
      return { timestampMs: stamp, landmarks: lm, trackingOk: true, inferenceMs: 5, fps: 15 };
    };
    let tmc = 1000;
    for (let i = 0; i < 4; i++) mc.processFrame(makeMC((tmc += 100), 80, 175), 1);
    for (let i = 0; i < 4; i++) mc.processFrame(makeMC((tmc += 100), 175, 175), 1);
    expect(mc.getSnapshot(tmc).validReps).toBe(1);

    // Crunch: stationary torso with bobbing head -> 0 reps; full torso flexion -> 1 rep
    const crunch = new CrunchEngine();
    let tc = 1000;
    for (let i = 0; i < 10; i++) {
      crunch.processFrame(makeHipAnglePose((tc += 100), 130, i % 2 === 0 ? -0.1 : 0.1), 1);
    }
    expect(crunch.getSnapshot(tc).validReps).toBe(0);
    for (let i = 0; i < 6; i++) crunch.processFrame(makeHipAnglePose((tc += 150), 70), 1);
    for (let i = 0; i < 6; i++) crunch.processFrame(makeHipAnglePose((tc += 150), 128), 1);
    expect(crunch.getSnapshot(tc).validReps).toBe(1);

    // Glute bridge: lowered (115°) -> elevated (170°) -> lowered (115°)
    const gb = new GluteBridgeEngine();
    let tg = 1000;
    for (let i = 0; i < 4; i++) gb.processFrame(makeHipAnglePose((tg += 150), 115), 1);
    for (let i = 0; i < 6; i++) gb.processFrame(makeHipAnglePose((tg += 150), 170), 1);
    for (let i = 0; i < 6; i++) gb.processFrame(makeHipAnglePose((tg += 150), 115), 1);
    expect(gb.getSnapshot(tg).validReps).toBe(1);
  });

  it('5. verifies 3D asset manifest, distinct procedural animations across all 10 exercises, and WebGL/low-perf fallback', () => {
    for (const id of SUPPORTED_EXERCISE_IDS) {
      const entry = EXERCISE_3D_ASSET_MANIFEST[id];
      expect(entry.exerciseId).toBe(id);
      expect(entry.availabilityStatus).toBe('procedural_mannequin_ready');
    }

    const squatMid = sampleProceduralExercisePose('bodyweight_squat', 1.3);
    const pushUpMid = sampleProceduralExercisePose('push_up', 1.1);
    const jackMid = sampleProceduralExercisePose('jumping_jack', 0.65);
    expect(pushUpMid.rootRotX).not.toBe(squatMid.rootRotX);
    expect(jackMid.leftShoulderRoll).toBeGreaterThan(squatMid.leftShoulderRoll + 1.0);

    // SSR / no-WebGL falls back cleanly to instructions without pretending 2D is interactive 3D
    const fallbackHtml = renderToStaticMarkup(
      createElement(Exercise3DViewer, {
        exerciseId: 'forearm_plank',
        referenceMediaUrl: 'https://static.exercisedb.dev/media/plank.gif',
        referenceAttribution: 'ExerciseDB v1 (AGPL-3.0)',
      }),
    );
    expect(fallbackHtml).toContain('Forearm Plank');
    expect(fallbackHtml).toContain('2D GIF Reference (Not 3D)');
    expect(fallbackHtml).toContain('Reference Hold');

    const lowPerfHtml = renderToStaticMarkup(
      createElement(Exercise3DViewer, {
        exerciseId: 'push_up',
        lowPerformanceMode: true,
        onToggleLowPerformanceMode: vi.fn(),
      }),
    );
    expect(lowPerfHtml).toContain('Low-performance mode (3D paused)');
  });

  it('6. verifies multi-exercise coaching, browser speech fallback, deduplication, feedback panel, and exercise-isolated storage/PRs', () => {
    const coach = new MultiExerciseCoachingEngine();
    const storage = new InMemoryWorkoutStorageAdapter();

    // First valid alignment warning cue fires cleanly (holdDurationMs = 5s)
    const ev1 = coach.evaluate({
      sessionId: 'sess-plank-1',
      workoutStatus: 'active',
      timestampMs: 2000,
      sessionStartMs: 1000,
      engineSnapshot: {
        exerciseId: 'forearm_plank',
        measurementType: 'timed_hold',
        timestampMs: 2000,
        trackingConfidence: 0.85,
        movementState: 'alignment_deviation',
        trackingPaused: false,
        validReps: 0,
        incompleteReps: 0,
        holdDurationMs: 5_000,
        validRepEvents: [],
        incompleteRepEvents: [],
        measurements: { bodyAlignmentDeviationDeg: 32 },
        coachingCandidates: [
          {
            id: 'c1',
            exerciseId: 'forearm_plank',
            code: 'hip_alignment',
            message: 'Level your hips cleanly.',
            severity: 'warning',
            measuredValue: 32,
            timestampMs: 2000,
          },
        ],
      },
      confidence: 0.85,
    });
    expect(ev1?.exerciseId).toBe('forearm_plank');

    // Immediate identical duplicate within cooldown is suppressed cleanly
    expect(
      coach.evaluate({
        sessionId: 'sess-plank-1',
        workoutStatus: 'active',
        timestampMs: 2200,
        sessionStartMs: 1000,
        engineSnapshot: {
          exerciseId: 'forearm_plank',
          measurementType: 'timed_hold',
          timestampMs: 2200,
          trackingConfidence: 0.85,
          movementState: 'alignment_deviation',
          trackingPaused: false,
          validReps: 0,
          incompleteReps: 0,
          holdDurationMs: 5_000,
          validRepEvents: [],
          incompleteRepEvents: [],
          measurements: { bodyAlignmentDeviationDeg: 32 },
          coachingCandidates: [
            {
              id: 'c2',
              exerciseId: 'forearm_plank',
              code: 'hip_alignment',
              message: 'Level your hips cleanly.',
              severity: 'warning',
              measuredValue: 32,
              timestampMs: 2200,
            },
          ],
        },
        confidence: 0.85,
      }),
    ).toBeNull();

    // VoiceCoachingDispatcher uses browser fallback cleanly when Gemini voice is disconnected
    const statuses: string[] = [];
    const dispatcher = new VoiceCoachingDispatcher({
      sendCue: vi.fn(() => true),
      speakFallback: (_ev, cbs) => {
        cbs.onStart();
        cbs.onComplete();
        return true;
      },
      onDeliveryLifecycle: (_id, st, prov) => {
        statuses.push(`${st}:${prov}`);
      },
    });
    dispatcher.syncLifecycle({
      sessionId: 'sess-plank-1',
      workoutStatus: 'active',
      spokenCoachingEnabled: true,
      voiceStatus: 'disconnected',
    });
    expect(dispatcher.enqueue(ev1!)).toBe(true);
    expect(statuses).toEqual([
      'queued:browser_speech_synthesis',
      'playing:browser_speech_synthesis',
      'completed:browser_speech_synthesis',
    ]);

    // Persist plank hold session (>= 3000ms => completed) vs squat session; PRs stay isolated
    const plankPersist = persistCompletedSquatSession(
      storage,
      {
        sessionId: 'sess-plank-1',
        exerciseId: 'forearm_plank',
        measurementType: 'timed_hold',
        holdTargetSeconds: 30,
        squatSnapshot: initialSquatSnapshot,
        engineSnapshot: {
          exerciseId: 'forearm_plank',
          measurementType: 'timed_hold',
          timestampMs: 25_000,
          trackingConfidence: 0.9,
          movementState: 'valid_hold',
          trackingPaused: false,
          validReps: 0,
          incompleteReps: 0,
          holdDurationMs: 22_000,
          validRepEvents: [],
          incompleteRepEvents: [],
          measurements: { holdSeconds: 22 },
          coachingCandidates: [],
        },
        activeDurationMs: 25_000,
        notes: [],
        lastSavedSessionId: null,
        nowMs: 25_000,
        startedAtMs: 1000,
        coachingEvents: ev1 ? [ev1] : [],
      },
      vi.fn(),
    );
    expect(plankPersist.ok).toBe(true);
    expect(plankPersist.session?.status).toBe('completed');
    expect(plankPersist.session?.validHoldDurationMs).toBe(22_000);

    const sessions = storage.loadSessions();
    expect(computePersonalRecord(sessions, 'longest_hold_sec', 'forearm_plank').value).toBe('22s hold');
    expect(computePersonalRecord(sessions, 'max_repetitions', 'forearm_plank').hasRecord).toBe(false);
    expect(computePersonalRecord(sessions, 'max_repetitions', 'bodyweight_squat').hasRecord).toBe(false);

    // Feedback timeline & report view render plank metrics cleanly without squat depth
    const feedbackHtml = renderToStaticMarkup(
      createElement(TrainerFeedbackPanel, {
        latestEvent: ev1,
        history: ev1 ? [ev1] : [],
        spokenCoachingEnabled: true,
        currentExerciseId: 'forearm_plank',
      }),
    );
    expect(feedbackHtml).toContain('Level your hips cleanly.');

    const reportHtml = renderToStaticMarkup(
      createElement(WorkoutReportView, {
        requestedSessionId: 'sess-plank-1',
        session: plankPersist.session,
        totalStoredCount: 1,
        onNavigate: vi.fn(),
      }),
    );
    expect(reportHtml).toContain('Forearm Plank Session Report');
    expect(reportHtml).toContain('22s');
  });

  it('7–8. validates RF inference artifact, low-confidence/idle rejection, active-workout switch gating, 25 agent tools & Live split layout', () => {
    // Minimal 1-tree RandomForest artifact matching exact 118 manifest for browser inference parity tests
    const leafProbs = Array.from({ length: RECOGNITION_CLASS_LABELS.length }, () => 0);
    leafProbs[RECOGNITION_CLASS_LABELS.indexOf('push_up')] = 0.85;
    leafProbs[RECOGNITION_CLASS_LABELS.indexOf('unknown')] = 0.15;

    const mockArtifact: ExportedRandomForestArtifact = {
      modelVersion: 'test-rf-v1',
      featureSchemaVersion: '1.0.0',
      algorithm: 'RandomForestClassifier',
      orderedFeatureNames: [...WINDOW_FEATURE_MANIFEST],
      classLabels: [...RECOGNITION_CLASS_LABELS],
      imputerMedians: Array.from({ length: WINDOW_FEATURE_MANIFEST.length }, () => 0),
      trees: [[{ leaf: true, probs: leafProbs }]],
      checksumSha256: '0123456789abcdef0123456789abcdef',
      trainingMetadata: { trainedAtIso: '2026-12-11T00:00:00Z', clipCount: 1, windowCount: 1 },
    };

    const predHigh = predictWindowWithRandomForest(mockArtifact, {}, 0.72);
    expect(predHigh.predictedLabel).toBe('push_up');
    expect(predHigh.rejectedLowConfidence).toBe(false);

    const lowProbs = Array.from({ length: RECOGNITION_CLASS_LABELS.length }, () => 0);
    lowProbs[RECOGNITION_CLASS_LABELS.indexOf('push_up')] = 0.4;
    lowProbs[RECOGNITION_CLASS_LABELS.indexOf('idle')] = 0.6;
    const lowArtifact: ExportedRandomForestArtifact = {
      ...mockArtifact,
      trees: [[{ leaf: true, probs: lowProbs }]],
    };
    const predRejected = predictWindowWithRandomForest(lowArtifact, {}, 0.72);
    expect(predRejected.rejectedLowConfidence).toBe(true);
    expect(predRejected.predictedLabel).toBe('unknown');

    const recognizer = new AutoExerciseRecognizer();
    expect(recognizer.setArtifact(mockArtifact)).toBe(true);
    expect(recognizer.getSnapshot().modelStatus).toBe('ready');

    // Verify all 25 agent tools & active-session confirmation on select_exercise
    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS).toHaveLength(25);

    useAppStore.getState().resetSquatSession(Date.now());
    const executor = new ActionExecutor({
      getState: () => useAppStore.getState(),
      storage: new InMemoryWorkoutStorageAdapter(),
      recommendationStorage: new InMemoryRecommendationStorageAdapter(),
      memoryStorage: new InMemoryTrainerMemoryStorageAdapter(),
      confirmationGate: new ConfirmationGate(),
    });
    expect(executor.execute('list_available_exercises', {}).success).toBe(true);
    expect(executor.execute('select_exercise', { exercise_id: 'push_up' }).success).toBe(true);
    expect(useAppStore.getState().workout.exerciseId).toBe('push_up');

    // Extended WorkoutContext carries selected exercise, measurementType, and hold target cleanly
    const ctx = extractWorkoutContext(useAppStore.getState(), Date.now());
    expect(ctx.exerciseId).toBe('push_up');
    expect(ctx.trackingEngineAvailable).toBe(true);
    expect(ctx.referenceAnimationAvailable).toBe(true);

    // /live?exercise=glute_bridge renders inside App with shared runtime intact
    const liveHtml = renderToStaticMarkup(
      createElement(App, {
        initialPath: '/live?exercise=glute_bridge',
        initialAuthSnapshot: {
          status: 'authenticated',
          user: {
            id: 'test-user-phase5c36',
            email: 'phase5c36@example.com',
            fullName: 'Phase 5C.3-6 Tester',
            initials: 'PT',
            provider: 'email',
            emailConfirmed: true,
          },
          accessToken: 'test-jwt-token',
          expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
          configError: null,
          authError: null,
          notice: null,
          isPasswordRecovery: false,
        },
      }),
    );
    expect(liveHtml).toContain('Glute Bridge');
    expect(liveHtml).toContain('Trainer Feedback');

    // LiveSessionView displays switch prompt when attempting to switch during active session
    const activePromptHtml = renderToStaticMarkup(
      createElement(LiveSessionView, {
        workout: {
          status: 'active',
          exerciseId: 'push_up',
          measurementType: 'repetitions',
          currentSet: 1,
          targetReps: 10,
          completedReps: 3,
          restRemainingSeconds: 0,
          startedAtIso: '2026-12-11T17:00:00.000Z',
          elapsedSeconds: 15,
        },
        cameraStatus: 'active',
        poseTelemetry: { detectedPeople: 1, averageVisibility: 0.9, fps: 15, inferenceMs: 8, trackingStatus: 'tracking' },
        trackingConfidence: 0.9,
        squatSnapshot: initialSquatSnapshot,
        pendingExerciseSwitchPrompt: 'crunch',
        sessionDurationSec: 15,
        effectiveRestSeconds: 60,
        effectiveRestFromPreference: false,
        coachingEnabled: true,
        spokenCoachingEnabled: true,
        coachingLatestEvent: null,
        verificationSnapshot: useAppStore.getState().verificationSnapshot,
        lastCompletionOutcome: null,
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        actionError: null,
        viewportNode: createElement('div', null, 'Camera Feed'),
        onToggleVisualCoaching: vi.fn(),
        onToggleSpokenCoaching: vi.fn(),
        onStartWorkout: vi.fn(),
        onPauseWorkout: vi.fn(),
        onResumeWorkout: vi.fn(),
        onStartRest: vi.fn(),
        onSkipRest: vi.fn(),
        onEndWorkout: vi.fn(),
        onCancelWorkout: vi.fn(),
        onResetSession: vi.fn(),
        onConnectVoice: vi.fn(),
        onNavigate: vi.fn(),
      }),
    );
    expect(activePromptHtml).toContain('Confirm Switch');
    expect(activePromptHtml).toContain('Locked mid-set');
  });
});
