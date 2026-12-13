import { z } from 'zod';
import { DATASET_SCHEMA_VERSION } from './datasetTypes.js';
import {
  DEFAULT_CLASSIFIER_MIN_CONFIDENCE,
  RECOGNITION_CLASS_LABELS,
  type RecognitionClassLabel,
} from './exerciseRecognitionTypes.js';
import { WINDOW_FEATURE_MANIFEST } from './temporalWindowing.js';

export const DecisionTreeNodeSchema = z.discriminatedUnion('leaf', [
  z.object({
    leaf: z.literal(true),
    probs: z.array(z.number().min(0).max(1)).length(RECOGNITION_CLASS_LABELS.length),
  }),
  z.object({
    leaf: z.literal(false),
    featureIndex: z.number().int().min(0).max(WINDOW_FEATURE_MANIFEST.length - 1),
    threshold: z.number().finite(),
    left: z.number().int().nonnegative(),
    right: z.number().int().nonnegative(),
  }),
]);

export const ExportedRandomForestArtifactSchema = z.object({
  modelVersion: z.string().min(1),
  featureSchemaVersion: z.literal(DATASET_SCHEMA_VERSION),
  algorithm: z.literal('RandomForestClassifier'),
  orderedFeatureNames: z
    .array(z.string())
    .length(WINDOW_FEATURE_MANIFEST.length)
    .refine(
      (names) => names.every((name, idx) => name === WINDOW_FEATURE_MANIFEST[idx]),
      'Feature manifest order mismatch with runtime feature extraction.',
    ),
  classLabels: z
    .array(z.string())
    .length(RECOGNITION_CLASS_LABELS.length)
    .refine(
      (labels) => labels.every((lbl, idx) => lbl === RECOGNITION_CLASS_LABELS[idx]),
      'Class labels mismatch with RECOGNITION_CLASS_LABELS.',
    ),
  imputerMedians: z.array(z.number().finite()).length(WINDOW_FEATURE_MANIFEST.length),
  trees: z.array(z.array(DecisionTreeNodeSchema).min(1)).min(1),
  checksumSha256: z.string().min(16),
  trainingMetadata: z
    .object({
      trainedAtIso: z.string(),
      clipCount: z.number().int().nonnegative(),
      windowCount: z.number().int().nonnegative(),
    })
    .passthrough(),
  evaluationMetadata: z.record(z.string(), z.unknown()).optional(),
});

export type ExportedRandomForestArtifact = z.infer<typeof ExportedRandomForestArtifactSchema>;

export interface ForestPredictionOutput {
  predictedLabel: RecognitionClassLabel;
  confidence: number;
  probabilities: Record<RecognitionClassLabel, number>;
  rejectedLowConfidence: boolean;
  rejectedAsIdle: boolean;
  rejectedAsUnknown: boolean;
  modelVersion: string;
}

/**
 * Deterministic browser-compatible inference over an exported scikit-learn RandomForestClassifier JSON artifact.
 * Uses only finite values or artifact training medians; zero Gemini calls and zero heuristic fabrication.
 */
export function predictWindowWithRandomForest(
  artifact: ExportedRandomForestArtifact,
  features: Record<string, number | null | undefined>,
  minConfidence = DEFAULT_CLASSIFIER_MIN_CONFIDENCE,
): ForestPredictionOutput {
  const x: number[] = WINDOW_FEATURE_MANIFEST.map((name, idx) => {
    const raw = features[name];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw;
    }
    return artifact.imputerMedians[idx] ?? 0;
  });

  const numClasses = RECOGNITION_CLASS_LABELS.length;
  const probAccum = new Float64Array(numClasses);

  for (const nodes of artifact.trees) {
    let idx = 0;
    let guard = 0;
    while (idx < nodes.length && guard < nodes.length) {
      guard += 1;
      const node = nodes[idx]!;
      if (node.leaf) {
        for (let c = 0; c < numClasses; c += 1) {
          probAccum[c]! += node.probs[c] ?? 0;
        }
        break;
      }
      const val = x[node.featureIndex] ?? 0;
      idx = val <= node.threshold ? node.left : node.right;
    }
  }

  const treeCount = artifact.trees.length;
  const probabilities = {} as Record<RecognitionClassLabel, number>;
  let bestLabel: RecognitionClassLabel = 'unknown';
  let bestProb = -1;

  for (let c = 0; c < numClasses; c += 1) {
    const label = RECOGNITION_CLASS_LABELS[c]!;
    const p = probAccum[c]! / treeCount;
    probabilities[label] = Math.round(p * 1_000_000) / 1_000_000;
    if (p > bestProb) {
      bestProb = p;
      bestLabel = label;
    }
  }

  const confidence = Math.max(0, Math.min(1, bestProb));
  const rejectedLowConfidence = confidence < minConfidence;
  const rejectedAsIdle = !rejectedLowConfidence && bestLabel === 'idle';
  const rejectedAsUnknown = !rejectedLowConfidence && bestLabel === 'unknown';

  return {
    predictedLabel: rejectedLowConfidence ? 'unknown' : bestLabel,
    confidence,
    probabilities,
    rejectedLowConfidence,
    rejectedAsIdle,
    rejectedAsUnknown,
    modelVersion: artifact.modelVersion,
  };
}
