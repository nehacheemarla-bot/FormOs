import { z } from 'zod';
import {
  EXERCISE_CATALOGUE,
  getExerciseDefinition,
  isSupportedExerciseId,
} from '../src/exercises/exerciseRegistry.js';
import type {
  EnrichedExerciseDefinition,
  ExerciseDefinition,
  SupportedExerciseId,
} from '../src/exercises/exerciseTypes.js';
import { sanitizeServerErrorMessage, type ServerEnv } from './env.js';

export const EXERCISEDB_ATTRIBUTION =
  'ExerciseDB API (exercisedb.dev) — AGPL-3.0 / Non-commercial exploration tier; media not used for ML model training.';

export const ExerciseDbRawItemSchema = z.object({
  exerciseId: z.string().min(1),
  name: z.string().min(1),
  gifUrl: z.string().url().optional(),
  imageUrl: z.string().url().optional(),
  videoUrl: z.string().url().optional(),
  targetMuscles: z.array(z.string()).default([]),
  secondaryMuscles: z.array(z.string()).default([]),
  bodyParts: z.array(z.string()).default([]),
  equipments: z.array(z.string()).default([]),
  instructions: z.array(z.string()).default([]),
});

export type ExerciseDbRawItem = z.infer<typeof ExerciseDbRawItemSchema>;

export const ExerciseDbListEnvelopeSchema = z.object({
  success: z.boolean().optional(),
  data: z.array(ExerciseDbRawItemSchema),
});

export interface ExerciseCatalogServiceResult {
  source: 'exercisedb_v1' | 'local_catalogue';
  upstreamStatus: 'ok' | 'rate_limited' | 'error' | 'disabled';
  attribution: string | null;
  error?: string;
  exercises: EnrichedExerciseDefinition[];
}

export interface ExerciseDbServiceOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  cacheTtlMs?: number;
  now?: () => number;
}

const EXERCISEDB_SYNONYMS: Record<SupportedExerciseId, readonly string[]> = {
  bodyweight_squat: ['bodyweight squat', 'air squat', 'squat'],
  push_up: ['push-up', 'push up', 'pushup'],
  forward_lunge: ['forward lunge', 'bodyweight lunge', 'lunge'],
  forearm_plank: ['forearm plank', 'front plank', 'plank'],
  jumping_jack: ['jumping jack', 'jumping jacks', 'star jump'],
  high_knees: ['high knees', 'high knee', 'high knee run'],
  mountain_climber: ['mountain climber', 'mountain climbers'],
  crunch: ['crunch', 'abdominal crunch', 'floor crunch'],
  glute_bridge: ['glute bridge', 'hip bridge', 'bridge'],
  calf_raise: ['calf raise', 'standing calf raise', 'bodyweight calf raise'],
};

function normalizeLabel(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function toLocalEnrichedExercise(def: ExerciseDefinition): EnrichedExerciseDefinition {
  return {
    exerciseId: def.exerciseId,
    exerciseDBId: def.exerciseDBId,
    displayName: def.displayName,
    description: def.description,
    targetMuscles: [...def.targetMuscles],
    secondaryMuscles: [...def.secondaryMuscles],
    requiredEquipment: [...def.requiredEquipment],
    difficulty: def.difficulty,
    instructions: [...def.instructions],
    coachingTips: [...def.coachingTips],
    recommendedCameraOrientation: def.recommendedCameraOrientation,
    measurementType: def.measurementType,
    relevantLandmarks: [...def.relevantLandmarks],
    catalogueAvailable: true,
    demonstrationAvailable: def.demonstrationAvailable,
    classifierAvailable: def.classifierAvailable,
    trackingEngineAvailable: def.trackingEngineAvailable,
    referenceImage: def.referenceImage,
    referenceMediaUrl: def.referenceMediaUrl,
    supportedMetrics: [...def.supportedMetrics],
    safetyConsiderations: [...def.safetyConsiderations],
    metadataSource: 'local_catalogue',
    attribution: null,
  };
}

/**
 * Matches curated internal exercise definitions against ExerciseDB records strictly using
 * normalized names and bodyweight constraints so unrelated exercises are never paired.
 */
export function matchExternalExerciseRecord(
  def: ExerciseDefinition,
  candidates: readonly ExerciseDbRawItem[],
): ExerciseDbRawItem | null {
  const synonyms = EXERCISEDB_SYNONYMS[def.exerciseId].map(normalizeLabel);
  for (const synonym of synonyms) {
    const exact = candidates.find((c) => normalizeLabel(c.name) === synonym);
    if (exact) return exact;
  }
  for (const synonym of synonyms) {
    const partial = candidates.find((c) => {
      const n = normalizeLabel(c.name);
      return n.includes(synonym) && (c.equipments.length === 0 || c.equipments.some((e) => normalizeLabel(e).includes('body')));
    });
    if (partial) return partial;
  }
  return null;
}

export function mergeLocalWithExerciseDb(
  def: ExerciseDefinition,
  ext: ExerciseDbRawItem | null,
): EnrichedExerciseDefinition {
  const local = toLocalEnrichedExercise(def);
  if (!ext) return local;

  const mediaUrl = ext.videoUrl ?? ext.gifUrl ?? null;
  const imageUrl = ext.imageUrl ?? null;

  return {
    ...local,
    exerciseDBId: ext.exerciseId,
    referenceImage: imageUrl,
    referenceMediaUrl: mediaUrl,
    demonstrationAvailable: Boolean(mediaUrl || imageUrl),
    targetMuscles: ext.targetMuscles.length > 0 ? ext.targetMuscles : local.targetMuscles,
    secondaryMuscles:
      ext.secondaryMuscles.length > 0 ? ext.secondaryMuscles : local.secondaryMuscles,
    instructions: ext.instructions.length > 0 ? ext.instructions : local.instructions,
    metadataSource: 'exercisedb_v1',
    attribution: EXERCISEDB_ATTRIBUTION,
  };
}

export class ExerciseDbService {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly now: () => number;

  private cachedResult: ExerciseCatalogServiceResult | null = null;
  private cacheExpiresAtMs = 0;

  constructor(options: ExerciseDbServiceOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = Math.max(500, options.timeoutMs ?? 5_000);
    this.cacheTtlMs = Math.max(0, options.cacheTtlMs ?? 15 * 60 * 1000);
    this.now = options.now ?? (() => Date.now());
  }

  clearCache(): void {
    this.cachedResult = null;
    this.cacheExpiresAtMs = 0;
  }

  async getCatalogue(
    env: ServerEnv,
    options: { exerciseId?: string; forceRefresh?: boolean } = {},
  ): Promise<ExerciseCatalogServiceResult> {
    const nowMs = this.now();

    if (!options.forceRefresh && this.cachedResult && nowMs < this.cacheExpiresAtMs) {
      return this.filterByExerciseId(this.cachedResult, options.exerciseId);
    }

    const baseUrl = (env.EXERCISEDB_API_BASE_URL || '').replace(/\/+$/, '');
    const fallbackItems = EXERCISE_CATALOGUE.map(toLocalEnrichedExercise);

    if (!baseUrl) {
      return this.filterByExerciseId(
        {
          source: 'local_catalogue',
          upstreamStatus: 'disabled',
          attribution: null,
          exercises: fallbackItems,
        },
        options.exerciseId,
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (env.EXERCISEDB_API_KEY) {
        headers['x-rapidapi-key'] = env.EXERCISEDB_API_KEY;
      }
      if (env.EXERCISEDB_API_HOST) {
        headers['x-rapidapi-host'] = env.EXERCISEDB_API_HOST;
      }

      // Bounded request using documented ExerciseDB v1 endpoint.
      const url = `${baseUrl}/exercises?offset=0&limit=100`;
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (response.status === 429) {
        const result: ExerciseCatalogServiceResult = {
          source: 'local_catalogue',
          upstreamStatus: 'rate_limited',
          attribution: null,
          error: 'ExerciseDB API rate limit reached; serving curated local catalogue.',
          exercises: fallbackItems,
        };
        this.storeCache(result, nowMs, Math.min(this.cacheTtlMs, 60_000));
        return this.filterByExerciseId(result, options.exerciseId);
      }

      if (!response.ok) {
        const result: ExerciseCatalogServiceResult = {
          source: 'local_catalogue',
          upstreamStatus: 'error',
          attribution: null,
          error: `ExerciseDB API returned HTTP ${response.status}; serving curated local catalogue.`,
          exercises: fallbackItems,
        };
        return this.filterByExerciseId(result, options.exerciseId);
      }

      const rawJson = (await response.json()) as unknown;
      const parsedEnvelope = ExerciseDbListEnvelopeSchema.safeParse(rawJson);
      if (!parsedEnvelope.success) {
        const result: ExerciseCatalogServiceResult = {
          source: 'local_catalogue',
          upstreamStatus: 'error',
          attribution: null,
          error: 'ExerciseDB response validation failed; serving curated local catalogue.',
          exercises: fallbackItems,
        };
        return this.filterByExerciseId(result, options.exerciseId);
      }

      const externalItems = parsedEnvelope.data.data;
      const merged = EXERCISE_CATALOGUE.map((def) =>
        mergeLocalWithExerciseDb(def, matchExternalExerciseRecord(def, externalItems)),
      );
      const anyMatched = merged.some((item) => item.metadataSource === 'exercisedb_v1');

      const result: ExerciseCatalogServiceResult = {
        source: anyMatched ? 'exercisedb_v1' : 'local_catalogue',
        upstreamStatus: 'ok',
        attribution: anyMatched ? EXERCISEDB_ATTRIBUTION : null,
        exercises: merged,
      };
      this.storeCache(result, nowMs, this.cacheTtlMs);
      return this.filterByExerciseId(result, options.exerciseId);
    } catch (error) {
      const safeErr = sanitizeServerErrorMessage(
        error instanceof Error ? error.message : 'Unable to reach ExerciseDB API.',
      );
      const result: ExerciseCatalogServiceResult = {
        source: 'local_catalogue',
        upstreamStatus: 'error',
        attribution: null,
        error: `ExerciseDB unreachable (${safeErr}); serving curated local catalogue.`,
        exercises: fallbackItems,
      };
      return this.filterByExerciseId(result, options.exerciseId);
    } finally {
      clearTimeout(timer);
    }
  }

  private storeCache(result: ExerciseCatalogServiceResult, nowMs: number, ttlMs: number): void {
    if (ttlMs <= 0) return;
    this.cachedResult = result;
    this.cacheExpiresAtMs = nowMs + ttlMs;
  }

  private filterByExerciseId(
    result: ExerciseCatalogServiceResult,
    exerciseId?: string,
  ): ExerciseCatalogServiceResult {
    if (!exerciseId) return result;
    if (!isSupportedExerciseId(exerciseId)) {
      return { ...result, exercises: [] };
    }
    const filtered = result.exercises.filter((e) => e.exerciseId === exerciseId);
    return {
      ...result,
      exercises: filtered.length > 0 ? filtered : [toLocalEnrichedExercise(getExerciseDefinition(exerciseId))],
    };
  }
}

export const defaultExerciseDbService = new ExerciseDbService();
