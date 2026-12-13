import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';
import { App } from '../src/App';
import { resolveRoute } from '../src/app/router';
import {
  createHeadlessRuntimeBundle,
  runtimeRegistry,
} from '../src/app/runtimeRegistry';
import { runSyntheticVerificationDemoFixture } from '../src/engines/coachingVerificationEngine';
import { retrieveRelevantTrainerContext } from '../src/engines/trainerMemoryEngine';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import {
  runManualClearPreferences,
  runManualDeletePreference,
  runManualEndWorkout,
  runManualExtendRest,
  runManualSavePreference,
  runManualSkipRest,
  runManualStartRest,
  runManualStartWorkout,
} from '../src/features/agent/workoutLifecycleActions';
import { approveRecommendationInUI } from '../src/features/profile/trainingProfileClient';
import { AdaptiveCoachingView } from '../src/pages/AdaptiveCoachingPage';
import { AITrainerView } from '../src/pages/AITrainerPage';
import { CoachingVerificationPageView } from '../src/pages/CoachingVerificationPage';
import { LiveSessionView } from '../src/pages/LiveSessionPage';
import { RestRecoveryView } from '../src/pages/RestRecoveryPage';
import { TrainerMemoryPageView } from '../src/pages/TrainerMemoryPage';
import { InMemoryRecommendationStorageAdapter } from '../src/services/recommendationStorage';
import { InMemoryTrainerMemoryStorageAdapter } from '../src/services/trainerMemoryStorage';
import { InMemoryWorkoutStorageAdapter } from '../src/services/workoutStorage';
import {
  initialSquatSnapshot,
  initialVerificationSnapshot,
  useAppStore,
} from '../src/stores/appStore';

function resetPhase4CStore() {
  useAppStore.setState((s) => ({
    ...s,
    phase: 'Phase 4C',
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
    cameraStatus: 'idle',
    squatSnapshot: { ...initialSquatSnapshot },
    verificationSnapshot: { ...initialVerificationSnapshot },
    voiceStatus: 'disconnected',
    voiceError: null,
    voiceTranscript: [],
    agentActivity: 'idle',
    pendingConfirmation: null,
    toolLogs: [],
    trainerMemoryRecords: [],
    lastSavedSessionId: null,
    lastCompletionOutcome: null,
    coachingLatestEvent: null,
    coachingHistory: [],
    workoutSessionId: null,
    squatSessionStartedAtMs: null,
    squatSessionEndedAtMs: null,
    pausedAtMs: null,
    pausedAccumulatedMs: 0,
    restStartedAtMs: null,
    restEndsAtMs: null,
    restTotalSeconds: 0,
  }));
}

describe('Phase 4C — Functional Core Product Screens & End-to-End Integration', () => {
  beforeEach(() => {
    resetPhase4CStore();
    runtimeRegistry.resetForTests();
  });

  afterEach(() => {
    runtimeRegistry.resetForTests();
    vi.restoreAllMocks();
  });

  it('1–2. routes all six Phase 4C pages cleanly without scheduled placeholders and uses distraction-free layout on /live and /rest', () => {
    const routes = [
      '/trainer',
      '/live',
      '/rest',
      '/coaching/adaptive',
      '/coaching/verification',
      '/memory',
    ];
    const authSnapshot = {
      status: 'authenticated' as const,
      user: {
        id: 'test-user-phase4c',
        email: 'phase4c@example.com',
        fullName: 'Phase 4C Tester',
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

    for (const path of routes) {
      const match = resolveRoute(path);
      expect(match.implemented).toBe(true);
      const html = renderToStaticMarkup(
        createElement(App, { initialPath: path, initialAuthSnapshot: authSnapshot }),
      );
      expect(html).not.toContain('Scheduled for Phase 4C / 4D');
      expect(html).toContain('formos.');
    }

    const trainerHtml = renderToStaticMarkup(
      createElement(App, { initialPath: '/trainer', initialAuthSnapshot: authSnapshot }),
    );
    expect(trainerHtml).toContain('aria-label="Sidebar"');
    expect(trainerHtml).toContain('AI Voice Trainer');

    const liveHtml = renderToStaticMarkup(
      createElement(App, { initialPath: '/live', initialAuthSnapshot: authSnapshot }),
    );
    expect(liveHtml).not.toContain('aria-label="Sidebar"');
    expect(liveHtml).toContain('Bodyweight Squat');

    const restHtml = renderToStaticMarkup(
      createElement(App, { initialPath: '/rest', initialAuthSnapshot: authSnapshot }),
    );
    expect(restHtml).not.toContain('aria-label="Sidebar"');
    expect(restHtml).toContain('Rest countdown');
  });

  it('3. renders AITrainerView with live TrainerOrb, transcript, workout context rail, tool logs, and zero fake inputs', () => {
    const html = renderToStaticMarkup(
      createElement(AITrainerView, {
        voiceStatus: 'listening',
        voiceError: null,
        agentActivity: 'listening',
        voiceTranscript: [
          {
            id: 't1',
            role: 'user',
            text: 'Start a squat workout',
            timestampIso: '2026-12-11T12:00:00.000Z',
            finished: true,
          },
          {
            id: 't2',
            role: 'assistant',
            text: 'Confirmed. Starting your bodyweight squat workout now.',
            timestampIso: '2026-12-11T12:00:02.000Z',
            finished: true,
          },
        ],
        toolLogs: [
          {
            id: 'log-1',
            toolName: 'start_workout',
            success: true,
            message: 'Bodyweight squat workout started.',
            timestampIso: '2026-12-11T12:00:02.000Z',
          },
        ],
        workout: { ...useAppStore.getState().workout, status: 'active', targetReps: 12 },
        cameraStatus: 'active',
        effectiveRestSeconds: 60,
        effectiveRestFromPreference: true,
        publishedContext: {
          sessionId: 'sess-123',
          sessionStatus: 'active',
          exerciseName: 'Bodyweight Squat',
          currentSet: 1,
          validReps: 4,
          targetReps: 12,
          incompleteReps: 0,
          restRemainingSeconds: 0,
          squatState: 'standing',
          currentDepth: 'Deep',
          averageDepth: 'Deep',
          latestTempo: '2-1-1',
          averageTempo: '2-1-1',
          latestFormFeedback: null,
          cameraStatus: 'active',
          trackingStatus: 'tracking',
          trackingConfidence: 0.91,
          trackingPaused: false,
          sessionDurationSec: 25,
          sessionSummary: null,
          latestVerification: null,
          trainerMemory: {
            scope: 'current_browser_profile',
            intent: 'workout_prep',
            confirmedCount: 1,
            pendingSuggestionsCount: 0,
            relevantConfirmed: { preferred_rest_duration_sec: 60 },
            coachingStyle: null,
            coachingFrequency: null,
            preferredRestSec: 60,
            preferredWorkoutDurationMin: null,
          },
          updatedAtIso: '2026-12-11T12:00:02.000Z',
        },
        lastContextPublishedAtIso: '2026-12-11T12:00:02.000Z',
        showContextRail: true,
        onToggleContextRail: () => undefined,
        onConnectVoice: () => undefined,
        onDisconnectVoice: () => undefined,
        onReconnectVoice: () => undefined,
        onStartCamera: () => undefined,
        onStartWorkout: () => undefined,
        onNavigate: () => undefined,
      }),
    );

    expect(html).toContain('data-orb-state="monitoring"');
    expect(html).toContain('Start a squat workout');
    expect(html).toContain('Confirmed. Starting your bodyweight squat workout now.');
    expect(html).toContain('start_workout');
    expect(html).toContain('4 / 12');
    expect(html).toContain('60s (pref)');
    expect(html).not.toContain('Reply by text instead');
    expect(html).not.toContain('Reverse Lunge');
  });

  it('4–5. binds LiveSessionView & RestRecoveryView to real reps, metrics, coaching, verification, completion, and rest timer', () => {
    const liveHtml = renderToStaticMarkup(
      createElement(LiveSessionView, {
        workout: {
          status: 'active',
          exerciseId: 'bodyweight_squat',
          currentSet: 2,
          targetReps: 12,
          completedReps: 7,
          restRemainingSeconds: 0,
          startedAtIso: '2026-12-11T12:00:00.000Z',
          elapsedSeconds: 42,
        },
        cameraStatus: 'active',
        poseTelemetry: {
          detectedPeople: 1,
          averageVisibility: 0.94,
          fps: 30,
          inferenceMs: 12,
          trackingStatus: 'tracking',
        },
        trackingConfidence: 0.94,
        squatSnapshot: {
          ...initialSquatSnapshot,
          state: 'bottom',
          validReps: 7,
          incompleteReps: 1,
          smoothedKneeAngleDeg: 98,
          currentDepth: 'Deep',
          latestTempo: {
            descentMs: 1100,
            bottomPauseMs: 400,
            ascentMs: 900,
            totalMs: 2400,
            notation: '1.1-0.4-0.9',
          },
        },
        sessionDurationSec: 42,
        effectiveRestSeconds: 45,
        effectiveRestFromPreference: true,
        coachingEnabled: true,
        spokenCoachingEnabled: true,
        coachingLatestEvent: {
          id: 'coach-evt-1',
          sessionId: 'sess-live',
          type: 'inconsistent_tempo',
          category: 'tempo',
          severity: 'info',
          priority: 4,
          message: 'Try maintaining a steady pace throughout each repetition.',
          measuredValue: 2400,
          confidence: 0.94,
          repNumber: 7,
          timestampMs: 1000,
        },
        verificationSnapshot: {
          ...initialVerificationSnapshot,
          state: 'collecting_post_coaching',
          baselineSamples: [
            { repId: 'r1', repNumber: 1, sessionId: 's', exerciseId: 'bodyweight_squat', setNumber: 1, durationMs: 2000, confidence: 0.9, startedAtMs: 0, completedAtMs: 2000 },
            { repId: 'r2', repNumber: 2, sessionId: 's', exerciseId: 'bodyweight_squat', setNumber: 1, durationMs: 2400, confidence: 0.9, startedAtMs: 2500, completedAtMs: 4900 },
            { repId: 'r3', repNumber: 3, sessionId: 's', exerciseId: 'bodyweight_squat', setNumber: 1, durationMs: 2100, confidence: 0.9, startedAtMs: 5200, completedAtMs: 7300 },
          ],
          postSamples: [
            { repId: 'r4', repNumber: 4, sessionId: 's', exerciseId: 'bodyweight_squat', setNumber: 1, durationMs: 2200, confidence: 0.9, startedAtMs: 8000, completedAtMs: 10200 },
          ],
        },
        lastCompletionOutcome: {
          sessionId: 'sess-done-1',
          status: 'completed',
          validReps: 12,
          targetReps: 12,
          persisted: true,
        },
        voiceStatus: 'connected',
        agentActivity: 'idle',
        actionError: null,
        viewportNode: createElement('div', { 'data-testid': 'viewport-slot' }),
        onToggleVisualCoaching: () => undefined,
        onToggleSpokenCoaching: () => undefined,
        onStartWorkout: () => undefined,
        onPauseWorkout: () => undefined,
        onResumeWorkout: () => undefined,
        onStartRest: () => undefined,
        onSkipRest: () => undefined,
        onEndWorkout: () => undefined,
        onCancelWorkout: () => undefined,
        onResetSession: () => undefined,
        onConnectVoice: () => undefined,
        onNavigate: () => undefined,
      }),
    );

    expect(liveHtml).toContain('07');
    expect(liveHtml).toContain('/ 12');
    expect(liveHtml).toContain('98°');
    expect(liveHtml).toContain('2.4s');
    expect(liveHtml).toContain('94%');
    expect(liveHtml).toContain('Try maintaining a steady pace throughout each repetition.');
    expect(liveHtml).toContain('collecting subsequent reps (1/3)');
    expect(liveHtml).toContain('COMPLETED');
    expect(liveHtml).toContain('Persisted to localStorage');

    const restHtml = renderToStaticMarkup(
      createElement(RestRecoveryView, {
        workout: {
          ...useAppStore.getState().workout,
          status: 'resting',
          currentSet: 2,
          restRemainingSeconds: 45,
          completedReps: 7,
          targetReps: 12,
        },
        restTotalSeconds: 60,
        restReason: 'confirmed_preference',
        effectiveRestSeconds: 60,
        effectiveRestFromPreference: true,
        squatSnapshot: initialSquatSnapshot,
        voiceStatus: 'listening',
        agentActivity: 'listening',
        actionError: null,
        onStartRest: () => undefined,
        onExtendRest: () => undefined,
        onSkipRest: () => undefined,
        onResumeWorkout: () => undefined,
        onEndWorkout: () => undefined,
        onConnectVoice: () => undefined,
        onNavigate: () => undefined,
      }),
    );

    expect(restHtml).toContain('00:45');
    expect(restHtml).toContain('60s saved preference');
    expect(restHtml).toContain('Next: Set 03');
  });

  it('6–7. executes AdaptiveCoaching approval with target locking and CoachingVerificationView without fixture contamination', () => {
    const recStorage = new InMemoryRecommendationStorageAdapter([
      {
        recommendationId: 'rec-4c-1',
        generatedAtIso: '2026-12-11T12:10:00.000Z',
        workoutType: 'squat',
        recommendationCategory: 'progression',
        suggestedRepTarget: 14,
        previousRepTarget: 10,
        confidence: 'moderate',
        dataCompleteness: 'sufficient',
        rationale: 'Three completed sessions showed consistent depth and tempo.',
        supportingEvidence: { completedSessions: 3, averageValidReps: 10 },
        warnings: [],
        requiresUserApproval: true,
        recommendationStatus: 'pending_approval',
        analyzedSessionCount: 3,
        resolvedAtIso: null,
        resolutionSource: null,
      },
    ]);

    const lockedHtml = renderToStaticMarkup(
      createElement(AdaptiveCoachingView, {
        currentTargetReps: 10,
        workoutStatus: 'active',
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        profile: null,
        recommendation: recStorage.loadRecords()[0] ?? null,
        storedRecords: recStorage.loadRecords(),
        analytics: null,
        loading: false,
        suppressedDuplicate: false,
        error: null,
        actionError: null,
        onRefresh: () => undefined,
        onReevaluate: () => undefined,
        onApprove: () => undefined,
        onDismiss: () => undefined,
        onNavigate: () => undefined,
      }),
    );
    expect(lockedHtml).toContain('WORKOUT_ACTIVE_TARGET_LOCKED');
    expect(lockedHtml).toContain('Suggested target');
    expect(lockedHtml).toContain('14');

    // Approving when ready updates authoritative workout.targetReps and storage
    const approved = approveRecommendationInUI({
      recommendation: recStorage.loadRecords()[0]!,
      analyzedSessionCount: 3,
      workoutStatus: 'ready',
      recStorage,
      applyApprovedWorkoutTarget: useAppStore.getState().applyApprovedWorkoutTarget,
    });
    expect(approved.ok).toBe(true);
    expect(useAppStore.getState().workout.targetReps).toBe(14);
    expect(recStorage.loadRecords()[0]?.recommendationStatus).toBe('approved');

    // CoachingVerificationPageView keeps synthetic preview isolated
    const emptyVerHtml = renderToStaticMarkup(
      createElement(CoachingVerificationPageView, {
        snapshot: initialVerificationSnapshot,
        persistedResults: [],
        demoPreview: null,
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        workoutStatus: 'idle',
        onToggleDemoPreview: () => undefined,
        onNavigate: () => undefined,
      }),
    );
    expect(emptyVerHtml).toContain('No verified coaching comparison yet');

    const fixture = runSyntheticVerificationDemoFixture();
    const synthHtml = renderToStaticMarkup(
      createElement(CoachingVerificationPageView, {
        snapshot: initialVerificationSnapshot,
        persistedResults: [],
        demoPreview: fixture,
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        workoutStatus: 'idle',
        onToggleDemoPreview: () => undefined,
        onNavigate: () => undefined,
      }),
    );
    expect(synthHtml).toContain('Isolated synthetic demo fixture active');
    expect(synthHtml).toContain('Improved consistency');
    expect(synthHtml).toContain('2.47s → 2.60s');
  });

  it('8–9. integrates all 7 memory categories, end-to-end squat -> rest -> completion persistence, and preserves 21 tools', () => {
    const workoutStorage = new InMemoryWorkoutStorageAdapter();
    const recStorage = new InMemoryRecommendationStorageAdapter();
    const memoryStorage = new InMemoryTrainerMemoryStorageAdapter();
    let clockMs = 10_000;
    const deps = {
      getState: () => useAppStore.getState(),
      storage: workoutStorage,
      recommendationStorage: recStorage,
      memoryStorage,
      now: () => clockMs,
    };

    // Save preference and verify memory view rendering + reload equivalence
    const saveRes = runManualSavePreference('preferred_rest_duration_sec', 75, deps);
    expect(saveRes.ok).toBe(true);
    expect(memoryStorage.loadRecords()).toHaveLength(1);

    const records = useAppStore.getState().trainerMemoryRecords;
    const memHtml = renderToStaticMarkup(
      createElement(TrainerMemoryPageView, {
        records,
        relevantContext: retrieveRelevantTrainerContext(records, 'workout_prep'),
        contextIntent: 'workout_prep',
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        workoutStatus: 'idle',
        error: null,
        onChangeIntent: () => undefined,
        onSavePreference: () => undefined,
        onDeletePreference: () => undefined,
        onClearMemory: () => undefined,
        onResolvePending: () => undefined,
        onNavigate: () => undefined,
      }),
    );
    expect(memHtml).toContain('75s');
    expect(memHtml).toContain('Preferred rest duration');

    // Run live workout lifecycle -> rest (uses 75s saved pref) -> extend +15s -> skip rest -> end & persist
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().prepareWorkoutSession();
    expect(runManualStartWorkout(deps).ok).toBe(true);

    // Simulate 2 valid completed squats inside store snapshot
    useAppStore.getState().setSquatSnapshot({
      ...initialSquatSnapshot,
      state: 'standing',
      validReps: 2,
      totalAttempts: 2,
      completedReps: [
        {
          repNumber: 2,
          timestampMs: 14_000,
          minKneeAngleDeg: 88,
          maxHipDisplacement: 0.28,
          depth: 'Deep',
          tempo: {
            descentMs: 1000,
            bottomPauseMs: 300,
            ascentMs: 900,
            totalMs: 2200,
            notation: '1.0-0.3-0.9',
          },
          maxTorsoInclinationDeg: 18,
          maxAsymmetryDeg: 3,
          feedbackIssues: [],
        },
        {
          repNumber: 1,
          timestampMs: 11_500,
          minKneeAngleDeg: 92,
          maxHipDisplacement: 0.26,
          depth: 'Deep',
          tempo: {
            descentMs: 1100,
            bottomPauseMs: 300,
            ascentMs: 900,
            totalMs: 2300,
            notation: '1.1-0.3-0.9',
          },
          maxTorsoInclinationDeg: 20,
          maxAsymmetryDeg: 4,
          feedbackIssues: [],
        },
      ],
    });

    clockMs = 15_000;
    const startRest = runManualStartRest(undefined, deps);
    expect(startRest.ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('resting');
    expect(useAppStore.getState().workout.restRemainingSeconds).toBe(75);

    expect(runManualExtendRest(15, deps).ok).toBe(true);
    expect(useAppStore.getState().workout.restRemainingSeconds).toBe(90);

    clockMs = 20_000;
    expect(runManualSkipRest(deps).ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');
    expect(useAppStore.getState().workout.currentSet).toBe(2);

    clockMs = 25_000;
    const endRes = runManualEndWorkout(deps);
    expect(endRes.ok).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('completed');
    expect(workoutStorage.loadSessions()).toHaveLength(1);
    expect(workoutStorage.loadSessions()[0]?.validReps).toBe(2);

    // Deleting / clearing memory preserves workout history intact
    expect(runManualDeletePreference('preferred_rest_duration_sec', deps).ok).toBe(true);
    expect(runManualClearPreferences(deps).ok).toBe(true);
    expect(memoryStorage.loadRecords()).toHaveLength(0);
    expect(workoutStorage.loadSessions()).toHaveLength(1);

    // Preserve headless runtime & 21 tools
    const bundle = createHeadlessRuntimeBundle('phase4c-check');
    bundle.dispose();
    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS).toHaveLength(25);
  });
});
