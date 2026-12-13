import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';
import { App } from '../src/App';
import { resolveRoute } from '../src/app/router';
import { runtimeRegistry } from '../src/app/runtimeRegistry';
import type { TrainerMemoryRecord } from '../src/engines/trainerMemoryTypes';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import { runManualSavePreference } from '../src/features/agent/workoutLifecycleActions';
import { LandingView } from '../src/pages/LandingPage';
import {
  buildInitialOnboardingDraft,
  isOnboardingCompleted,
  OnboardingView,
  setOnboardingCompleted,
} from '../src/pages/OnboardingPage';
import {
  computeRepProgressionMilestones,
  PersonalRecordsView,
} from '../src/pages/PersonalRecordsPage';
import {
  computeLocalProgressSummary,
  ProgressView,
} from '../src/pages/ProgressPage';
import { SettingsView } from '../src/pages/SettingsPage';
import {
  filterAndSortWorkoutSessions,
  WorkoutHistoryView,
} from '../src/pages/WorkoutHistoryPage';
import { WorkoutPlannerView } from '../src/pages/WorkoutPlannerPage';
import { WorkoutReportView } from '../src/pages/WorkoutReportPage';
import { InMemoryTrainerMemoryStorageAdapter } from '../src/services/trainerMemoryStorage';
import {
  computePersonalRecord,
  type StoredWorkoutSession,
} from '../src/services/workoutStorage';
import { useAppStore } from '../src/stores/appStore';

function makeSession(overrides: Partial<StoredWorkoutSession> = {}): StoredWorkoutSession {
  const validReps = overrides.validReps ?? 10;
  const incompleteReps = overrides.incompleteReps ?? 0;
  return {
    id: overrides.id ?? 'sess-1',
    workoutType: 'squat',
    timestampIso: overrides.timestampIso ?? '2026-12-10T10:00:00.000Z',
    status: overrides.status ?? 'completed',
    targetReps: overrides.targetReps ?? 10,
    validReps,
    incompleteReps,
    totalRepetitions: overrides.totalRepetitions ?? validReps + incompleteReps,
    durationSec: overrides.durationSec ?? 45,
    averageTempoNotation: overrides.averageTempoNotation ?? '2-0-1',
    averageRepDurationSec: overrides.averageRepDurationSec ?? 3.0,
    repDurationsMs: overrides.repDurationsMs ?? [2900, 3000, 3100],
    averageDepth: overrides.averageDepth ?? 'Moderate',
    feedbackFrequency: overrides.feedbackFrequency ?? {
      excessive_torso_lean: 0,
      knee_alignment_deviation: 0,
      left_right_asymmetry: 0,
      incomplete_depth: 0,
      unstable_tracking: 0,
    },
    notes: overrides.notes ?? [],
    coachingEvents: overrides.coachingEvents ?? [],
    coachingVerifications: overrides.coachingVerifications ?? [],
    recommendationDecisions: overrides.recommendationDecisions,
  };
}

function resetStoreBaseline() {
  useAppStore.setState((s) => ({
    ...s,
    phase: 'Phase 4D',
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
    memoryRevision: 0,
    recommendationRevision: 0,
    lastSavedSessionId: null,
    squatSessionStartedAtMs: null,
    squatSessionEndedAtMs: null,
  }));
}

function createMemoryWebStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Phase 4D — Complete Supporting Product Screens', () => {
  beforeEach(() => {
    runtimeRegistry.resetForTests();
    resetStoreBaseline();
  });

  afterEach(() => {
    runtimeRegistry.resetForTests();
    vi.restoreAllMocks();
  });

  it('1–4. resolves all 8 new Phase 4D routes plus query parameters while preserving existing routes', () => {
    const expectedRoutes: Array<[string, string]> = [
      ['/', 'landing'],
      ['/onboarding', 'onboarding'],
      ['/workouts', 'workouts'],
      ['/report', 'report'],
      ['/progress', 'progress'],
      ['/records', 'records'],
      ['/history', 'history'],
      ['/settings', 'settings'],
      ['/overview', 'overview'],
      ['/trainer', 'trainer'],
      ['/live', 'live'],
      ['/rest', 'rest'],
      ['/coaching/adaptive', 'adaptive_coaching'],
      ['/coaching/verification', 'coaching_verification'],
      ['/memory', 'memory'],
      ['/diagnostics', 'diagnostics'],
    ];

    for (const [path, routeId] of expectedRoutes) {
      const match = resolveRoute(path);
      expect(match.routeId).toBe(routeId);
      expect(match.implemented).toBe(true);
    }

    const reportMatch = resolveRoute('/report?sessionId=sess-xyz');
    expect(reportMatch.routeId).toBe('report');
    expect(reportMatch.query.sessionId).toBe('sess-xyz');

    expect(resolveRoute('/totally-unknown-path').routeId).toBe('unknown');
  });

  it('5–7. renders LandingView cleanly without auto hardware start and preserves interrupted workout return CTA', () => {
    const html = renderToStaticMarkup(
      createElement(LandingView, {
        returningUser: false,
        workoutStatus: 'active',
        completedSessionCount: 3,
        onStartTraining: vi.fn(),
        onExploreOverview: vi.fn(),
        onResumeWorkout: vi.fn(),
      }),
    );

    expect(html).toContain('formos.');
    expect(html).toContain('Your form. Your progress. Your trainer.');
    expect(html).toContain('See your movement');
    expect(html).toContain('Understand your voice');
    expect(html).toContain('Adapt to your progress');
    expect(html).toContain('Return to Workout (active)');
    expect(html).toContain('10 supported bodyweight exercises');
  });

  it('8–11. OnboardingView collects 7 categories, tracks completion flag cleanly, and skip writes nothing', () => {
    const fakeStorage = createMemoryWebStorage();
    const memoryStorage = new InMemoryTrainerMemoryStorageAdapter();

    expect(isOnboardingCompleted(fakeStorage)).toBe(false);
    setOnboardingCompleted(true, fakeStorage);
    expect(isOnboardingCompleted(fakeStorage)).toBe(true);
    setOnboardingCompleted(false, fakeStorage);
    expect(isOnboardingCompleted(fakeStorage)).toBe(false);

    // Skipping writes zero trainer memory preferences
    expect(memoryStorage.loadRecords()).toHaveLength(0);

    // Confirming via runManualSavePreference writes validated records cleanly
    const res1 = runManualSavePreference('fitness_goal', 'strength', { memoryStorage });
    const res2 = runManualSavePreference('equipment', ['bodyweight', 'dumbbells'], {
      memoryStorage,
    });
    const res3 = runManualSavePreference('preferred_rest_duration_sec', 90, {
      memoryStorage,
    });
    expect(res1.ok).toBe(true);
    expect(res2.ok).toBe(true);
    expect(res3.ok).toBe(true);
    expect(memoryStorage.loadRecords()).toHaveLength(3);

    const draft = buildInitialOnboardingDraft(memoryStorage.loadRecords());
    expect(draft.fitness_goal).toBe('strength');
    expect(draft.equipment).toEqual(['bodyweight', 'dumbbells']);
    expect(draft.preferred_rest_duration_sec).toBe(90);

    const onboardingHtml = renderToStaticMarkup(
      createElement(OnboardingView, {
        existingRecords: memoryStorage.loadRecords(),
        cameraStatus: 'idle',
        cameraError: null,
        voiceStatus: 'disconnected',
        voiceError: null,
        serverHealth: {
          status: 'ok',
          geminiConfigured: true,
          checkedAtIso: '2026-12-11T10:00:00.000Z',
        },
        saving: false,
        saveError: null,
        onStartCameraCheck: vi.fn(),
        onStopCameraCheck: vi.fn(),
        onConnectVoiceCheck: vi.fn(),
        onDisconnectVoiceCheck: vi.fn(),
        onConfirmAndSave: vi.fn(),
        onSkip: vi.fn(),
      }),
    );
    expect(onboardingHtml).toContain('Step 1 of 4');
    expect(onboardingHtml).toContain('Skip setup');
    expect(onboardingHtml).toContain('General fitness');
  });

  it('12–14. WorkoutPlannerView supports bodyweight_squat only and shows WORKOUT_ACTIVE_TARGET_LOCKED when active', () => {
    const html = renderToStaticMarkup(
      createElement(WorkoutPlannerView, {
        workout: {
          status: 'active',
          exerciseId: 'bodyweight_squat',
          currentSet: 1,
          targetReps: 12,
          completedReps: 4,
          restRemainingSeconds: 0,
          startedAtIso: '2026-12-10T10:00:00.000Z',
          elapsedSeconds: 20,
        },
        cameraStatus: 'active',
        voiceStatus: 'listening',
        effectiveRestSeconds: 75,
        effectiveRestFromPreference: true,
        confirmedPreferences: [],
        latestRecommendation: null,
        onStartCamera: vi.fn(),
        onStartWorkout: vi.fn(),
        onNavigate: vi.fn(),
      }),
    );

    expect(html).toContain('Bodyweight Squat');
    expect(html).toContain('active (Set 01)');
    expect(html).toContain('Locked');
    expect(html).toContain('12 reps');
    expect(html).toContain('75s');
    expect(html).not.toContain('Reverse Lunge');
    // Phase 5C.4/5C.5 enables all 10 catalogue exercises with 3D demos & Open Live Workout.
    expect(html).toContain('Glute Bridge');
    expect(html).toContain('Open Live Workout');
  });

  it('15–17. WorkoutReportView renders real session metrics & SVG bars and handles missing ID without silent swap', () => {
    const realSession = makeSession({
      id: 'sess-real-1',
      repDurationsMs: [2800, 3100, 3000],
      notes: ['Strong bracing on final rep'],
      coachingEvents: [
        {
          id: 'cue-1',
          type: 'tempo_cue',
          category: 'tempo_guidance',
          severity: 'medium',
          message: 'Keep steady lowering tempo.',
          timestampMs: 1700000000000,
        },
      ],
    });

    const foundHtml = renderToStaticMarkup(
      createElement(WorkoutReportView, {
        requestedSessionId: 'sess-real-1',
        session: realSession,
        totalStoredCount: 1,
        onNavigate: vi.fn(),
      }),
    );
    expect(foundHtml).toContain('Bodyweight Squat');
    expect(foundHtml).toContain('Strong bracing on final rep');
    expect(foundHtml).toContain('Keep steady lowering tempo.');
    expect(foundHtml).toContain('Recorded repetition durations');
    expect(foundHtml).toContain('Persisted repetition durations bar chart');

    const missingHtml = renderToStaticMarkup(
      createElement(WorkoutReportView, {
        requestedSessionId: 'sess-does-not-exist',
        session: null,
        totalStoredCount: 1,
        onNavigate: vi.fn(),
      }),
    );
    expect(missingHtml).toContain('Requested session not found');
    expect(missingHtml).toContain('sess-does-not-exist');
    expect(missingHtml).not.toContain('Strong bracing on final rep');
  });

  it('18–20. ProgressView and computeLocalProgressSummary aggregate completed sessions only and preserve offline fallback', () => {
    const sessions = [
      makeSession({
        id: 'c1',
        status: 'completed',
        validReps: 10,
        durationSec: 40,
        timestampIso: '2026-12-10T10:00:00.000Z',
      }),
      makeSession({
        id: 'c2',
        status: 'completed',
        validReps: 12,
        durationSec: 50,
        timestampIso: '2026-12-11T10:00:00.000Z',
      }),
      makeSession({
        id: 'inc-1',
        status: 'incomplete',
        validReps: 0,
        durationSec: 12,
        timestampIso: '2026-12-11T11:00:00.000Z',
      }),
      makeSession({
        id: 'can-1',
        status: 'cancelled',
        validReps: 2,
        durationSec: 15,
        timestampIso: '2026-12-11T12:00:00.000Z',
      }),
    ];

    const summary = computeLocalProgressSummary(
      sessions,
      'all',
      new Date('2026-12-11T13:00:00.000Z').getTime(),
    );
    expect(summary.completedCount).toBe(2);
    expect(summary.incompleteCount).toBe(1);
    expect(summary.cancelledCount).toBe(1);
    expect(summary.totalValidReps).toBe(22);
    expect(summary.totalDurationSec).toBe(90);
    expect(summary.dataStatus).toBe('limited_data');

    const progressHtml = renderToStaticMarkup(
      createElement(ProgressView, {
        sessions,
        profile: null,
        backendError: 'Connection refused',
        onNavigate: vi.fn(),
      }),
    );
    expect(progressHtml).toContain('Backend training profile unavailable');
    expect(progressHtml).toContain('1 incomplete · 1 cancelled');
    expect(progressHtml).toContain('Progress bar chart across completed sessions');
  });

  it('21–23. PersonalRecordsView excludes incomplete/cancelled sessions and builds chronological rep milestones', () => {
    const sessions = [
      makeSession({
        id: 'old',
        status: 'completed',
        validReps: 8,
        averageDepth: 'Moderate',
        timestampIso: '2026-12-08T10:00:00.000Z',
      }),
      makeSession({
        id: 'bad',
        status: 'incomplete',
        validReps: 25,
        averageDepth: 'Deep',
        timestampIso: '2026-12-09T10:00:00.000Z',
      }),
      makeSession({
        id: 'new',
        status: 'completed',
        validReps: 14,
        averageDepth: 'Deep',
        timestampIso: '2026-12-10T10:00:00.000Z',
      }),
    ];

    const maxRep = computePersonalRecord(sessions, 'max_repetitions');
    expect(maxRep.value).toBe(14);
    expect(maxRep.sessionId).toBe('new');

    const milestones = computeRepProgressionMilestones(sessions);
    expect(milestones).toHaveLength(2);
    expect(milestones[0]?.sessionId).toBe('old');
    expect(milestones[1]?.sessionId).toBe('new');

    const recordsHtml = renderToStaticMarkup(
      createElement(PersonalRecordsView, {
        sessions,
        onOpenReport: vi.fn(),
        onNavigate: vi.fn(),
      }),
    );
    expect(recordsHtml).toContain('14 reps');
    expect(recordsHtml).toContain('Deep');
    expect(recordsHtml).toContain('Personal records · Strictly isolated per exercise');
  });

  it('24–26. WorkoutHistoryView filters by status, sorts newest-first, reports corrupted entries, and omits delete/export', () => {
    const sessions = [
      makeSession({
        id: 's-old',
        status: 'completed',
        validReps: 8,
        timestampIso: '2026-12-01T09:00:00.000Z',
      }),
      makeSession({
        id: 's-new',
        status: 'cancelled',
        validReps: 3,
        notes: ['Knee felt tight'],
        timestampIso: '2026-12-11T09:00:00.000Z',
      }),
    ];

    const sortedAll = filterAndSortWorkoutSessions(sessions, {
      statusFilter: 'all',
      dateFilter: 'all',
      searchQuery: '',
      nowMs: new Date('2026-12-11T12:00:00.000Z').getTime(),
    });
    expect(sortedAll.map((s) => s.id)).toEqual(['s-new', 's-old']);

    const onlyCancelled = filterAndSortWorkoutSessions(sessions, {
      statusFilter: 'cancelled',
      dateFilter: 'all',
      searchQuery: 'tight',
    });
    expect(onlyCancelled).toHaveLength(1);
    expect(onlyCancelled[0]?.id).toBe('s-new');

    const historyHtml = renderToStaticMarkup(
      createElement(WorkoutHistoryView, {
        sessions,
        storageError: null,
        corruptedRecordsIgnored: 1,
        onOpenReport: vi.fn(),
        onNavigate: vi.fn(),
      }),
    );

    expect(historyHtml).toContain('Ignored 1 malformed record(s)');
    expect(historyHtml).toContain('Open full report');
    expect(historyHtml).not.toContain('Delete Session');
    expect(historyHtml).not.toContain('Export CSV');
  });

  it('27–28. SettingsView surfaces honest local privacy/hardware controls and App renders all 8 routes with 21 tools intact', () => {
    const confirmedPrefs: TrainerMemoryRecord[] = [
      {
        id: 'mem-1',
        profileId: 'local-default',
        category: 'coaching_style',
        key: 'coaching_style',
        value: 'concise',
        source: 'explicit_user',
        confirmationStatus: 'confirmed',
        createdAtIso: '2026-12-11T08:00:00.000Z',
        updatedAtIso: '2026-12-11T08:00:00.000Z',
        schemaVersion: 1,
      },
    ];

    const settingsHtml = renderToStaticMarkup(
      createElement(SettingsView, {
        confirmedPreferences: confirmedPrefs,
        onboardingDone: true,
        cameraStatus: 'idle',
        cameraError: null,
        voiceStatus: 'disconnected',
        voiceError: null,
        serverHealth: {
          status: 'ok',
          geminiConfigured: true,
          checkedAtIso: '2026-12-11T10:00:00.000Z',
        },
        checkingServerHealth: false,
        actionFeedback: null,
        actionError: null,
        onStartCamera: vi.fn(),
        onStopCamera: vi.fn(),
        onConnectVoice: vi.fn(),
        onDisconnectVoice: vi.fn(),
        onReconnectVoice: vi.fn(),
        onRefreshServerHealth: vi.fn(),
        onResetOnboardingFlag: vi.fn(),
        onClearTrainerMemory: vi.fn(),
        onNavigate: vi.fn(),
      }),
    );

    expect(settingsHtml).toContain('Settings &amp; Privacy');
    expect(settingsHtml).toContain('formos.workout_sessions.v1');
    expect(settingsHtml).toContain('formos.trainer_memory.v1');
    expect(settingsHtml).toContain('Clear Trainer Memory');
    expect(settingsHtml).not.toContain('Mute Microphone');

    for (const path of [
      '/',
      '/onboarding',
      '/workouts',
      '/report?sessionId=missing',
      '/progress',
      '/records',
      '/history',
      '/settings',
    ]) {
      runtimeRegistry.resetForTests();
      const rendered = renderToStaticMarkup(createElement(App, { initialPath: path }));
      expect(rendered.length).toBeGreaterThan(200);
      expect(rendered).not.toContain('Scheduled for Phase 4D');
    }

    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS).toHaveLength(25);
  });
});
