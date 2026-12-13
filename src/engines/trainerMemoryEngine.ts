import type { FeedbackFrequency } from './coachingTypes';
import { MAX_REST_SECONDS, MIN_REST_SECONDS } from './workoutLifecycle';
import {
  CategoryValueSchemas,
  DEFAULT_LOCAL_PROFILE_ID,
  TRAINER_MEMORY_CATEGORIES,
  TRAINER_MEMORY_SCHEMA_VERSION,
  TrainerMemoryRecordSchema,
  type CoachingFrequencyValue,
  type CoachingStyleValue,
  type MemoryRetrievalIntent,
  type RelevantTrainerMemoryContext,
  type TrainerMemoryCategory,
  type TrainerMemoryRecord,
  type TrainerMemorySource,
  type TrainerMemoryValue,
} from './trainerMemoryTypes';

export const MEMORY_CATEGORY_LABELS: Record<TrainerMemoryCategory, string> = {
  fitness_goal: 'Fitness goal',
  experience_level: 'Experience level',
  equipment: 'Equipment availability',
  preferred_workout_duration_min: 'Preferred workout duration',
  preferred_rest_duration_sec: 'Preferred rest duration',
  coaching_style: 'Preferred coaching style',
  coaching_frequency: 'Coaching frequency',
};

const INTENT_CATEGORY_MAP: Record<MemoryRetrievalIntent, readonly TrainerMemoryCategory[]> = {
  workout_prep: [
    'fitness_goal',
    'experience_level',
    'equipment',
    'preferred_workout_duration_min',
    'preferred_rest_duration_sec',
  ],
  coaching: ['coaching_style', 'coaching_frequency', 'preferred_rest_duration_sec'],
  performance: ['fitness_goal', 'experience_level'],
  general: [...TRAINER_MEMORY_CATEGORIES],
};

export function isSupportedMemoryCategory(value: string): value is TrainerMemoryCategory {
  return (TRAINER_MEMORY_CATEGORIES as readonly string[]).includes(value);
}

/**
 * Validates and normalizes a preference value against its category-specific schema.
 * Rejects unsupported types, out-of-range numbers, and arbitrary unstructured strings.
 */
export function validateCategoryPreferenceValue<C extends TrainerMemoryCategory>(
  category: C,
  rawValue: unknown,
): { ok: true; value: TrainerMemoryValue } | { ok: false; error: string } {
  const schema = CategoryValueSchemas[category];
  // Allow comma-separated string coercion for equipment only if valid enum items
  let candidate = rawValue;
  if (category === 'equipment' && typeof rawValue === 'string') {
    candidate = rawValue
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  } else if (
    (category === 'preferred_rest_duration_sec' ||
      category === 'preferred_workout_duration_min') &&
    typeof rawValue === 'string'
  ) {
    const trimmed = rawValue.trim();
    if (/^\d+$/.test(trimmed)) {
      candidate = Number(trimmed);
    }
  } else if (typeof rawValue === 'string') {
    candidate = rawValue.trim().toLowerCase().replace(/\s+/g, '_');
  }
  const parsed = schema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid value for "${category}": ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    };
  }
  return { ok: true, value: parsed.data as TrainerMemoryValue };
}

export function formatPreferenceValue(
  category: TrainerMemoryCategory,
  value: TrainerMemoryValue,
): string {
  if (category === 'preferred_rest_duration_sec') {
    return `${String(value)}s`;
  }
  if (category === 'preferred_workout_duration_min') {
    return `${String(value)} min`;
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  return String(value).replace(/_/g, ' ');
}

export function serializePreferenceValue(value: TrainerMemoryValue): string {
  return JSON.stringify(value);
}

export function arePreferenceValuesEqual(
  a: TrainerMemoryValue,
  b: TrainerMemoryValue,
): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, idx) => v === b[idx]);
  }
  return a === b;
}

export function mapCoachingFrequencyToEngine(
  pref: CoachingFrequencyValue | null,
): FeedbackFrequency {
  switch (pref) {
    case 'essential':
      return 'low';
    case 'frequent':
      return 'high';
    case 'standard':
    default:
      return 'balanced';
  }
}

export function getConfirmedPreference<C extends TrainerMemoryCategory>(
  records: readonly TrainerMemoryRecord[],
  category: C,
): Extract<TrainerMemoryRecord, { category: C }> | null {
  const match = records.find(
    (r) => r.category === category && r.confirmationStatus === 'confirmed',
  );
  return (match as Extract<TrainerMemoryRecord, { category: C }>) ?? null;
}

export function getConfirmedPreferences(
  records: readonly TrainerMemoryRecord[],
  categoryFilter?: TrainerMemoryCategory,
): TrainerMemoryRecord[] {
  return records.filter(
    (r) =>
      r.confirmationStatus === 'confirmed' &&
      (!categoryFilter || r.category === categoryFilter),
  );
}

export function getPendingSuggestions(
  records: readonly TrainerMemoryRecord[],
): TrainerMemoryRecord[] {
  return records.filter((r) => r.confirmationStatus === 'pending');
}

export interface UpsertConfirmedPreferenceResult {
  ok: boolean;
  error?: string;
  records: TrainerMemoryRecord[];
  record?: TrainerMemoryRecord;
  previousValue?: TrainerMemoryValue | null;
  unchanged?: boolean;
}

/**
 * Creates or replaces the single authoritative confirmed preference for a category.
 * Rejects unconfirmed/non-explicit sources from overwriting confirmed user preferences.
 */
export function upsertConfirmedPreference(
  existingRecords: readonly TrainerMemoryRecord[],
  input: {
    category: TrainerMemoryCategory;
    value: unknown;
    source?: TrainerMemorySource;
    nowIso?: string;
  },
): UpsertConfirmedPreferenceResult {
  const source = input.source ?? 'explicit_user';
  if (source !== 'explicit_user') {
    return {
      ok: false,
      error: `Only confirmed explicit_user preferences can be persisted directly (received "${source}").`,
      records: [...existingRecords],
    };
  }

  const validated = validateCategoryPreferenceValue(input.category, input.value);
  if (!validated.ok) {
    return {
      ok: false,
      error: validated.error,
      records: [...existingRecords],
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const currentConfirmed = getConfirmedPreference(existingRecords, input.category);

  if (currentConfirmed && arePreferenceValuesEqual(currentConfirmed.value, validated.value)) {
    return {
      ok: true,
      records: [...existingRecords],
      record: currentConfirmed,
      previousValue: currentConfirmed.value,
      unchanged: true,
    };
  }

  const nextRecord = TrainerMemoryRecordSchema.parse({
    id: currentConfirmed?.id ?? `mem-${input.category}`,
    profileId: DEFAULT_LOCAL_PROFILE_ID,
    category: input.category,
    key: input.category,
    value: validated.value,
    source: 'explicit_user',
    confirmationStatus: 'confirmed',
    createdAtIso: currentConfirmed?.createdAtIso ?? nowIso,
    updatedAtIso: nowIso,
    lastUsedAtIso: currentConfirmed?.lastUsedAtIso ?? null,
    schemaVersion: TRAINER_MEMORY_SCHEMA_VERSION,
  });

  // Replace existing confirmed record AND remove any superseded pending record for the same category.
  const filtered = existingRecords.filter(
    (r) =>
      !(
        r.category === input.category &&
        (r.confirmationStatus === 'confirmed' || r.confirmationStatus === 'pending')
      ),
  );

  return {
    ok: true,
    records: [nextRecord, ...filtered],
    record: nextRecord,
    previousValue: currentConfirmed?.value ?? null,
    unchanged: false,
  };
}

/**
 * Adds a pending suggested preference without touching any confirmed preference.
 */
export function proposeSuggestedPreference(
  existingRecords: readonly TrainerMemoryRecord[],
  input: {
    category: TrainerMemoryCategory;
    value: unknown;
    reason: string;
    evidence?: string;
    nowIso?: string;
  },
): { ok: true; records: TrainerMemoryRecord[]; record: TrainerMemoryRecord } | { ok: false; error: string } {
  const validated = validateCategoryPreferenceValue(input.category, input.value);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }
  const nowIso = input.nowIso ?? new Date().toISOString();
  const record = TrainerMemoryRecordSchema.parse({
    id: `mem-sug-${input.category}-${Date.parse(nowIso) || Date.now()}`,
    profileId: DEFAULT_LOCAL_PROFILE_ID,
    category: input.category,
    key: input.category,
    value: validated.value,
    source: 'suggested_preference',
    confirmationStatus: 'pending',
    reason: input.reason.slice(0, 240),
    ...(input.evidence ? { evidence: input.evidence.slice(0, 240) } : {}),
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    lastUsedAtIso: null,
    schemaVersion: TRAINER_MEMORY_SCHEMA_VERSION,
  });

  const withoutOldPending = existingRecords.filter(
    (r) => !(r.category === input.category && r.confirmationStatus === 'pending'),
  );
  return {
    ok: true,
    records: [record, ...withoutOldPending],
    record,
  };
}

export function resolvePendingSuggestion(
  existingRecords: readonly TrainerMemoryRecord[],
  suggestionId: string,
  decision: 'confirmed' | 'dismissed',
  nowIso = new Date().toISOString(),
): { ok: true; records: TrainerMemoryRecord[]; record: TrainerMemoryRecord } | { ok: false; error: string } {
  const target = existingRecords.find(
    (r) => r.id === suggestionId && r.confirmationStatus === 'pending',
  );
  if (!target) {
    return { ok: false, error: `Pending preference suggestion "${suggestionId}" was not found.` };
  }

  if (decision === 'confirmed') {
    const promoted = upsertConfirmedPreference(existingRecords, {
      category: target.category,
      value: target.value,
      source: 'explicit_user',
      nowIso,
    });
    if (!promoted.ok || !promoted.record) {
      return { ok: false, error: promoted.error ?? 'Failed to confirm suggestion.' };
    }
    return { ok: true, records: promoted.records, record: promoted.record };
  }

  const dismissed = TrainerMemoryRecordSchema.parse({
    ...target,
    confirmationStatus: 'dismissed',
    updatedAtIso: nowIso,
  });
  const records = existingRecords.map((r) => (r.id === suggestionId ? dismissed : r));
  return { ok: true, records, record: dismissed };
}

export function deleteTrainerPreferenceRecord(
  existingRecords: readonly TrainerMemoryRecord[],
  target: { category?: TrainerMemoryCategory; clearAll?: boolean },
): {
  deletedCount: number;
  deletedCategories: TrainerMemoryCategory[];
  records: TrainerMemoryRecord[];
} {
  if (target.clearAll) {
    const deletedCategories = Array.from(
      new Set(existingRecords.map((r) => r.category)),
    );
    return {
      deletedCount: existingRecords.length,
      deletedCategories,
      records: [],
    };
  }

  if (!target.category) {
    return {
      deletedCount: 0,
      deletedCategories: [],
      records: [...existingRecords],
    };
  }

  const next = existingRecords.filter((r) => r.category !== target.category);
  const deletedCount = existingRecords.length - next.length;
  return {
    deletedCount,
    deletedCategories: deletedCount > 0 ? [target.category] : [],
    records: next,
  };
}

/**
 * Deterministic priority resolver for rest duration (Section 17):
 * 1. Safety bounds (5..600s)
 * 2. Explicit current user instruction
 * 3. Confirmed stored preference
 * 4. Application default (60s)
 */
export function resolveEffectiveRestSeconds(params: {
  explicitSeconds?: number;
  records: readonly TrainerMemoryRecord[];
  defaultSeconds?: number;
}): { seconds: number; source: 'explicit_instruction' | 'confirmed_preference' | 'default' } {
  const rawFallback = params.defaultSeconds ?? 60;
  const fallback =
    Number.isInteger(rawFallback) && rawFallback >= MIN_REST_SECONDS && rawFallback <= MAX_REST_SECONDS
      ? rawFallback
      : 60;
  if (
    typeof params.explicitSeconds === 'number' &&
    Number.isInteger(params.explicitSeconds) &&
    params.explicitSeconds >= MIN_REST_SECONDS &&
    params.explicitSeconds <= MAX_REST_SECONDS
  ) {
    return { seconds: params.explicitSeconds, source: 'explicit_instruction' };
  }
  const pref = getConfirmedPreference(params.records, 'preferred_rest_duration_sec');
  if (
    pref &&
    typeof pref.value === 'number' &&
    Number.isInteger(pref.value) &&
    pref.value >= MIN_REST_SECONDS &&
    pref.value <= MAX_REST_SECONDS
  ) {
    return { seconds: pref.value, source: 'confirmed_preference' };
  }
  return { seconds: fallback, source: 'default' };
}

/**
 * Retrieves ONLY relevant confirmed preferences for the current workout intent/phase,
 * keeping Gemini context bounded and strictly separating confirmed from pending data.
 */
export function retrieveRelevantTrainerContext(
  records: readonly TrainerMemoryRecord[],
  intent: MemoryRetrievalIntent = 'general',
): RelevantTrainerMemoryContext {
  const confirmed = getConfirmedPreferences(records);
  const pendingCount = getPendingSuggestions(records).length;
  const allowedCategories = new Set(INTENT_CATEGORY_MAP[intent]);

  const relevantConfirmed: Partial<Record<TrainerMemoryCategory, TrainerMemoryValue>> = {};
  for (const record of confirmed) {
    if (allowedCategories.has(record.category)) {
      relevantConfirmed[record.category] = record.value;
    }
  }

  const styleRec = getConfirmedPreference(records, 'coaching_style');
  const freqRec = getConfirmedPreference(records, 'coaching_frequency');
  const restRec = getConfirmedPreference(records, 'preferred_rest_duration_sec');
  const durRec = getConfirmedPreference(records, 'preferred_workout_duration_min');

  return {
    scope: 'current_browser_profile',
    intent,
    confirmedCount: confirmed.length,
    pendingSuggestionsCount: pendingCount,
    relevantConfirmed,
    coachingStyle: (styleRec?.value as CoachingStyleValue | undefined) ?? null,
    coachingFrequency: (freqRec?.value as CoachingFrequencyValue | undefined) ?? null,
    preferredRestSec: typeof restRec?.value === 'number' ? restRec.value : null,
    preferredWorkoutDurationMin: typeof durRec?.value === 'number' ? durRec.value : null,
  };
}
