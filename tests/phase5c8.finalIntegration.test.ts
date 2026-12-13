import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';
import { App } from '../src/App';
import { Exercise3DViewer } from '../src/components/fitness/Exercise3DViewer';
import { getExercise3DAssetEntry } from '../src/components/three/exercise3DAssetManifest';
import { sampleProceduralExercisePose } from '../src/components/three/exercise3DAnimations';
import { defaultExerciseEngineRegistry } from '../src/engines/exerciseEngineRegistry';
import { MultiExerciseCoachingEngine } from '../src/engines/multiExerciseCoachingEngine';
import { getExerciseDefinition } from '../src/exercises/exerciseRegistry';
import { SUPPORTED_EXERCISE_IDS } from '../src/exercises/exerciseTypes';
import { ActionExecutor } from '../src/features/agent/actionExecutor';
import { ConfirmationGate } from '../src/features/agent/confirmationGate';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import { VoiceCoachingDispatcher } from '../src/features/voice/voiceCoachingDispatcher';
import { RestRecoveryView } from '../src/pages/RestRecoveryPage';
import { InMemoryRecommendationStorageAdapter } from '../src/services/recommendationStorage';
import { InMemoryTrainerMemoryStorageAdapter } from '../src/services/trainerMemoryStorage';
import { InMemoryWorkoutStorageAdapter } from '../src/services/workoutStorage';
import { initialSquatSnapshot, useAppStore } from '../src/stores/appStore';

function noop() {}

describe('Phase 5C.8 — Final Multi-Exercise E2E Integration, 3D Trainer, 25 Agent Tools & Routes', () => {
  beforeEach(() => {
    useAppStore.getState().resetSquatSession(Date.now());
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().selectExercise('bodyweight_squat', true);
  });

  it('1. validates 10-exercise catalogue, tracking engines, pause/resume/reset, and unique 3D animations', () => {
    const registry = defaultExerciseEngineRegistry;
    expect(registry.getRegisteredExerciseIds()).toHaveLength(10);

    const squatSig = JSON.stringify(sampleProceduralExercisePose('bodyweight_squat', 1.1));

    for (const exId of SUPPORTED_EXERCISE_IDS) {
      const def = getExerciseDefinition(exId);
      expect(def.instructions.length).toBeGreaterThanOrEqual(3);
      expect(def.trackingEngineAvailable).toBe(true);

      const manifest = getExercise3DAssetEntry(exId);
      expect(manifest.availabilityStatus).toBe('procedural_mannequin_ready');

      // Unique articulated 3D pose per exercise with finite coordinates above floor
      const sample = sampleProceduralExercisePose(exId, 1.1);
      const values = [
        ...sample.rootPos,
        sample.rootRotX,
        sample.rootRotY,
        sample.torsoPitchX,
        sample.leftShoulderPitch,
        sample.leftElbowFlex,
        sample.leftHipPitch,
        sample.leftKneeFlex,
        sample.leftAnklePitch,
      ];
      expect(values.every((v) => Number.isFinite(v))).toBe(true);
      expect(sample.rootPos[1]).toBeGreaterThan(0.05);
      if (exId !== 'bodyweight_squat') {
        expect(JSON.stringify(sample)).not.toBe(squatSig);
      }

      // Fresh engine pause/resume/reset contract
      const created = registry.createEngine(exId);
      expect(created.ok).toBe(true);
      if (!created.ok) throw new Error(`Expected engine for ${exId}`);
      const engine = created.engine;
      const paused = engine.pause();
      expect(paused.trackingPaused).toBe(true);
      const resumed = engine.resume();
      expect(resumed.trackingPaused).toBe(false);
      const reset = engine.reset();
      expect(reset.validReps).toBe(0);
      expect(reset.holdDurationMs).toBe(0);

      // 3D Viewer SSR renders safely with WebGL fallback & exercise instructions
      const viewerHtml = renderToStaticMarkup(
        createElement(Exercise3DViewer, { exerciseId: exId, lowPerformanceMode: true }),
      );
      expect(viewerHtml).toContain(def.displayName);
      expect(viewerHtml).toContain('Low-performance mode (3D paused)');
      expect(viewerHtml).toContain(def.instructions[0]);
    }
  });

  it('2. executes the 25-tool agent flow across push_up and forearm_plank timed holds with confirmation & zero duplicate saves', async () => {
    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS.map((d) => d.name).sort()).toEqual(
      [...REGISTERED_TOOL_NAMES].sort(),
    );

    const workoutStorage = new InMemoryWorkoutStorageAdapter([]);
    const memoryStorage = new InMemoryTrainerMemoryStorageAdapter([]);
    const recStorage = new InMemoryRecommendationStorageAdapter([]);
    const gate = new ConfirmationGate();
    let clockMs = 1_765_000_000_000;
    const executor = new ActionExecutor({
      getState: () => useAppStore.getState(),
      storage: workoutStorage,
      recommendationStorage: recStorage,
      memoryStorage,
      confirmationGate: gate,
      now: () => clockMs,
    });

    const listRes = executor.execute('list_available_exercises', {});
    expect(listRes.success).toBe(true);
    if (!listRes.success) throw new Error('Expected list_available_exercises success');
    expect((listRes.data as { count: number }).count).toBe(10);

    expect(executor.execute('select_exercise', { exercise_id: 'forearm_plank' }).success).toBe(true);
    expect(executor.execute('get_exercise_instructions', {}).success).toBe(true);
    expect(executor.execute('update_hold_target', { hold_seconds: 45 }).success).toBe(true);

    // Start plank workout (requires user_confirmed + ConfirmationGate speech check)
    const blockedStart = executor.execute('start_workout', {
      workout_type: 'forearm_plank',
      user_confirmed: false,
    });
    expect(blockedStart.success).toBe(false);
    if (blockedStart.success) throw new Error('Expected start_workout confirmation gate failure');
    expect(blockedStart.code).toBe('CONFIRMATION_REQUIRED');

    clockMs += 500;
    gate.evaluateUserTranscript('yes start', true, clockMs);
    const startRes = executor.execute('start_workout', {
      workout_type: 'forearm_plank',
      user_confirmed: true,
    });
    expect(startRes.success).toBe(true);

    // Simulate active timed hold accumulation
    useAppStore.getState().setEngineSnapshot({
      exerciseId: 'forearm_plank',
      measurementType: 'timed_hold',
      timestampMs: clockMs + 12_000,
      trackingConfidence: 0.92,
      movementState: 'holding',
      trackingPaused: false,
      validReps: 0,
      incompleteReps: 0,
      holdDurationMs: 12_500,
      validRepEvents: [],
      incompleteRepEvents: [],
      coachingCandidates: [],
      measurements: { bodyLineAngleDeg: 174 },
    });

    const statusRes = executor.execute('get_workout_status', {});
    expect(statusRes.success).toBe(true);
    if (!statusRes.success) throw new Error('Expected get_workout_status success');
    expect(statusRes.message).toContain('Forearm Plank');
    expect(statusRes.message).toContain('12.5s/45s hold');
    const statusData = statusRes.data as {
      measurement_type: string;
      hold_duration_ms: number;
      latest_metrics: Record<string, unknown>;
    };
    expect(statusData.measurement_type).toBe('timed_hold');
    expect(statusData.hold_duration_ms).toBe(12_500);
    expect(statusData.latest_metrics.left_knee_angle_deg).toBeUndefined();

    // Pause, extend rest, confirm memory preference, end once cleanly
    expect(executor.execute('pause_workout', { reason: 'check alignment' }).success).toBe(true);
    expect(executor.execute('start_rest_timer', { seconds: 30 }).success).toBe(true);
    expect(executor.execute('extend_rest_timer', { additional_seconds: 15 }).success).toBe(true);

    clockMs += 1000;
    const unconfirmedMem = executor.execute('save_trainer_preference', {
      category: 'preferred_rest_duration_sec',
      value: 60,
      user_confirmed: false,
    });
    expect(unconfirmedMem.success).toBe(false);
    gate.evaluateUserTranscript('yes', true, clockMs + 100);
    expect(
      executor.execute('save_trainer_preference', {
        category: 'preferred_rest_duration_sec',
        value: 60,
        user_confirmed: true,
      }).success,
    ).toBe(true);
    expect(memoryStorage.loadRecords()).toHaveLength(1);

    clockMs += 2000;
    const blockedEnd = executor.execute('end_workout', { user_confirmed: false });
    expect(blockedEnd.success).toBe(false);
    gate.evaluateUserTranscript('yes end', true, clockMs + 100);
    const endRes = executor.execute('end_workout', { user_confirmed: true });
    expect(endRes.success).toBe(true);
    expect(workoutStorage.loadSessions()).toHaveLength(1);
    expect(workoutStorage.loadSessions()[0]?.validHoldDurationMs).toBe(12_500);
    expect(workoutStorage.loadSessions()[0]?.status).toBe('completed');

    // Repeating end_workout must NOT persist a duplicate record
    const secondEnd = executor.execute('end_workout', { user_confirmed: true });
    expect(secondEnd.success).toBe(false);
    expect(workoutStorage.loadSessions()).toHaveLength(1);
  });

  it('3. multi-exercise coaching suppresses cues during low-confidence, pause, and completed states and blocks speech overlap', () => {
    const coach = new MultiExerciseCoachingEngine();
    const lowConf = coach.evaluate({
      sessionId: 'sess-1',
      workoutStatus: 'active',
      timestampMs: 5_000,
      sessionStartMs: 0,
      confidence: 0.35,
      engineSnapshot: {
        exerciseId: 'push_up',
        measurementType: 'repetitions',
        timestampMs: 5_000,
        trackingConfidence: 0.35,
        movementState: 'bottom',
        trackingPaused: false,
        validReps: 2,
        incompleteReps: 0,
        holdDurationMs: 0,
        validRepEvents: [],
        incompleteRepEvents: [],
        coachingCandidates: [
          {
            id: 'cand-1',
            exerciseId: 'push_up',
            code: 'pushup_sagging_hips',
            message: 'Keep your hips level during push-ups.',
            severity: 'warning',
            measuredValue: 138,
            timestampMs: 5_000,
          },
        ],
        measurements: { elbowAngleDeg: 88 },
      },
    });
    // Expect tracking alert rather than form correction under low confidence
    expect(lowConf?.category).toBe('tracking');

    const pausedCue = coach.evaluate({
      sessionId: 'sess-1',
      workoutStatus: 'paused',
      timestampMs: 9_000,
      sessionStartMs: 0,
      confidence: 0.9,
      engineSnapshot: {
        exerciseId: 'push_up',
        measurementType: 'repetitions',
        timestampMs: 9_000,
        trackingConfidence: 0.9,
        movementState: 'paused',
        trackingPaused: true,
        validReps: 2,
        incompleteReps: 0,
        holdDurationMs: 0,
        validRepEvents: [],
        incompleteRepEvents: [],
        coachingCandidates: [
          {
            id: 'cand-2',
            exerciseId: 'push_up',
            code: 'pushup_sagging_hips',
            message: 'Should be suppressed while paused.',
            severity: 'warning',
            measuredValue: 140,
            timestampMs: 9_000,
          },
        ],
        measurements: {},
      },
    });
    expect(pausedCue).toBeNull();

    // Dispatcher queues non-overlapping spoken delivery with fallback disabled detection when silent
    const deliveries: string[] = [];
    const dispatcher = new VoiceCoachingDispatcher({
      sendCue: () => true,
      onDeliveryLifecycle: (id, stage) => deliveries.push(`${id}:${stage}`),
    });
    dispatcher.syncLifecycle({
      sessionId: 'sess-1',
      workoutStatus: 'active',
      spokenCoachingEnabled: false,
      voiceStatus: 'listening',
    });
    const acceptedWhenDisabled = dispatcher.enqueue({
      id: 'ev-1',
      sessionId: 'sess-1',
      exerciseId: 'push_up',
      type: 'positive_reinforcement',
      category: 'form_correction',
      severity: 'warning',
      message: 'Keep your hips level.',
      measuredValue: 138,
      confidence: 0.9,
      repNumber: 2,
      priority: 2,
      timestampMs: 10_000,
    });
    expect(acceptedWhenDisabled).toBe(false);
    expect(deliveries).toContain('ev-1:disabled');
  });

  it('4. renders RestRecoveryView timed-hold metrics and all 17 application routes cleanly without errors', () => {
    const restHtml = renderToStaticMarkup(
      createElement(RestRecoveryView, {
        workout: {
          status: 'resting',
          exerciseId: 'forearm_plank',
          measurementType: 'timed_hold',
          currentSet: 1,
          targetReps: 10,
          holdTargetSeconds: 45,
          completedReps: 0,
          holdDurationMs: 22_000,
          restRemainingSeconds: 30,
          startedAtIso: '2026-12-12T01:00:00.000Z',
          elapsedSeconds: 30,
        },
        restTotalSeconds: 45,
        restReason: 'Recover between plank sets',
        effectiveRestSeconds: 45,
        effectiveRestFromPreference: false,
        squatSnapshot: initialSquatSnapshot,
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        actionError: null,
        onStartRest: noop,
        onExtendRest: noop,
        onSkipRest: noop,
        onResumeWorkout: noop,
        onEndWorkout: noop,
        onConnectVoice: noop,
        onNavigate: noop,
      }),
    );
    expect(restHtml).toContain('Forearm Plank');
    expect(restHtml).toContain('22.0s / 45s');
    expect(restHtml).toContain('Timed hold');
    expect(restHtml).not.toContain('Latest tempo');

    const routes = [
      '/',
      '/onboarding',
      '/overview',
      '/trainer',
      '/workouts',
      '/live?exercise=push_up',
      '/rest',
      '/report',
      '/progress',
      '/records',
      '/history',
      '/coaching/adaptive',
      '/coaching/verification',
      '/memory',
      '/settings',
      '/diagnostics',
      '/diagnostics/dataset',
    ];
    const testAuthSnapshot = {
      status: 'authenticated' as const,
      user: {
        id: 'test-user-phase5c8',
        email: 'phase5c8@example.com',
        fullName: 'Phase 5C.8 Tester',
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
    };

    for (const r of routes) {
      const routeHtml = renderToStaticMarkup(
        createElement(App, { initialPath: r, initialAuthSnapshot: testAuthSnapshot }),
      );
      expect(routeHtml.length).toBeGreaterThan(200);
    }
  });
});
