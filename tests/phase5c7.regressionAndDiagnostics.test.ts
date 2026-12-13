import { createServer } from 'node:http';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadServerEnv } from '../server/env';
import { generateWorkoutRecommendation } from '../server/recommendationEngine';
import { analyzeTrainingProfile } from '../server/trainingProfileAnalyzer';
import {
  TRAINING_PROFILE_ANALYZE_PATH,
  handleFormosHttpRequest,
} from '../server/trainingProfileRoute';
import { AppRuntimeProvider } from '../src/app/AppRuntimeProvider';
import {
  Phase0DiagnosticsView,
  Phase0StatusView,
} from '../src/features/diagnostics/Phase0StatusView';
import {
  TrainingProfileApiError,
  classifyTrainingProfileError,
  fetchTrainingProfile,
} from '../src/features/profile/trainingProfileClient';
import { SUPPORTED_EXERCISE_IDS } from '../src/exercises/exerciseTypes';
import { AITrainerView } from '../src/pages/AITrainerPage';
import { AdaptiveCoachingView } from '../src/pages/AdaptiveCoachingPage';
import { OverviewView } from '../src/pages/OverviewPage';
import { ProgressView } from '../src/pages/ProgressPage';
import { WorkoutHistoryView } from '../src/pages/WorkoutHistoryPage';
import {
  InMemoryWorkoutStorageAdapter,
  type StoredWorkoutSession,
} from '../src/services/workoutStorage';
import { initialSquatSnapshot, useAppStore } from '../src/stores/appStore';

const NOW_ISO = '2026-12-12T10:00:00.000Z';

function makeSession(
  idx: number,
  overrides: Partial<StoredWorkoutSession> = {},
): StoredWorkoutSession {
  const baseMs = Date.parse('2026-12-01T09:00:00.000Z') + idx * 86_400_000;
  return {
    id: `m-sess-${idx}`,
    timestampIso: new Date(baseMs).toISOString(),
    workoutType: 'push_up',
    exerciseId: 'push_up',
    measurementType: 'repetitions',
    validReps: 12,
    incompleteReps: 1,
    totalRepetitions: 13,
    durationSec: 45,
    averageTempoNotation: '2-0-1',
    averageRepDurationSec: 3.1,
    averageDepth: null,
    feedbackFrequency: {
      excessive_torso_lean: 0,
      knee_alignment_deviation: 0,
      left_right_asymmetry: 0,
      incomplete_depth: 0,
      unstable_tracking: 0,
    },
    status: 'completed',
    notes: [],
    ...overrides,
  };
}

function noop() {}

describe('Phase 5C.6B & 5C.7 — Multi-Exercise Regression Fix, Error Classification & Simplified Diagnostics', () => {
  beforeEach(() => {
    useAppStore.getState().resetSquatSession(Date.now());
    useAppStore.getState().selectExercise('bodyweight_squat', true);
  });

  it('1–3. preserves legacy squat records, accepts all 10 exercises, and keeps timed holds separate from reps', () => {
    const legacySquat = makeSession(0, {
      id: 'legacy-squat',
      workoutType: 'squat',
      exerciseId: undefined,
      measurementType: undefined,
      validReps: 10,
      averageDepth: 'Deep',
    });

    const allExercises: StoredWorkoutSession[] = SUPPORTED_EXERCISE_IDS.map((exId, idx) => {
      if (exId === 'forearm_plank') {
        return makeSession(idx + 1, {
          id: `ex-${exId}`,
          workoutType: exId,
          exerciseId: exId,
          measurementType: 'timed_hold',
          validReps: 0,
          incompleteReps: 0,
          totalRepetitions: 0,
          validHoldDurationMs: 42_000,
          holdTargetSeconds: 45,
          durationSec: 42,
          averageDepth: null,
        });
      }
      return makeSession(idx + 1, {
        id: `ex-${exId}`,
        workoutType: exId === 'bodyweight_squat' ? 'squat' : exId,
        exerciseId: exId,
        measurementType: 'repetitions',
        validReps: 8 + idx,
        averageDepth: exId === 'bodyweight_squat' ? 'Moderate' : null,
      });
    });

    const profile = analyzeTrainingProfile([legacySquat, ...allExercises], NOW_ISO);
    expect(profile.droppedCorruptedCount).toBe(0);
    expect(profile.overview.totalCompletedWorkouts).toBe(11);
    expect(profile.overview.timedHoldSessionsCount).toBe(1);
    expect(profile.overview.totalValidHoldSec).toBe(42);
    expect(profile.exerciseHistory.exercises).toHaveLength(10);

    // Non-squat exercises never leak squat depth; plank never leaks hold seconds into validReps
    const pushUpEntry = profile.exerciseHistory.exercises.find((e) => e.exerciseId === 'push_up');
    const plankEntry = profile.exerciseHistory.exercises.find(
      (e) => e.exerciseId === 'forearm_plank',
    );
    expect(pushUpEntry?.averageDepth).toBeNull();
    expect(plankEntry?.totalValidReps).toBe(0);
    expect(plankEntry?.totalValidHoldSec).toBe(42);
    expect(plankEntry?.bestHoldSec).toBe(42);

    // Personal record milestone tracks longest hold cleanly alongside squat depth
    expect(profile.personalRecordProgression.bestSquatDepth.value).toBe('Deep');
    expect(
      profile.personalRecordProgression.progression.some(
        (m) => m.metric === 'longest_hold_sec' && m.value === 42,
      ),
    ).toBe(true);
  });

  it('4. adaptive recommendation avoids fabricating progression for non-squat-only histories', () => {
    const pushUpProfile = analyzeTrainingProfile(
      [
        makeSession(1, { exerciseId: 'push_up', workoutType: 'push_up', validReps: 10 }),
        makeSession(2, { exerciseId: 'push_up', workoutType: 'push_up', validReps: 14 }),
        makeSession(3, { exerciseId: 'push_up', workoutType: 'push_up', validReps: 18 }),
        makeSession(4, { exerciseId: 'push_up', workoutType: 'push_up', validReps: 22 }),
      ],
      NOW_ISO,
    );

    const rec = generateWorkoutRecommendation(pushUpProfile, 12, undefined, NOW_ISO);
    expect(rec.recommendationCategory).toBe('insufficient_data');
    expect(rec.suggestedRepTarget).toBe(12);
    expect(rec.supportingEvidence.adaptive_model_scope).toBe('bodyweight_squat_only');
    expect(rec.rationale).toContain('Bodyweight Squat only');
    expect(rec.warnings.some((w) => w.toLowerCase().includes('bodyweight squat'))).toBe(true);
  });

  it('5. live HTTP POST /api/training-profile/analyze accepts mixed multi-exercise payloads and rejects unknown exercise IDs', async () => {
    const env = loadServerEnv({ CLIENT_ORIGIN: 'http://localhost:5173', GEMINI_API_KEY: '' });
    const server = createServer((req, res) => {
      void handleFormosHttpRequest(req, res, env);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const storage = new InMemoryWorkoutStorageAdapter([
        makeSession(1, { workoutType: 'push_up', exerciseId: 'push_up', validReps: 15 }),
        makeSession(2, {
          workoutType: 'forearm_plank',
          exerciseId: 'forearm_plank',
          measurementType: 'timed_hold',
          validReps: 0,
          validHoldDurationMs: 35_000,
          durationSec: 35,
        }),
      ]);

      const profile = await fetchTrainingProfile({
        storage,
        fetchImpl: (input, init) => {
          const url = typeof input === 'string' ? input : input.toString();
          const resolved = url.startsWith('http') ? url : `${baseUrl}${url}`;
          return fetch(resolved, init);
        },
      });
      expect(profile.analyzedSessionCount).toBe(2);
      expect(profile.overview.totalValidRepetitions).toBe(15);
      expect(profile.overview.totalValidHoldSec).toBe(35);

      const badExerciseRes = await fetch(`${baseUrl}${TRAINING_PROFILE_ANALYZE_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessions: [
            {
              ...makeSession(9),
              workoutType: 'unknown_exercise',
              exerciseId: 'unknown_exercise',
            },
          ],
        }),
      });
      expect(badExerciseRes.status).toBe(400);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('6. classifies network, backend unavailability, validation, invalid record, unsupported exercise, and server errors distinctly', async () => {
    const storage = new InMemoryWorkoutStorageAdapter([makeSession(1)]);

    await expect(
      fetchTrainingProfile({
        storage,
        fetchImpl: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    ).rejects.toMatchObject({ kind: 'network_error' });

    await expect(
      fetchTrainingProfile({
        storage,
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'UPSTREAM_DOWN', message: 'Gateway down' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
      }),
    ).rejects.toMatchObject({ kind: 'backend_unavailable' });

    await expect(
      fetchTrainingProfile({
        storage,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              error: 'INVALID_REQUEST',
              message: 'sessions.0.workoutType: Invalid input: expected "squat"',
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } },
          ),
      }),
    ).rejects.toMatchObject({ kind: 'invalid_workout_record' });

    await expect(
      fetchTrainingProfile({
        storage,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: 'INVALID_EXERCISE_ID', message: 'Unsupported exerciseId' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } },
          ),
      }),
    ).rejects.toMatchObject({ kind: 'unsupported_exercise_analysis' });

    await expect(
      fetchTrainingProfile({
        storage,
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'INTERNAL_ERROR', message: 'Boom' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }),
      }),
    ).rejects.toMatchObject({ kind: 'server_error' });

    const validationClassified = classifyTrainingProfileError(
      new TrainingProfileApiError({
        kind: 'invalid_workout_record',
        message: 'One or more stored workout records did not pass validation.',
        diagnosticDetails: 'sessions.0.workoutType: Invalid input',
      }),
      'overview',
    );
    expect(validationClassified.title).toBe('Invalid stored workout record');
    expect(validationClassified.title).not.toContain('unreachable');
  });

  it('7. product views reflect multi-exercise copy and distinguish API error banners', () => {
    const pushUpSession = makeSession(1, {
      id: 'sess-pushup',
      workoutType: 'push_up',
      exerciseId: 'push_up',
    });
    const plankSession = makeSession(2, {
      id: 'sess-plank',
      workoutType: 'forearm_plank',
      exerciseId: 'forearm_plank',
      measurementType: 'timed_hold',
      validReps: 0,
      validHoldDurationMs: 36_000,
      durationSec: 36,
    });

    const overviewHtml = renderToStaticMarkup(
      createElement(OverviewView, {
        dateLabel: 'Saturday, Dec 12',
        greeting: 'Good morning.',
        workout: { ...useAppStore.getState().workout, exerciseId: 'push_up' },
        cameraStatus: 'idle',
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        latestTranscript: null,
        sessions: [pushUpSession, plankSession],
        personalRecords: [],
        latestRecommendation: null,
        recommendationError: null,
        trainerMemoryRecords: [],
        latestVerification: null,
        backendError: 'Stored validation issue',
        backendErrorInfo: {
          kind: 'validation_error',
          title: 'Training profile request validation error',
          message: 'Stored workout payload failed backend schema validation.',
          diagnosticDetails: 'sessions.0.workoutType',
        },
        onConnectVoice: noop,
        onDisconnectVoice: noop,
        onReconnectVoice: noop,
        onStartCamera: noop,
        onStartWorkout: noop,
        onPauseWorkout: noop,
        onResumeWorkout: noop,
        onEndWorkout: noop,
        onApproveRecommendation: noop,
        onDismissRecommendation: noop,
        onOpenDiagnostics: noop,
        onNavigate: noop,
      }),
    );

    expect(overviewHtml).toContain('Push-Up');
    expect(overviewHtml).toContain('Forearm Plank');
    expect(overviewHtml).toContain('36.0s hold');
    expect(overviewHtml).toContain('Training profile request validation error');
    expect(overviewHtml).not.toContain('Squats only (MVP)');
    expect(overviewHtml).not.toContain('Start a squat workout');

    const trainerHtml = renderToStaticMarkup(
      createElement(AITrainerView, {
        voiceStatus: 'disconnected',
        voiceError: null,
        agentActivity: 'idle',
        voiceTranscript: [],
        toolLogs: [],
        workout: { ...useAppStore.getState().workout, exerciseId: 'push_up' },
        cameraStatus: 'active',
        effectiveRestSeconds: 45,
        effectiveRestFromPreference: false,
        publishedContext: null,
        lastContextPublishedAtIso: null,
        showContextRail: false,
        onToggleContextRail: noop,
        onConnectVoice: noop,
        onDisconnectVoice: noop,
        onReconnectVoice: noop,
        onStartCamera: noop,
        onStartWorkout: noop,
        onNavigate: noop,
      }),
    );
    expect(trainerHtml).toContain('Switch exercise to push-up');
    expect(trainerHtml).toContain('Start Push-Up');

    const historyHtml = renderToStaticMarkup(
      createElement(WorkoutHistoryView, {
        sessions: [pushUpSession, plankSession],
        storageError: null,
        corruptedRecordsIgnored: 0,
        onOpenReport: noop,
        onNavigate: noop,
      }),
    );
    expect(historyHtml).toContain('Push-Up');
    expect(historyHtml).toContain('Forearm Plank');
    expect(historyHtml).toContain('36.0s hold');

    const progressHtml = renderToStaticMarkup(
      createElement(ProgressView, {
        sessions: [pushUpSession],
        profile: null,
        backendError: 'Service unavailable',
        onNavigate: noop,
      }),
    );
    expect(progressHtml).toContain('Multi-exercise tracking');
    expect(progressHtml).toContain('Backend training profile unavailable');

    const adaptiveHtml = renderToStaticMarkup(
      createElement(AdaptiveCoachingView, {
        currentTargetReps: 10,
        workoutStatus: 'idle',
        voiceStatus: 'disconnected',
        agentActivity: 'idle',
        profile: null,
        recommendation: null,
        storedRecords: [],
        analytics: null,
        loading: false,
        suppressedDuplicate: false,
        error: null,
        actionError: null,
        onRefresh: noop,
        onReevaluate: noop,
        onApprove: noop,
        onDismiss: noop,
        onNavigate: noop,
      }),
    );
    expect(adaptiveHtml).toContain('bodyweight squat progression');
  });

  it('8. simplified Diagnostics Dashboard renders sections A-D cleanly with collapsed advanced developer sections', () => {
    useAppStore.getState().setSquatSnapshot({ ...initialSquatSnapshot, validReps: 0 });
    const changed = useAppStore.getState().selectExercise('forearm_plank', true);
    expect(changed).toBe(true);
    const snapshot = useAppStore.getState();

    const html = renderToStaticMarkup(
      createElement(Phase0DiagnosticsView, {
        serverHealth: { status: 'ok', geminiConfigured: true, checkedAtIso: NOW_ISO },
        checkingServerHealth: false,
        onRefreshServerHealth: noop,
        phase: snapshot.phase,
        workout: snapshot.workout,
        cameraStatus: snapshot.cameraStatus,
        poseEngine: snapshot.poseEngine,
        poseTelemetry: snapshot.poseTelemetry,
        trackingConfidence: snapshot.trackingConfidence,
        squatSnapshot: snapshot.squatSnapshot,
        engineSnapshot: snapshot.engineSnapshot,
        autoRecognition: snapshot.autoRecognition,
        voiceStatus: snapshot.voiceStatus,
        toolLogs: snapshot.toolLogs,
        coachingLatestEvent: snapshot.coachingLatestEvent,
        lastSpokenCoachingEvent: snapshot.lastSpokenCoachingEvent,
        coachingDeliveries: snapshot.coachingDeliveries,
        spokenCoachingEnabled: snapshot.spokenCoachingEnabled,
        trainerMemoryRecords: snapshot.trainerMemoryRecords,
        memoryRevision: snapshot.memoryRevision,
        recommendationRevision: snapshot.recommendationRevision,
        diagnostics: snapshot.diagnostics,
      }),
    );

    const connectedHtml = renderToStaticMarkup(
      createElement(AppRuntimeProvider, null, createElement(Phase0StatusView)),
    );
    expect(connectedHtml).toContain('FORMOS Feasibility Laboratory');

    expect(html).toContain('FORMOS Feasibility Laboratory');
    expect(html).toContain('A. System Health');
    expect(html).toContain('B. Live Workout Diagnostics');
    expect(html).toContain('C. Machine Learning Status');
    expect(html).toContain('D. System Capabilities');
    expect(html).toContain('Advanced Developer Diagnostics');
    expect(html).toContain('Custom classifier awaiting training data. Manual exercise tracking is available.');
    expect(html).toContain('Open Dataset Collector');
    // For forearm_plank, shows hold duration cleanly instead of squat repetitions/depth
    expect(html).toContain('Forearm Plank');
    expect(html).toContain('Valid hold duration');
    // Advanced accordions render collapsed (aria-expanded="false")
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('id="advanced-panel-hardware"');
    expect(html).not.toContain('id="advanced-panel-storage"');
  });
});
