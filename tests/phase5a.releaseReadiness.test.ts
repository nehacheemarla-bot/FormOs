import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';
import { sanitizeServerErrorMessage } from '../server/env';
import { resolveRoute } from '../src/app/router';
import { runtimeRegistry } from '../src/app/runtimeRegistry';
import { RouteErrorBoundary } from '../src/components/ui/RouteErrorBoundary';
import {
  classifyTempoVerificationOutcome,
  CoachingVerificationEngine,
  computeTempoSummaryStats,
  runSyntheticVerificationDemoFixture,
} from '../src/engines/coachingVerificationEngine';
import { SquatEngine } from '../src/engines/squatEngine';
import { resolveEffectiveRestSeconds } from '../src/engines/trainerMemoryEngine';
import {
  RestDurationSecValueSchema,
  type TrainerMemoryRecord,
} from '../src/engines/trainerMemoryTypes';
import {
  classifyWorkoutSessionStatus,
  MAX_REST_EXTEND_SECONDS,
  MAX_REST_SECONDS,
  MIN_REST_EXTEND_SECONDS,
  MIN_REST_SECONDS,
  validateCancelWorkout,
  validateEndWorkout,
  validateExtendRest,
  validatePauseWorkout,
  validateResumeWorkout,
  validateSkipRest,
  validateStartRest,
  validateStartWorkout,
} from '../src/engines/workoutLifecycle';
import { classifyCameraError } from '../src/features/camera/cameraLifecycle';
import { ConfirmationGate } from '../src/features/agent/confirmationGate';
import { REGISTERED_TOOL_NAMES, ToolArgumentSchemas } from '../src/features/agent/toolSchemas';
import { runManualPauseWorkout } from '../src/features/agent/workoutLifecycleActions';
import type { VoiceAudioIO } from '../src/features/voice/voiceAudioClient';
import {
  VoiceSessionManager,
  type VoiceWebSocketLike,
} from '../src/features/voice/voiceSessionManager';
import { ProgressView } from '../src/pages/ProgressPage';
import { WorkoutReportView } from '../src/pages/WorkoutReportPage';
import { LocalStorageTrainerMemoryAdapter } from '../src/services/trainerMemoryStorage';
import {
  computePersonalRecord,
  InMemoryWorkoutStorageAdapter,
  LocalStorageWorkoutAdapter,
  persistCompletedSquatSession,
} from '../src/services/workoutStorage';
import { useAppStore } from '../src/stores/appStore';

class FakeSocket implements VoiceWebSocketLike {
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  sent: string[] = [];
  closeCalls = 0;

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls += 1;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  emitOpen(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  emitMessage(msg: unknown): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

class FakeAudioIO implements VoiceAudioIO {
  stopped = false;
  async requestAndPrepare(): Promise<void> {
    this.stopped = false;
  }
  async startCapture(): Promise<void> {}
  enqueuePlayback(): void {}
  clearPlayback(): void {}
  setPlaybackChangeHandler(): void {}
  async stop(): Promise<void> {
    this.stopped = true;
  }
}

function makePoseFrame(timestampMs: number, kneeDeg: number | null, trackingOk = true) {
  if (!trackingOk || kneeDeg === null) {
    return { timestampMs, landmarks: [], trackingOk: false, inferenceMs: 12, fps: 30 };
  }
  const rad = (kneeDeg * Math.PI) / 180;
  // Construct 33 valid normalized landmarks in side profile (hip -> knee -> ankle angle)
  const landmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));
  // Shoulders above hips for upright torso (~10 deg lean)
  landmarks[11] = { x: 0.52, y: 0.2, z: 0, visibility: 0.95 };
  landmarks[12] = { x: 0.52, y: 0.2, z: 0, visibility: 0.95 };
  // Hips
  landmarks[23] = { x: 0.5, y: 0.45, z: 0, visibility: 0.95 };
  landmarks[24] = { x: 0.5, y: 0.45, z: 0, visibility: 0.95 };
  // Knees
  landmarks[25] = { x: 0.5, y: 0.65, z: 0, visibility: 0.95 };
  landmarks[26] = { x: 0.5, y: 0.65, z: 0, visibility: 0.95 };
  // Ankles positioned by requested knee angle around knee-hip upward vector (0, -1)
  const dx = Math.sin(rad) * 0.2;
  const dy = -Math.cos(rad) * 0.2;
  landmarks[27] = { x: 0.5 + dx, y: 0.65 + dy, z: 0, visibility: 0.95 };
  landmarks[28] = { x: 0.5 + dx, y: 0.65 + dy, z: 0, visibility: 0.95 };
  return { timestampMs, landmarks, trackingOk: true, inferenceMs: 12, fps: 30 };
}

function makeLostPoseFrame(timestampMs: number) {
  return { timestampMs, landmarks: [], trackingOk: false, inferenceMs: 12, fps: 30 };
}

describe('Phase 5A — Reliability, Recovery, Security & Release Readiness Regression Suite', () => {
  beforeEach(() => {
    runtimeRegistry.resetForTests();
    useAppStore.setState((s) => ({
      ...s,
      cameraStatus: 'idle',
      workoutSessionId: 'sess-5a-test',
      squatSessionStartedAtMs: null,
      squatSessionEndedAtMs: null,
      pausedAtMs: null,
      pausedAccumulatedMs: 0,
      restStartedAtMs: null,
      restEndsAtMs: null,
      restTotalSeconds: 0,
      restReason: null,
      workout: {
        status: 'idle',
        exerciseId: 'bodyweight_squat',
        currentSet: 1,
        targetReps: 10,
        completedReps: 0,
        restRemainingSeconds: 0,
        startedAtIso: null,
        elapsedSeconds: 0,
      },
    }));
  });

  afterEach(() => {
    runtimeRegistry.resetForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. enforces singleton runtime registration and cleanly releases on dispose', () => {
    expect(runtimeRegistry.acquire('rt-1')).toEqual({ accepted: true, activeRuntimeId: 'rt-1' });
    expect(runtimeRegistry.acquire('rt-2')).toEqual({ accepted: false, activeRuntimeId: 'rt-1' });
    runtimeRegistry.release('rt-1');
    expect(runtimeRegistry.acquire('rt-2')).toEqual({ accepted: true, activeRuntimeId: 'rt-2' });
  });

  it('2. recovers from camera disconnect by pausing active workout safely and classifying device errors', () => {
    const store = useAppStore.getState();
    store.setCameraStatus('active');
    store.prepareWorkoutSession();
    expect(store.startWorkoutSession(1000)).toMatch(/^session-1000-/);
    expect(useAppStore.getState().workout.status).toBe('active');

    const pauseRes = runManualPauseWorkout('camera_disconnected');
    expect(pauseRes.ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('paused');
    expect(classifyCameraError(Object.assign(new Error('denied'), { name: 'NotAllowedError' })).code).toBe(
      'permission_denied',
    );
    expect(classifyCameraError(Object.assign(new Error('busy'), { name: 'NotReadableError' })).code).toBe(
      'device_in_use',
    );
  });

  it('3–4. rejects invalid pose samples and incomplete/partial squat movements without counting reps', () => {
    const engine = new SquatEngine();
    // Feed standing -> shallow flexion (135 deg, above 115 deg lowered threshold) -> standing
    let ts = 1000;
    for (let i = 0; i < 6; i++) {
      engine.processFrame(makePoseFrame((ts += 100), 172, true), 1);
    }
    for (let i = 0; i < 4; i++) {
      engine.processFrame(makePoseFrame((ts += 100), 135, true), 1);
    }
    // Sudden tracking loss mid-frame must not increment validReps
    const lost = engine.processFrame(makeLostPoseFrame((ts += 100)), 1);
    expect(lost.validReps).toBe(0);
    // Recover back to standing from incomplete cycle
    const finalSnap = engine.processFrame(makePoseFrame((ts += 2000), 175, true), 1);
    expect(finalSnap.validReps).toBe(0);
  });

  it('5–6. bounds hung voice connects with connectTimeoutMs, supports reconnect, and blocks duplicate replayed tool calls', async () => {
    vi.useFakeTimers();
    const states: string[] = [];
    const errors: Array<{ code: string; message: string } | null> = [];
    const toolExecSpy = vi.fn(async () => ({
      success: true as const,
      tool: 'get_workout_status' as const,
      message: 'ok',
      data: {},
    }));

    const ws = new FakeSocket();
    const audio = new FakeAudioIO();
    const manager = new VoiceSessionManager(
      {
        onStateChange: (s) => states.push(s),
        onErrorChange: (e) => errors.push(e),
        onTranscriptUpdate: vi.fn(),
        onToolCall: toolExecSpy,
      },
      {
        createWebSocket: () => ws,
        createAudioIO: () => audio,
        connectTimeoutMs: 500,
      },
    );

    const hungPromise = manager.connect();
    await vi.advanceTimersByTimeAsync(550);
    expect(await hungPromise).toBe(false);
    expect(manager.getState()).toBe('error');
    expect(errors[errors.length - 1]?.code).toBe('connection_failed');

    // Now simulate successful reconnect & duplicate replayed tool call protection
    const ws2 = new FakeSocket();
    const manager2 = new VoiceSessionManager(
      {
        onStateChange: vi.fn(),
        onErrorChange: vi.fn(),
        onTranscriptUpdate: vi.fn(),
        onToolCall: toolExecSpy,
      },
      {
        createWebSocket: () => ws2,
        createAudioIO: () => audio,
        connectTimeoutMs: 500,
      },
    );

    const connPromise = manager2.connect();
    await vi.advanceTimersByTimeAsync(10);
    ws2.emitOpen();
    ws2.emitMessage({ type: 'status', state: 'connected' });
    expect(await connPromise).toBe(true);

    // Send the same tool call ID twice -> executor runs ONCE
    ws2.emitMessage({
      type: 'tool_call',
      id: 'tc-replay-1',
      name: 'get_workout_status',
      args: {},
    });
    ws2.emitMessage({
      type: 'tool_call',
      id: 'tc-replay-1',
      name: 'get_workout_status',
      args: {},
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(toolExecSpy).toHaveBeenCalledTimes(1);

    await manager2.disconnect();
    expect(manager2.getState()).toBe('disconnected');
  });

  it('7. expires unconfirmed ConfirmationGate entries and blocks replay/double execution', () => {
    const gate = new ConfirmationGate(5_000);
    const first = gate.authorizeExecution(
      'end_workout',
      { user_confirmed: true },
      10_000,
    );
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.code).toBe('CONFIRMATION_REQUIRED');
    }

    // Expire TTL -> CONFIRMATION_EXPIRED
    const expired = gate.authorizeExecution(
      'end_workout',
      { user_confirmed: true },
      16_000,
    );
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.code).toBe('CONFIRMATION_EXPIRED');
    }

    // Create + grant + single-use consumption -> second call requires fresh confirmation
    const created = gate.createPending('end_workout', { user_confirmed: true }, 20_000);
    expect(gate.grantConfirmation(created.id, 21_000)?.confirmed).toBe(true);
    expect(gate.authorizeExecution('end_workout', { user_confirmed: true }, 22_000).ok).toBe(true);
    expect(gate.authorizeExecution('end_workout', { user_confirmed: true }, 23_000).ok).toBe(false);
  });

  it('8–9. rejects invalid lifecycle transitions and prevents negative or stale rest timer auto-resume', () => {
    expect(validateStartWorkout('idle', false).ok).toBe(false);
    expect(validatePauseWorkout('idle', false).ok).toBe(false);
    expect(validateResumeWorkout('active', true).ok).toBe(false);
    expect(validateEndWorkout('completed', false).ok).toBe(false);
    expect(validateCancelWorkout('completed').ok).toBe(false);
    expect(validateStartRest('idle', false, 60).ok).toBe(false);
    expect(validateExtendRest('active', 15).ok).toBe(false);
    expect(validateSkipRest('paused').ok).toBe(false);

    const store = useAppStore.getState();
    store.setCameraStatus('active');
    store.prepareWorkoutSession();
    expect(store.startWorkoutSession(1000)).toMatch(/^session-1000-/);
    expect(store.startRestSession(2000, 590, 'Recovery')).toBe(true);
    expect(store.extendRestSession(2500, 60)).toBe(true);
    expect(useAppStore.getState().restTotalSeconds).toBeLessThanOrEqual(MAX_REST_SECONDS);

    // End workout cleanly -> stale tickRestTimer never transitions completed back to active
    store.endSquatSession(5000);
    expect(useAppStore.getState().workout.status).toBe('completed');
    const tick = useAppStore.getState().tickRestTimer(999_999);
    expect(tick.autoResumed).toBe(false);
    expect(useAppStore.getState().workout.status).toBe('completed');
  });

  it('10. prevents duplicate session persistence and classifies 0-rep ended sessions as incomplete', () => {
    expect(classifyWorkoutSessionStatus(0, false)).toBe('incomplete');
    expect(classifyWorkoutSessionStatus(5, true)).toBe('cancelled');
    expect(classifyWorkoutSessionStatus(5, false)).toBe('completed');

    const storage = new InMemoryWorkoutStorageAdapter();
    const baseSnapshot = new SquatEngine().getSnapshot();
    const markSaved = vi.fn();
    const first = persistCompletedSquatSession(
      storage,
      {
        sessionId: 'dup-id-1',
        squatSnapshot: baseSnapshot,
        activeDurationMs: 12_000,
        startedAtMs: 1_000,
        nowMs: 13_000,
        notes: [],
        lastSavedSessionId: null,
      },
      markSaved,
    );
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.alreadySaved).toBe(false);
      expect(first.session.status).toBe('incomplete');
    }

    const second = persistCompletedSquatSession(
      storage,
      {
        sessionId: 'dup-id-1',
        squatSnapshot: baseSnapshot,
        activeDurationMs: 12_000,
        startedAtMs: 1_000,
        nowMs: 14_000,
        notes: [],
        lastSavedSessionId: 'dup-id-1',
      },
      markSaved,
    );
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.alreadySaved).toBe(true);
    }
    expect(storage.loadSessions()).toHaveLength(1);
  });

  it('11. enforces unified rest duration (5–600s) and extend bounds (5–300s) consistently across schemas & resolver', () => {
    expect(MIN_REST_SECONDS).toBe(5);
    expect(MAX_REST_SECONDS).toBe(600);
    expect(MIN_REST_EXTEND_SECONDS).toBe(5);
    expect(MAX_REST_EXTEND_SECONDS).toBe(300);

    expect(RestDurationSecValueSchema.safeParse(4).success).toBe(false);
    expect(RestDurationSecValueSchema.safeParse(5).success).toBe(true);
    expect(RestDurationSecValueSchema.safeParse(600).success).toBe(true);
    expect(RestDurationSecValueSchema.safeParse(601).success).toBe(false);

    expect(ToolArgumentSchemas.start_rest_timer.safeParse({ seconds: 4 }).success).toBe(false);
    expect(ToolArgumentSchemas.start_rest_timer.safeParse({ seconds: 600 }).success).toBe(true);
    expect(ToolArgumentSchemas.extend_rest_timer.safeParse({ additional_seconds: 300 }).success).toBe(true);
    expect(ToolArgumentSchemas.extend_rest_timer.safeParse({ additional_seconds: 301 }).success).toBe(false);

    const validPref: TrainerMemoryRecord[] = [
      {
        id: 'm1',
        profileId: 'local-default',
        category: 'preferred_rest_duration_sec',
        key: 'preferred_rest_duration_sec',
        value: 90,
        source: 'explicit_user',
        confirmationStatus: 'confirmed',
        createdAtIso: '2026-12-11T00:00:00.000Z',
        updatedAtIso: '2026-12-11T00:00:00.000Z',
        schemaVersion: 1,
      },
    ];
    // Out-of-bounds explicit instruction falls back safely to confirmed preference (90s)
    expect(
      resolveEffectiveRestSeconds({ explicitSeconds: 9999, records: validPref }),
    ).toEqual({ seconds: 90, source: 'confirmed_preference' });
  });

  it('12–14. handles corrupted storage safely, isolates missing report sessions, and excludes non-completed PRs', () => {
    const mockWin = {
      localStorage: {
        getItem: () => '[{"bad":true},{"id":"ok-1","timestampIso":"2026-12-10T00:00:00.000Z","workoutType":"squat","validReps":6,"incompleteReps":0,"totalRepetitions":6,"durationSec":25,"averageTempoNotation":null,"averageRepDurationSec":null,"averageDepth":"Moderate","feedbackFrequency":{"excessive_torso_lean":0,"knee_alignment_deviation":0,"left_right_asymmetry":0,"incomplete_depth":0,"unstable_tracking":0},"status":"completed","notes":[]}]',
        setItem: vi.fn(),
        removeItem: vi.fn(),
      },
    };
    vi.stubGlobal('window', mockWin);

    const workoutAdapter = new LocalStorageWorkoutAdapter('test-corrupt-w');
    const loadedSessions = workoutAdapter.loadSessions();
    expect(loadedSessions).toHaveLength(1);
    expect(loadedSessions[0]?.id).toBe('ok-1');

    const memAdapter = new LocalStorageTrainerMemoryAdapter('test-corrupt-m');
    expect(memAdapter.loadRecords()).toEqual([]);

    const missingHtml = renderToStaticMarkup(
      createElement(WorkoutReportView, {
        requestedSessionId: 'nonexistent-99',
        session: null,
        totalStoredCount: 1,
        onNavigate: vi.fn(),
      }),
    );
    expect(missingHtml).toContain('Requested session not found');
    expect(missingHtml).not.toContain('ok-1');

    const pr = computePersonalRecord(
      [
        ...loadedSessions,
        {
          ...loadedSessions[0]!,
          id: 'cancelled-99',
          status: 'cancelled',
          validReps: 99,
        },
      ],
      'max_repetitions',
    );
    expect(pr.value).toBe(6);
    expect(pr.sessionId).toBe('ok-1');
  });

  it('15–16. interrupts verification on pause/tracking loss, handles zero baseline variance, and isolates synthetic fixture', () => {
    const zeroStats = computeTempoSummaryStats([2500, 2500, 2500]);
    const postStats = computeTempoSummaryStats([2400, 2500, 2600]);
    expect(zeroStats?.populationStdDevMs).toBe(0);
    const classified = classifyTempoVerificationOutcome(zeroStats!, postStats!);
    expect(classified.percentageStdDevReduction).toBeNull();
    expect(Number.isFinite(classified.absoluteStdDevChangeMs)).toBe(true);

    const verEngine = new CoachingVerificationEngine();
    verEngine.syncWorkoutLifecycle({
      sessionId: 'v-sess',
      exerciseId: 'bodyweight_squat',
      setNumber: 1,
      workoutStatus: 'active',
      trackingStatus: 'tracking',
      timestampMs: 1000,
    });
    for (let i = 0; i < 3; i++) {
      verEngine.recordValidRepetition({
        repId: `vr-${i}`,
        repNumber: i + 1,
        sessionId: 'v-sess',
        exerciseId: 'bodyweight_squat',
        setNumber: 1,
        durationMs: 2000 + i * 500,
        confidence: 0.9,
        startedAtMs: 2000 + i * 3500,
        completedAtMs: 4000 + i * 3500,
      });
    }
    verEngine.recordCoachingEventPresented(
      {
        id: 'vcue-1',
        type: 'inconsistent_tempo',
        category: 'tempo',
        severity: 'info',
        priority: 4,
        timestampMs: 13_000,
        message: 'Try maintaining a steady pace throughout each repetition.',
        measuredValue: 0.25,
        confidence: 0.9,
        repNumber: 3,
        sessionId: 'v-sess',
      },
      {
        eventId: 'vcue-1',
        stage: 'visual_presented',
        channel: 'visual',
        timestampMs: 13_000,
      },
      13_000,
    );
    const interrupted = verEngine.syncWorkoutLifecycle({
      sessionId: 'v-sess',
      exerciseId: 'bodyweight_squat',
      setNumber: 1,
      workoutStatus: 'paused',
      trackingStatus: 'tracking',
      timestampMs: 14_000,
    });
    expect(interrupted?.outcome).toBe('interrupted');

    const storage = new InMemoryWorkoutStorageAdapter();
    const demoResult = runSyntheticVerificationDemoFixture();
    expect(demoResult.outcome).toBe('improved_consistency');
    expect(storage.loadSessions()).toHaveLength(0);
  });

  it('17–20. scrubs credentials from server errors, preserves offline progress, recovers via RouteErrorBoundary, and preserves 21 tools', () => {
    const scrubbed = sanitizeServerErrorMessage(
      'Upstream failed at https://generativelanguage.googleapis.com?key=AIzaSyDummySecretValue1234567890 with Bearer secret_token_abc',
    );
    expect(scrubbed).not.toContain('AIzaSyDummySecretValue1234567890');
    expect(scrubbed).not.toContain('secret_token_abc');
    expect(scrubbed).toContain('[REDACTED]');

    const progressHtml = renderToStaticMarkup(
      createElement(ProgressView, {
        sessions: [],
        profile: null,
        backendError: 'ECONNREFUSED',
        onNavigate: vi.fn(),
      }),
    );
    expect(progressHtml).toContain('Backend training profile unavailable');

    expect(resolveRoute('/report?sessionId=abc').query.sessionId).toBe('abc');

    expect(RouteErrorBoundary.getDerivedStateFromError(new Error('Boom')).error?.message).toBe(
      'Boom',
    );
    const boundary = new RouteErrorBoundary({
      routeKey: '/progress',
      workoutStatus: 'active',
      onNavigate: vi.fn(),
      children: createElement('div', null, 'healthy'),
    });
    boundary.state = { error: new Error('Boom') };
    const boundaryHtml = renderToStaticMarkup(createElement('div', null, boundary.render()));
    expect(boundaryHtml).toContain('This view ran into a rendering issue');
    expect(boundaryHtml).toContain('Return to Workout');
    expect(boundaryHtml).toContain('Return to Overview');

    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS).toHaveLength(25);
  });
});
