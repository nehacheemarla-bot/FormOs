import { z } from 'zod';
import { buildApiUrl } from '../app/runtimeConfig';
import { EXERCISE_CATALOGUE } from '../exercises/exerciseRegistry';
import {
  ExerciseCatalogItemResponseSchema,
  type EnrichedExerciseDefinition,
} from '../exercises/exerciseTypes';

export const EXERCISE_CATALOG_API_URL = '/api/exercises';

export const ExerciseCatalogApiResponseSchema = z.object({
  source: z.enum(['exercisedb_v1', 'local_catalogue']),
  upstreamStatus: z.enum(['ok', 'rate_limited', 'error', 'disabled']),
  attribution: z.string().nullable(),
  error: z.string().optional(),
  exercises: z.array(ExerciseCatalogItemResponseSchema),
});

export type ExerciseCatalogApiResponse = z.infer<typeof ExerciseCatalogApiResponseSchema>;

export function getOfflineFallbackCatalog(): ExerciseCatalogApiResponse {
  return {
    source: 'local_catalogue',
    upstreamStatus: 'disabled',
    attribution: null,
    exercises: EXERCISE_CATALOGUE.map((def): EnrichedExerciseDefinition => ({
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
    })),
  };
}

/**
 * Fetches curated multi-exercise metadata from /api/exercises cleanly and falls back
 * synchronously to the verified local 10-exercise catalogue whenever offline.
 */
export async function fetchExerciseCatalog(options: {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
} = {}): Promise<ExerciseCatalogApiResponse> {
  const fetchFn = options.fetchImpl ?? fetch;
  try {
    const response = await fetchFn(buildApiUrl(EXERCISE_CATALOG_API_URL), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: options.signal,
    });
    if (!response.ok) {
      return getOfflineFallbackCatalog();
    }
    const raw = (await response.json()) as unknown;
    const parsed = ExerciseCatalogApiResponseSchema.safeParse(raw);
    return parsed.success ? parsed.data : getOfflineFallbackCatalog();
  } catch {
    return getOfflineFallbackCatalog();
  }
}
