import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POSE_INDEX } from '../src/engines/poseGeometry';
import { CoachingDecisionEngine } from '../src/engines/coachingEngine';
import { SquatEngine } from '../src/engines/squatEngine';
import type { SquatLiveSnapshot } from '../src/engines/squatTypes';
import {
  canTransitionWorkoutStatus,
  classifyWorkoutSessionStatus,
  computeRestRemainingSeconds,
} from '../src/engines/workoutLifecycle';
import { ActionExecutor } from '../src/features/agent/actionExecutor';
import { ConfirmationGate } from '../src/features/agent/confirmationGate';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import { extractWorkoutContext } from '../src/features/agent/workoutContext';
import {
  runManualCancelWorkout,
  runManualEndWorkout,
  runManualExtendRest,
  runManualPauseWorkout,
  runManualResumeWorkout,
  runManualSkipRest,
  runManualStartRest,
  runManualStartWorkout,
} from '../src/features/agent/workoutLifecycleActions';
import { approveRecommendationInUI } from '../src/features/profile/trainingProfileClient';
import type { VoiceAudioIO } from '../src/features/voice/voiceAudioClient';
import { VoiceCoachingDispatcher } from '../src/features/voice/voiceCoachingDispatcher';
import {
  VoiceSessionManager,
  type VoiceWebSocketLike,
} from '../src/features/voice/voiceSessionManager';
import {
  InMemoryRecommendationStorageAdapter,
  loadTargetRepsPreference,
  RECOMMENDATION_STORAGE_KEY,
  recordEvaluatedRecommendation,
  TARGET_REPS_STORAGE_KEY,
} from '../src/services/recommendationStorage';
import {
  InMemoryWorkoutStorageAdapter,
  LocalStorageWorkoutAdapter,
  persistCompletedSquatSession,
} from '../src/services/workoutStorage';
import { initialSquatSnapshot, useAppStore } from '../src/stores/appStore';
import type { PoseFrame, PoseLandmark } from '../src/types/contracts';
import { generateWorkoutRecommendation } from '../server/recommendationEngine';
import { analyzeTrainingProfile } from '../server/trainingProfileAnalyzer';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';

function makeSyntheticSquatFrame(
  timestampMs: number,
  kneeAngleDeg: number,
  hipDropImage: number,
  trackingOk = true,
): PoseFrame {
  const visibility = trackingOk ? 0.95 : 0.1;
  const landmarks: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility,
  }));
  const worldLandmarks: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility,
  }));

  const buildSide = (
    sideOffsetX: number,
    hipIdx: number,
    kneeIdx: number,
    ankleIdx: number,
    shoulderIdx: number,
  ) => {
    const thighLen = 0.4;
    const shinLen = 0.4;
    const torsoLen = 0.5;
    const halfBendRad = ((180 - kneeAngleDeg) / 2) * (Math.PI / 180);
    const hipY = 0;
    const kneeY = hipY + thighLen * Math.cos(halfBendRad);
    const kneeZ = -thighLen * Math.sin(halfBendRad);
    const ankleY = kneeY + shinLen * Math.cos(halfBendRad);
    const ankleZ = kneeZ + shinLen * Math.sin(halfBendRad);
    const leanRad = (15 * Math.PI) / 180;

    worldLandmarks[hipIdx] = { x: sideOffsetX, y: hipY, z: 0, visibility };
    worldLandmarks[kneeIdx] = { x: sideOffsetX, y: kneeY, z: kneeZ, visibility };
    worldLandmarks[ankleIdx] = { x: sideOffsetX, y: ankleY, z: ankleZ, visibility };
    worldLandmarks[shoulderIdx] = {
      x: sideOffsetX,
      y: hipY - torsoLen * Math.cos(leanRad),
      z: -torsoLen * Math.sin(leanRad),
      visibility,
    };

    const imgBaseHipY = 0.48 + hipDropImage;
    landmarks[hipIdx] = { x: 0.5 + sideOffsetX * 0.25, y: imgBaseHipY, z: 0, visibility };
    landmarks[kneeIdx] = {
      x: 0.5 + sideOffsetX * 0.25 + thighLen * Math.sin(halfBendRad) * 0.2,
      y: imgBaseHipY + thighLen * Math.cos(halfBendRad) * 0.35,
      z: 0,
      visibility,
    };
    landmarks[ankleIdx] = {
      x: 0.5 + sideOffsetX * 0.25,
      y: imgBaseHipY + (thighLen + shinLen) * Math.cos(halfBendRad) * 0.35,
      z: 0,
      visibility,
    };
    landmarks[shoulderIdx] = {
      x: 0.5 + sideOffsetX * 0.25 + torsoLen * Math.sin(leanRad) * 0.2,
      y: imgBaseHipY - torsoLen * Math.cos(leanRad) * 0.35,
      z: 0,
      visibility,
    };
  };

  buildSide(-0.15, POSE_INDEX.LEFT_HIP, POSE_INDEX.LEFT_KNEE, POSE_INDEX.LEFT_ANKLE, POSE_INDEX.LEFT_SHOULDER);
  buildSide(0.15, POSE_INDEX.RIGHT_HIP, POSE_INDEX.RIGHT_KNEE, POSE_INDEX.RIGHT_ANKLE, POSE_INDEX.RIGHT_SHOULDER);

  return {
    timestampMs,
    landmarks: trackingOk ? landmarks : [],
    worldLandmarks: trackingOk ? worldLandmarks : undefined,
    trackingOk,
    inferenceMs: 8,
    fps: 30,
  };
}

function makeSnapshotWithReps(validReps: number, incompleteReps = 0): SquatLiveSnapshot {
  const completedReps = Array.from({ length: validReps }, (_, i) => ({
    repNumber: i + 1,
    timestampMs: 10_000 + i * 3000,
    minKneeAngleDeg: 88,
    maxHipDisplacement: 0.18,
    depth: 'Deep' as const,
    tempo: {
      descentMs: 1200,
      bottomPauseMs: 300,
      ascentMs: 1000,
      totalMs: 2500,
      notation: '1-0-1',
    },
    maxTorsoInclinationDeg: 22,
    maxAsymmetryDeg: 3,
    feedbackIssues: [],
  }));
  return {
    ...initialSquatSnapshot,
    state: 'standing',
    validReps,
    incompleteReps,
    totalAttempts: validReps + incompleteReps,
    currentDepth: validReps > 0 ? 'Deep' : null,
    latestTempo: completedReps[completedReps.length - 1]?.tempo ?? null,
    completedReps,
  };
}

describe('Phase 3D.2.3 — Unified Workout Lifecycle Integration', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    useAppStore.getState().setCameraStatus('idle');
    useAppStore.getState().setPoseEngine({ modelStatus: 'uninitialized', delegate: null });
    useAppStore.getState().resetSquatSession(1000);
    useAppStore.setState({
      workout: {
        ...useAppStore.getState().workout,
        status: 'idle',
        currentSet: 1,
        targetReps: 10,
        completedReps: 0,
        restRemainingSeconds: 0,
      },
      lastCompletionOutcome: null,
    });
  });

  it('1–2. enforces legal and illegal workout state transitions across all lifecycle states', () => {
    expect(canTransitionWorkoutStatus('idle', 'ready')).toBe(true);
    expect(canTransitionWorkoutStatus('ready', 'active')).toBe(true);
    expect(canTransitionWorkoutStatus('active', 'paused')).toBe(true);
    expect(canTransitionWorkoutStatus('paused', 'active')).toBe(true);
    expect(canTransitionWorkoutStatus('active', 'resting')).toBe(true);
    expect(canTransitionWorkoutStatus('resting', 'active')).toBe(true);
    expect(canTransitionWorkoutStatus('active', 'completed')).toBe(true);
    expect(canTransitionWorkoutStatus('resting', 'cancelled')).toBe(true);

    // Prohibited transitions
    expect(canTransitionWorkoutStatus('completed', 'active')).toBe(false);
    expect(canTransitionWorkoutStatus('completed', 'completed')).toBe(false);
    expect(canTransitionWorkoutStatus('cancelled', 'active')).toBe(false);
    expect(canTransitionWorkoutStatus('idle', 'resting')).toBe(false);
    expect(canTransitionWorkoutStatus('ready', 'resting')).toBe(false);

    // Store-level guards reject resuming completed or starting twice
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().setPoseEngine({ modelStatus: 'ready', delegate: 'CPU' });
    expect(useAppStore.getState().prepareWorkoutSession()).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('ready');

    const firstStart = runManualStartWorkout({ now: () => 2000 });
    expect(firstStart.ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');

    const secondStart = runManualStartWorkout({ now: () => 3000 });
    expect(secondStart.ok).toBe(false);
    expect(secondStart.code).toBe('WORKOUT_ALREADY_ACTIVE');

    const endFirst = runManualEndWorkout({
      storage: new InMemoryWorkoutStorageAdapter(),
      recommendationStorage: new InMemoryRecommendationStorageAdapter(),
      now: () => 8000,
    });
    expect(endFirst.ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('completed');

    expect(useAppStore.getState().resumeWorkoutSession(9000)).toBe(false);
    expect(useAppStore.getState().cancelWorkoutSession(9000)).toBe(false);
  });

  it('3–4. handles starting, pausing, preserving reps, and resuming across manual & voice flows', () => {
    let now = 10_000;
    const storage = new InMemoryWorkoutStorageAdapter();
    const recStorage = new InMemoryRecommendationStorageAdapter();
    const gate = new ConfirmationGate(30_000);
    const executor = new ActionExecutor({
      getState: () => useAppStore.getState(),
      storage,
      recommendationStorage: recStorage,
      confirmationGate: gate,
      now: () => now,
    });

    // Camera required before start
    expect(runManualStartWorkout({ now: () => now }).code).toBe('TRACKING_UNAVAILABLE');

    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().setPoseEngine({ modelStatus: 'ready', delegate: 'GPU' });
    expect(useAppStore.getState().prepareWorkoutSession()).toBe(true);

    // Voice start requires ConfirmationGate
    const unconfirmed = executor.execute('start_workout', {
      workout_type: 'squat',
      user_confirmed: true,
    });
    expect(unconfirmed.success).toBe(false);
    if (!unconfirmed.success) expect(unconfirmed.code).toBe('CONFIRMATION_REQUIRED');

    gate.evaluateUserTranscript('yes', true, now + 200);
    now += 300;
    const started = executor.execute('start_workout', {
      workout_type: 'squat',
      user_confirmed: true,
    });
    expect(started.success).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');

    // Simulate 3 valid reps
    useAppStore.getState().setSquatSnapshot(makeSnapshotWithReps(3));
    now += 10_000;

    // Pause via manual action, preserve reps, exclude paused time from active duration
    expect(runManualPauseWorkout('water break', { now: () => now }).ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('paused');
    expect(useAppStore.getState().workout.completedReps).toBe(3);

    now += 20_000; // 20s paused should NOT count as active duration
    // Resume via voice requires ConfirmationGate
    const resumeBlocked = executor.execute('resume_workout', { user_confirmed: true });
    expect(resumeBlocked.success).toBe(false);
    gate.evaluateUserTranscript('yes go ahead', true, now + 100);
    now += 200;
    const resumed = executor.execute('resume_workout', { user_confirmed: true });
    expect(resumed.success).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');
    expect(useAppStore.getState().workout.completedReps).toBe(3);

    const ctx = extractWorkoutContext(useAppStore.getState(), now);
    expect(ctx.sessionDurationSec).toBe(10);

    // Manual pause + manual resume parity preserves reps cleanly
    expect(runManualPauseWorkout('manual check', { now: () => now }).ok).toBe(true);
    expect(runManualResumeWorkout({ now: () => now + 500 }).ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');
    expect(useAppStore.getState().workout.completedReps).toBe(3);
  });

  it('5–7. connects CV squat reps to workout state and prevents counting when paused/resting/tracking-lost', () => {
    const squatEngine = new SquatEngine();
    const coachingEngine = new CoachingDecisionEngine();
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().setPoseEngine({ modelStatus: 'ready', delegate: 'GPU' });
    const sessionId = useAppStore.getState().startWorkoutSession(1000);

    // Calibration (standing frames) + 1 valid squat cycle
    let ts = 1000;
    for (let i = 0; i < 6; i++) {
      squatEngine.processFrame(makeSyntheticSquatFrame(ts, 172, 0), 16 / 9);
      ts += 150;
    }
    for (const [angle, drop] of [
      [140, 0.04],
      [115, 0.1],
      [90, 0.15],
      [90, 0.15],
      [90, 0.15],
      [90, 0.15],
      [125, 0.08],
      [168, 0],
      [172, 0],
      [172, 0],
      [172, 0],
      [172, 0],
    ] as const) {
      squatEngine.processFrame(makeSyntheticSquatFrame(ts, angle, drop), 16 / 9);
      ts += 220;
    }
    const snapAfterRep = squatEngine.getSnapshot();
    useAppStore.getState().setSquatSnapshot(snapAfterRep);
    expect(snapAfterRep.validReps).toBe(1);
    expect(useAppStore.getState().workout.completedReps).toBe(1);

    // Tracking loss triggers unstable_tracking coaching event and prevents rep counting
    const lostSnap = squatEngine.processFrame(makeSyntheticSquatFrame(ts + 500, 170, 0, false), 16 / 9);
    expect(lostSnap.validReps).toBe(1);
    const coachLoss = coachingEngine.evaluate({
      sessionId,
      workoutStatus: useAppStore.getState().workout.status,
      timestampMs: ts + 500,
      squatSnapshot: lostSnap,
      trackingStatus: 'tracking_lost',
      confidence: 0.15,
      kneeAlignment: null,
    });
    expect(coachLoss?.type).toBe('unstable_tracking');

    // Coaching stops when workout pauses/rests/completes
    useAppStore.getState().pauseWorkoutSession(ts + 600, 'rest');
    expect(
      coachingEngine.evaluate({
        sessionId,
        workoutStatus: useAppStore.getState().workout.status,
        timestampMs: ts + 10_000,
        squatSnapshot: lostSnap,
        trackingStatus: 'tracking_lost',
        confidence: 0.15,
        kneeAlignment: null,
      }),
    ).toBeNull();
  });

  it('8–9. manages single authoritative rest timer: start, countdown, extend, skip, non-negative, no duplicate timers/resumes', () => {
    let now = 50_000;
    const storage = new InMemoryWorkoutStorageAdapter();
    const recStorage = new InMemoryRecommendationStorageAdapter();
    const gate = new ConfirmationGate(30_000);
    const executor = new ActionExecutor({
      getState: () => useAppStore.getState(),
      storage,
      recommendationStorage: recStorage,
      confirmationGate: gate,
      now: () => now,
    });

    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS.map((d) => d.name)).toEqual(
      expect.arrayContaining([...REGISTERED_TOOL_NAMES]),
    );

    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().setPoseEngine({ modelStatus: 'ready', delegate: 'CPU' });
    useAppStore.getState().startWorkoutSession(now);
    now += 5000;

    // Start rest 30s via voice
    const restStart = executor.execute('start_rest_timer', { seconds: 30, reason: 'between sets' });
    expect(restStart.success).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('resting');
    expect(useAppStore.getState().workout.restRemainingSeconds).toBe(30);

    // Duplicate rest start rejected
    const dupRest = runManualStartRest(30, { now: () => now });
    expect(dupRest.ok).toBe(false);
    expect(dupRest.code).toBe('REST_ALREADY_ACTIVE');

    // Extend rest +20s via voice
    now += 10_000; // 20s left
    const tickMid = useAppStore.getState().tickRestTimer(now);
    expect(tickMid.remainingSeconds).toBe(20);
    expect(tickMid.autoResumed).toBe(false);

    const ext = executor.execute('extend_rest_timer', { additional_seconds: 20 });
    expect(ext.success).toBe(true);
    expect(useAppStore.getState().workout.restRemainingSeconds).toBe(40);
    expect(computeRestRemainingSeconds(useAppStore.getState().restEndsAtMs, now + 999_000)).toBe(0);

    // Natural expiry auto-resumes once and increments set
    now += 41_000;
    const tickEnd = useAppStore.getState().tickRestTimer(now);
    expect(tickEnd.remainingSeconds).toBe(0);
    expect(tickEnd.autoResumed).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');
    expect(useAppStore.getState().workout.currentSet).toBe(2);

    // Second tick does NOT duplicate resume or increment set again
    const tickAgain = useAppStore.getState().tickRestTimer(now + 1000);
    expect(tickAgain.autoResumed).toBe(false);
    expect(useAppStore.getState().workout.currentSet).toBe(2);

    // Manual rest + manual skip rest
    expect(runManualStartRest(45, { now: () => now }).ok).toBe(true);
    expect(runManualExtendRest(15, { now: () => now }).ok).toBe(true);
    expect(useAppStore.getState().workout.restRemainingSeconds).toBe(60);
    expect(runManualSkipRest({ now: () => now + 2000 }).ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');
    expect(useAppStore.getState().workout.currentSet).toBe(3);
  });

  it('10–12. maintains voice/manual parity and blocks mid-workout recommendation updates cleanly', () => {
    let now = 100_000;
    const storage = new InMemoryWorkoutStorageAdapter();
    const recStorage = new InMemoryRecommendationStorageAdapter();
    const gate = new ConfirmationGate(30_000);
    const executor = new ActionExecutor({
      getState: () => useAppStore.getState(),
      storage,
      recommendationStorage: recStorage,
      confirmationGate: gate,
      now: () => now,
    });

    const profile = analyzeTrainingProfile([], new Date(now).toISOString());
    const rec = generateWorkoutRecommendation(profile, 10, undefined, new Date(now).toISOString());
    recordEvaluatedRecommendation(recStorage, rec, 0, new Date(now).toISOString());

    // Start workout -> target updates locked in both voice & UI
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().startWorkoutSession(now);

    const voiceLocked = executor.execute('approve_workout_recommendation', {
      recommendation_id: rec.recommendationId,
      user_confirmed: true,
    });
    expect(voiceLocked.success).toBe(false);
    if (!voiceLocked.success) {
      expect(voiceLocked.code).toBe('WORKOUT_ACTIVE_TARGET_LOCKED');
      expect(voiceLocked.details?.next_eligible_action).toBeDefined();
    }

    const uiLocked = approveRecommendationInUI({
      recommendation: rec,
      analyzedSessionCount: 0,
      workoutStatus: useAppStore.getState().workout.status,
      recStorage,
      applyApprovedWorkoutTarget: (r) => useAppStore.getState().applyApprovedWorkoutTarget(r),
    });
    expect(uiLocked.ok).toBe(false);
    if (!uiLocked.ok) {
      expect(uiLocked.error).toContain('WORKOUT_ACTIVE_TARGET_LOCKED');
    }

    // Pause -> recommendation becomes eligible and updates targetReps without starting a new workout
    expect(runManualPauseWorkout('check target', { now: () => now + 1000 }).ok).toBe(true);
    const uiUnlocked = approveRecommendationInUI({
      recommendation: rec,
      analyzedSessionCount: 0,
      workoutStatus: useAppStore.getState().workout.status,
      recStorage,
      applyApprovedWorkoutTarget: (r) => useAppStore.getState().applyApprovedWorkoutTarget(r),
    });
    expect(uiUnlocked.ok).toBe(true);
    expect(useAppStore.getState().workout.targetReps).toBe(rec.suggestedRepTarget);
    expect(useAppStore.getState().workout.status).toBe('paused');
  });

  it('13–17. prevents duplicate completion, classifies completed/incomplete/cancelled, updates profile, and survives reload', () => {
    const storeMap = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: (k: string, v: string) => storeMap.set(k, v),
        removeItem: (k: string) => storeMap.delete(k),
      },
    });

    const storage = new LocalStorageWorkoutAdapter();
    const recStorage = new InMemoryRecommendationStorageAdapter();

    // A) Completed session with 8 valid reps
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().startWorkoutSession(10_000);
    useAppStore.getState().setSquatSnapshot(makeSnapshotWithReps(8, 1));
    useAppStore.getState().attachCurrentSessionNote('Solid depth');

    const end1 = runManualEndWorkout({ storage, recommendationStorage: recStorage, now: () => 40_000 });
    expect(end1.ok).toBe(true);
    const endDuplicate = runManualEndWorkout({
      storage,
      recommendationStorage: recStorage,
      now: () => 41_000,
    });
    expect(endDuplicate.ok).toBe(false);
    expect(endDuplicate.code).toBe('WORKOUT_NOT_ACTIVE');

    // Idempotent helper check
    const idempotentCheck = persistCompletedSquatSession(
      storage,
      {
        sessionId: useAppStore.getState().workoutSessionId,
        squatSnapshot: useAppStore.getState().squatSnapshot,
        activeDurationMs: 30_000,
        notes: ['Solid depth'],
        lastSavedSessionId: useAppStore.getState().lastSavedSessionId,
        nowMs: 42_000,
      },
      vi.fn(),
    );
    expect(idempotentCheck.ok).toBe(true);
    if (idempotentCheck.ok) expect(idempotentCheck.alreadySaved).toBe(true);

    // B) 0-rep ended session -> classified as 'incomplete'
    useAppStore.getState().resetSquatSession(50_000);
    useAppStore.getState().startWorkoutSession(50_000);
    const endZero = runManualEndWorkout({ storage, recommendationStorage: recStorage, now: () => 55_000 });
    expect(endZero.ok).toBe(true);
    expect(useAppStore.getState().lastCompletionOutcome?.status).toBe('incomplete');
    expect(classifyWorkoutSessionStatus(0, false)).toBe('incomplete');

    // C) Cancelled session -> classified as 'cancelled'
    useAppStore.getState().resetSquatSession(60_000);
    useAppStore.getState().startWorkoutSession(60_000);
    useAppStore.getState().setSquatSnapshot(makeSnapshotWithReps(2));
    const cancelled = runManualCancelWorkout('felt tired', {
      storage,
      recommendationStorage: recStorage,
      now: () => 70_000,
    });
    expect(cancelled.ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('cancelled');
    expect(useAppStore.getState().lastCompletionOutcome?.status).toBe('cancelled');

    // Reload persistence check from LocalStorageWorkoutAdapter
    const reloadedStorage = new LocalStorageWorkoutAdapter();
    const persisted = reloadedStorage.loadSessions();
    expect(persisted).toHaveLength(3);
    expect(persisted.map((s) => s.status).sort()).toEqual(['cancelled', 'completed', 'incomplete']);

    const completedOnly = persisted.find((s) => s.status === 'completed')!;
    expect(completedOnly.validReps).toBe(8);
    expect(completedOnly.repDurationsMs).toHaveLength(8);
    expect(completedOnly.targetReps).toBe(10);

    // Training profile analyzes ONLY eligible completed sessions (1 completed, 1 incomplete, 1 cancelled)
    const profile = analyzeTrainingProfile(persisted, '2026-12-11T12:00:00.000Z');
    expect(profile.overview.totalCompletedWorkouts).toBe(1);
    expect(profile.overview.totalIncompleteWorkouts).toBe(1);
    expect(profile.overview.totalCancelledWorkouts).toBe(1);
    expect(profile.droppedCorruptedCount).toBe(0);
    expect(profile.overview.totalValidRepetitions).toBe(8);

    // Target reps & recommendations survive reload keys cleanly
    expect(TARGET_REPS_STORAGE_KEY).toBe('formos.target_reps.v1');
    expect(RECOMMENDATION_STORAGE_KEY).toBe('formos.recommendations.v1');
    expect(loadTargetRepsPreference()).toBe(10);
  });

  it('18. handles Gemini Live disconnection mid-workout cleanly without disrupting local tracking or workout persistence', async () => {
    const sentCues: unknown[] = [];
    const dispatcher = new VoiceCoachingDispatcher({
      sendCue: (cue) => {
        sentCues.push(cue);
        return true;
      },
    });

    const mockWs: VoiceWebSocketLike = {
      readyState: 1,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send: () => undefined,
      close: () => {
        mockWs.readyState = 3;
      },
    };
    const mockAudio: VoiceAudioIO = {
      requestAndPrepare: async () => undefined,
      startCapture: async () => undefined,
      enqueuePlayback: () => undefined,
      clearPlayback: () => undefined,
      setPlaybackChangeHandler: () => undefined,
      stop: async () => undefined,
    };

    let voiceState = 'disconnected';
    const manager = new VoiceSessionManager(
      {
        onStateChange: (s) => {
          voiceState = s;
        },
        onErrorChange: () => undefined,
        onTranscriptUpdate: () => undefined,
      },
      { createWebSocket: () => mockWs, createAudioIO: () => mockAudio },
    );

    const p = manager.connect();
    await vi.waitFor(() => expect(mockWs.onmessage).not.toBeNull());
    mockWs.onopen?.();
    mockWs.onmessage?.({ data: JSON.stringify({ type: 'status', state: 'connected' }) });
    await p;
    expect(voiceState).toBe('listening');

    useAppStore.getState().setCameraStatus('active');
    const sessionId = useAppStore.getState().startWorkoutSession(1000);
    dispatcher.syncLifecycle({
      sessionId,
      workoutStatus: 'active',
      spokenCoachingEnabled: true,
      voiceStatus: 'listening',
    });

    // Simulate unexpected upstream WS disconnect mid-workout -> transitions voice to 'error'
    mockWs.onclose?.({ code: 1006, reason: 'Network drop' });
    expect(voiceState).toBe('error');
    dispatcher.syncLifecycle({ voiceStatus: 'error' });

    // Local squat counting & persistence still work offline
    useAppStore.getState().setSquatSnapshot(makeSnapshotWithReps(5));
    const storage = new InMemoryWorkoutStorageAdapter();
    const recStorage = new InMemoryRecommendationStorageAdapter();
    const ended = runManualEndWorkout({ storage, recommendationStorage: recStorage, now: () => 20_000 });
    expect(ended.ok).toBe(true);
    expect(storage.loadSessions()).toHaveLength(1);
    expect(storage.loadSessions()[0].validReps).toBe(5);
    expect(sentCues).toHaveLength(0);
  });
});
