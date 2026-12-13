import {
  deleteTrainerPreferenceRecord,
  resolvePendingSuggestion,
  upsertConfirmedPreference,
} from '../engines/trainerMemoryEngine';
import {
  DEFAULT_LOCAL_PROFILE_ID,
  TRAINER_MEMORY_SCHEMA_VERSION,
  TrainerMemoryEnvelopeSchema,
  TrainerMemoryRecordSchema,
  type TrainerMemoryCategory,
  type TrainerMemoryEnvelope,
  type TrainerMemoryRecord,
  type TrainerMemorySource,
  type TrainerMemoryValue,
} from '../engines/trainerMemoryTypes';

import {
  LEGACY_TRAINER_MEMORY_STORAGE_KEY,
  resolveScopedStorageKey,
  USER_DATA_DOMAIN,
} from './userStorageScope';

export const TRAINER_MEMORY_STORAGE_KEY = LEGACY_TRAINER_MEMORY_STORAGE_KEY;

export interface TrainerMemoryStorageAdapter {
  loadRecords: () => TrainerMemoryRecord[];
  saveRecords: (records: readonly TrainerMemoryRecord[]) => void;
  clearRecords: () => void;
}

function sanitizeMemoryRecords(rawList: readonly unknown[]): TrainerMemoryRecord[] {
  const seenIds = new Set<string>();
  const seenConfirmedCategories = new Set<TrainerMemoryCategory>();
  const valid: TrainerMemoryRecord[] = [];

  for (const item of rawList) {
    const parsed = TrainerMemoryRecordSchema.safeParse(item);
    if (!parsed.success) {
      continue;
    }
    const rec = parsed.data;
    if (seenIds.has(rec.id)) {
      continue;
    }
    if (rec.confirmationStatus === 'confirmed') {
      if (seenConfirmedCategories.has(rec.category)) {
        continue;
      }
      seenConfirmedCategories.add(rec.category);
    }
    seenIds.add(rec.id);
    valid.push(rec);
    if (valid.length >= 50) {
      break;
    }
  }

  return valid;
}

/**
 * Browser LocalStorage persistence adapter for Phase 3F Trainer Memory.
 * Uses a schema-versioned envelope and isolates memory from workout/recommendation storage.
 */
export class LocalStorageTrainerMemoryAdapter implements TrainerMemoryStorageAdapter {
  private readonly explicitKey: string | null;

  constructor(key?: string) {
    this.explicitKey = key ?? null;
  }

  private getStorageKey(): string {
    return (
      this.explicitKey ?? resolveScopedStorageKey(USER_DATA_DOMAIN.trainerMemory)
    );
  }

  loadRecords(): TrainerMemoryRecord[] {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    try {
      const raw = window.localStorage.getItem(this.getStorageKey());
      if (!raw) return [];
      const parsedJson = JSON.parse(raw) as unknown;
      const envelope = TrainerMemoryEnvelopeSchema.safeParse(parsedJson);
      if (envelope.success) {
        return sanitizeMemoryRecords(envelope.data.records);
      }
      if (
        parsedJson &&
        typeof parsedJson === 'object' &&
        'records' in parsedJson &&
        Array.isArray((parsedJson as { records?: unknown }).records)
      ) {
        return sanitizeMemoryRecords((parsedJson as { records: unknown[] }).records);
      }
      if (Array.isArray(parsedJson)) {
        return sanitizeMemoryRecords(parsedJson);
      }
      return [];
    } catch {
      return [];
    }
  }

  saveRecords(records: readonly TrainerMemoryRecord[]): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      throw new Error('Browser localStorage is unavailable.');
    }
    const sanitized = sanitizeMemoryRecords(records);
    const envelope: TrainerMemoryEnvelope = {
      schemaVersion: TRAINER_MEMORY_SCHEMA_VERSION,
      profileId: DEFAULT_LOCAL_PROFILE_ID,
      records: sanitized,
    };
    window.localStorage.setItem(this.getStorageKey(), JSON.stringify(envelope));
  }

  clearRecords(): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      throw new Error('Browser localStorage is unavailable.');
    }
    window.localStorage.removeItem(this.getStorageKey());
  }
}

export class InMemoryTrainerMemoryStorageAdapter implements TrainerMemoryStorageAdapter {
  private records: TrainerMemoryRecord[];

  constructor(initialRecords: readonly unknown[] = []) {
    this.records = sanitizeMemoryRecords(initialRecords);
  }

  loadRecords(): TrainerMemoryRecord[] {
    return this.records.map((r) => ({
      ...r,
      value: Array.isArray(r.value) ? [...r.value] : r.value,
    })) as TrainerMemoryRecord[];
  }

  saveRecords(records: readonly TrainerMemoryRecord[]): void {
    this.records = sanitizeMemoryRecords(records);
  }

  clearRecords(): void {
    this.records = [];
  }
}

export const defaultTrainerMemoryStorage = new LocalStorageTrainerMemoryAdapter();

export type MemoryActionResult =
  | {
      ok: true;
      records: TrainerMemoryRecord[];
      record?: TrainerMemoryRecord;
      previousValue?: TrainerMemoryValue | null;
      unchanged?: boolean;
      deletedCount?: number;
      deletedCategories?: TrainerMemoryCategory[];
    }
  | {
      ok: false;
      code: 'INVALID_ARGUMENTS' | 'PERSISTENCE_FAILED' | 'NOT_FOUND';
      error: string;
    };

/**
 * Shared validated memory mutation helpers used by BOTH manual TrainerMemoryPanel
 * and voice ActionExecutor.
 */
export function saveConfirmedPreferenceToStorage(
  storage: TrainerMemoryStorageAdapter,
  input: {
    category: TrainerMemoryCategory;
    value: unknown;
    source?: TrainerMemorySource;
    nowIso?: string;
  },
): MemoryActionResult {
  const existing = storage.loadRecords();
  const upserted = upsertConfirmedPreference(existing, input);
  if (!upserted.ok) {
    return {
      ok: false,
      code: 'INVALID_ARGUMENTS',
      error: upserted.error ?? 'Invalid preference value.',
    };
  }

  if (upserted.unchanged) {
    return {
      ok: true,
      records: upserted.records,
      record: upserted.record,
      previousValue: upserted.previousValue,
      unchanged: true,
    };
  }

  try {
    storage.saveRecords(upserted.records);
    return {
      ok: true,
      records: storage.loadRecords(),
      record: upserted.record,
      previousValue: upserted.previousValue,
      unchanged: false,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Storage write failed';
    return {
      ok: false,
      code: 'PERSISTENCE_FAILED',
      error: `Failed to persist trainer preference: ${reason}`,
    };
  }
}

export function deleteTrainerPreferenceFromStorage(
  storage: TrainerMemoryStorageAdapter,
  target: { category?: TrainerMemoryCategory; clearAll?: boolean },
): MemoryActionResult {
  const existing = storage.loadRecords();
  const deleted = deleteTrainerPreferenceRecord(existing, target);

  if (!target.clearAll && deleted.deletedCount === 0) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      error: target.category
        ? `No saved preference found for "${target.category}".`
        : 'Specify a preference category or clearAll=true.',
    };
  }

  try {
    if (target.clearAll) {
      storage.clearRecords();
    } else {
      storage.saveRecords(deleted.records);
    }
    return {
      ok: true,
      records: target.clearAll ? [] : storage.loadRecords(),
      deletedCount: deleted.deletedCount,
      deletedCategories: deleted.deletedCategories,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Storage delete failed';
    return {
      ok: false,
      code: 'PERSISTENCE_FAILED',
      error: `Failed to delete trainer preference: ${reason}`,
    };
  }
}

export function resolvePendingSuggestionInStorage(
  storage: TrainerMemoryStorageAdapter,
  suggestionId: string,
  decision: 'confirmed' | 'dismissed',
  nowIso = new Date().toISOString(),
): MemoryActionResult {
  const existing = storage.loadRecords();
  const resolved = resolvePendingSuggestion(existing, suggestionId, decision, nowIso);
  if (!resolved.ok) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      error: resolved.error,
    };
  }

  try {
    storage.saveRecords(resolved.records);
    return {
      ok: true,
      records: storage.loadRecords(),
      record: resolved.record,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Storage write failed';
    return {
      ok: false,
      code: 'PERSISTENCE_FAILED',
      error: `Failed to resolve pending preference: ${reason}`,
    };
  }
}
