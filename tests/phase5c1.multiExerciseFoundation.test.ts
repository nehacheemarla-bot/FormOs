import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { loadServerEnv } from '../server/env';
import {
  EXERCISEDB_ATTRIBUTION,
  ExerciseDbService,
  matchExternalExerciseRecord,
} from '../server/exerciseDbService';
import {
  defaultExerciseEngineRegistry,
  ExerciseEngineRegistry,
  SquatExerciseTrackingAdapter,
} from '../src/engines/exerciseEngineRegistry';
import {
  EXERCISE_CATALOGUE,
  getExerciseDefinition,
  selectExerciseDemoAsset,
} from '../src/exercises/exerciseRegistry';
import { SUPPORTED_EXERCISE_IDS } from '../src/exercises/exerciseTypes';
import {
  ExerciseRecognitionPredictionSchema,
  RECOGNITION_CLASS_LABELS,
} from '../src/ml/exerciseRecognitionTypes';
import { WorkoutPlannerView } from '../src/pages/WorkoutPlannerPage';
import { fetchExerciseCatalog } from '../src/services/exerciseCatalogClient';
import {
  computePersonalRecord,
  migrateLegacyWorkoutSession,
  type StoredWorkoutSession,
} from '../src/services/workoutStorage';

function makeSquatPoseFrame(timestampMs: number, kneeDeg: number | null, trackingOk = true) {
  if (!trackingOk || kneeDeg === null) {
    return { timestampMs, landmarks: [], trackingOk: false, inferenceMs: 10, fps: 30 };
  }
  const rad = (kneeDeg * Math.PI) / 180;
  const landmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));
  landmarks[11] = { x: 0.52, y: 0.2, z: 0, visibility: 0.95 };
  landmarks[12] = { x: 0.52, y: 0.2, z: 0, visibility: 0.95 };
  landmarks[23] = { x: 0.5, y: 0.45, z: 0, visibility: 0.95 };
  landmarks[24] = { x: 0.5, y: 0.45, z: 0, visibility: 0.95 };
  landmarks[25] = { x: 0.5, y: 0.65, z: 0, visibility: 0.95 };
  landmarks[26] = { x: 0.5, y: 0.65, z: 0, visibility: 0.95 };
  const dx = Math.sin(rad) * 0.2;
  const dy = -Math.cos(rad) * 0.2;
  landmarks[27] = { x: 0.5 + dx, y: 0.65 + dy, z: 0, visibility: 0.95 };
  landmarks[28] = { x: 0.5 + dx, y: 0.65 + dy, z: 0, visibility: 0.95 };
  return { timestampMs, landmarks, trackingOk: true, inferenceMs: 10, fps: 30 };
}

describe('Phase 5C.1 — Multi-Exercise Foundation & ExerciseDB Integration', () => {
  it('1–2. maintains unique typed registry across all 10 required exercises with honest engine flags', () => {
    expect(SUPPORTED_EXERCISE_IDS).toHaveLength(10);
    expect(EXERCISE_CATALOGUE).toHaveLength(10);

    const ids = new Set(EXERCISE_CATALOGUE.map((e) => e.exerciseId));
    const names = new Set(EXERCISE_CATALOGUE.map((e) => e.displayName));
    expect(ids.size).toBe(10);
    expect(names.size).toBe(10);

    for (const id of SUPPORTED_EXERCISE_IDS) {
      const def = getExerciseDefinition(id);
      expect(def.catalogueAvailable).toBe(true);
      expect(def.classifierAvailable).toBe(false);
      // Phase 5C.4 enables deterministic tracking engines for all 10 catalogue exercises.
      expect(def.trackingEngineAvailable).toBe(true);
      expect(def.instructions.length).toBeGreaterThanOrEqual(3);
      expect(def.coachingTips.length).toBeGreaterThanOrEqual(2);
      expect(def.relevantLandmarks.length).toBeGreaterThanOrEqual(6);
      expect(def.safetyConsiderations.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('3–5. validates ExerciseDB payloads, handles 429/network errors, and falls back offline cleanly', async () => {
    const serverEnv = loadServerEnv({
      EXERCISEDB_API_BASE_URL: 'https://oss.exercisedb.dev/api/v1',
    });

    // Valid ExerciseDB payload merges matching external IDs cleanly & caches response
    const validFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              exerciseId: 'ex-sq-1',
              name: 'bodyweight squat',
              gifUrl: 'https://static.exercisedb.dev/media/ex-sq-1.gif',
              targetMuscles: ['quadriceps'],
              secondaryMuscles: ['glutes'],
              bodyParts: ['upper legs'],
              equipments: ['bodyweight'],
              instructions: ['Step 1: Squat cleanly.'],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const svc = new ExerciseDbService({
      fetchImpl: validFetch,
      cacheTtlMs: 60_000,
    });
    const okResult = await svc.getCatalogue(serverEnv);
    expect(okResult.source).toBe('exercisedb_v1');
    expect(okResult.upstreamStatus).toBe('ok');
    expect(okResult.attribution).toBe(EXERCISEDB_ATTRIBUTION);
    const squat = okResult.exercises.find((e) => e.exerciseId === 'bodyweight_squat');
    expect(squat?.exerciseDBId).toBe('ex-sq-1');
    expect(squat?.referenceMediaUrl).toBe('https://static.exercisedb.dev/media/ex-sq-1.gif');

    // Second call hits cache without extra upstream fetch
    await svc.getCatalogue(serverEnv);
    expect(validFetch).toHaveBeenCalledTimes(1);

    // Rate limit 429 falls back safely to curated local catalogue
    const rateSvc = new ExerciseDbService({
      fetchImpl: vi.fn(async () => new Response('Too Many Requests', { status: 429 })),
    });
    const rateRes = await rateSvc.getCatalogue(serverEnv);
    expect(rateRes.source).toBe('local_catalogue');
    expect(rateRes.upstreamStatus).toBe('rate_limited');
    expect(rateRes.exercises).toHaveLength(10);

    // Malformed JSON / network failure falls back safely
    const malformedSvc = new ExerciseDbService({
      fetchImpl: vi.fn(async () => new Response('{bad', { status: 200 })),
    });
    const malformedRes = await malformedSvc.getCatalogue(serverEnv);
    expect(malformedRes.source).toBe('local_catalogue');
    expect(malformedRes.upstreamStatus).toBe('error');
    expect(malformedRes.exercises).toHaveLength(10);

    // Client offline fallback returns all 10 exercises cleanly
    const offlineClient = await fetchExerciseCatalog({
      fetchImpl: vi.fn(async () => {
        throw new Error('Network unreachable');
      }),
    });
    expect(offlineClient.source).toBe('local_catalogue');
    expect(offlineClient.exercises).toHaveLength(10);

    expect(
      matchExternalExerciseRecord(getExerciseDefinition('push_up'), [
        {
          exerciseId: 'unrelated-1',
          name: 'barbell bench press',
          targetMuscles: [],
          secondaryMuscles: [],
          bodyParts: [],
          equipments: ['barbell'],
          instructions: [],
        },
      ]),
    ).toBeNull();
  });

  it('6. enforces unregistered engine gating on custom ExerciseEngineRegistry while supporting all 10 in default registry', () => {
    const partialRegistry = new ExerciseEngineRegistry();
    partialRegistry.register('bodyweight_squat', () => new SquatExerciseTrackingAdapter());
    for (const id of SUPPORTED_EXERCISE_IDS) {
      const partialRes = partialRegistry.createEngine(id);
      if (id === 'bodyweight_squat') {
        expect(partialRes.ok).toBe(true);
      } else {
        expect(partialRes.ok).toBe(false);
        if (!partialRes.ok) {
          expect(partialRes.code).toBe('TRACKING_ENGINE_NOT_IMPLEMENTED');
        }
      }
      expect(defaultExerciseEngineRegistry.createEngine(id).ok).toBe(true);
    }

    const plannerHtml = renderToStaticMarkup(
      createElement(WorkoutPlannerView, {
        workout: {
          status: 'idle',
          exerciseId: 'push_up',
          currentSet: 1,
          targetReps: 10,
          completedReps: 0,
          restRemainingSeconds: 0,
          startedAtIso: null,
          elapsedSeconds: 0,
        },
        cameraStatus: 'active',
        voiceStatus: 'disconnected',
        effectiveRestSeconds: 60,
        effectiveRestFromPreference: false,
        confirmedPreferences: [],
        latestRecommendation: null,
        selectedExerciseId: 'push_up',
        onStartCamera: vi.fn(),
        onStartWorkout: vi.fn(),
        onNavigate: vi.fn(),
      }),
    );

    expect(plannerHtml).toContain('Push-Up');
    expect(plannerHtml).toContain('Open Live Workout');
    expect(plannerHtml).toContain('View 3D Demo');
    expect(plannerHtml).toContain('Exercise Library (10 exercises)');
  });

  it('7. preserves existing SquatEngine behavior inside SquatExerciseTrackingAdapter', () => {
    const adapter = new SquatExerciseTrackingAdapter();
    expect(adapter.exerciseId).toBe('bodyweight_squat');

    let ts = 1000;
    for (let i = 0; i < 6; i++) {
      adapter.processFrame(makeSquatPoseFrame((ts += 80), 175), 1);
    }
    for (let i = 0; i < 6; i++) {
      adapter.processFrame(makeSquatPoseFrame((ts += 150), 95), 1);
    }
    for (let i = 0; i < 5; i++) {
      adapter.processFrame(makeSquatPoseFrame((ts += 150), 172), 1);
    }
    const snap = adapter.getSnapshot(ts);
    expect(snap.validReps).toBe(1);
    expect(snap.validRepEvents).toHaveLength(1);
    expect(snap.measurementType).toBe('repetitions');

    // Pause prevents additional rep progression
    adapter.pause();
    const pausedSnap = adapter.processFrame(makeSquatPoseFrame((ts += 150), 95), 1);
    expect(pausedSnap.trackingPaused).toBe(true);
    expect(pausedSnap.validReps).toBe(1);

    // Tracking loss resets active cycle cleanly without erasing completed reps
    adapter.resume();
    const lostSnap = adapter.handleTrackingLoss((ts += 2500));
    expect(lostSnap.validReps).toBe(1);
  });

  it('8. verifies exercise-specific measurement types and ML recognition contracts (10 classes + idle/unknown)', () => {
    expect(getExerciseDefinition('forearm_plank').measurementType).toBe('timed_hold');
    expect(getExerciseDefinition('bodyweight_squat').measurementType).toBe('repetitions');
    expect(RECOGNITION_CLASS_LABELS).toHaveLength(12);
    expect(RECOGNITION_CLASS_LABELS).toContain('idle');
    expect(RECOGNITION_CLASS_LABELS).toContain('unknown');

    const pred = ExerciseRecognitionPredictionSchema.safeParse({
      predictedExerciseId: 'push_up',
      confidence: 0.88,
      rejectedLowConfidence: false,
      rejectedAsIdle: false,
      modelVersion: '0.0.0-contract',
      timestampMs: 1200,
    });
    expect(pred.success).toBe(true);
  });

  it('9. preserves legacy squat sessions via migration and isolates PRs per exercise', () => {
    const legacySession = {
      id: 'legacy-1',
      timestampIso: '2026-12-01T10:00:00.000Z',
      workoutType: 'squat',
      validReps: 12,
      incompleteReps: 1,
      totalRepetitions: 13,
      durationSec: 50,
      averageTempoNotation: '2-0-1',
      averageRepDurationSec: 3.1,
      averageDepth: 'Deep',
      feedbackFrequency: {
        excessive_torso_lean: 0,
        knee_alignment_deviation: 0,
        left_right_asymmetry: 0,
        incomplete_depth: 0,
        unstable_tracking: 0,
      },
      status: 'completed',
      notes: [],
    } as StoredWorkoutSession;

    const migrated = migrateLegacyWorkoutSession(legacySession);
    expect(migrated.exerciseId).toBe('bodyweight_squat');

    // Squat session counts toward bodyweight_squat PR, NOT push_up PR
    const squatPr = computePersonalRecord([migrated], 'max_repetitions', 'bodyweight_squat');
    expect(squatPr.hasRecord).toBe(true);
    expect(squatPr.value).toBe(12);

    const pushUpPr = computePersonalRecord([migrated], 'max_repetitions', 'push_up');
    expect(pushUpPr.hasRecord).toBe(false);
    expect(pushUpPr.value).toBeNull();
  });

  it('10. selects demonstration assets cleanly without falsely labeling 2D GIF/images as 3D models', () => {
    const localSquat = selectExerciseDemoAsset(getExerciseDefinition('bodyweight_squat'));
    expect(localSquat.assetType).toBe('none');
    expect(localSquat.isInteractive3D).toBe(false);

    const gifAsset = selectExerciseDemoAsset({
      exerciseId: 'push_up',
      recommendedCameraOrientation: 'side_profile',
      referenceMediaUrl: 'https://static.exercisedb.dev/media/push.gif',
      attribution: EXERCISEDB_ATTRIBUTION,
    });
    expect(gifAsset.assetType).toBe('gif');
    expect(gifAsset.isInteractive3D).toBe(false);

    const glbAsset = selectExerciseDemoAsset({
      exerciseId: 'forearm_plank',
      recommendedCameraOrientation: 'side_profile',
      optional3DAsset: {
        exerciseId: 'forearm_plank',
        assetType: 'glb_animation',
        assetUrl: '/models/demos/plank.glb',
        animationClipName: 'plank_idle',
        attribution: 'FORMOS Demo Rig',
        licenceInfo: 'MIT',
        playbackSpeed: 1,
        recommendedViewingAngle: 'side_profile',
        isInteractive3D: true,
      },
    });
    expect(glbAsset.assetType).toBe('glb_animation');
    expect(glbAsset.isInteractive3D).toBe(true);
  });
});
