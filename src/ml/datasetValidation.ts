import {
  CAMERA_ORIENTATION_VALUES,
  type DatasetCameraOrientation,
  type RawRecordedClip,
} from './datasetTypes.js';
import {
  RECOGNITION_CLASS_LABELS,
  type RecognitionClassLabel,
} from './exerciseRecognitionTypes.js';
import {
  buildTemporalWindowsForDataset,
  DEFAULT_TEMPORAL_WINDOW_CONFIG,
  EXPECTED_WINDOW_FEATURE_COUNT,
  WINDOW_FEATURE_MANIFEST,
  type ProcessedFeatureWindow,
  type TemporalWindowConfig,
} from './temporalWindowing.js';

export interface DatasetValidationOptions {
  minClipDurationMs?: number;
  minTrackingConfidence?: number;
  minClipsPerClass?: number;
  windowConfig?: Partial<TemporalWindowConfig>;
}

export interface DatasetValidationReport {
  generatedAtIso: string;
  participantCount: number;
  clipCount: number;
  validSampleCount: number;
  rejectedSampleCount: number;
  featureWindowCount: number;
  rejectedWindowCount: number;
  windowFeatureCount: number;
  classDistribution: Record<RecognitionClassLabel, number>;
  participantDistribution: Record<string, number>;
  cameraOrientationDistribution: Record<DatasetCameraOrientation, number>;
  missingFeatureValuesCount: number;
  invalidNumericValuesCount: number;
  duplicateClipIds: string[];
  shortClipIds: string[];
  lowConfidenceClipIds: string[];
  underrepresentedClasses: Array<{
    exerciseId: RecognitionClassLabel;
    clipCount: number;
  }>;
  warnings: string[];
  hasBlockingIssues: boolean;
}

export interface ParticipantSplitManifest {
  generatedAtIso: string;
  strategy: 'participant_grouped_holdout';
  totalParticipants: number;
  totalClips: number;
  totalWindows: number;
  evaluationProtocolComplete: boolean;
  warnings: string[];
  splits: {
    train_dev: {
      participants: string[];
      clipIds: string[];
      windowCount: number;
      cvFolds: Array<{
        foldIndex: number;
        validationParticipant: string;
        trainParticipants: string[];
      }>;
    };
    test: {
      participants: string[];
      clipIds: string[];
      windowCount: number;
    };
  };
}

function emptyClassDistribution(): Record<RecognitionClassLabel, number> {
  const out = {} as Record<RecognitionClassLabel, number>;
  for (const label of RECOGNITION_CLASS_LABELS) {
    out[label] = 0;
  }
  return out;
}

function emptyOrientationDistribution(): Record<DatasetCameraOrientation, number> {
  const out = {} as Record<DatasetCameraOrientation, number>;
  for (const orientation of CAMERA_ORIENTATION_VALUES) {
    out[orientation] = 0;
  }
  return out;
}

/**
 * Validates collected dataset clips, computes class/participant/orientation coverage,
 * checks temporal window counts, flags short/low-confidence/duplicate clips, and warns
 * about underrepresented classes without fabricating invalid samples.
 */
export function validateDatasetCollection(
  clips: RawRecordedClip[],
  options: DatasetValidationOptions = {},
): {
  report: DatasetValidationReport;
  windows: ProcessedFeatureWindow[];
} {
  const minClipDurationMs = options.minClipDurationMs ?? DEFAULT_TEMPORAL_WINDOW_CONFIG.windowDurationMs;
  const minTrackingConfidence = options.minTrackingConfidence ?? 0.55;
  const minClipsPerClass = options.minClipsPerClass ?? 4;

  const classDistribution = emptyClassDistribution();
  const participantDistribution: Record<string, number> = {};
  const cameraOrientationDistribution = emptyOrientationDistribution();

  const seenClipIds = new Set<string>();
  const duplicateClipIds: string[] = [];
  const shortClipIds: string[] = [];
  const lowConfidenceClipIds: string[] = [];

  let validSampleCount = 0;
  let rejectedSampleCount = 0;
  let invalidNumericValuesCount = 0;

  for (const clip of clips) {
    if (seenClipIds.has(clip.clipId)) {
      duplicateClipIds.push(clip.clipId);
    } else {
      seenClipIds.add(clip.clipId);
    }

    classDistribution[clip.exerciseId] += 1;
    participantDistribution[clip.participantId] =
      (participantDistribution[clip.participantId] ?? 0) + 1;
    cameraOrientationDistribution[clip.cameraOrientation] += 1;

    validSampleCount += clip.validFrameCount;
    rejectedSampleCount += clip.rejectedFrameCount;

    if (clip.durationMs < minClipDurationMs) {
      shortClipIds.push(clip.clipId);
    }

    if (clip.samples.length === 0) {
      lowConfidenceClipIds.push(clip.clipId);
    } else {
      let confSum = 0;
      for (const s of clip.samples) {
        if (!Number.isFinite(s.trackingConfidence) || !Number.isFinite(s.timestampMs)) {
          invalidNumericValuesCount += 1;
        } else {
          confSum += s.trackingConfidence;
        }
        for (const lm of s.landmarks) {
          if (
            !Number.isFinite(lm.x) ||
            !Number.isFinite(lm.y) ||
            !Number.isFinite(lm.z) ||
            !Number.isFinite(lm.visibility)
          ) {
            invalidNumericValuesCount += 1;
          }
        }
      }
      const meanConf = confSum / clip.samples.length;
      if (meanConf < minTrackingConfidence) {
        lowConfidenceClipIds.push(clip.clipId);
      }
    }
  }

  const { windows, rejectedWindowsCount } = buildTemporalWindowsForDataset(
    clips,
    options.windowConfig,
  );

  let missingFeatureValuesCount = 0;
  for (const w of windows) {
    for (const featName of WINDOW_FEATURE_MANIFEST) {
      const val = w.features[featName];
      if (val === null || val === undefined) {
        missingFeatureValuesCount += 1;
      } else if (!Number.isFinite(val)) {
        invalidNumericValuesCount += 1;
      }
    }
  }

  const underrepresentedClasses = RECOGNITION_CLASS_LABELS.filter(
    (label) => classDistribution[label] < minClipsPerClass,
  ).map((label) => ({
    exerciseId: label,
    clipCount: classDistribution[label],
  }));

  const warnings: string[] = [];
  if (clips.length === 0) {
    warnings.push('No genuine recorded clips exist yet in this dataset.');
  }
  if (duplicateClipIds.length > 0) {
    warnings.push(`Duplicate clip IDs detected: ${duplicateClipIds.join(', ')}.`);
  }
  if (shortClipIds.length > 0) {
    warnings.push(
      `${shortClipIds.length} clip(s) are shorter than ${minClipDurationMs}ms window duration.`,
    );
  }
  if (lowConfidenceClipIds.length > 0) {
    warnings.push(
      `${lowConfidenceClipIds.length} clip(s) have mean tracking confidence below ${minTrackingConfidence}.`,
    );
  }
  if (underrepresentedClasses.length > 0 && clips.length > 0) {
    warnings.push(
      `${underrepresentedClasses.length} class(es) have fewer than ${minClipsPerClass} recorded clips.`,
    );
  }
  if (Object.keys(participantDistribution).length < 4 && clips.length > 0) {
    warnings.push(
      `Only ${Object.keys(participantDistribution).length} participant(s) recorded; 4+ recommended for leak-free 3 train_dev / 1 held-out test protocol.`,
    );
  }

  const report: DatasetValidationReport = {
    generatedAtIso: new Date().toISOString(),
    participantCount: Object.keys(participantDistribution).length,
    clipCount: clips.length,
    validSampleCount,
    rejectedSampleCount,
    featureWindowCount: windows.length,
    rejectedWindowCount: rejectedWindowsCount,
    windowFeatureCount: EXPECTED_WINDOW_FEATURE_COUNT,
    classDistribution,
    participantDistribution,
    cameraOrientationDistribution,
    missingFeatureValuesCount,
    invalidNumericValuesCount,
    duplicateClipIds,
    shortClipIds,
    lowConfidenceClipIds,
    underrepresentedClasses,
    warnings,
    hasBlockingIssues: duplicateClipIds.length > 0 || invalidNumericValuesCount > 0,
  };

  return { report, windows };
}

/**
 * Generates leak-free participant-grouped splits so no participant or clip's windows
 * span both train_dev and held-out test sets. Marks evaluationProtocolComplete = false when
 * fewer than 4 independent participants are available.
 */
export function splitDatasetByParticipant(
  clips: RawRecordedClip[],
  windows: ProcessedFeatureWindow[],
  options: { testParticipantId?: string } = {},
): ParticipantSplitManifest {
  const uniqueParticipants = Array.from(new Set(clips.map((c) => c.participantId))).sort();
  const warnings: string[] = [];

  if (uniqueParticipants.length < 2) {
    warnings.push(
      'Independent model evaluation incomplete: at least 2 participants required (4 recommended: 3 train_dev + 1 held-out test).',
    );
    return {
      generatedAtIso: new Date().toISOString(),
      strategy: 'participant_grouped_holdout',
      totalParticipants: uniqueParticipants.length,
      totalClips: clips.length,
      totalWindows: windows.length,
      evaluationProtocolComplete: false,
      warnings,
      splits: {
        train_dev: {
          participants: uniqueParticipants,
          clipIds: clips.map((c) => c.clipId),
          windowCount: windows.length,
          cvFolds: [],
        },
        test: {
          participants: [],
          clipIds: [],
          windowCount: 0,
        },
      },
    };
  }

  const chosenTestParticipant =
    options.testParticipantId && uniqueParticipants.includes(options.testParticipantId)
      ? options.testParticipantId
      : uniqueParticipants[uniqueParticipants.length - 1]!;

  const trainDevParticipants = uniqueParticipants.filter((p) => p !== chosenTestParticipant);
  const testParticipants = [chosenTestParticipant];

  const evaluationProtocolComplete = trainDevParticipants.length >= 3 && testParticipants.length >= 1;
  if (!evaluationProtocolComplete) {
    warnings.push(
      `Only ${uniqueParticipants.length} participants present (${trainDevParticipants.length} train_dev, 1 test). Protocol requires >= 3 train_dev + >= 1 held-out test participant.`,
    );
  }

  const trainClipIds = clips
    .filter((c) => trainDevParticipants.includes(c.participantId))
    .map((c) => c.clipId);
  const testClipIds = clips
    .filter((c) => testParticipants.includes(c.participantId))
    .map((c) => c.clipId);

  const trainWindowCount = windows.filter((w) =>
    trainDevParticipants.includes(w.participantId),
  ).length;
  const testWindowCount = windows.filter((w) =>
    testParticipants.includes(w.participantId),
  ).length;

  const cvFolds = trainDevParticipants.map((valP, idx) => ({
    foldIndex: idx,
    validationParticipant: valP,
    trainParticipants: trainDevParticipants.filter((p) => p !== valP),
  }));

  return {
    generatedAtIso: new Date().toISOString(),
    strategy: 'participant_grouped_holdout',
    totalParticipants: uniqueParticipants.length,
    totalClips: clips.length,
    totalWindows: windows.length,
    evaluationProtocolComplete,
    warnings,
    splits: {
      train_dev: {
        participants: trainDevParticipants,
        clipIds: trainClipIds,
        windowCount: trainWindowCount,
        cvFolds,
      },
      test: {
        participants: testParticipants,
        clipIds: testClipIds,
        windowCount: testWindowCount,
      },
    },
  };
}
