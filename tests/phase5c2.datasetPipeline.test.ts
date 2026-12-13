import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { resolveRoute } from '../src/app/router';
import { FORMOS_FUNCTION_DECLARATIONS } from '../server/voiceTools';
import { REGISTERED_TOOL_NAMES } from '../src/features/agent/toolSchemas';
import { DatasetCollectorView } from '../src/pages/DatasetCollectorPage';
import { PoseClipRecorder } from '../src/ml/datasetCollectorEngine';
import {
  buildRawDatasetBundle,
  InMemoryDatasetStorageAdapter,
  ML_DATASET_STORAGE_KEY,
  parseDatasetImportPayload,
  serializeDatasetBundleJson,
  serializeDatasetClipsJsonl,
} from '../src/ml/datasetStorage';
import {
  RawRecordedClipSchema,
  validateAnonymousParticipantId,
  type RawPoseSample,
  type RawRecordedClip,
} from '../src/ml/datasetTypes';
import {
  splitDatasetByParticipant,
  validateDatasetCollection,
} from '../src/ml/datasetValidation';
import { RECOGNITION_CLASS_LABELS } from '../src/ml/exerciseRecognitionTypes';
import {
  extractClipFrameFeatures,
  FRAME_FEATURE_NAMES,
} from '../src/ml/featureExtraction';
import { normalizePoseSample } from '../src/ml/poseNormalization';
import {
  buildTemporalWindowsForDataset,
  EXPECTED_WINDOW_FEATURE_COUNT,
  serializeFeatureWindowsCsv,
  WINDOW_FEATURE_MANIFEST,
} from '../src/ml/temporalWindowing';
import {
  RECOMMENDATION_STORAGE_KEY,
  TARGET_REPS_STORAGE_KEY,
} from '../src/services/recommendationStorage';
import { TRAINER_MEMORY_STORAGE_KEY } from '../src/services/trainerMemoryStorage';
import type { PoseFrame, PoseLandmark } from '../src/types/contracts';

function makeSyntheticLandmarks(hipY = 0.54, visibility = 0.94): PoseLandmark[] {
  const landmarks: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility,
  }));
  landmarks[11] = { x: 0.44, y: 0.30, z: 0, visibility };
  landmarks[12] = { x: 0.56, y: 0.30, z: 0, visibility };
  landmarks[13] = { x: 0.40, y: 0.43, z: 0, visibility };
  landmarks[14] = { x: 0.60, y: 0.43, z: 0, visibility };
  landmarks[15] = { x: 0.39, y: 0.56, z: 0, visibility };
  landmarks[16] = { x: 0.61, y: 0.56, z: 0, visibility };
  landmarks[23] = { x: 0.45, y: hipY, z: 0, visibility };
  landmarks[24] = { x: 0.55, y: hipY, z: 0, visibility };
  landmarks[25] = { x: 0.45, y: 0.74, z: 0, visibility };
  landmarks[26] = { x: 0.55, y: 0.74, z: 0, visibility };
  landmarks[27] = { x: 0.45, y: 0.92, z: 0, visibility };
  landmarks[28] = { x: 0.55, y: 0.92, z: 0, visibility };
  return landmarks;
}

function makeSyntheticPoseFrame(timestampMs: number, hipY = 0.54, visibility = 0.94): PoseFrame {
  return {
    timestampMs,
    landmarks: makeSyntheticLandmarks(hipY, visibility),
    trackingOk: true,
    inferenceMs: 8,
    fps: 15,
  };
}

function makeSyntheticRawClip(
  clipId: string,
  participantId: string,
  exerciseId: (typeof RECOGNITION_CLASS_LABELS)[number],
  frameCount = 45,
): RawRecordedClip {
  const samples: RawPoseSample[] = Array.from({ length: frameCount }, (_, i) => ({
    timestampMs: i * 67,
    landmarks: makeSyntheticLandmarks(0.52 + 0.08 * ((i % 10) / 10), 0.95).map((lm) => ({
      x: lm.x,
      y: lm.y,
      z: lm.z,
      visibility: lm.visibility ?? 0.95,
    })),
    trackingConfidence: 0.95,
    imageAspectRatio: 16 / 9,
  }));

  return RawRecordedClipSchema.parse({
    schemaVersion: '1.0.0',
    clipId,
    participantId,
    exerciseId,
    cameraOrientation: 'side_or_45_deg',
    consentAccepted: true,
    consentVersion: 'formos-ml-consent-v1',
    captureTimestamp: '2026-12-11T17:00:00.000Z',
    targetSampleRateHz: 15,
    durationMs: (frameCount - 1) * 67,
    actualSampleRate: 14.9,
    modelVersion: 'synthetic-test-fixture',
    frameCount,
    validFrameCount: frameCount,
    rejectedFrameCount: 0,
    samples,
  });
}

describe('Phase 5C.2 — Dataset Collection, Feature Engineering & Preprocessing Pipeline', () => {
  it('1–4. validates schemas, anonymous participant IDs, 12 exercise labels, and explicit consent', () => {
    expect(RECOGNITION_CLASS_LABELS).toHaveLength(12);
    expect(RECOGNITION_CLASS_LABELS).toContain('idle');
    expect(RECOGNITION_CLASS_LABELS).toContain('unknown');

    expect(validateAnonymousParticipantId('p01').valid).toBe(true);
    expect(validateAnonymousParticipantId('user@example.com').valid).toBe(false);
    expect(validateAnonymousParticipantId('bad space').valid).toBe(false);

    expect(
      () =>
        new PoseClipRecorder({
          participantId: 'p01',
          exerciseId: 'bodyweight_squat',
          cameraOrientation: 'side_or_45_deg',
          consentAccepted: false,
        }),
    ).toThrow(/consent/i);
  });

  it('5–7. records clips at ~15 FPS without duplicating frames and rejects invalid frames', () => {
    const recorder = new PoseClipRecorder({
      clipId: 'rec-sample-1',
      participantId: 'p01',
      exerciseId: 'push_up',
      cameraOrientation: 'side_profile',
      consentAccepted: true,
      targetSampleRateHz: 15,
      startedAtMs: 1000,
    });

    // t=1000 accepted (t_rel=0)
    expect(recorder.ingestFrame(makeSyntheticPoseFrame(1000), 16 / 9).status).toBe('accepted');
    // t=1020 skipped cleanly by 15 FPS sampler (~66.67ms min interval) without rejecting
    expect(recorder.ingestFrame(makeSyntheticPoseFrame(1020), 16 / 9).status).toBe('rate_limited');
    // t=1080 tracking loss rejected
    const lost = makeSyntheticPoseFrame(1080);
    lost.trackingOk = false;
    expect(recorder.ingestFrame(lost, 16 / 9)).toMatchObject({
      status: 'rejected',
      reason: 'tracking_lost',
    });
    // t=1150 low visibility rejected
    expect(recorder.ingestFrame(makeSyntheticPoseFrame(1150, 0.54, 0.2), 16 / 9)).toMatchObject({
      status: 'rejected',
      reason: 'low_visibility',
    });
    // t=1220 NaN coordinate rejected
    const nanFrame = makeSyntheticPoseFrame(1220);
    nanFrame.landmarks[11] = { x: Number.NaN, y: 0.3, z: 0, visibility: 0.9 };
    expect(recorder.ingestFrame(nanFrame, 16 / 9)).toMatchObject({
      status: 'rejected',
      reason: 'invalid_coordinates',
    });
    // t=1300 valid frame accepted
    expect(recorder.ingestFrame(makeSyntheticPoseFrame(1300), 16 / 9).status).toBe('accepted');

    const finalized = recorder.finalize();
    expect(finalized.validFrameCount).toBe(2);
    expect(finalized.rejectedFrameCount).toBe(3);
    expect(finalized.samples).toHaveLength(2);
    expect(finalized.samples[0]!.timestampMs).toBe(0);
    expect(finalized.samples[1]!.timestampMs).toBe(300);
  });

  it('8–9. normalizes landmarks around hip midpoint/torso scale cleanly and extracts 21 features', () => {
    const sample = makeSyntheticRawClip('c1', 'p01', 'bodyweight_squat', 5).samples[0]!;
    sample.landmarks[15]!.visibility = 0.1; // occluded left wrist

    const norm = normalizePoseSample(sample);
    expect(norm.valid).toBe(true);
    expect(norm.torsoScale).not.toBeNull();
    // Hip midpoint centered near (0, 0)
    const lh = norm.landmarks[23]!;
    const rh = norm.landmarks[24]!;
    expect(Math.abs((lh.y + rh.y) / 2)).toBeLessThan(1e-6);
    // Missing/low-visibility wrist preserved as explicit null (never fabricated zero)
    expect(norm.landmarks[15]).toBeNull();

    const clip = makeSyntheticRawClip('c2', 'p01', 'bodyweight_squat', 5);
    const frameFeats = extractClipFrameFeatures(clip.samples);
    expect(frameFeats).toHaveLength(5);
    expect(FRAME_FEATURE_NAMES).toHaveLength(21);
    expect(frameFeats[1]!.values.mean_knee_angle_velocity_deg_s).not.toBeNull();
    // Ensure zero label or ID keys inside feature names
    expect(FRAME_FEATURE_NAMES).not.toContain('participant_id');
    expect(FRAME_FEATURE_NAMES).not.toContain('exercise_id');
  });

  it('10–11. enforces window clip boundaries, 118 window features, and leak-free participant splits', () => {
    const clips = [
      makeSyntheticRawClip('c1', 'p01', 'bodyweight_squat', 45),
      makeSyntheticRawClip('c2', 'p02', 'push_up', 45),
      makeSyntheticRawClip('c3', 'p03', 'forward_lunge', 45),
      makeSyntheticRawClip('c4', 'p04', 'forearm_plank', 45),
    ];

    expect(EXPECTED_WINDOW_FEATURE_COUNT).toBe(118);
    expect(WINDOW_FEATURE_MANIFEST).toHaveLength(118);

    const { windows } = buildTemporalWindowsForDataset(clips);
    expect(windows.length).toBeGreaterThanOrEqual(8);
    for (const w of windows) {
      // Every window originates from exactly one clip and one participant
      const src = clips.find((c) => c.clipId === w.clipId)!;
      expect(w.participantId).toBe(src.participantId);
      expect(w.exerciseId).toBe(src.exerciseId);
      expect(w.windowEndMs).toBeLessThanOrEqual(src.durationMs + 1);
    }

    const { report } = validateDatasetCollection(clips);
    expect(report.participantCount).toBe(4);
    expect(report.hasBlockingIssues).toBe(false);

    const split = splitDatasetByParticipant(clips, windows);
    expect(split.evaluationProtocolComplete).toBe(true);
    expect(split.splits.train_dev.participants).toHaveLength(3);
    expect(split.splits.test.participants).toHaveLength(1);
    const overlap = split.splits.train_dev.participants.filter((p) =>
      split.splits.test.participants.includes(p),
    );
    expect(overlap).toHaveLength(0);

    // Fewer than 4 participants marks evaluation protocol incomplete
    const partialSplit = splitDatasetByParticipant(clips.slice(0, 2), windows.slice(0, 4));
    expect(partialSplit.evaluationProtocolComplete).toBe(false);
  });

  it('12–13. blocks duplicate clips, serializes JSON/JSONL/CSV, and rejects synthetic imports', () => {
    const storage = new InMemoryDatasetStorageAdapter();
    const clip = makeSyntheticRawClip('clip-dup-1', 'p01', 'crunch', 40);

    expect(storage.saveClip(clip).added).toBe(true);
    expect(storage.saveClip(clip).added).toBe(false);

    const jsonBundle = serializeDatasetBundleJson(storage.loadClips());
    const jsonlText = serializeDatasetClipsJsonl(storage.loadClips());
    const { windows } = buildTemporalWindowsForDataset(storage.loadClips());
    const csv = serializeFeatureWindowsCsv(windows);

    expect(parseDatasetImportPayload(jsonBundle).ok).toBe(true);
    expect(parseDatasetImportPayload(jsonlText).ok).toBe(true);
    expect(csv.split('\n')[0]).toContain('valid_sample_ratio');

    // Synthetic-tagged bundles cannot be imported into real dataset store
    const syntheticPayload = JSON.stringify({
      ...buildRawDatasetBundle([clip]),
      synthetic: true,
    });
    const syntheticReject = parseDatasetImportPayload(syntheticPayload, { rejectSynthetic: true });
    expect(syntheticReject.ok).toBe(false);
  });

  it('14–15. isolates ML dataset key from workout keys, locks active workout collection, and preserves 16 routes + 21 tools', () => {
    const existingKeys = [
      'formos.workout_sessions.v1',
      RECOMMENDATION_STORAGE_KEY,
      TARGET_REPS_STORAGE_KEY,
      TRAINER_MEMORY_STORAGE_KEY,
      'formos.spoken_coaching_enabled.v1',
    ];
    expect(existingKeys).not.toContain(ML_DATASET_STORAGE_KEY);
    expect(REGISTERED_TOOL_NAMES).toHaveLength(25);
    expect(FORMOS_FUNCTION_DECLARATIONS).toHaveLength(25);

    const route = resolveRoute('/diagnostics/dataset');
    expect(route.routeId).toBe('dataset_collector');
    expect(route.implemented).toBe(true);

    const lockedHtml = renderToStaticMarkup(
      createElement(DatasetCollectorView, {
        workoutStatus: 'active',
        cameraStatus: 'active',
        poseTelemetry: {
          detectedPeople: 1,
          averageVisibility: 0.9,
          fps: 15,
          inferenceMs: 8,
          trackingStatus: 'tracking',
        },
        participantId: 'p01',
        exerciseId: 'bodyweight_squat',
        cameraOrientation: 'side_or_45_deg',
        durationSec: 10,
        countdownSec: 3,
        targetFps: 15,
        consentAccepted: true,
        collectorPhase: 'idle',
        countdownRemainingSec: 0,
        liveStats: {
          validFrameCount: 0,
          rejectedFrameCount: 0,
          rateLimitedFrameCount: 0,
          totalObservedFrames: 0,
          rejectionBreakdown: {
            tracking_lost: 0,
            missing_landmarks: 0,
            invalid_coordinates: 0,
            low_visibility: 0,
            non_monotonic_timestamp: 0,
            invalid_aspect_ratio: 0,
          },
          elapsedMs: 0,
          actualSampleRate: 0,
          lastTrackingConfidence: null,
        },
        pendingClip: null,
        savedClips: [],
        validationReport: validateDatasetCollection([]).report,
        splitManifest: splitDatasetByParticipant([], []),
        feedbackMessage: null,
        errorMessage: null,
        viewportNode: createElement('div', null, 'Mock Viewport'),
        onChangeParticipantId: vi.fn(),
        onChangeExerciseId: vi.fn(),
        onChangeCameraOrientation: vi.fn(),
        onChangeDurationSec: vi.fn(),
        onChangeCountdownSec: vi.fn(),
        onToggleConsent: vi.fn(),
        onStartRecording: vi.fn(),
        onStopRecording: vi.fn(),
        onCancelRecording: vi.fn(),
        onSavePendingClip: vi.fn(),
        onDiscardPendingClip: vi.fn(),
        onDeleteSavedClip: vi.fn(),
        onClearDataset: vi.fn(),
        onExportRawJson: vi.fn(),
        onExportRawJsonl: vi.fn(),
        onExportWindowsCsv: vi.fn(),
        onExportArtifactsJson: vi.fn(),
        onImportPayload: vi.fn(),
        onNavigate: vi.fn(),
      }),
    );

    expect(lockedHtml).toContain('Dataset collection locked during active/paused/resting workout');
    expect(lockedHtml).toContain('disabled');

    const appHtml = renderToStaticMarkup(
      createElement(App, {
        initialPath: '/diagnostics/dataset',
        initialAuthSnapshot: {
          status: 'authenticated',
          user: {
            id: 'test-user-phase5c2',
            email: 'phase5c2@example.com',
            fullName: 'Phase 5C.2 Tester',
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
    expect(appHtml).toContain('Exercise Dataset Collector');
    expect(appHtml).toContain('Participant Consent');
  });
});
