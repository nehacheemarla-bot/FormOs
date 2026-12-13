import { computeAverageLandmarkVisibility } from '../features/pose/poseMetrics.js';
import type { PoseFrame, PoseLandmark } from '../types/contracts.js';
import type { RecognitionClassLabel } from './exerciseRecognitionTypes.js';
import {
  DATASET_CONSENT_VERSION,
  DATASET_SCHEMA_VERSION,
  DEFAULT_COLLECTION_TARGET_FPS,
  DEFAULT_MIN_FRAME_VISIBILITY,
  EXPECTED_BLAZEPOSE_LANDMARKS,
  RawPoseSampleSchema,
  RawRecordedClipSchema,
  validateAnonymousParticipantId,
  type DatasetCameraOrientation,
  type FrameRejectionReason,
  type RawImageLandmarkSample,
  type RawPoseSample,
  type RawRecordedClip,
  type WorldLandmarkSample,
} from './datasetTypes.js';

export interface StartClipRecorderOptions {
  clipId?: string;
  participantId: string;
  exerciseId: RecognitionClassLabel;
  cameraOrientation: DatasetCameraOrientation;
  consentAccepted: boolean;
  targetSampleRateHz?: number;
  minVisibility?: number;
  modelVersion?: string;
  frameWidth?: number;
  frameHeight?: number;
  startedAtMs?: number;
  captureTimestampIso?: string;
}

export interface FrameIngestionResult {
  status: 'accepted' | 'rate_limited' | 'rejected';
  reason?: FrameRejectionReason;
  sample?: RawPoseSample;
}

export interface RecorderLiveStats {
  validFrameCount: number;
  rejectedFrameCount: number;
  rateLimitedFrameCount: number;
  totalObservedFrames: number;
  rejectionBreakdown: Record<FrameRejectionReason, number>;
  elapsedMs: number;
  actualSampleRate: number;
  lastTrackingConfidence: number | null;
}

function emptyRejectionBreakdown(): Record<FrameRejectionReason, number> {
  return {
    tracking_lost: 0,
    missing_landmarks: 0,
    invalid_coordinates: 0,
    low_visibility: 0,
    non_monotonic_timestamp: 0,
    invalid_aspect_ratio: 0,
  };
}

function isFiniteCoordLandmark(lm: PoseLandmark | undefined): lm is PoseLandmark {
  return (
    lm !== undefined &&
    Number.isFinite(lm.x) &&
    Number.isFinite(lm.y) &&
    Number.isFinite(lm.z)
  );
}

/**
 * Validates and converts one MediaPipe PoseFrame into a schema-compliant RawPoseSample
 * using actual elapsed timestamps without inventing coordinates or confidence.
 */
export function validateAndConvertPoseFrame(params: {
  frame: PoseFrame;
  relativeTimestampMs: number;
  lastAcceptedTimestampMs: number | null;
  imageAspectRatio: number;
  minVisibility?: number;
  frameWidth?: number;
  frameHeight?: number;
}): { ok: true; sample: RawPoseSample } | { ok: false; reason: FrameRejectionReason } {
  const {
    frame,
    relativeTimestampMs,
    lastAcceptedTimestampMs,
    imageAspectRatio,
    minVisibility = DEFAULT_MIN_FRAME_VISIBILITY,
    frameWidth,
    frameHeight,
  } = params;

  if (!Number.isFinite(relativeTimestampMs) || relativeTimestampMs < 0) {
    return { ok: false, reason: 'non_monotonic_timestamp' };
  }
  if (lastAcceptedTimestampMs !== null && relativeTimestampMs <= lastAcceptedTimestampMs) {
    return { ok: false, reason: 'non_monotonic_timestamp' };
  }
  if (!Number.isFinite(imageAspectRatio) || imageAspectRatio <= 0) {
    return { ok: false, reason: 'invalid_aspect_ratio' };
  }
  if (!frame.trackingOk) {
    return { ok: false, reason: 'tracking_lost' };
  }
  if (!Array.isArray(frame.landmarks) || frame.landmarks.length !== EXPECTED_BLAZEPOSE_LANDMARKS) {
    return { ok: false, reason: 'missing_landmarks' };
  }

  const normalizedImageLandmarks: RawImageLandmarkSample[] = [];
  for (const lm of frame.landmarks) {
    if (!isFiniteCoordLandmark(lm)) {
      return { ok: false, reason: 'invalid_coordinates' };
    }
    const vis =
      typeof lm.visibility === 'number' && Number.isFinite(lm.visibility)
        ? Math.min(1, Math.max(0, lm.visibility))
        : null;
    if (vis === null) {
      return { ok: false, reason: 'low_visibility' };
    }
    const presenceVal = (lm as PoseLandmark & { presence?: number }).presence;
    const item: RawImageLandmarkSample = {
      x: lm.x,
      y: lm.y,
      z: lm.z,
      visibility: vis,
    };
    if (typeof presenceVal === 'number' && Number.isFinite(presenceVal)) {
      item.presence = Math.min(1, Math.max(0, presenceVal));
    }
    normalizedImageLandmarks.push(item);
  }

  const avgVis = computeAverageLandmarkVisibility(normalizedImageLandmarks);
  if (avgVis === null || avgVis < minVisibility) {
    return { ok: false, reason: 'low_visibility' };
  }

  let worldLandmarksOut: WorldLandmarkSample[] | undefined;
  if (Array.isArray(frame.worldLandmarks)) {
    if (frame.worldLandmarks.length !== EXPECTED_BLAZEPOSE_LANDMARKS) {
      worldLandmarksOut = undefined;
    } else {
      const convertedWorld: WorldLandmarkSample[] = [];
      let allWorldValid = true;
      for (const wlm of frame.worldLandmarks) {
        if (!isFiniteCoordLandmark(wlm)) {
          allWorldValid = false;
          break;
        }
        const entry: WorldLandmarkSample = {
          x: wlm.x,
          y: wlm.y,
          z: wlm.z,
        };
        if (typeof wlm.visibility === 'number' && Number.isFinite(wlm.visibility)) {
          entry.visibility = Math.min(1, Math.max(0, wlm.visibility));
        }
        const wPresence = (wlm as PoseLandmark & { presence?: number }).presence;
        if (typeof wPresence === 'number' && Number.isFinite(wPresence)) {
          entry.presence = Math.min(1, Math.max(0, wPresence));
        }
        convertedWorld.push(entry);
      }
      if (allWorldValid) {
        worldLandmarksOut = convertedWorld;
      }
    }
  }

  const rawSample: RawPoseSample = {
    timestampMs: Math.round(relativeTimestampMs * 1000) / 1000,
    landmarks: normalizedImageLandmarks,
    trackingConfidence: Math.round(avgVis * 10000) / 10000,
    imageAspectRatio,
    ...(worldLandmarksOut ? { worldLandmarks: worldLandmarksOut } : {}),
    ...(typeof frameWidth === 'number' && frameWidth > 0 ? { frameWidth: Math.round(frameWidth) } : {}),
    ...(typeof frameHeight === 'number' && frameHeight > 0 ? { frameHeight: Math.round(frameHeight) } : {}),
  };

  const parsed = RawPoseSampleSchema.safeParse(rawSample);
  if (!parsed.success) {
    return { ok: false, reason: 'invalid_coordinates' };
  }
  return { ok: true, sample: parsed.data };
}

/**
 * Deterministic clip recorder enforcing explicit consent, anonymous IDs, actual-timestamp
 * ~15 FPS downsampling (never frame duplication), and strict invalid-frame rejection accounting.
 */
export class PoseClipRecorder {
  readonly clipId: string;
  readonly participantId: string;
  readonly exerciseId: RecognitionClassLabel;
  readonly cameraOrientation: DatasetCameraOrientation;
  readonly targetSampleRateHz: number;
  readonly minVisibility: number;
  readonly modelVersion: string;
  readonly captureTimestamp: string;
  readonly frameWidth?: number;
  readonly frameHeight?: number;

  private startedAtMs: number | null;
  private lastSampleTimestampMs: number | null = null;
  private lastObservedTimestampMs = 0;
  private samples: RawPoseSample[] = [];
  private validFrameCount = 0;
  private rejectedFrameCount = 0;
  private rateLimitedFrameCount = 0;
  private lastTrackingConfidence: number | null = null;
  private rejectionBreakdown: Record<FrameRejectionReason, number> = emptyRejectionBreakdown();
  private stopped = false;

  constructor(options: StartClipRecorderOptions) {
    if (!options.consentAccepted) {
      throw new Error('Explicit participant consent is required before dataset recording.');
    }
    const idCheck = validateAnonymousParticipantId(options.participantId);
    if (!idCheck.valid) {
      throw new Error(idCheck.error ?? 'Invalid anonymous participant ID.');
    }

    this.clipId =
      options.clipId ??
      `clip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.participantId = idCheck.normalized;
    this.exerciseId = options.exerciseId;
    this.cameraOrientation = options.cameraOrientation;
    this.targetSampleRateHz = Math.max(
      1,
      Math.min(60, options.targetSampleRateHz ?? DEFAULT_COLLECTION_TARGET_FPS),
    );
    this.minVisibility = options.minVisibility ?? DEFAULT_MIN_FRAME_VISIBILITY;
    this.modelVersion = options.modelVersion ?? 'mediapipe-pose-landmarker-lite-v1';
    this.captureTimestamp = options.captureTimestampIso ?? new Date().toISOString();
    this.frameWidth = options.frameWidth;
    this.frameHeight = options.frameHeight;
    this.startedAtMs =
      typeof options.startedAtMs === 'number' && Number.isFinite(options.startedAtMs)
        ? options.startedAtMs
        : null;
  }

  ingestFrame(frame: PoseFrame, imageAspectRatio: number): FrameIngestionResult {
    if (this.stopped) {
      throw new Error('Cannot ingest pose frames after PoseClipRecorder has stopped.');
    }

    if (this.startedAtMs === null) {
      this.startedAtMs = Number.isFinite(frame.timestampMs) ? frame.timestampMs : 0;
    }

    const relativeMs = frame.timestampMs - this.startedAtMs;
    if (relativeMs < 0) {
      this.rejectedFrameCount += 1;
      this.rejectionBreakdown.non_monotonic_timestamp += 1;
      return { status: 'rejected', reason: 'non_monotonic_timestamp' };
    }

    this.lastObservedTimestampMs = Math.max(this.lastObservedTimestampMs, relativeMs);

    const minIntervalMs = 1000 / this.targetSampleRateHz;
    if (
      this.lastSampleTimestampMs !== null &&
      relativeMs - this.lastSampleTimestampMs < minIntervalMs - 1e-6
    ) {
      // Skip oversampled frames cleanly rather than inflating invalid-frame counts or duplicating data.
      this.rateLimitedFrameCount += 1;
      return { status: 'rate_limited' };
    }

    const validated = validateAndConvertPoseFrame({
      frame,
      relativeTimestampMs: relativeMs,
      lastAcceptedTimestampMs: this.lastSampleTimestampMs,
      imageAspectRatio,
      minVisibility: this.minVisibility,
      frameWidth: this.frameWidth,
      frameHeight: this.frameHeight,
    });

    if (!validated.ok) {
      this.rejectedFrameCount += 1;
      this.rejectionBreakdown[validated.reason] += 1;
      return { status: 'rejected', reason: validated.reason };
    }

    this.samples.push(validated.sample);
    this.validFrameCount += 1;
    this.lastSampleTimestampMs = validated.sample.timestampMs;
    this.lastTrackingConfidence = validated.sample.trackingConfidence;

    return { status: 'accepted', sample: validated.sample };
  }

  getLiveStats(): RecorderLiveStats {
    const durationMs = this.computeDurationMs();
    return {
      validFrameCount: this.validFrameCount,
      rejectedFrameCount: this.rejectedFrameCount,
      rateLimitedFrameCount: this.rateLimitedFrameCount,
      totalObservedFrames:
        this.validFrameCount + this.rejectedFrameCount + this.rateLimitedFrameCount,
      rejectionBreakdown: { ...this.rejectionBreakdown },
      elapsedMs: durationMs,
      actualSampleRate: this.computeActualSampleRate(durationMs),
      lastTrackingConfidence: this.lastTrackingConfidence,
    };
  }

  private computeDurationMs(): number {
    if (this.samples.length === 0) {
      return Math.max(0, Math.round(this.lastObservedTimestampMs));
    }
    const span = Math.max(
      this.lastObservedTimestampMs,
      this.samples[this.samples.length - 1]!.timestampMs,
    );
    return Math.round(span);
  }

  private computeActualSampleRate(durationMs: number): number {
    if (this.samples.length === 0 || durationMs <= 0) {
      return 0;
    }
    if (this.samples.length === 1) {
      return Math.round((1000 / Math.max(durationMs, 1)) * 100) / 100;
    }
    const firstTs = this.samples[0]!.timestampMs;
    const lastTs = this.samples[this.samples.length - 1]!.timestampMs;
    const spanMs = Math.max(1, lastTs - firstTs);
    return Math.round((((this.samples.length - 1) * 1000) / spanMs) * 100) / 100;
  }

  finalize(): RawRecordedClip {
    this.stopped = true;
    const durationMs = this.computeDurationMs();
    const actualSampleRate = this.computeActualSampleRate(durationMs);

    const clip: RawRecordedClip = {
      schemaVersion: DATASET_SCHEMA_VERSION,
      clipId: this.clipId,
      participantId: this.participantId,
      exerciseId: this.exerciseId,
      cameraOrientation: this.cameraOrientation,
      consentAccepted: true,
      consentVersion: DATASET_CONSENT_VERSION,
      captureTimestamp: this.captureTimestamp,
      targetSampleRateHz: this.targetSampleRateHz,
      durationMs,
      actualSampleRate,
      modelVersion: this.modelVersion,
      frameCount: this.validFrameCount + this.rejectedFrameCount,
      validFrameCount: this.validFrameCount,
      rejectedFrameCount: this.rejectedFrameCount,
      samples: [...this.samples],
    };

    return RawRecordedClipSchema.parse(clip);
  }
}
