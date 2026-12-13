export const LEGACY_WORKOUT_STORAGE_KEY = 'formos.workout_sessions.v1' as const;
export const LEGACY_TRAINER_MEMORY_STORAGE_KEY = 'formos.trainer_memory.v1' as const;
export const LEGACY_RECOMMENDATION_STORAGE_KEY = 'formos.recommendations.v1' as const;
export const LEGACY_TARGET_REPS_STORAGE_KEY = 'formos.target_reps.v1' as const;
export const LEGACY_ONBOARDING_COMPLETED_STORAGE_KEY = 'formos.onboarding_completed.v1' as const;
export const LEGACY_SPOKEN_COACHING_STORAGE_KEY = 'formos.spoken_coaching_enabled.v1' as const;

export const USER_DATA_DOMAIN = {
  workoutSessions: 'workout_sessions.v1',
  trainerMemory: 'trainer_memory.v1',
  recommendations: 'recommendations.v1',
  targetReps: 'target_reps.v1',
  onboardingCompleted: 'onboarding_completed.v1',
  spokenCoachingEnabled: 'spoken_coaching_enabled.v1',
} as const;

export type UserStorageDomainKey = (typeof USER_DATA_DOMAIN)[keyof typeof USER_DATA_DOMAIN];

const LEGACY_KEY_MAP: Record<UserStorageDomainKey, string> = {
  [USER_DATA_DOMAIN.workoutSessions]: LEGACY_WORKOUT_STORAGE_KEY,
  [USER_DATA_DOMAIN.trainerMemory]: LEGACY_TRAINER_MEMORY_STORAGE_KEY,
  [USER_DATA_DOMAIN.recommendations]: LEGACY_RECOMMENDATION_STORAGE_KEY,
  [USER_DATA_DOMAIN.targetReps]: LEGACY_TARGET_REPS_STORAGE_KEY,
  [USER_DATA_DOMAIN.onboardingCompleted]: LEGACY_ONBOARDING_COMPLETED_STORAGE_KEY,
  [USER_DATA_DOMAIN.spokenCoachingEnabled]: LEGACY_SPOKEN_COACHING_STORAGE_KEY,
};

let activeStorageUserId: string | null = null;
let activeScopeEpoch = 0;

function sanitizeUserIdSegment(userId: string): string {
  const trimmed = userId.trim();
  const safe = trimmed.replace(/[^A-Za-z0-9_-]/g, '_');
  if (!safe) {
    throw new Error('Invalid empty userId for user-scoped storage.');
  }
  return safe;
}

/**
 * Formats an isolated per-user browser localStorage key:
 * `formos.user.<USER_ID>.<domain>`
 */
export function buildUserScopedStorageKey(
  userId: string,
  domain: UserStorageDomainKey,
): string {
  return `formos.user.${sanitizeUserIdSegment(userId)}.${domain}`;
}

export function getActiveStorageUserId(): string | null {
  return activeStorageUserId;
}

export function getActiveStorageScopeEpoch(): number {
  return activeScopeEpoch;
}

/**
 * Switches the active browser storage scope on sign-in, account change, or logout.
 * Always increments `activeScopeEpoch` so pending async operations from an earlier user can abort safely.
 */
export function setActiveStorageUserScope(userId: string | null): number {
  const normalized = userId && userId.trim().length > 0 ? sanitizeUserIdSegment(userId) : null;
  if (normalized !== activeStorageUserId) {
    activeStorageUserId = normalized;
  }
  activeScopeEpoch += 1;
  return activeScopeEpoch;
}

export interface StorageWriteGuardToken {
  userId: string | null;
  epoch: number;
}

/** Captures the active user + epoch before starting an async request so stale writes cannot cross accounts. */
export function captureStorageWriteToken(): StorageWriteGuardToken {
  return {
    userId: activeStorageUserId,
    epoch: activeScopeEpoch,
  };
}

/** Returns true only if the storage scope has not switched accounts or signed out since token capture. */
export function isStorageWriteTokenCurrent(token: StorageWriteGuardToken): boolean {
  return token.epoch === activeScopeEpoch && token.userId === activeStorageUserId;
}

/**
 * Resolves the active localStorage key for a given domain.
 * When a Supabase user is signed in, strictly uses `formos.user.<USER_ID>.<domain>`.
 * When unauthenticated (anonymous / legacy context), resolves the legacy key unless `explicitUserId` is given.
 */
export function resolveScopedStorageKey(
  domain: UserStorageDomainKey,
  explicitUserId?: string | null,
): string {
  const targetUserId =
    explicitUserId === undefined ? activeStorageUserId : explicitUserId;
  if (targetUserId && targetUserId.trim().length > 0) {
    return buildUserScopedStorageKey(targetUserId, domain);
  }
  return LEGACY_KEY_MAP[domain];
}

export function listAllUserScopedStorageKeys(userId: string): string[] {
  return (Object.values(USER_DATA_DOMAIN) as UserStorageDomainKey[]).map((domain) =>
    buildUserScopedStorageKey(userId, domain),
  );
}

export interface LegacyAnonymousDataSummary {
  hasLegacyData: boolean;
  workoutSessionCount: number;
  trainerMemoryCount: number;
  recommendationCount: number;
  onboardingCompleted: boolean;
  targetReps: number | null;
  spokenCoachingPreferencePresent: boolean;
  legacyKeysPresent: string[];
}

function getSafeStorage(overrideStorage?: Storage | null): Storage | null {
  if (overrideStorage !== undefined) return overrideStorage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Inspects legacy anonymous browser storage without modifying or auto-assigning records to any user.
 */
export function inspectLegacyAnonymousData(
  storageOverride?: Storage | null,
): LegacyAnonymousDataSummary {
  const storage = getSafeStorage(storageOverride);
  const empty: LegacyAnonymousDataSummary = {
    hasLegacyData: false,
    workoutSessionCount: 0,
    trainerMemoryCount: 0,
    recommendationCount: 0,
    onboardingCompleted: false,
    targetReps: null,
    spokenCoachingPreferencePresent: false,
    legacyKeysPresent: [],
  };
  if (!storage) return empty;

  const keysPresent: string[] = [];
  let workoutSessionCount = 0;
  let trainerMemoryCount = 0;
  let recommendationCount = 0;
  let onboardingCompleted = false;
  let targetReps: number | null = null;
  let spokenCoachingPreferencePresent = false;

  try {
    const rawSessions = storage.getItem(LEGACY_WORKOUT_STORAGE_KEY);
    if (rawSessions) {
      keysPresent.push(LEGACY_WORKOUT_STORAGE_KEY);
      const parsed = JSON.parse(rawSessions) as unknown;
      if (Array.isArray(parsed)) workoutSessionCount = parsed.length;
    }
  } catch {
    keysPresent.push(LEGACY_WORKOUT_STORAGE_KEY);
  }

  try {
    const rawMemory = storage.getItem(LEGACY_TRAINER_MEMORY_STORAGE_KEY);
    if (rawMemory) {
      keysPresent.push(LEGACY_TRAINER_MEMORY_STORAGE_KEY);
      const parsed = JSON.parse(rawMemory) as { records?: unknown[] } | unknown[];
      if (Array.isArray(parsed)) {
        trainerMemoryCount = parsed.length;
      } else if (parsed && Array.isArray(parsed.records)) {
        trainerMemoryCount = parsed.records.length;
      }
    }
  } catch {
    keysPresent.push(LEGACY_TRAINER_MEMORY_STORAGE_KEY);
  }

  try {
    const rawRecs = storage.getItem(LEGACY_RECOMMENDATION_STORAGE_KEY);
    if (rawRecs) {
      keysPresent.push(LEGACY_RECOMMENDATION_STORAGE_KEY);
      const parsed = JSON.parse(rawRecs) as unknown;
      if (Array.isArray(parsed)) recommendationCount = parsed.length;
    }
  } catch {
    keysPresent.push(LEGACY_RECOMMENDATION_STORAGE_KEY);
  }

  try {
    if (storage.getItem(LEGACY_ONBOARDING_COMPLETED_STORAGE_KEY) === 'true') {
      keysPresent.push(LEGACY_ONBOARDING_COMPLETED_STORAGE_KEY);
      onboardingCompleted = true;
    }
    const rawTarget = storage.getItem(LEGACY_TARGET_REPS_STORAGE_KEY);
    if (rawTarget) {
      keysPresent.push(LEGACY_TARGET_REPS_STORAGE_KEY);
      const n = Number(rawTarget.trim());
      if (Number.isInteger(n)) targetReps = n;
    }
    if (storage.getItem(LEGACY_SPOKEN_COACHING_STORAGE_KEY) !== null) {
      keysPresent.push(LEGACY_SPOKEN_COACHING_STORAGE_KEY);
      spokenCoachingPreferencePresent = true;
    }
  } catch {
    // Ignore storage access errors safely.
  }

  return {
    hasLegacyData:
      workoutSessionCount > 0 ||
      trainerMemoryCount > 0 ||
      recommendationCount > 0 ||
      onboardingCompleted ||
      targetReps !== null,
    workoutSessionCount,
    trainerMemoryCount,
    recommendationCount,
    onboardingCompleted,
    targetReps,
    spokenCoachingPreferencePresent,
    legacyKeysPresent: keysPresent,
  };
}

export interface LegacyImportResult {
  ok: boolean;
  importedDomains: UserStorageDomainKey[];
  workoutsMerged: number;
  memoryRecordsMerged: number;
  recommendationsMerged: number;
  legacyPreserved: boolean;
  message: string;
}

/**
 * Explicitly copies/merges legacy anonymous browser records into `formos.user.<USER_ID>.*`
 * only when authorized by the authenticated user. Preserves legacy keys by default unless requested.
 */
export function importLegacyAnonymousDataForUser(
  userId: string,
  options: { clearLegacyAfterImport?: boolean; storage?: Storage | null } = {},
): LegacyImportResult {
  const storage = getSafeStorage(options.storage);
  if (!storage) {
    return {
      ok: false,
      importedDomains: [],
      workoutsMerged: 0,
      memoryRecordsMerged: 0,
      recommendationsMerged: 0,
      legacyPreserved: true,
      message: 'Browser localStorage is unavailable.',
    };
  }

  const importedDomains: UserStorageDomainKey[] = [];
  let workoutsMerged = 0;
  let memoryRecordsMerged = 0;
  let recommendationsMerged = 0;

  // 1. Merge workout sessions cleanly without duplicate IDs
  try {
    const rawLegacySessions = storage.getItem(LEGACY_WORKOUT_STORAGE_KEY);
    if (rawLegacySessions) {
      const legacyArr = JSON.parse(rawLegacySessions) as unknown;
      if (Array.isArray(legacyArr) && legacyArr.length > 0) {
        const userKey = buildUserScopedStorageKey(userId, USER_DATA_DOMAIN.workoutSessions);
        const existingRaw = storage.getItem(userKey);
        const existingArr = existingRaw ? (JSON.parse(existingRaw) as unknown) : [];
        const existingList = Array.isArray(existingArr) ? existingArr : [];
        const seenIds = new Set(
          existingList
            .map((item) => (item && typeof item === 'object' ? (item as { id?: unknown }).id : null))
            .filter((id): id is string => typeof id === 'string'),
        );
        const added = legacyArr.filter((item) => {
          const id = item && typeof item === 'object' ? (item as { id?: unknown }).id : null;
          if (typeof id !== 'string' || seenIds.has(id)) return false;
          seenIds.add(id);
          return true;
        });
        if (added.length > 0) {
          storage.setItem(userKey, JSON.stringify([...existingList, ...added]));
          workoutsMerged = added.length;
          importedDomains.push(USER_DATA_DOMAIN.workoutSessions);
        }
      }
    }
  } catch {
    // Preserve intact data on parse error.
  }

  // 2. Merge trainer memory records cleanly without overwriting existing user preferences
  try {
    const rawLegacyMemory = storage.getItem(LEGACY_TRAINER_MEMORY_STORAGE_KEY);
    if (rawLegacyMemory) {
      const parsedLegacy = JSON.parse(rawLegacyMemory) as { records?: unknown[] } | unknown[];
      const legacyRecords = Array.isArray(parsedLegacy)
        ? parsedLegacy
        : parsedLegacy && Array.isArray(parsedLegacy.records)
          ? parsedLegacy.records
          : [];
      if (legacyRecords.length > 0) {
        const userKey = buildUserScopedStorageKey(userId, USER_DATA_DOMAIN.trainerMemory);
        const existingRaw = storage.getItem(userKey);
        let existingRecords: unknown[] = [];
        let existingEnvelope: Record<string, unknown> = {
          schemaVersion: '1.0',
          profileId: userId,
        };
        if (existingRaw) {
          const parsedExisting = JSON.parse(existingRaw) as { records?: unknown[] } | unknown[];
          if (Array.isArray(parsedExisting)) {
            existingRecords = parsedExisting;
          } else if (parsedExisting && typeof parsedExisting === 'object') {
            existingEnvelope = { ...parsedExisting };
            if (Array.isArray(parsedExisting.records)) {
              existingRecords = parsedExisting.records;
            }
          }
        }
        const seenIds = new Set(
          existingRecords
            .map((r) => (r && typeof r === 'object' ? (r as { id?: unknown }).id : null))
            .filter((id): id is string => typeof id === 'string'),
        );
        const seenConfirmedCats = new Set(
          existingRecords
            .filter(
              (r) =>
                r &&
                typeof r === 'object' &&
                (r as { confirmationStatus?: unknown }).confirmationStatus === 'confirmed',
            )
            .map((r) => (r as { category?: unknown }).category)
            .filter((c): c is string => typeof c === 'string'),
        );
        const merged = [...existingRecords];
        for (const candidate of legacyRecords) {
          if (!candidate || typeof candidate !== 'object') continue;
          const rec = candidate as {
            id?: unknown;
            category?: unknown;
            confirmationStatus?: unknown;
          };
          if (typeof rec.id !== 'string' || seenIds.has(rec.id)) continue;
          if (
            rec.confirmationStatus === 'confirmed' &&
            typeof rec.category === 'string' &&
            seenConfirmedCats.has(rec.category)
          ) {
            continue;
          }
          seenIds.add(rec.id);
          if (rec.confirmationStatus === 'confirmed' && typeof rec.category === 'string') {
            seenConfirmedCats.add(rec.category);
          }
          merged.push(candidate);
          memoryRecordsMerged += 1;
        }
        if (memoryRecordsMerged > 0) {
          storage.setItem(
            userKey,
            JSON.stringify({
              ...existingEnvelope,
              records: merged.slice(0, 50),
            }),
          );
          importedDomains.push(USER_DATA_DOMAIN.trainerMemory);
        }
      }
    }
  } catch {
    // Ignore malformed legacy payload cleanly.
  }

  // 3. Merge recommendations safely
  try {
    const rawLegacyRecs = storage.getItem(LEGACY_RECOMMENDATION_STORAGE_KEY);
    if (rawLegacyRecs) {
      const legacyRecs = JSON.parse(rawLegacyRecs) as unknown;
      if (Array.isArray(legacyRecs) && legacyRecs.length > 0) {
        const userKey = buildUserScopedStorageKey(userId, USER_DATA_DOMAIN.recommendations);
        const existingRaw = storage.getItem(userKey);
        const existingArr = existingRaw ? (JSON.parse(existingRaw) as unknown) : [];
        const existingList = Array.isArray(existingArr) ? existingArr : [];
        const seenIds = new Set(
          existingList
            .map((r) =>
              r && typeof r === 'object'
                ? (r as { recommendationId?: unknown }).recommendationId
                : null,
            )
            .filter((id): id is string => typeof id === 'string'),
        );
        const added = legacyRecs.filter((r) => {
          const id =
            r && typeof r === 'object'
              ? (r as { recommendationId?: unknown }).recommendationId
              : null;
          if (typeof id !== 'string' || seenIds.has(id)) return false;
          seenIds.add(id);
          return true;
        });
        if (added.length > 0) {
          storage.setItem(userKey, JSON.stringify([...existingList, ...added].slice(0, 100)));
          recommendationsMerged = added.length;
          importedDomains.push(USER_DATA_DOMAIN.recommendations);
        }
      }
    }
  } catch {
    // Ignore malformed payload.
  }

  // 4. Target reps / spoken coaching only if the account does not already have one
  const userTargetKey = buildUserScopedStorageKey(userId, USER_DATA_DOMAIN.targetReps);
  const legacyTarget = storage.getItem(LEGACY_TARGET_REPS_STORAGE_KEY);
  if (legacyTarget && !storage.getItem(userTargetKey)) {
    storage.setItem(userTargetKey, legacyTarget);
    importedDomains.push(USER_DATA_DOMAIN.targetReps);
  }

  const userSpokenKey = buildUserScopedStorageKey(userId, USER_DATA_DOMAIN.spokenCoachingEnabled);
  const legacySpoken = storage.getItem(LEGACY_SPOKEN_COACHING_STORAGE_KEY);
  if (legacySpoken !== null && storage.getItem(userSpokenKey) === null) {
    storage.setItem(userSpokenKey, legacySpoken);
    importedDomains.push(USER_DATA_DOMAIN.spokenCoachingEnabled);
  }

  let legacyPreserved = true;
  if (options.clearLegacyAfterImport) {
    for (const key of Object.values(LEGACY_KEY_MAP)) {
      storage.removeItem(key);
    }
    legacyPreserved = false;
  }

  return {
    ok: true,
    importedDomains,
    workoutsMerged,
    memoryRecordsMerged,
    recommendationsMerged,
    legacyPreserved,
    message:
      importedDomains.length > 0
        ? `Imported ${workoutsMerged} workout(s), ${memoryRecordsMerged} trainer memory item(s), and ${recommendationsMerged} recommendation(s) into your account.${legacyPreserved ? ' Legacy records remain intact.' : ' Legacy anonymous records cleared.'}`
        : 'No new legacy records needed import (already up to date or empty).',
  };
}
