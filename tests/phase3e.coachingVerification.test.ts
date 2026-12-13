import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoachingDecisionEvent } from '../src/engines/coachingTypes';
import {
  classifyTempoVerificationOutcome,
  CoachingVerificationEngine,
  computeTempoSummaryStats,
  runSyntheticVerificationDemoFixture,
} from '../src/engines/coachingVerificationEngine';
import type {
  CoachingDeliveryRecord,
  VerificationRepSample,
} from '../src/engines/coachingVerificationTypes';
import { ActionExecutor } from '../src/features/agent/actionExecutor';
import { ConfirmationGate } from '../src/features/agent/confirmationGate';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import { extractWorkoutContext } from '../src/features/agent/workoutContext';
import { runManualEndWorkout } from '../src/features/agent/workoutLifecycleActions';
import { CoachingVerificationView } from '../src/features/coaching/CoachingVerificationPanel';
import {
  InMemoryRecommendationStorageAdapter,
} from '../src/services/recommendationStorage';
import {
  LocalStorageWorkoutAdapter,
  persistCompletedSquatSession,
} from '../src/services/workoutStorage';
import { initialSquatSnapshot, useAppStore } from '../src/stores/appStore';
import { formatWorkoutContextInstruction, FORMOS_SYSTEM_INSTRUCTION } from '../server/voiceConfig';
import { parseClientVoiceMessage } from '../server/voiceProtocol';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';

const SESSION_ID = 'sess-3e-1';
const EXERCISE_ID = 'bodyweight_squat';

function makeRep(
  repNumber: number,
  durationMs: number,
  startedAtMs: number,
  overrides: Partial<VerificationRepSample> = {},
): VerificationRepSample {
  return {
    repId: `${SESSION_ID}:rep:${repNumber}`,
    repNumber,
    sessionId: SESSION_ID,
    exerciseId: EXERCISE_ID,
    setNumber: 1,
    durationMs,
    confidence: 0.94,
    startedAtMs,
    completedAtMs: startedAtMs + durationMs,
    ...overrides,
  };
}

function makeTempoEvent(
  id = 'coach-tempo-1',
  timestampMs = 20_000,
  overrides: Partial<CoachingDecisionEvent> = {},
): CoachingDecisionEvent {
  return {
    id,
    type: 'inconsistent_tempo',
    category: 'tempo',
    severity: 'info',
    priority: 4,
    timestampMs,
    message: 'Try maintaining a steady pace throughout each repetition.',
    measuredValue: 0.31,
    confidence: 0.94,
    repNumber: 3,
    sessionId: SESSION_ID,
    ...overrides,
  };
}

function makeDelivery(
  eventId = 'coach-tempo-1',
  timestampMs = 20_000,
  overrides: Partial<CoachingDeliveryRecord> = {},
): CoachingDeliveryRecord {
  return {
    eventId,
    stage: 'visual_presented',
    channel: 'visual',
    timestampMs,
    ...overrides,
  };
}

function syncActive(engine: CoachingVerificationEngine, ts = 1000, setNumber = 1): void {
  engine.syncWorkoutLifecycle({
    sessionId: SESSION_ID,
    exerciseId: EXERCISE_ID,
    setNumber,
    workoutStatus: 'active',
    trackingStatus: 'tracking',
    timestampMs: ts,
  });
}

describe('Phase 3E — Deterministic Coaching Verification Engine', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    useAppStore.getState().setCameraStatus('idle');
    useAppStore.getState().resetSquatSession(1000);
  });

  it('1–2. collects baseline samples and finalizes insufficient_data when fewer than 3 precede coaching', () => {
    const engine = new CoachingVerificationEngine();
    syncActive(engine, 1000);

    expect(engine.recordValidRepetition(makeRep(1, 2200, 1200)).accepted).toBe(true);
    expect(engine.recordValidRepetition(makeRep(2, 2400, 4000)).accepted).toBe(true);
    expect(engine.getSnapshot().baselineSamples).toHaveLength(2);
    expect(engine.getSnapshot().state).toBe('collecting_baseline');

    const res = engine.recordCoachingEventPresented(
      makeTempoEvent('c-insuff', 7000),
      makeDelivery('c-insuff', 7000),
      7000,
    );
    expect(res.initiated).toBe(false);
    expect(res.result?.outcome).toBe('insufficient_data');
    expect(res.result?.dataSufficiency).toBe('insufficient');
    expect(res.result?.baselineMeasurementsMs).toEqual([2200, 2400]);
  });

  it('3–5. accepts eligible tempo events only when presented/played and rejects ineligible or queued-only events', () => {
    const engine = new CoachingVerificationEngine();
    syncActive(engine, 1000);

    engine.recordValidRepetition(makeRep(1, 1800, 1200));
    engine.recordValidRepetition(makeRep(2, 3400, 3500));
    engine.recordValidRepetition(makeRep(3, 2200, 7500));
    expect(engine.getSnapshot().state).toBe('awaiting_coaching_delivery');

    // Ineligible coaching events (tracking loss, posture warning, reinforcement) rejected
    const torsoEvent = makeTempoEvent('c-torso', 10_000, {
      type: 'excessive_torso_lean',
      category: 'form_correction',
    });
    expect(engine.recordCoachingEventPresented(torsoEvent, makeDelivery('c-torso', 10_000)).initiated).toBe(false);

    const trackingEvent = makeTempoEvent('c-track', 10_100, {
      type: 'unstable_tracking',
      category: 'tracking',
    });
    expect(engine.recordCoachingEventPresented(trackingEvent, makeDelivery('c-track', 10_100)).initiated).toBe(false);

    // Eligible event with 'generated' or 'voice_queued' stage (not actually presented) rejected
    expect(
      engine.recordCoachingEventPresented(
        makeTempoEvent('c-queued', 10_200),
        makeDelivery('c-queued', 10_200, { stage: 'voice_queued', channel: 'voice' }),
      ).initiated,
    ).toBe(false);

    // Eligible event with visual_presented initiates verification & enforces delivery boundary
    const started = engine.recordCoachingEventPresented(
      makeTempoEvent('c-valid', 12_000),
      makeDelivery('c-valid', 12_000),
      12_000,
    );
    expect(started.initiated).toBe(true);
    expect(engine.getSnapshot().state).toBe('collecting_post_coaching');

    // Rep that started BEFORE boundary (11_500 < 12_000) is excluded!
    const overlapping = engine.recordValidRepetition(makeRep(4, 2000, 11_500));
    expect(overlapping.accepted).toBe(false);
    expect(engine.getSnapshot().postSamples).toHaveLength(0);
  });

  it('6–10. computes exact mean, population std dev, range, and classifies improved consistency using Section 14 fixture', () => {
    const result = runSyntheticVerificationDemoFixture();

    expect(result.baselineMeasurementsMs).toEqual([1800, 3400, 2200]);
    expect(result.postCoachingMeasurementsMs).toEqual([2500, 2700, 2600]);
    expect(result.baselineStats?.sampleCount).toBe(3);
    expect(result.baselineStats?.meanMs).toBeCloseTo(2466.67, 2);
    expect(result.baselineStats?.populationStdDevMs).toBeCloseTo(679.87, 2);
    expect(result.baselineStats?.rangeMs).toBe(1600);

    expect(result.postCoachingStats?.sampleCount).toBe(3);
    expect(result.postCoachingStats?.meanMs).toBe(2600);
    expect(result.postCoachingStats?.populationStdDevMs).toBeCloseTo(81.65, 2);
    expect(result.postCoachingStats?.rangeMs).toBe(200);

    expect(result.outcome).toBe('improved_consistency');
    expect(result.dataSufficiency).toBe('sufficient');
    expect(result.absoluteStdDevChangeMs).toBeCloseTo(598.22, 1);
    expect(result.percentageStdDevReduction).toBeCloseTo(87.99, 1);
    expect(result.explanation).toContain('Observed improvement in repetition tempo consistency');
    expect(result.explanation).not.toContain('proved your exercise form improved');
  });

  it('11–14. classifies unchanged, worsened, zero baseline variability, and rejects invalid durations', () => {
    const baseStats = computeTempoSummaryStats([2000, 2600, 2300])!;
    const sameStats = computeTempoSummaryStats([2050, 2550, 2300])!;
    const worseStats = computeTempoSummaryStats([1500, 3500, 2500])!;

    const unchanged = classifyTempoVerificationOutcome(baseStats, sameStats);
    expect(unchanged.outcome).toBe('no_meaningful_change');

    const worsened = classifyTempoVerificationOutcome(baseStats, worseStats);
    expect(worsened.outcome).toBe('worsened_consistency');

    // Zero baseline variability never divides by zero
    const zeroVar = computeTempoSummaryStats([2500, 2500, 2500])!;
    expect(zeroVar.populationStdDevMs).toBe(0);
    const zeroToZero = classifyTempoVerificationOutcome(zeroVar, zeroVar);
    expect(zeroToZero.percentageStdDevReduction).toBeNull();
    expect(zeroToZero.outcome).toBe('no_meaningful_change');

    const zeroToWorse = classifyTempoVerificationOutcome(zeroVar, worseStats);
    expect(zeroToWorse.percentageStdDevReduction).toBeNull();
    expect(zeroToWorse.outcome).toBe('worsened_consistency');

    // Invalid / non-finite / negative durations rejected cleanly
    expect(computeTempoSummaryStats([])).toBeNull();
    expect(computeTempoSummaryStats([2000, -500])).toBeNull();
    expect(computeTempoSummaryStats([2000, Number.NaN])).toBeNull();
    expect(computeTempoSummaryStats([2000, 0])).toBeNull();

    const engine = new CoachingVerificationEngine();
    syncActive(engine, 1000);
    expect(engine.recordValidRepetition(makeRep(1, -100, 1000)).accepted).toBe(false);
    expect(engine.recordValidRepetition(makeRep(2, Number.POSITIVE_INFINITY, 2000)).accepted).toBe(false);
  });

  it('15–17. excludes low-confidence samples, duplicate reps, duplicate coaching events, and overlapping windows', () => {
    const engine = new CoachingVerificationEngine({ minConfidence: 0.6 });
    syncActive(engine, 1000);

    // Low confidence rejected
    expect(engine.recordValidRepetition(makeRep(1, 2000, 1200, { confidence: 0.4 })).accepted).toBe(false);

    // Valid baseline + duplicate rep ID rejected
    expect(engine.recordValidRepetition(makeRep(1, 1800, 1200)).accepted).toBe(true);
    expect(engine.recordValidRepetition(makeRep(1, 1800, 1200)).accepted).toBe(false);
    expect(engine.recordValidRepetition(makeRep(2, 3400, 3500)).accepted).toBe(true);
    expect(engine.recordValidRepetition(makeRep(3, 2200, 7500)).accepted).toBe(true);

    // Start verification
    const ev = makeTempoEvent('c-dup', 10_000);
    const first = engine.recordCoachingEventPresented(ev, makeDelivery('c-dup', 10_000), 10_000);
    expect(first.initiated).toBe(true);

    // Duplicate coaching event ID suppressed
    const dup = engine.recordCoachingEventPresented(ev, makeDelivery('c-dup', 10_500), 10_500);
    expect(dup.initiated).toBe(false);

    // Different eligible event rejected while comparison is already in progress (no overlapping windows)
    const overlap = engine.recordCoachingEventPresented(
      makeTempoEvent('c-other', 11_000),
      makeDelivery('c-other', 11_000),
      11_000,
    );
    expect(overlap.initiated).toBe(false);
  });

  it('18–21. interrupts on pause, rest, tracking loss, or set change; finalizes insufficient_data on early end; isolates sessions', () => {
    // A) Pause interrupts
    const engPause = new CoachingVerificationEngine();
    syncActive(engPause, 1000);
    engPause.recordValidRepetition(makeRep(1, 1800, 1200));
    engPause.recordValidRepetition(makeRep(2, 3400, 3500));
    engPause.recordValidRepetition(makeRep(3, 2200, 7500));
    engPause.recordCoachingEventPresented(makeTempoEvent('c-p', 10_000), makeDelivery('c-p', 10_000), 10_000);
    engPause.recordValidRepetition(makeRep(4, 2500, 10_500));
    const pausedRes = engPause.syncWorkoutLifecycle({
      sessionId: SESSION_ID,
      exerciseId: EXERCISE_ID,
      setNumber: 1,
      workoutStatus: 'paused',
      trackingStatus: 'tracking',
      timestampMs: 14_000,
    });
    expect(pausedRes?.outcome).toBe('interrupted');

    // B) Rest interrupts
    const engRest = new CoachingVerificationEngine();
    syncActive(engRest, 1000);
    engRest.recordValidRepetition(makeRep(1, 1800, 1200));
    engRest.recordValidRepetition(makeRep(2, 3400, 3500));
    engRest.recordValidRepetition(makeRep(3, 2200, 7500));
    engRest.recordCoachingEventPresented(makeTempoEvent('c-r', 10_000), makeDelivery('c-r', 10_000), 10_000);
    const restRes = engRest.syncWorkoutLifecycle({
      sessionId: SESSION_ID,
      exerciseId: EXERCISE_ID,
      setNumber: 1,
      workoutStatus: 'resting',
      trackingStatus: 'tracking',
      timestampMs: 12_000,
    });
    expect(restRes?.outcome).toBe('interrupted');

    // C) Camera tracking loss interrupts
    const engTrack = new CoachingVerificationEngine();
    syncActive(engTrack, 1000);
    engTrack.recordValidRepetition(makeRep(1, 1800, 1200));
    engTrack.recordValidRepetition(makeRep(2, 3400, 3500));
    engTrack.recordValidRepetition(makeRep(3, 2200, 7500));
    engTrack.recordCoachingEventPresented(makeTempoEvent('c-t', 10_000), makeDelivery('c-t', 10_000), 10_000);
    const trackRes = engTrack.syncWorkoutLifecycle({
      sessionId: SESSION_ID,
      exerciseId: EXERCISE_ID,
      setNumber: 1,
      workoutStatus: 'active',
      trackingStatus: 'tracking_lost',
      timestampMs: 12_000,
    });
    expect(trackRes?.outcome).toBe('interrupted');

    // D) Workout completion before 3 post samples -> insufficient_data
    const engEnd = new CoachingVerificationEngine();
    syncActive(engEnd, 1000);
    engEnd.recordValidRepetition(makeRep(1, 1800, 1200));
    engEnd.recordValidRepetition(makeRep(2, 3400, 3500));
    engEnd.recordValidRepetition(makeRep(3, 2200, 7500));
    engEnd.recordCoachingEventPresented(makeTempoEvent('c-e', 10_000), makeDelivery('c-e', 10_000), 10_000);
    engEnd.recordValidRepetition(makeRep(4, 2500, 10_500));
    const endRes = engEnd.syncWorkoutLifecycle({
      sessionId: SESSION_ID,
      exerciseId: EXERCISE_ID,
      setNumber: 1,
      workoutStatus: 'completed',
      trackingStatus: 'tracking',
      timestampMs: 15_000,
    });
    expect(endRes?.outcome).toBe('insufficient_data');

    // E) Session isolation: switching session ID resets transient buffers
    expect(engEnd.recordValidRepetition(makeRep(5, 2500, 16_000, { sessionId: 'other-sess' })).accepted).toBe(false);
    engEnd.syncWorkoutLifecycle({
      sessionId: 'other-sess',
      exerciseId: EXERCISE_ID,
      setNumber: 1,
      workoutStatus: 'active',
      trackingStatus: 'tracking',
      timestampMs: 20_000,
    });
    expect(engEnd.getSnapshot().baselineSamples).toHaveLength(0);
    expect(engEnd.getSnapshot().sessionId).toBe('other-sess');
  });

  it('22–25. persists verifications safely across reload, handles legacy/corrupted records, exposes read-only Gemini context & tool, and renders laboratory view', () => {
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
    const fixtureResult = runSyntheticVerificationDemoFixture();

    // Seed an active session with verification history in store and finalize via runManualEndWorkout
    useAppStore.getState().setCameraStatus('active');
    const sessId = useAppStore.getState().startWorkoutSession(10_000);
    useAppStore.getState().setSquatSnapshot({
      ...initialSquatSnapshot,
      state: 'standing',
      validReps: 6,
      completedReps: [1800, 3400, 2200, 2500, 2700, 2600].map((d, i) => ({
        repNumber: 6 - i,
        timestampMs: 20_000 + (6 - i) * 3000,
        minKneeAngleDeg: 90,
        maxHipDisplacement: 0.16,
        depth: 'Moderate',
        tempo: { descentMs: 1200, bottomPauseMs: 200, ascentMs: d - 1400, totalMs: d, notation: '1-0-1' },
        maxTorsoInclinationDeg: 20,
        maxAsymmetryDeg: 3,
        feedbackIssues: [],
      })),
    });
    useAppStore.getState().setVerificationSnapshot({
      state: 'verified',
      sessionId: sessId,
      exerciseId: EXERCISE_ID,
      setNumber: 1,
      baselineSamples: [],
      postSamples: [],
      activeCoachingEvent: null,
      latestResult: { ...fixtureResult, sessionId: sessId },
      history: [{ ...fixtureResult, sessionId: sessId }, { ...fixtureResult, sessionId: sessId }], // duplicate verificationId deduped
      lastInterruptionReason: null,
    });

    const ended = runManualEndWorkout({ storage, recommendationStorage: recStorage, now: () => 45_000 });
    expect(ended.ok).toBe(true);

    // Reload + backward compatibility with old session without coachingVerifications & corrupted entry
    const legacySessionRaw = {
      id: 'legacy-no-ver-1',
      timestampIso: '2026-12-01T10:00:00.000Z',
      workoutType: 'squat',
      validReps: 5,
      incompleteReps: 0,
      totalRepetitions: 5,
      durationSec: 40,
      averageTempoNotation: '1-0-1',
      averageRepDurationSec: 2.2,
      averageDepth: 'Moderate',
      feedbackFrequency: {
        excessive_torso_lean: 0,
        knee_alignment_deviation: 0,
        left_right_asymmetry: 0,
        incomplete_depth: 0,
        unstable_tracking: 0,
      },
      status: 'completed',
      notes: [],
      coachingVerifications: [{ bad: 'corrupt' }],
    };
    const rawList = JSON.parse(storeMap.get('formos.workout_sessions.v1')!) as unknown[];
    storeMap.set('formos.workout_sessions.v1', JSON.stringify([...rawList, legacySessionRaw]));

    const reloaded = new LocalStorageWorkoutAdapter().loadSessions();
    expect(reloaded).toHaveLength(2);
    expect(reloaded[0].coachingVerifications).toHaveLength(1);
    expect(reloaded[1].coachingVerifications).toBeUndefined();

    // Verify Gemini context bridge + protocol + read-only tool
    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(REGISTERED_TOOL_NAMES).toContain('get_coaching_verification');
    expect(FORMOS_FUNCTION_DECLARATIONS.some((d) => d.name === 'get_coaching_verification')).toBe(true);

    const ctx = extractWorkoutContext(useAppStore.getState(), 46_000);
    expect(ctx.latestVerification?.outcome).toBe('improved_consistency');
    const parsedProto = parseClientVoiceMessage(JSON.stringify({ type: 'workout_context', context: ctx }));
    expect(parsedProto?.type).toBe('workout_context');
    const instruction = formatWorkoutContextInstruction(FORMOS_SYSTEM_INSTRUCTION, ctx);
    expect(instruction).toContain('coaching_verification: improved_consistency');
    expect(instruction).toContain('never claim that the coaching instruction caused an improvement');

    const executor = new ActionExecutor({
      getState: () => useAppStore.getState(),
      storage: new LocalStorageWorkoutAdapter(),
      recommendationStorage: recStorage,
      confirmationGate: new ConfirmationGate(),
      now: () => 47_000,
    });
    const toolRes = executor.execute('get_coaching_verification', {});
    expect(toolRes.success).toBe(true);
    if (toolRes.success) {
      expect(toolRes.data.outcome).toBe('improved_consistency');
      expect(toolRes.data.baseline_count).toBe(3);
      expect(toolRes.data.post_count).toBe(3);
    }

    // Verify CoachingVerificationView renders cleanly without crashing
    const html = renderToStaticMarkup(
      createElement(CoachingVerificationView, {
        snapshot: useAppStore.getState().verificationSnapshot,
        persistedResults: reloaded[0].coachingVerifications ?? [],
        demoPreview: null,
        onToggleDemoPreview: () => {},
      }),
    );
    expect(html).toContain('Coaching Verification Engine (Phase 3E — Tempo Consistency)');
    expect(html).toContain('Improved consistency');

    // Also verify duplicate persistCompletedSquatSession never duplicates records
    const dupPersist = persistCompletedSquatSession(
      storage,
      {
        sessionId: sessId,
        squatSnapshot: useAppStore.getState().squatSnapshot,
        activeDurationMs: 35_000,
        notes: [],
        lastSavedSessionId: sessId,
        nowMs: 48_000,
        coachingVerifications: reloaded[0].coachingVerifications,
      },
      vi.fn(),
    );
    expect(dupPersist.ok).toBe(true);
    if (dupPersist.ok) expect(dupPersist.alreadySaved).toBe(true);
  });
});
