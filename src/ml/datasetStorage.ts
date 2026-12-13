import {
  DATASET_SCHEMA_VERSION,
  RawDatasetBundleSchema,
  RawRecordedClipSchema,
  type RawDatasetBundle,
  type RawRecordedClip,
} from './datasetTypes.js';

export const ML_DATASET_STORAGE_KEY = 'formos.ml_dataset.v1' as const;
export const DATASET_PRIVACY_NOTICE =
  'Contains anonymous participant MediaPipe pose landmarks only (no raw video, images, audio, names, emails, or API keys). Pose trajectories may still constitute biometric personal information; store and share only with participant consent.' as const;

export interface DatasetStorageAdapter {
  loadClips(): RawRecordedClip[];
  saveClip(clip: RawRecordedClip): { clips: RawRecordedClip[]; added: boolean; reason?: string };
  deleteClip(clipId: string): RawRecordedClip[];
  importClips(
    clips: RawRecordedClip[],
    options?: { allowOverwrite?: boolean },
  ): {
    clips: RawRecordedClip[];
    importedCount: number;
    skippedDuplicates: string[];
  };
  clearAll(): void;
}

function getSafeBrowserStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeStoredClipArray(raw: unknown): RawRecordedClip[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seenIds = new Set<string>();
  const valid: RawRecordedClip[] = [];
  for (const item of raw) {
    const parsed = RawRecordedClipSchema.safeParse(item);
    if (parsed.success && !seenIds.has(parsed.data.clipId)) {
      seenIds.add(parsed.data.clipId);
      valid.push(parsed.data);
    }
  }
  return valid;
}

export class LocalStorageDatasetAdapter implements DatasetStorageAdapter {
  private readonly storageKey: string;

  constructor(storageKey = ML_DATASET_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  loadClips(): RawRecordedClip[] {
    const storage = getSafeBrowserStorage();
    if (!storage) {
      return [];
    }
    try {
      const raw = storage.getItem(this.storageKey);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return sanitizeStoredClipArray(parsed);
      }
      const bundle = RawDatasetBundleSchema.safeParse(parsed);
      if (bundle.success && !bundle.data.synthetic) {
        return sanitizeStoredClipArray(bundle.data.clips);
      }
      return [];
    } catch {
      return [];
    }
  }

  private writeClips(clips: RawRecordedClip[]): void {
    const storage = getSafeBrowserStorage();
    if (!storage) {
      return;
    }
    const bundle: RawDatasetBundle = {
      schemaVersion: DATASET_SCHEMA_VERSION,
      datasetType: 'formos_raw_pose_dataset',
      synthetic: false,
      exportedAtIso: new Date().toISOString(),
      privacyNotice: DATASET_PRIVACY_NOTICE,
      clips,
    };
    storage.setItem(this.storageKey, JSON.stringify(bundle));
  }

  saveClip(clip: RawRecordedClip): { clips: RawRecordedClip[]; added: boolean; reason?: string } {
    const validated = RawRecordedClipSchema.safeParse(clip);
    if (!validated.success) {
      return {
        clips: this.loadClips(),
        added: false,
        reason: 'Clip failed dataset schema validation.',
      };
    }

    const existing = this.loadClips();
    if (existing.some((c) => c.clipId === validated.data.clipId)) {
      return {
        clips: existing,
        added: false,
        reason: `Duplicate clipId "${validated.data.clipId}" rejected.`,
      };
    }

    const next = [validated.data, ...existing];
    this.writeClips(next);
    return { clips: next, added: true };
  }

  deleteClip(clipId: string): RawRecordedClip[] {
    const next = this.loadClips().filter((c) => c.clipId !== clipId);
    this.writeClips(next);
    return next;
  }

  importClips(
    incoming: RawRecordedClip[],
    options: { allowOverwrite?: boolean } = {},
  ): {
    clips: RawRecordedClip[];
    importedCount: number;
    skippedDuplicates: string[];
  } {
    const existing = this.loadClips();
    const byId = new Map<string, RawRecordedClip>(existing.map((c) => [c.clipId, c]));
    let importedCount = 0;
    const skippedDuplicates: string[] = [];

    for (const candidate of incoming) {
      const parsed = RawRecordedClipSchema.safeParse(candidate);
      if (!parsed.success) {
        continue;
      }
      if (byId.has(parsed.data.clipId) && !options.allowOverwrite) {
        skippedDuplicates.push(parsed.data.clipId);
        continue;
      }
      byId.set(parsed.data.clipId, parsed.data);
      importedCount += 1;
    }

    const merged = Array.from(byId.values());
    this.writeClips(merged);
    return { clips: merged, importedCount, skippedDuplicates };
  }

  clearAll(): void {
    const storage = getSafeBrowserStorage();
    storage?.removeItem(this.storageKey);
  }
}

export class InMemoryDatasetStorageAdapter implements DatasetStorageAdapter {
  private clips: RawRecordedClip[] = [];

  constructor(initialClips: RawRecordedClip[] = []) {
    this.clips = sanitizeStoredClipArray(initialClips);
  }

  loadClips(): RawRecordedClip[] {
    return [...this.clips];
  }

  saveClip(clip: RawRecordedClip): { clips: RawRecordedClip[]; added: boolean; reason?: string } {
    const parsed = RawRecordedClipSchema.safeParse(clip);
    if (!parsed.success) {
      return { clips: [...this.clips], added: false, reason: 'Invalid clip schema.' };
    }
    if (this.clips.some((c) => c.clipId === parsed.data.clipId)) {
      return {
        clips: [...this.clips],
        added: false,
        reason: `Duplicate clipId "${parsed.data.clipId}".`,
      };
    }
    this.clips = [parsed.data, ...this.clips];
    return { clips: [...this.clips], added: true };
  }

  deleteClip(clipId: string): RawRecordedClip[] {
    this.clips = this.clips.filter((c) => c.clipId !== clipId);
    return [...this.clips];
  }

  importClips(
    incoming: RawRecordedClip[],
    options: { allowOverwrite?: boolean } = {},
  ): {
    clips: RawRecordedClip[];
    importedCount: number;
    skippedDuplicates: string[];
  } {
    const byId = new Map<string, RawRecordedClip>(this.clips.map((c) => [c.clipId, c]));
    let importedCount = 0;
    const skippedDuplicates: string[] = [];
    for (const item of incoming) {
      const parsed = RawRecordedClipSchema.safeParse(item);
      if (!parsed.success) continue;
      if (byId.has(parsed.data.clipId) && !options.allowOverwrite) {
        skippedDuplicates.push(parsed.data.clipId);
        continue;
      }
      byId.set(parsed.data.clipId, parsed.data);
      importedCount += 1;
    }
    this.clips = Array.from(byId.values());
    return { clips: [...this.clips], importedCount, skippedDuplicates };
  }

  clearAll(): void {
    this.clips = [];
  }
}

export function buildRawDatasetBundle(
  clips: RawRecordedClip[],
  exportedAtIso = new Date().toISOString(),
): RawDatasetBundle {
  return RawDatasetBundleSchema.parse({
    schemaVersion: DATASET_SCHEMA_VERSION,
    datasetType: 'formos_raw_pose_dataset',
    synthetic: false,
    exportedAtIso,
    privacyNotice: DATASET_PRIVACY_NOTICE,
    clips: sanitizeStoredClipArray(clips),
  });
}

export function serializeDatasetBundleJson(clips: RawRecordedClip[]): string {
  return JSON.stringify(buildRawDatasetBundle(clips), null, 2);
}

export function serializeDatasetClipsJsonl(clips: RawRecordedClip[]): string {
  return sanitizeStoredClipArray(clips)
    .map((clip) => JSON.stringify(clip))
    .join('\n');
}

export interface DatasetImportParseResult {
  ok: true;
  clips: RawRecordedClip[];
  invalidEntries: number;
  rejectedSynthetic: boolean;
}

export interface DatasetImportParseError {
  ok: false;
  error: string;
  rejectedSynthetic?: boolean;
}

/**
 * Parses either a RawDatasetBundle JSON object or newline-delimited JSONL clip records.
 * Rejects bundles explicitly tagged `synthetic: true` so synthetic test fixtures cannot
 * contaminate real human dataset storage.
 */
export function parseDatasetImportPayload(
  rawText: string,
  options: { rejectSynthetic?: boolean } = { rejectSynthetic: true },
): DatasetImportParseResult | DatasetImportParseError {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Import file is empty.' };
  }

  // Try JSON object/array first.
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed) as unknown;
      if (
        typeof json === 'object' &&
        json !== null &&
        'synthetic' in json &&
        (json as { synthetic?: unknown }).synthetic === true &&
        options.rejectSynthetic !== false
      ) {
        return {
          ok: false,
          rejectedSynthetic: true,
          error:
            'Rejected synthetic dataset bundle: synthetic test fixtures cannot be imported into the real training dataset.',
        };
      }

      const bundle = RawDatasetBundleSchema.safeParse(json);
      if (bundle.success) {
        return {
          ok: true,
          clips: bundle.data.clips,
          invalidEntries: 0,
          rejectedSynthetic: false,
        };
      }

      if (Array.isArray(json)) {
        const clips: RawRecordedClip[] = [];
        let invalidEntries = 0;
        for (const item of json) {
          const parsed = RawRecordedClipSchema.safeParse(item);
          if (parsed.success) {
            clips.push(parsed.data);
          } else {
            invalidEntries += 1;
          }
        }
        if (clips.length === 0) {
          return {
            ok: false,
            error: 'No valid dataset clips found in JSON array.',
          };
        }
        return { ok: true, clips, invalidEntries, rejectedSynthetic: false };
      }

      const single = RawRecordedClipSchema.safeParse(json);
      if (single.success) {
        return {
          ok: true,
          clips: [single.data],
          invalidEntries: 0,
          rejectedSynthetic: false,
        };
      }

      return {
        ok: false,
        error: 'JSON payload does not match FORMOS RawDatasetBundle schema v1.0.0.',
      };
    } catch {
      // Fall through to JSONL parsing if it was multi-line starting with '{'.
    }
  }

  // Try JSONL (one JSON clip per line).
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const clips: RawRecordedClip[] = [];
  let invalidEntries = 0;
  for (const line of lines) {
    try {
      const parsedJson = JSON.parse(line) as unknown;
      if (
        typeof parsedJson === 'object' &&
        parsedJson !== null &&
        'synthetic' in parsedJson &&
        (parsedJson as { synthetic?: unknown }).synthetic === true &&
        options.rejectSynthetic !== false
      ) {
        return {
          ok: false,
          rejectedSynthetic: true,
          error:
            'Rejected synthetic JSONL record: synthetic fixtures cannot be imported into the real training dataset.',
        };
      }
      const parsedClip = RawRecordedClipSchema.safeParse(parsedJson);
      if (parsedClip.success) {
        clips.push(parsedClip.data);
      } else {
        invalidEntries += 1;
      }
    } catch {
      invalidEntries += 1;
    }
  }

  if (clips.length === 0) {
    return {
      ok: false,
      error: 'Unable to parse any valid FORMOS dataset clips from JSON/JSONL input.',
    };
  }

  return {
    ok: true,
    clips,
    invalidEntries,
    rejectedSynthetic: false,
  };
}
