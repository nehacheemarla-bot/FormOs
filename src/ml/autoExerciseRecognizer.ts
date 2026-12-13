import { isSupportedExerciseId } from '../exercises/exerciseRegistry.js';
import type { SupportedExerciseId } from '../exercises/exerciseTypes.js';
import type { PoseFrame } from '../types/contracts.js';
import { validateAndConvertPoseFrame } from './datasetCollectorEngine.js';
import {
  DATASET_CONSENT_VERSION,
  DATASET_SCHEMA_VERSION,
  type RawPoseSample,
  type RawRecordedClip,
} from './datasetTypes.js';
import {
  DEFAULT_CLASSIFIER_MIN_CONFIDENCE,
  type RecognitionClassLabel,
} from './exerciseRecognitionTypes.js';
import {
  ExportedRandomForestArtifactSchema,
  predictWindowWithRandomForest,
  type ExportedRandomForestArtifact,
} from './randomForestBrowserInference.js';
import {
  buildTemporalWindowsForClip,
  DEFAULT_TEMPORAL_WINDOW_CONFIG,
} from './temporalWindowing.js';

export type ModelAvailabilityStatus =
  | 'not_loaded'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'invalid_artifact';

export interface AutoRecognitionSnapshot {
  modelStatus: ModelAvailabilityStatus;
  modelVersion: string | null;
  statusMessage: string;
  detectedLabel: RecognitionClassLabel | null;
  stableSuggestedExercise: SupportedExerciseId | null;
  confidence: number | null;
  rejectedLowConfidence: boolean;
  rejectedAsIdle: boolean;
  updatedAtMs: number | null;
}

export const DEFAULT_CLASSIFIER_ARTIFACT_URL = '/models/exercise_classifier.json';
const REQUIRED_STABLE_WINDOWS = 3;

/**
 * Coordinates lazy artifact loading and temporal 2000ms / 500ms sliding-window prediction
 * over the shared MediaPipe PoseFrame stream without calling Gemini or sending images externally.
 */
export class AutoExerciseRecognizer {
  private artifact: ExportedRandomForestArtifact | null = null;
  private modelStatus: ModelAvailabilityStatus = 'not_loaded';
  private statusMessage = 'Classifier not loaded (manual exercise selection active).';
  private sampleBuffer: RawPoseSample[] = [];
  private lastAcceptedTsMs: number | null = null;
  private lastWindowEvaluatedMs = -Infinity;
  private recentStableLabels: RecognitionClassLabel[] = [];
  private latestSnapshot: AutoRecognitionSnapshot = {
    modelStatus: 'not_loaded',
    modelVersion: null,
    statusMessage: this.statusMessage,
    detectedLabel: null,
    stableSuggestedExercise: null,
    confidence: null,
    rejectedLowConfidence: false,
    rejectedAsIdle: false,
    updatedAtMs: null,
  };

  private readonly minConfidence: number;
  private readonly requiredStableWindows: number;

  constructor(options: { minConfidence?: number; requiredStableWindows?: number } = {}) {
    this.minConfidence = options.minConfidence ?? DEFAULT_CLASSIFIER_MIN_CONFIDENCE;
    this.requiredStableWindows = Math.max(1, options.requiredStableWindows ?? REQUIRED_STABLE_WINDOWS);
  }

  getSnapshot(): AutoRecognitionSnapshot {
    return { ...this.latestSnapshot };
  }

  setArtifact(rawArtifact: unknown): boolean {
    const parsed = ExportedRandomForestArtifactSchema.safeParse(rawArtifact);
    if (!parsed.success) {
      this.artifact = null;
      this.modelStatus = 'invalid_artifact';
      this.statusMessage = 'Loaded model artifact failed schema or feature manifest verification.';
      this.latestSnapshot = {
        ...this.latestSnapshot,
        modelStatus: this.modelStatus,
        modelVersion: null,
        statusMessage: this.statusMessage,
      };
      return false;
    }

    this.artifact = parsed.data;
    this.modelStatus = 'ready';
    this.statusMessage = `Custom RandomForest classifier active (${parsed.data.modelVersion}).`;
    this.latestSnapshot = {
      ...this.latestSnapshot,
      modelStatus: 'ready',
      modelVersion: parsed.data.modelVersion,
      statusMessage: this.statusMessage,
    };
    return true;
  }

  async loadLazy(artifactUrl = DEFAULT_CLASSIFIER_ARTIFACT_URL): Promise<AutoRecognitionSnapshot> {
    if (this.modelStatus === 'ready' || this.modelStatus === 'loading') {
      return this.getSnapshot();
    }

    this.modelStatus = 'loading';
    this.statusMessage = 'Loading local exercise recognition artifact...';
    this.latestSnapshot = {
      ...this.latestSnapshot,
      modelStatus: 'loading',
      statusMessage: this.statusMessage,
    };

    try {
      if (typeof fetch !== 'function') {
        throw new Error('fetch API unavailable');
      }
      const res = await fetch(artifactUrl);
      if (!res.ok) {
        this.modelStatus = 'unavailable';
        this.statusMessage =
          res.status === 404
            ? 'No trained exercise classifier artifact published yet (MODEL_TRAINING_BLOCKED_NO_REAL_DATA). Using manual exercise selection.'
            : `Classifier artifact unavailable (HTTP ${res.status}). Using manual exercise selection.`;
        this.latestSnapshot = {
          ...this.latestSnapshot,
          modelStatus: 'unavailable',
          statusMessage: this.statusMessage,
        };
        return this.getSnapshot();
      }

      const json = (await res.json()) as unknown;
      this.setArtifact(json);
      return this.getSnapshot();
    } catch {
      this.modelStatus = 'unavailable';
      this.statusMessage =
        'No trained classifier artifact available locally. Manual exercise selection remains active.';
      this.latestSnapshot = {
        ...this.latestSnapshot,
        modelStatus: 'unavailable',
        statusMessage: this.statusMessage,
      };
      return this.getSnapshot();
    }
  }

  resetBuffer(): void {
    this.sampleBuffer = [];
    this.lastAcceptedTsMs = null;
    this.lastWindowEvaluatedMs = -Infinity;
    this.recentStableLabels = [];
    this.latestSnapshot = {
      ...this.latestSnapshot,
      detectedLabel: null,
      stableSuggestedExercise: null,
      confidence: null,
      rejectedLowConfidence: false,
      rejectedAsIdle: false,
      updatedAtMs: null,
    };
  }

  ingestPoseFrame(frame: PoseFrame, imageAspectRatio = 16 / 9): AutoRecognitionSnapshot {
    if (this.modelStatus !== 'ready' || !this.artifact) {
      return this.getSnapshot();
    }

    const minStepMs = 1000 / DEFAULT_TEMPORAL_WINDOW_CONFIG.targetSampleRateHz;
    if (
      this.lastAcceptedTsMs !== null &&
      frame.timestampMs - this.lastAcceptedTsMs < minStepMs - 1e-6
    ) {
      return this.getSnapshot();
    }

    const converted = validateAndConvertPoseFrame({
      frame,
      relativeTimestampMs: Math.max(0, frame.timestampMs),
      lastAcceptedTimestampMs: this.lastAcceptedTsMs,
      imageAspectRatio,
    });
    if (!converted.ok) {
      return this.getSnapshot();
    }

    this.lastAcceptedTsMs = converted.sample.timestampMs;
    this.sampleBuffer.push(converted.sample);

    // Keep rolling ~3000ms buffer so 2000ms windows stay current without unbounded growth.
    const cutoff = converted.sample.timestampMs - 3000;
    while (this.sampleBuffer.length > 0 && this.sampleBuffer[0]!.timestampMs < cutoff) {
      this.sampleBuffer.shift();
    }

    if (
      converted.sample.timestampMs - this.lastWindowEvaluatedMs <
      DEFAULT_TEMPORAL_WINDOW_CONFIG.windowStrideMs
    ) {
      return this.getSnapshot();
    }

    if (this.sampleBuffer.length < DEFAULT_TEMPORAL_WINDOW_CONFIG.minValidSamplesPerWindow) {
      return this.getSnapshot();
    }

    const syntheticRollingClip: RawRecordedClip = {
      schemaVersion: DATASET_SCHEMA_VERSION,
      clipId: 'live_rolling_buffer',
      participantId: 'local_live',
      exerciseId: 'unknown',
      cameraOrientation: 'side_or_45_deg',
      consentAccepted: true,
      consentVersion: DATASET_CONSENT_VERSION,
      captureTimestamp: new Date().toISOString(),
      targetSampleRateHz: DEFAULT_TEMPORAL_WINDOW_CONFIG.targetSampleRateHz,
      durationMs:
        this.sampleBuffer[this.sampleBuffer.length - 1]!.timestampMs -
        this.sampleBuffer[0]!.timestampMs,
      actualSampleRate: DEFAULT_TEMPORAL_WINDOW_CONFIG.targetSampleRateHz,
      modelVersion: this.artifact.modelVersion,
      frameCount: this.sampleBuffer.length,
      validFrameCount: this.sampleBuffer.length,
      rejectedFrameCount: 0,
      samples: this.sampleBuffer,
    };

    const { windows } = buildTemporalWindowsForClip(syntheticRollingClip);
    const latestWindow = windows[windows.length - 1];
    if (!latestWindow) {
      return this.getSnapshot();
    }

    this.lastWindowEvaluatedMs = converted.sample.timestampMs;
    const pred = predictWindowWithRandomForest(
      this.artifact,
      latestWindow.features,
      this.minConfidence,
    );

    if (!pred.rejectedLowConfidence && !pred.rejectedAsIdle && !pred.rejectedAsUnknown) {
      this.recentStableLabels = [
        ...this.recentStableLabels,
        pred.predictedLabel,
      ].slice(-this.requiredStableWindows);
    } else {
      this.recentStableLabels = [];
    }

    const isStableMatch =
      this.recentStableLabels.length === this.requiredStableWindows &&
      this.recentStableLabels.every((l) => l === pred.predictedLabel) &&
      isSupportedExerciseId(pred.predictedLabel);

    this.latestSnapshot = {
      modelStatus: 'ready',
      modelVersion: pred.modelVersion,
      statusMessage: this.statusMessage,
      detectedLabel: pred.predictedLabel,
      stableSuggestedExercise: isStableMatch ? (pred.predictedLabel as SupportedExerciseId) : null,
      confidence: Math.round(pred.confidence * 1000) / 1000,
      rejectedLowConfidence: pred.rejectedLowConfidence,
      rejectedAsIdle: pred.rejectedAsIdle,
      updatedAtMs: converted.sample.timestampMs,
    };

    return this.getSnapshot();
  }
}
