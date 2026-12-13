import {
  DEFAULT_COLLECTION_TARGET_FPS,
  type RawRecordedClip,
} from './datasetTypes.js';
import type { RecognitionClassLabel } from './exerciseRecognitionTypes.js';
import {
  extractClipFrameFeatures,
  STATIC_FRAME_FEATURE_NAMES,
  VELOCITY_FRAME_FEATURE_NAMES,
  type ExtractedFrameFeatures,
} from './featureExtraction.js';

export interface TemporalWindowConfig {
  windowDurationMs: number;
  windowStrideMs: number;
  targetSampleRateHz: number;
  minValidSamplesPerWindow: number;
  minValidSampleRatio: number;
}

export const DEFAULT_TEMPORAL_WINDOW_CONFIG: TemporalWindowConfig = {
  windowDurationMs: 2000,
  windowStrideMs: 500,
  targetSampleRateHz: DEFAULT_COLLECTION_TARGET_FPS,
  minValidSamplesPerWindow: 15,
  minValidSampleRatio: 0.5,
};

export const STATIC_WINDOW_STATS = ['mean', 'std', 'min', 'max', 'range', 'delta'] as const;
export const VELOCITY_WINDOW_STATS = ['mean_abs', 'std', 'max_abs'] as const;

export const WINDOW_FEATURE_MANIFEST: readonly string[] = [
  ...STATIC_FRAME_FEATURE_NAMES.flatMap((feat) =>
    STATIC_WINDOW_STATS.map((stat) => `${feat}__${stat}`),
  ),
  ...VELOCITY_FRAME_FEATURE_NAMES.flatMap((feat) =>
    VELOCITY_WINDOW_STATS.map((stat) => `${feat}__${stat}`),
  ),
  'valid_sample_ratio',
];

export const EXPECTED_WINDOW_FEATURE_COUNT = WINDOW_FEATURE_MANIFEST.length; // 118

export interface ProcessedFeatureWindow {
  windowId: string;
  clipId: string;
  participantId: string;
  exerciseId: RecognitionClassLabel;
  cameraOrientation: RawRecordedClip['cameraOrientation'];
  windowStartMs: number;
  windowEndMs: number;
  frameCount: number;
  validFrameCount: number;
  validSampleRatio: number;
  features: Record<string, number | null>;
}

export interface ClipWindowingResult {
  windows: ProcessedFeatureWindow[];
  rejectedWindowsCount: number;
  frameFeatures: ExtractedFrameFeatures[];
}

function summarizeStaticSeries(values: Array<number | null>): {
  mean: number | null;
  std: number | null;
  min: number | null;
  max: number | null;
  range: number | null;
  delta: number | null;
} {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) {
    return { mean: null, std: null, min: null, max: null, range: null, delta: null };
  }
  const n = valid.length;
  const mean = valid.reduce((a, b) => a + b, 0) / n;
  const variance = valid.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance);
  let min = valid[0]!;
  let max = valid[0]!;
  for (const v of valid) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return {
    mean,
    std,
    min,
    max,
    range: max - min,
    delta: valid[n - 1]! - valid[0]!,
  };
}

function summarizeVelocitySeries(values: Array<number | null>): {
  mean_abs: number | null;
  std: number | null;
  max_abs: number | null;
} {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) {
    return { mean_abs: null, std: null, max_abs: null };
  }
  const n = valid.length;
  const mean = valid.reduce((a, b) => a + b, 0) / n;
  const variance = valid.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
  const absVals = valid.map((v) => Math.abs(v));
  const meanAbs = absVals.reduce((a, b) => a + b, 0) / n;
  let maxAbs = absVals[0]!;
  for (const a of absVals) {
    if (a > maxAbs) maxAbs = a;
  }
  return {
    mean_abs: meanAbs,
    std: Math.sqrt(variance),
    max_abs: maxAbs,
  };
}

/**
 * Generates sliding temporal feature windows strictly within one recorded clip.
 * Windows never span two clips and reject segments lacking sufficient valid normalized samples.
 */
export function buildTemporalWindowsForClip(
  clip: RawRecordedClip,
  config: Partial<TemporalWindowConfig> = {},
): ClipWindowingResult {
  const resolved: TemporalWindowConfig = {
    ...DEFAULT_TEMPORAL_WINDOW_CONFIG,
    ...config,
  };

  const frameFeatures = extractClipFrameFeatures(clip.samples);
  if (frameFeatures.length === 0) {
    return { windows: [], rejectedWindowsCount: 0, frameFeatures };
  }

  const firstTs = frameFeatures[0]!.timestampMs;
  const lastTs = frameFeatures[frameFeatures.length - 1]!.timestampMs;
  const expectedTargetFrames = Math.max(
    1,
    Math.round((resolved.windowDurationMs / 1000) * resolved.targetSampleRateHz),
  );

  const windows: ProcessedFeatureWindow[] = [];
  let rejectedWindowsCount = 0;

  if (lastTs - firstTs < resolved.windowDurationMs) {
    // Evaluate single window if span is shorter than windowDurationMs so quality gate records rejection cleanly.
    const validFrames = frameFeatures.filter((f) => f.normalizedValid).length;
    const validSampleRatio = Math.min(1, validFrames / expectedTargetFrames);
    if (
      validFrames >= resolved.minValidSamplesPerWindow &&
      validSampleRatio >= resolved.minValidSampleRatio
    ) {
      windows.push(
        assembleWindow({
          clip,
          windowIndex: 0,
          windowStartMs: firstTs,
          windowEndMs: lastTs,
          slice: frameFeatures,
          validFrames,
          validSampleRatio,
        }),
      );
    } else {
      rejectedWindowsCount += 1;
    }
    return { windows, rejectedWindowsCount, frameFeatures };
  }

  let windowIndex = 0;
  for (
    let startMs = firstTs;
    startMs + resolved.windowDurationMs <= lastTs + 1e-6;
    startMs += resolved.windowStrideMs
  ) {
    const endMs = startMs + resolved.windowDurationMs;
    const slice = frameFeatures.filter((f) => f.timestampMs >= startMs && f.timestampMs <= endMs);
    const validFrames = slice.filter((f) => f.normalizedValid).length;
    const validSampleRatio = Math.min(1, validFrames / expectedTargetFrames);

    if (
      validFrames < resolved.minValidSamplesPerWindow ||
      validSampleRatio < resolved.minValidSampleRatio
    ) {
      rejectedWindowsCount += 1;
      continue;
    }

    windows.push(
      assembleWindow({
        clip,
        windowIndex,
        windowStartMs: startMs,
        windowEndMs: endMs,
        slice,
        validFrames,
        validSampleRatio,
      }),
    );
    windowIndex += 1;
  }

  return { windows, rejectedWindowsCount, frameFeatures };
}

function assembleWindow(params: {
  clip: RawRecordedClip;
  windowIndex: number;
  windowStartMs: number;
  windowEndMs: number;
  slice: ExtractedFrameFeatures[];
  validFrames: number;
  validSampleRatio: number;
}): ProcessedFeatureWindow {
  const { clip, windowIndex, windowStartMs, windowEndMs, slice, validFrames, validSampleRatio } =
    params;
  const features: Record<string, number | null> = {};

  for (const name of STATIC_FRAME_FEATURE_NAMES) {
    const stats = summarizeStaticSeries(slice.map((f) => f.values[name]));
    features[`${name}__mean`] = stats.mean;
    features[`${name}__std`] = stats.std;
    features[`${name}__min`] = stats.min;
    features[`${name}__max`] = stats.max;
    features[`${name}__range`] = stats.range;
    features[`${name}__delta`] = stats.delta;
  }

  for (const name of VELOCITY_FRAME_FEATURE_NAMES) {
    const stats = summarizeVelocitySeries(slice.map((f) => f.values[name]));
    features[`${name}__mean_abs`] = stats.mean_abs;
    features[`${name}__std`] = stats.std;
    features[`${name}__max_abs`] = stats.max_abs;
  }

  features.valid_sample_ratio = Math.round(validSampleRatio * 10000) / 10000;

  return {
    windowId: `${clip.clipId}__w${String(windowIndex).padStart(3, '0')}`,
    clipId: clip.clipId,
    participantId: clip.participantId,
    exerciseId: clip.exerciseId,
    cameraOrientation: clip.cameraOrientation,
    windowStartMs: Math.round(windowStartMs * 1000) / 1000,
    windowEndMs: Math.round(windowEndMs * 1000) / 1000,
    frameCount: slice.length,
    validFrameCount: validFrames,
    validSampleRatio: features.valid_sample_ratio,
    features,
  };
}

export function buildTemporalWindowsForDataset(
  clips: RawRecordedClip[],
  config: Partial<TemporalWindowConfig> = {},
): {
  windows: ProcessedFeatureWindow[];
  rejectedWindowsCount: number;
} {
  const allWindows: ProcessedFeatureWindow[] = [];
  let rejectedWindowsCount = 0;

  for (const clip of clips) {
    const res = buildTemporalWindowsForClip(clip, config);
    allWindows.push(...res.windows);
    rejectedWindowsCount += res.rejectedWindowsCount;
  }

  return { windows: allWindows, rejectedWindowsCount };
}

/**
 * Serializes processed temporal feature windows to CSV with metadata columns followed by all 118
 * ordered features from WINDOW_FEATURE_MANIFEST. Null features remain empty cells (never fabricated zeros).
 */
export function serializeFeatureWindowsCsv(windows: ProcessedFeatureWindow[]): string {
  const metaHeaders = [
    'window_id',
    'clip_id',
    'participant_id',
    'exercise_id',
    'camera_orientation',
    'window_start_ms',
    'window_end_ms',
    'frame_count',
    'valid_frame_count',
  ];
  const headers = [...metaHeaders, ...WINDOW_FEATURE_MANIFEST];
  const rows = [headers.join(',')];

  for (const w of windows) {
    const metaValues = [
      w.windowId,
      w.clipId,
      w.participantId,
      w.exerciseId,
      w.cameraOrientation,
      String(w.windowStartMs),
      String(w.windowEndMs),
      String(w.frameCount),
      String(w.validFrameCount),
    ];
    const featValues = WINDOW_FEATURE_MANIFEST.map((name) => {
      const val = w.features[name];
      if (val === null || val === undefined || !Number.isFinite(val)) {
        return '';
      }
      return String(Math.round(val * 1_000_000) / 1_000_000);
    });
    rows.push([...metaValues, ...featValues].join(','));
  }

  return rows.join('\n');
}
