import { sanitizeServerErrorMessage } from './env.js';

export type GeminiFailureKind =
  | 'credential_failure'
  | 'rate_limit_or_quota'
  | 'transient';

export interface ClassifiedGeminiFailure {
  kind: GeminiFailureKind;
  shouldFailover: boolean;
  retryAfterMs: number | null;
  safeSummary: string;
}

export interface AuthorizedGeminiCredential {
  index: number;
  /** Opaque non-secret identifier such as "credential #1" (safe for diagnostics/logs). */
  label: string;
  apiKey: string;
}

export type CredentialLookupResult =
  | { ok: true; credential: AuthorizedGeminiCredential }
  | { ok: false; reason: 'missing_api_key' | 'all_credentials_failed' | 'quota_rate_limited'; retryAfterMs: number | null };

export type FailoverDecision =
  | { switched: true; credential: AuthorizedGeminiCredential }
  | { switched: false; exhausted: true };

const CREDENTIAL_FAILURE_PATTERN =
  /\b(401|403|api_key_invalid|api key not valid|api key expired|invalid api key|permission_denied|unauthenticated|unauthorized|invalid credentials?|revoked key)\b/i;

const QUOTA_RATE_LIMIT_PATTERN =
  /\b(429|resource_exhausted|rate limit|quota exceeded|too many requests|retry[- ]after)\b/i;

function extractNumericStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const obj = err as Record<string, unknown>;
  for (const field of ['status', 'statusCode', 'code']) {
    const val = obj[field];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === 'string' && /^\d{3,4}$/.test(val.trim())) {
      return Number(val.trim());
    }
  }
  return null;
}

function parseRetryAfterHeaderValue(raw: unknown, nowMs: number): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw * 1000);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const sec = Number(trimmed);
    return Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : null;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs) && dateMs > nowMs) {
    return Math.max(1000, dateMs - nowMs);
  }
  return null;
}

function extractRetryAfterMs(err: unknown, message: string, nowMs: number): number | null {
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const direct = parseRetryAfterHeaderValue(
      obj.retryAfter ?? obj['retry-after'] ?? obj.retryAfterSeconds,
      nowMs,
    );
    if (direct !== null) return direct;

    const headers = obj.headers;
    if (headers && typeof headers === 'object') {
      if (typeof (headers as { get?: unknown }).get === 'function') {
        const hdrVal = (headers as { get: (k: string) => string | null }).get('retry-after');
        const parsed = parseRetryAfterHeaderValue(hdrVal, nowMs);
        if (parsed !== null) return parsed;
      } else {
        const hdrObj = headers as Record<string, unknown>;
        const parsed = parseRetryAfterHeaderValue(
          hdrObj['retry-after'] ?? hdrObj['Retry-After'],
          nowMs,
        );
        if (parsed !== null) return parsed;
      }
    }
  }

  const msgMatch = message.match(/retry[- ]after[:\s]+(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)?/i);
  if (msgMatch) {
    const sec = Number(msgMatch[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.round(sec * 1000);
    }
  }
  return null;
}

function extractErrorMessage(err: unknown): string {
  if (typeof err === 'string') return sanitizeServerErrorMessage(err);
  if (err instanceof Error) return sanitizeServerErrorMessage(err.message);
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string') return sanitizeServerErrorMessage(obj.message);
    if (typeof obj.reason === 'string') return sanitizeServerErrorMessage(obj.reason);
  }
  return 'Upstream Gemini Live error.';
}

/**
 * Classifies Gemini API / WebSocket errors strictly so failover runs ONLY on recoverable
 * credential failures and NEVER rotates keys to bypass rate limits or project quotas.
 */
export function classifyGeminiFailure(
  err: unknown,
  nowMs = Date.now(),
): ClassifiedGeminiFailure {
  const safeSummary = extractErrorMessage(err);
  const status = extractNumericStatus(err);
  const retryAfterMs = extractRetryAfterMs(err, safeSummary, nowMs);

  // Respect project-level quotas & Retry-After first: never rotate keys on 429 / quota / Retry-After.
  if (
    status === 429 ||
    retryAfterMs !== null ||
    QUOTA_RATE_LIMIT_PATTERN.test(safeSummary)
  ) {
    return {
      kind: 'rate_limit_or_quota',
      shouldFailover: false,
      retryAfterMs: retryAfterMs ?? 15_000,
      safeSummary,
    };
  }

  // Credential-specific failures (unauthorized / invalid / expired / revoked API key).
  if (
    status === 401 ||
    status === 403 ||
    status === 4003 ||
    CREDENTIAL_FAILURE_PATTERN.test(safeSummary)
  ) {
    return {
      kind: 'credential_failure',
      shouldFailover: true,
      retryAfterMs: null,
      safeSummary,
    };
  }

  return {
    kind: 'transient',
    shouldFailover: false,
    retryAfterMs: null,
    safeSummary,
  };
}

/**
 * Bounded, quota-respecting credential manager for multiple server-side Gemini API keys.
 * Uses primary key first, fails over only on credential-specific failures without looping,
 * and never exposes key strings in labels or errors.
 */
export class GeminiCredentialManager {
  private readonly keys: readonly string[];
  private activeIndex = 0;
  private readonly invalidatedIndices = new Set<number>();
  private quotaBlockedUntilMs = 0;

  constructor(keys: readonly string[]) {
    this.keys = keys.map((k) => k.trim()).filter((k) => k.length > 0);
  }

  getKeyCount(): number {
    return this.keys.length;
  }

  getActiveIndex(): number {
    return this.activeIndex;
  }

  getInvalidatedIndices(): number[] {
    return Array.from(this.invalidatedIndices).sort((a, b) => a - b);
  }

  getQuotaBlockedRemainingMs(nowMs = Date.now()): number {
    return Math.max(0, this.quotaBlockedUntilMs - nowMs);
  }

  getActiveCredential(nowMs = Date.now()): CredentialLookupResult {
    if (this.keys.length === 0) {
      return { ok: false, reason: 'missing_api_key', retryAfterMs: null };
    }

    const quotaRemaining = this.getQuotaBlockedRemainingMs(nowMs);
    if (quotaRemaining > 0) {
      return {
        ok: false,
        reason: 'quota_rate_limited',
        retryAfterMs: quotaRemaining,
      };
    }

    if (!this.invalidatedIndices.has(this.activeIndex) && this.keys[this.activeIndex]) {
      return {
        ok: true,
        credential: {
          index: this.activeIndex,
          label: `credential #${this.activeIndex + 1}`,
          apiKey: this.keys[this.activeIndex],
        },
      };
    }

    for (let i = 0; i < this.keys.length; i++) {
      if (!this.invalidatedIndices.has(i)) {
        this.activeIndex = i;
        return {
          ok: true,
          credential: {
            index: i,
            label: `credential #${i + 1}`,
            apiKey: this.keys[i],
          },
        };
      }
    }

    return { ok: false, reason: 'all_credentials_failed', retryAfterMs: null };
  }

  /**
   * Marks the failed credential invalid and advances once to the next authorized key.
   * Bounded: never cycles back to an already-invalidated key.
   */
  failoverOnCredentialError(failedIndex: number): FailoverDecision {
    if (failedIndex >= 0 && failedIndex < this.keys.length) {
      this.invalidatedIndices.add(failedIndex);
    }

    for (let offset = 1; offset <= this.keys.length; offset++) {
      const candidateIdx = (failedIndex + offset) % this.keys.length;
      if (!this.invalidatedIndices.has(candidateIdx) && this.keys[candidateIdx]) {
        this.activeIndex = candidateIdx;
        return {
          switched: true,
          credential: {
            index: candidateIdx,
            label: `credential #${candidateIdx + 1}`,
            apiKey: this.keys[candidateIdx],
          },
        };
      }
    }

    return { switched: false, exhausted: true };
  }

  /**
   * Applies project-level quota/Retry-After pause without switching or bypassing keys.
   */
  markQuotaBlocked(retryAfterMs: number, nowMs = Date.now()): void {
    const safeDelay = Math.max(1000, Math.min(300_000, retryAfterMs));
    this.quotaBlockedUntilMs = Math.max(this.quotaBlockedUntilMs, nowMs + safeDelay);
  }

  /**
   * Resets invalidated credential markers for a fresh explicit user reconnect attempt
   * (for example after updating .env), while strictly preserving quota cooldowns.
   */
  resetFailedCredentials(): void {
    this.invalidatedIndices.clear();
    this.activeIndex = 0;
  }
}
