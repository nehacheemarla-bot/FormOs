import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import { App, AppShellRouter } from '../src/App';
import { AppRuntimeProvider, useAppRuntime } from '../src/app/AppRuntimeProvider';
import { normalizePathname, resolveRoute } from '../src/app/router';
import {
  createHeadlessRuntimeBundle,
  runtimeRegistry,
} from '../src/app/runtimeRegistry';
import { GlobalConfirmationBannerView } from '../src/components/voice/GlobalConfirmationBanner';
import { GlobalConnectionStatusView } from '../src/components/voice/GlobalConnectionStatus';
import {
  TrainerOrb,
  resolveTrainerOrbState,
} from '../src/components/voice/TrainerOrb';
import { OverviewView } from '../src/pages/OverviewPage';
import { InMemoryRecommendationStorageAdapter } from '../src/services/recommendationStorage';
import { InMemoryTrainerMemoryStorageAdapter } from '../src/services/trainerMemoryStorage';
import {
  InMemoryWorkoutStorageAdapter,
  computePersonalRecord,
} from '../src/services/workoutStorage';
import { useAppStore } from '../src/stores/appStore';

function resetStoreBaseline() {
  useAppStore.setState((s) => ({
    ...s,
    phase: 'Phase 4B',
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
    voiceStatus: 'disconnected',
    voiceError: null,
    voiceTranscript: [],
    agentActivity: 'idle',
    pendingConfirmation: null,
    trainerMemoryRecords: [],
    lastSavedSessionId: null,
    squatSessionStartedAtMs: null,
    squatSessionEndedAtMs: null,
  }));
}

describe('Phase 4B — Design System, Singleton Runtime, Router, Shell & Overview Integration', () => {
  beforeEach(() => {
    resetStoreBaseline();
    runtimeRegistry.resetForTests();
  });

  afterEach(() => {
    runtimeRegistry.resetForTests();
    vi.restoreAllMocks();
  });

  it('1–5. resolves router initialization, Landing, Overview, Diagnostics, normalized URLs, and unknown routes cleanly', () => {
    expect(resolveRoute('/').routeId).toBe('landing');
    expect(resolveRoute('/overview/').routeId).toBe('overview');
    expect(resolveRoute('/overview?tab=summary').routeId).toBe('overview');
    expect(resolveRoute('/diagnostics').routeId).toBe('diagnostics');
    expect(resolveRoute('/diagnostics').implementedInPhase4B).toBe(true);
    expect(resolveRoute('/trainer').implementedInPhase4B).toBe(false);
    expect(resolveRoute('/unknown-xyz-route').routeId).toBe('unknown');
    expect(normalizePathname('/diagnostics/')).toBe('/diagnostics');

    const rootHtml = renderToStaticMarkup(createElement(App, { initialPath: '/' }));
    expect(rootHtml).toContain('formos.');
    expect(rootHtml).toContain('Your form. Your progress. Your trainer.');
    expect(rootHtml).not.toContain('FORMOS Feasibility Laboratory');

    const authenticatedSnapshot = {
      status: 'authenticated' as const,
      user: {
        id: 'test-user-phase4b',
        email: 'phase4b@example.com',
        fullName: 'Phase 4B Tester',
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

    const diagnosticsHtml = renderToStaticMarkup(
      createElement(App, {
        initialPath: '/diagnostics',
        initialAuthSnapshot: authenticatedSnapshot,
      }),
    );
    expect(diagnosticsHtml).toContain('FORMOS Feasibility Laboratory');

    const unknownHtml = renderToStaticMarkup(
      createElement(App, { initialPath: '/does-not-exist' }),
    );
    expect(unknownHtml).toContain('Page not found');
    expect(unknownHtml).toContain('/does-not-exist');
  });

  it('6–8. enforces singleton runtime ownership and blocks duplicate runtime instances', () => {
    const first = runtimeRegistry.acquire('runtime-a');
    expect(first).toEqual({ accepted: true, activeRuntimeId: 'runtime-a' });

    const second = runtimeRegistry.acquire('runtime-b');
    expect(second).toEqual({ accepted: false, activeRuntimeId: 'runtime-a' });
    expect(runtimeRegistry.getRegistrationCount()).toBe(1);

    const observedIds: string[] = [];
    function RuntimeProbe() {
      const rt = useAppRuntime();
      observedIds.push(rt.runtimeId);
      return createElement('span', null, rt.runtimeId);
    }

    // Nested AppRuntimeProvider must pass through outer singleton without creating a second root.
    const nestedHtml = renderToStaticMarkup(
      createElement(
        AppRuntimeProvider,
        null,
        createElement(
          AppRuntimeProvider,
          null,
          createElement(RuntimeProbe),
          createElement(RuntimeProbe),
        ),
      ),
    );
    expect(observedIds).toHaveLength(2);
    expect(observedIds[0]).toBe(observedIds[1]);
    expect(nestedHtml).toContain(observedIds[0]);
  });

  it('9–12. preserves voice/camera/rest runtime state across route transitions and cleans up on dispose', () => {
    const disconnectSpy = vi.fn().mockResolvedValue(undefined);
    const stopBridgeSpy = vi.fn();
    const clearQueueSpy = vi.fn();
    const fakeVoiceManager = {
      connect: vi.fn().mockResolvedValue(true),
      reconnect: vi.fn().mockResolvedValue(true),
      disconnect: disconnectSpy,
      sendWorkoutContext: vi.fn().mockReturnValue(true),
      sendCoachingCue: vi.fn().mockReturnValue(true),
      interruptAudioPlayback: vi.fn(),
    };

    const bundle = createHeadlessRuntimeBundle('singleton-test-runtime', {
      createVoiceManager: () => fakeVoiceManager as never,
      createContextBridge: () =>
        ({
          start: vi.fn(),
          stop: stopBridgeSpy,
          evaluate: vi.fn(),
        }) as never,
      createCoachingDispatcher: () =>
        ({
          syncLifecycle: vi.fn(),
          enqueue: vi.fn(),
          clearQueue: clearQueueSpy,
        }) as never,
    });
    expect(runtimeRegistry.acquire('singleton-test-runtime').accepted).toBe(true);

    // Simulate active camera, listening voice, and resting workout before switching routes.
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().prepareWorkoutSession();
    useAppStore.getState().startWorkoutSession(1_000);
    useAppStore.getState().startRestSession(2_000, 45, 'manual');
    useAppStore.getState().setVoiceStatus('listening');

    const overviewHtml = renderToStaticMarkup(
      createElement(
        AppRuntimeProvider,
        null,
        createElement(AppShellRouter, {
          route: resolveRoute('/overview'),
          onNavigate: () => undefined,
        }),
      ),
    );
    const diagHtml = renderToStaticMarkup(
      createElement(
        AppRuntimeProvider,
        null,
        createElement(AppShellRouter, {
          route: resolveRoute('/diagnostics'),
          onNavigate: () => undefined,
        }),
      ),
    );

    // Render global connection status from authoritative store state and verify routes don't reset runtime.
    const statusHtml = renderToStaticMarkup(
      createElement(GlobalConnectionStatusView, {
        serverHealth: { status: 'ok', geminiConfigured: true },
        voiceStatus: useAppStore.getState().voiceStatus,
        voiceError: null,
        cameraStatus: useAppStore.getState().cameraStatus,
        workoutStatus: useAppStore.getState().workout.status,
        onConnect: () => undefined,
        onDisconnect: () => undefined,
        onReconnect: () => undefined,
      }),
    );

    expect(overviewHtml).toContain('formos.');
    expect(diagHtml).toContain('FORMOS Feasibility Laboratory');
    expect(statusHtml).toContain('Gemini listening');
    expect(statusHtml).toContain('Camera active');
    expect(useAppStore.getState().cameraStatus).toBe('active');
    expect(useAppStore.getState().voiceStatus).toBe('listening');

    // Global timestamp-based rest timer remains continuous and auto-resumes accurately.
    const tickMid = useAppStore.getState().tickRestTimer(22_000);
    expect(tickMid).toEqual({ remainingSeconds: 25, autoResumed: false });
    const tickEnd = useAppStore.getState().tickRestTimer(48_000);
    expect(tickEnd).toEqual({ remainingSeconds: 0, autoResumed: true });
    expect(useAppStore.getState().workout.status).toBe('active');
    expect(useAppStore.getState().workout.currentSet).toBe(2);

    // Explicit disposal cleans up voice, bridges, pending confirmations, and releases singleton lock.
    useAppStore.getState().setPendingConfirmation({
      id: 'conf-1',
      toolName: 'end_workout',
      summary: 'End workout',
      expiresAtMs: Date.now() + 30_000,
    });
    bundle.dispose();
    expect(stopBridgeSpy).toHaveBeenCalledTimes(1);
    expect(clearQueueSpy).toHaveBeenCalledTimes(1);
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().pendingConfirmation).toBeNull();
    expect(runtimeRegistry.getActiveRuntimeId()).toBeNull();
  });

  it('13–14. renders global ConfirmationGate banner across routes and executes confirmed actions cleanly', async () => {
    const bundle = createHeadlessRuntimeBundle('confirm-runtime');
    useAppStore.getState().setCameraStatus('active');
    useAppStore.getState().prepareWorkoutSession();

    const first = await bundle.executor.executeAsync('start_workout', {
      workout_type: 'squat',
      user_confirmed: false,
    });
    expect(first.success).toBe(false);
    if (!first.success) {
      expect(first.code).toBe('CONFIRMATION_REQUIRED');
    }

    const pending = bundle.executor.getConfirmationGate().getPending();
    expect(pending).not.toBeNull();

    const summary = {
      id: pending!.id,
      toolName: pending!.toolName,
      summary: pending!.summary,
      expiresAtMs: pending!.expiresAtMs,
    };

    const bannerHtml = renderToStaticMarkup(
      createElement(GlobalConfirmationBannerView, {
        pendingConfirmation: summary,
        nowMs: summary.expiresAtMs - 15_000,
        onConfirm: () => undefined,
        onReject: () => undefined,
      }),
    );
    expect(bannerHtml).toContain('Confirmation required');
    expect(bannerHtml).toContain('start_workout');
    expect(bannerHtml).toContain('15s remaining');

    const granted = bundle.executor.getConfirmationGate().grantConfirmation(pending!.id);
    expect(granted?.toolName).toBe('start_workout');

    const confirmedRun = await bundle.executor.executeAsync('start_workout', {
      workout_type: 'squat',
      user_confirmed: true,
    });
    expect(confirmedRun.success).toBe(true);
    expect(useAppStore.getState().workout.status).toBe('active');
    bundle.dispose();
  });

  it('15–22. binds OverviewView strictly to real data, honest empty states, 21 tools, and zero synthetic leakage', () => {
    // Empty dashboard check — zero hardcoded Stitch demo values
    const emptyHtml = renderToStaticMarkup(
      createElement(OverviewView, {
        dateLabel: 'Friday, December 11',
        greeting: 'Good afternoon.',
        workout: useAppStore.getState().workout,
        cameraStatus: 'idle',
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        latestTranscript: null,
        sessions: [],
        personalRecords: [computePersonalRecord([], 'max_repetitions')],
        latestRecommendation: null,
        recommendationError: null,
        trainerMemoryRecords: [],
        latestVerification: null,
        backendError: null,
        onConnectVoice: () => undefined,
        onDisconnectVoice: () => undefined,
        onReconnectVoice: () => undefined,
        onStartCamera: () => undefined,
        onStartWorkout: () => undefined,
        onPauseWorkout: () => undefined,
        onResumeWorkout: () => undefined,
        onEndWorkout: () => undefined,
        onApproveRecommendation: () => undefined,
        onDismissRecommendation: () => undefined,
        onOpenDiagnostics: () => undefined,
        onNavigate: () => undefined,
      }),
    );

    expect(emptyHtml).toContain('No preferences saved yet');
    expect(emptyHtml).toContain('No workout sessions recorded yet');
    expect(emptyHtml).toContain('No verified coaching outcomes yet');
    expect(emptyHtml).toContain('No record yet');
    expect(emptyHtml).not.toContain('Dwarak');
    expect(emptyHtml).not.toContain('Reverse Lunge');
    expect(emptyHtml).not.toContain('Glute Bridge');
    expect(emptyHtml).not.toContain('4h 20m');

    // Populated check: real sessions, classifications, pending rec locked when active, confirmed vs pending prefs
    const workoutStorage = new InMemoryWorkoutStorageAdapter([
      {
        id: 'sess-1',
        timestampIso: '2026-12-11T10:00:00.000Z',
        workoutType: 'squat',
        targetReps: 12,
        validReps: 14,
        incompleteReps: 1,
        totalRepetitions: 15,
        durationSec: 95,
        averageTempoNotation: '2-1-1',
        averageRepDurationSec: 3.2,
        averageDepth: 'Deep',
        feedbackFrequency: {
          excessive_torso_lean: 0,
          knee_alignment_deviation: 0,
          left_right_asymmetry: 0,
          incomplete_depth: 1,
          unstable_tracking: 0,
        },
        status: 'completed',
        notes: [],
      },
      {
        id: 'sess-2',
        timestampIso: '2026-12-10T10:00:00.000Z',
        workoutType: 'squat',
        validReps: 0,
        incompleteReps: 0,
        totalRepetitions: 0,
        durationSec: 12,
        averageTempoNotation: null,
        averageRepDurationSec: null,
        averageDepth: null,
        feedbackFrequency: {
          excessive_torso_lean: 0,
          knee_alignment_deviation: 0,
          left_right_asymmetry: 0,
          incomplete_depth: 0,
          unstable_tracking: 0,
        },
        status: 'cancelled',
        notes: [],
      },
    ]);

    const sessions = workoutStorage.loadSessions();
    expect(sessions).toHaveLength(2);

    const recStorage = new InMemoryRecommendationStorageAdapter([
      {
        recommendationId: 'rec-4b-1',
        generatedAtIso: '2026-12-11T10:05:00.000Z',
        workoutType: 'squat',
        recommendationCategory: 'progression',
        suggestedRepTarget: 15,
        previousRepTarget: 12,
        confidence: 'moderate',
        dataCompleteness: 'sufficient',
        rationale: 'Consistent completed sessions support a small rep increase.',
        supportingEvidence: { validRepsAvg: 14 },
        warnings: [],
        requiresUserApproval: true,
        recommendationStatus: 'pending_approval',
        analyzedSessionCount: 1,
        resolvedAtIso: null,
        resolutionSource: null,
      },
    ]);

    const memoryStorage = new InMemoryTrainerMemoryStorageAdapter([
      {
        id: 'mem-confirmed',
        profileId: 'local-default',
        category: 'preferred_rest_duration_sec',
        key: 'preferred_rest_duration_sec',
        value: 75,
        source: 'explicit_user',
        confirmationStatus: 'confirmed',
        createdAtIso: '2026-12-11T09:00:00.000Z',
        updatedAtIso: '2026-12-11T09:00:00.000Z',
        schemaVersion: 1,
      },
      {
        id: 'mem-pending-hidden',
        profileId: 'local-default',
        category: 'fitness_goal',
        key: 'fitness_goal',
        value: 'endurance',
        source: 'suggested_preference',
        confirmationStatus: 'pending',
        createdAtIso: '2026-12-11T09:05:00.000Z',
        updatedAtIso: '2026-12-11T09:05:00.000Z',
        schemaVersion: 1,
      },
    ]);

    const populatedHtml = renderToStaticMarkup(
      createElement(OverviewView, {
        dateLabel: 'Friday, December 11',
        greeting: 'Good afternoon.',
        workout: { ...useAppStore.getState().workout, status: 'active' },
        cameraStatus: 'active',
        voiceStatus: 'listening',
        agentActivity: 'listening',
        latestTranscript: null,
        sessions,
        personalRecords: [computePersonalRecord(sessions, 'max_repetitions')],
        latestRecommendation: recStorage.loadRecords()[0] ?? null,
        recommendationError: null,
        trainerMemoryRecords: memoryStorage.loadRecords(),
        latestVerification: null,
        backendError: null,
        onConnectVoice: () => undefined,
        onDisconnectVoice: () => undefined,
        onReconnectVoice: () => undefined,
        onStartCamera: () => undefined,
        onStartWorkout: () => undefined,
        onPauseWorkout: () => undefined,
        onResumeWorkout: () => undefined,
        onEndWorkout: () => undefined,
        onApproveRecommendation: () => undefined,
        onDismissRecommendation: () => undefined,
        onOpenDiagnostics: () => undefined,
        onNavigate: () => undefined,
      }),
    );

    expect(populatedHtml).toContain('14 reps');
    expect(populatedHtml).toContain('14/12 reps');
    expect(populatedHtml).toContain('cancelled');
    expect(populatedHtml).toContain('WORKOUT_ACTIVE_TARGET_LOCKED');
    expect(populatedHtml).toContain('75s (saved preference)');
    expect(populatedHtml).not.toContain('Endurance');

    // TrainerOrb honest state mapping checks
    expect(
      resolveTrainerOrbState({
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        workoutStatus: 'idle',
      }).state,
    ).toBe('disconnected');
    expect(
      resolveTrainerOrbState({
        voiceStatus: 'listening',
        agentActivity: 'executing_action',
        workoutStatus: 'idle',
      }).state,
    ).toBe('processing');
    expect(
      resolveTrainerOrbState({
        voiceStatus: 'listening',
        agentActivity: 'listening',
        workoutStatus: 'active',
      }).state,
    ).toBe('monitoring');

    const orbHtml = renderToStaticMarkup(
      createElement(TrainerOrb, {
        voiceStatus: 'speaking',
        agentActivity: 'idle',
        workoutStatus: 'idle',
      }),
    );
    expect(orbHtml).toContain('data-orb-state="speaking"');

    // 21-tool registry preservation check
    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS).toHaveLength(25);
  });
});
