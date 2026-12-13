import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { EventEmitter } from 'node:events';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { loadServerEnv } from '../server/env';
import { extractBearerToken, verifySupabaseAccessToken } from '../server/supabaseAuth';
import { analyzeTrainingProfile } from '../server/trainingProfileAnalyzer';
import { handleFormosHttpRequest } from '../server/trainingProfileRoute';
import { attachVoiceWebSocketServer, VOICE_WS_PATH } from '../server/voiceSocket';
import { App } from '../src/App';
import { runtimeRegistry } from '../src/app/runtimeRegistry';
import {
  computeInitials,
  createSupabaseAuthService,
  getLatestAccessToken,
  sanitizeInternalRedirectPath,
  setLatestAccessToken,
  validatePasswordStrength,
} from '../src/features/auth/authService';
import type { AuthSessionSnapshot } from '../src/features/auth/authTypes';
import { AuthProvider } from '../src/features/auth/AuthProvider';
import { ProtectedRoute } from '../src/features/auth/ProtectedRoute';
import { fetchTrainingProfile, reconcileRecommendationWithStorage } from '../src/features/profile/trainingProfileClient';
import { validateSupabaseConfig } from '../src/lib/supabaseClient';
import { LoginPage } from '../src/pages/LoginPage';
import { isOnboardingCompleted, setOnboardingCompleted } from '../src/pages/OnboardingPage';
import { RegisterPage } from '../src/pages/RegisterPage';
import {
  defaultRecommendationStorage,
  loadTargetRepsPreference,
  saveTargetRepsPreference,
} from '../src/services/recommendationStorage';
import { defaultTrainerMemoryStorage } from '../src/services/trainerMemoryStorage';
import {
  buildUserScopedStorageKey,
  captureStorageWriteToken,
  importLegacyAnonymousDataForUser,
  inspectLegacyAnonymousData,
  isStorageWriteTokenCurrent,
  LEGACY_WORKOUT_STORAGE_KEY,
  setActiveStorageUserScope,
  USER_DATA_DOMAIN,
} from '../src/services/userStorageScope';
import { defaultWorkoutStorage, type StoredWorkoutSession } from '../src/services/workoutStorage';
import { useAppStore } from '../src/stores/appStore';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeJwtWithExp(expSec: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'user-jwt-1', exp: expSec, role: 'authenticated' }),
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

function makeServiceRoleJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
  return `${header}.${payload}.sig`;
}

function makeAuthSnapshot(
  userId: string,
  email: string,
  fullName: string,
  accessToken = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600),
): AuthSessionSnapshot {
  return {
    status: 'authenticated',
    user: {
      id: userId,
      email,
      fullName,
      initials: computeInitials(fullName, email),
      provider: 'email',
      emailConfirmed: true,
    },
    accessToken,
    expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
    configError: null,
    authError: null,
    notice: null,
    isPasswordRecovery: false,
  };
}

function makeWorkoutSession(id: string, reps = 10): StoredWorkoutSession {
  return {
    id,
    timestampIso: '2026-12-12T03:00:00.000Z',
    startedAtIso: '2026-12-12T02:58:00.000Z',
    endedAtIso: '2026-12-12T03:00:00.000Z',
    exerciseId: 'bodyweight_squat',
    workoutType: 'squat',
    measurementType: 'repetitions',
    targetReps: 10,
    validReps: reps,
    incompleteReps: 0,
    totalRepetitions: reps,
    durationSec: 45,
    averageTempoNotation: '2-1-2',
    averageRepDurationSec: 3.1,
    averageDepth: 'Moderate',
    feedbackFrequency: {
      excessive_torso_lean: 0,
      knee_alignment_deviation: 0,
      left_right_asymmetry: 0,
      incomplete_depth: 0,
      unstable_tracking: 0,
    },
    status: 'completed',
    notes: [],
  };
}

async function runMockHttpRequest(
  method: string,
  url: string,
  options: {
    headers?: Record<string, string>;
    body?: unknown;
    envOverrides?: Record<string, string | undefined>;
    verifyAccessToken?: Parameters<typeof handleFormosHttpRequest>[3] extends infer D
      ? D extends { verifyAccessToken?: infer V }
        ? V
        : never
      : never;
  } = {},
) {
  const req = new EventEmitter() as IncomingMessage & {
    method?: string;
    url?: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.url = url;
  req.headers = { host: 'localhost:8787', ...(options.headers ?? {}) };

  let statusCode = 0;
  let rawBody = '';
  let headersSent = false;
  const res = {
    get headersSent() {
      return headersSent;
    },
    setHeader: vi.fn(),
    writeHead(code: number) {
      statusCode = code;
      return res;
    },
    end(chunk?: string) {
      if (chunk) rawBody += chunk;
      headersSent = true;
    },
  } as unknown as ServerResponse;

  const env = loadServerEnv({
    GEMINI_API_KEY: 'test-gemini-key',
    ...(options.envOverrides ?? {}),
  });

  const pending = handleFormosHttpRequest(
    req,
    res,
    env,
    options.verifyAccessToken ? { verifyAccessToken: options.verifyAccessToken } : undefined,
  );

  // Defer stream data/end until async auth middleware attaches request body listeners.
  setTimeout(() => {
    if (options.body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(options.body), 'utf8'));
    }
    req.emit('end');
  }, 15);
  await pending;

  return {
    statusCode,
    json: rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : null,
  };
}

describe('Phase 7A — Supabase Authentication, User Storage Isolation & Backend Auth', () => {
  beforeEach(() => {
    setLatestAccessToken(null);
    setActiveStorageUserScope(null);
    runtimeRegistry.resetForTests();
  });

  afterEach(() => {
    setLatestAccessToken(null);
    setActiveStorageUserScope(null);
    runtimeRegistry.resetForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('1. validates Supabase configuration and rejects unsafe service_role or malformed URLs', () => {
    const missing = validateSupabaseConfig({});
    expect(missing.configured).toBe(false);
    expect(missing.error).toContain('VITE_SUPABASE_URL');

    const badUrl = validateSupabaseConfig({
      VITE_SUPABASE_URL: 'ftp://invalid.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo',
    });
    expect(badUrl.configured).toBe(false);
    expect(badUrl.error).toContain('https://');

    const serviceRoleRejected = validateSupabaseConfig({
      VITE_SUPABASE_URL: 'https://demo.supabase.co',
      VITE_SUPABASE_ANON_KEY: makeServiceRoleJwt(),
    });
    expect(serviceRoleRejected.configured).toBe(false);
    expect(serviceRoleRejected.error).toContain('service-role');

    const secretKeyRejected = validateSupabaseConfig({
      VITE_SUPABASE_URL: 'https://demo.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_not_allowed_in_client',
    });
    expect(secretKeyRejected.configured).toBe(false);

    const legacyAnonValid = validateSupabaseConfig({
      VITE_SUPABASE_URL: 'https://demo.supabase.co/',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon.sig',
    });
    expect(legacyAnonValid.configured).toBe(true);
    expect(legacyAnonValid.keySource).toBe('anon');
    expect(legacyAnonValid.googleOAuthEnabled).toBe(false);
    expect(legacyAnonValid.url).toBe('https://demo.supabase.co');

    const publishableValid = validateSupabaseConfig({
      VITE_SUPABASE_URL: 'https://demo.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_12345',
      VITE_SUPABASE_GOOGLE_OAUTH_ENABLED: 'true',
    });
    expect(publishableValid.configured).toBe(true);
    expect(publishableValid.keySource).toBe('publishable');
    expect(publishableValid.googleOAuthEnabled).toBe(true);
  });

  it('2. sanitizes internal redirects and validates passwords and initials cleanly', () => {
    expect(sanitizeInternalRedirectPath('/live?exercise=push_up')).toBe('/live?exercise=push_up');
    expect(sanitizeInternalRedirectPath('https://evil.example.com')).toBe('/overview');
    expect(sanitizeInternalRedirectPath('//evil.example.com/steal')).toBe('/overview');
    expect(sanitizeInternalRedirectPath('/javascript:alert(1)')).toBe('/overview');
    expect(sanitizeInternalRedirectPath('/login')).toBe('/overview');
    expect(sanitizeInternalRedirectPath('/register?foo=1')).toBe('/overview');

    expect(validatePasswordStrength('short')).toContain('8 characters');
    expect(validatePasswordStrength('onlyletters')).toContain('letter and one number');
    expect(validatePasswordStrength('Formos2026')).toBeNull();
    expect(computeInitials('Maya Lin', 'maya@example.com')).toBe('ML');
  });

  it('3. blocks unauthenticated protected routes without mounting AppRuntimeProvider and allows public routes', () => {
    const misconfiguredSnapshot: AuthSessionSnapshot = {
      status: 'misconfigured',
      user: null,
      accessToken: null,
      expiresAtSec: null,
      configError: 'Supabase Authentication is not configured.',
      authError: null,
      notice: null,
      isPasswordRecovery: false,
    };
    const misconfiguredHtml = renderToStaticMarkup(
      createElement(App, {
        initialPath: '/overview',
        initialAuthSnapshot: misconfiguredSnapshot,
      }),
    );
    expect(misconfiguredHtml).toContain('Authentication required');
    expect(misconfiguredHtml).toContain('not configured');
    // Crucial safety invariant: webcam / voice / workout runtime MUST NOT mount while unauthenticated
    expect(runtimeRegistry.getRegistrationCount()).toBe(0);

    const unauthenticatedSnapshot: AuthSessionSnapshot = {
      status: 'unauthenticated',
      user: null,
      accessToken: null,
      expiresAtSec: null,
      configError: null,
      authError: null,
      notice: null,
      isPasswordRecovery: false,
    };
    const unauthOverviewHtml = renderToStaticMarkup(
      createElement(App, {
        initialPath: '/overview',
        initialAuthSnapshot: unauthenticatedSnapshot,
      }),
    );
    expect(unauthOverviewHtml).toContain('Authentication required');
    expect(runtimeRegistry.getRegistrationCount()).toBe(0);

    const protectedLoadingHtml = renderToStaticMarkup(
      createElement(AuthProvider, {
        initialSnapshot: {
          ...unauthenticatedSnapshot,
          status: 'loading',
        },
        children: createElement(ProtectedRoute, {
          currentPath: '/live',
          onNavigate: vi.fn(),
          children: createElement('div', null, 'SECRET_LIVE_WORKOUT'),
        }),
      }),
    );
    expect(protectedLoadingHtml).toContain('Verifying session');
    expect(protectedLoadingHtml).not.toContain('SECRET_LIVE_WORKOUT');

    const landingHtml = renderToStaticMarkup(
      createElement(App, {
        initialPath: '/',
        initialAuthSnapshot: unauthenticatedSnapshot,
      }),
    );
    expect(landingHtml).toContain('Sign In');
    expect(landingHtml).toContain('Create Account');
    expect(runtimeRegistry.getRegistrationCount()).toBe(0);

    const loginHtml = renderToStaticMarkup(
      createElement(AuthProvider, {
        initialSnapshot: unauthenticatedSnapshot,
        children: createElement(LoginPage, { onNavigate: vi.fn() }),
      }),
    );
    expect(loginHtml).toContain('Sign in to FORMOS');
    expect(loginHtml).toContain('Forgot password?');
    expect(loginHtml).not.toContain('Continue with Google');

    const registerHtml = renderToStaticMarkup(
      createElement(AuthProvider, {
        initialSnapshot: unauthenticatedSnapshot,
        children: createElement(RegisterPage, { onNavigate: vi.fn() }),
      }),
    );
    expect(registerHtml).toContain('Create your FORMOS account');
    expect(registerHtml).toContain('Full name');
  });

  it('4. isolates LocalStorage workout history, trainer memory, recommendations, target reps, and onboarding per Supabase user ID', () => {
    const fakeStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: fakeStorage });

    // Pre-existing legacy anonymous workout record must stay untouched and un-merged silently
    fakeStorage.setItem(
      LEGACY_WORKOUT_STORAGE_KEY,
      JSON.stringify([makeWorkoutSession('legacy-anon-1', 15)]),
    );

    // Sign in User A
    setActiveStorageUserScope('user_alpha');
    useAppStore.getState().switchUserAccountScope('user_alpha');

    defaultWorkoutStorage.saveSession(makeWorkoutSession('alpha-session-1', 12));
    saveTargetRepsPreference(14);
    setOnboardingCompleted(true, 'user_alpha', fakeStorage);
    defaultTrainerMemoryStorage.saveRecords([
      {
        id: 'mem-a',
        profileId: 'local-default',
        category: 'coaching_style',
        key: 'coaching_style',
        value: 'concise',
        source: 'explicit_user',
        confirmationStatus: 'confirmed',
        createdAtIso: '2026-12-12T03:00:00.000Z',
        updatedAtIso: '2026-12-12T03:00:00.000Z',
        schemaVersion: 1,
      },
    ]);
    defaultRecommendationStorage.saveRecords([]);

    expect(isOnboardingCompleted('user_alpha', fakeStorage)).toBe(true);
    expect(
      fakeStorage.getItem(buildUserScopedStorageKey('user_alpha', USER_DATA_DOMAIN.workoutSessions)),
    ).toContain('alpha-session-1');

    // Switch to User B — User B must have empty history, default 10 reps, NO User A memory, and uncompleted onboarding!
    setActiveStorageUserScope('user_beta');
    useAppStore.getState().switchUserAccountScope('user_beta');

    expect(defaultWorkoutStorage.loadSessions()).toEqual([]);
    expect(useAppStore.getState().trainerMemoryRecords).toEqual([]);
    expect(loadTargetRepsPreference()).toBe(10);
    expect(useAppStore.getState().workout.targetReps).toBe(10);
    expect(isOnboardingCompleted('user_beta', fakeStorage)).toBe(false);

    // Switching back to User A restores ONLY User A data
    setActiveStorageUserScope('user_alpha');
    useAppStore.getState().switchUserAccountScope('user_alpha');
    expect(defaultWorkoutStorage.loadSessions().map((s) => s.id)).toEqual(['alpha-session-1']);
    expect(useAppStore.getState().trainerMemoryRecords).toHaveLength(1);
    expect(useAppStore.getState().trainerMemoryRecords[0]?.value).toBe('concise');

    // Legacy record must remain intact in legacy key and explicitly discoverable / importable on opt-in only
    const legacySummary = inspectLegacyAnonymousData(fakeStorage);
    expect(legacySummary.hasLegacyData).toBe(true);
    expect(legacySummary.workoutSessionCount).toBe(1);

    const importRes = importLegacyAnonymousDataForUser('user_beta', {
      clearLegacyAfterImport: false,
      storage: fakeStorage,
    });
    expect(importRes.ok).toBe(true);
    expect(importRes.workoutsMerged).toBe(1);
    expect(importRes.legacyPreserved).toBe(true);

    setActiveStorageUserScope('user_beta');
    expect(defaultWorkoutStorage.loadSessions().map((s) => s.id)).toEqual(['legacy-anon-1']);
    // Original legacy key remains intact until explicitly cleared
    expect(fakeStorage.getItem(LEGACY_WORKOUT_STORAGE_KEY)).toContain('legacy-anon-1');
  });

  it('5. blocks inflight async storage writes from an earlier account after switching accounts', async () => {
    const fakeStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: fakeStorage });

    setActiveStorageUserScope('user_a');
    const tokenBeforeSwitch = captureStorageWriteToken();
    expect(isStorageWriteTokenCurrent(tokenBeforeSwitch)).toBe(true);

    let resolveFetch!: (value: Response) => void;
    const inflightPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchMock = vi.fn().mockReturnValue(inflightPromise);

    const pendingReconcile = reconcileRecommendationWithStorage({
      profile: analyzeTrainingProfile(
        [
          makeWorkoutSession('s1', 10),
          makeWorkoutSession('s2', 10),
          makeWorkoutSession('s3', 10),
        ],
        '2026-12-12T03:00:00.000Z',
      ),
      currentTargetReps: 10,
      fetchImpl: fetchMock,
    });

    // Switch account while backend request is still inflight!
    setActiveStorageUserScope('user_b');
    expect(isStorageWriteTokenCurrent(tokenBeforeSwitch)).toBe(false);

    resolveFetch({
      ok: true,
      status: 200,
      json: async () => ({
        recommendationId: 'rec-from-user-a',
        generatedAtIso: '2026-12-12T03:00:00.000Z',
        workoutType: 'squat',
        recommendationCategory: 'progression',
        suggestedRepTarget: 12,
        previousRepTarget: 10,
        confidence: 'moderate',
        dataCompleteness: 'sufficient',
        rationale: 'Consistent sets ready for progression.',
        supportingEvidence: { analyzedSessions: 3 },
        warnings: [],
        requiresUserApproval: true,
        recommendationStatus: 'pending_approval',
      }),
    } as unknown as Response);

    await pendingReconcile;
    // User B storage must remain empty — Account A response must NOT pollute User B!
    expect(defaultRecommendationStorage.loadRecords()).toEqual([]);
  });

  it('6. shows authenticated display name, email, and initials in Settings when signed in', () => {
    const authSnapshot = makeAuthSnapshot('supa-u1', 'maya@formos.fit', 'Maya Lin');
    const html = renderToStaticMarkup(
      createElement(AuthProvider, {
        initialSnapshot: authSnapshot,
        children: createElement(App, {
          initialPath: '/settings',
          initialAuthSnapshot: authSnapshot,
        }),
      }),
    );
    expect(html).toContain('Maya Lin');
    expect(html).toContain('maya@formos.fit');
    expect(html).toContain('ML');
    expect(html).toContain('Sign Out');
    expect(html).toContain('formos.user.supa-u1.workout_sessions.v1');
  });

  it('7. attaches Bearer token to authenticated training profile requests and handles server-side token validation', async () => {
    const validJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    setLatestAccessToken(validJwt);

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => analyzeTrainingProfile([], '2026-12-12T03:00:00.000Z'),
    } as unknown as Response);

    await fetchTrainingProfile({
      fetchImpl: fetchSpy,
      storage: { loadSessions: () => [], saveSession: vi.fn(), appendSessionNote: vi.fn() },
    });
    const sentInit = fetchSpy.mock.calls[0]?.[1] as { headers?: Record<string, string> };
    expect(sentInit.headers?.Authorization).toBe(`Bearer ${validJwt}`);

    // Direct server token verification checks: expired JWT rejected locally before remote call
    const expiredToken = makeJwtWithExp(Math.floor(Date.now() / 1000) - 120);
    const expiredRes = await verifySupabaseAccessToken(
      expiredToken,
      loadServerEnv({
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
      }),
    );
    expect(expiredRes.ok).toBe(false);
    if (!expiredRes.ok) {
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.code).toBe('TOKEN_EXPIRED');
    }

    // Valid token verified against Supabase /auth/v1/user
    const verifiedRes = await verifySupabaseAccessToken(
      validJwt,
      loadServerEnv({
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
      }),
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'supa-user-99', email: 'maya@formos.fit' }),
      } as unknown as Response),
    );
    expect(verifiedRes).toEqual({
      ok: true,
      user: { userId: 'supa-user-99', email: 'maya@formos.fit' },
    });

    expect(
      extractBearerToken({ headers: { authorization: `Bearer ${validJwt}` } }),
    ).toBe(validJwt);
  });

  it('8. rejects unauthenticated HTTP training profile requests (401) while keeping /api/health public', async () => {
    const healthRes = await runMockHttpRequest('GET', '/api/health', {
      envOverrides: {
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
      },
    });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json?.supabaseAuthConfigured).toBe(true);
    expect(healthRes.json?.backendAuthEnforced).toBe(true);

    const missingAuth = await runMockHttpRequest('POST', '/api/training-profile/analyze', {
      envOverrides: {
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
      },
      body: { sessions: [] },
    });
    expect(missingAuth.statusCode).toBe(401);
    expect(missingAuth.json?.error).toBe('UNAUTHORIZED');

    const badTokenRes = await runMockHttpRequest('POST', '/api/training-profile/analyze', {
      headers: { authorization: 'Bearer invalid.jwt.token' },
      envOverrides: {
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
      },
      verifyAccessToken: async () => ({
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Token invalid.',
      }),
      body: { sessions: [] },
    });
    expect(badTokenRes.statusCode).toBe(401);

    const authorizedRes = await runMockHttpRequest('POST', '/api/training-profile/analyze', {
      headers: { authorization: `Bearer ${makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600)}` },
      envOverrides: {
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
      },
      verifyAccessToken: async () => ({
        ok: true,
        user: { userId: 'supa-u1', email: 'maya@formos.fit' },
      }),
      body: { sessions: [] },
    });
    expect(authorizedRes.statusCode).toBe(200);
  });

  it('9. blocks unauthorized Gemini Live WebSocket frames and starts session only after verified auth', async () => {
    const server = createServer();
    const env = loadServerEnv({
      GEMINI_API_KEY: 'test-gemini-key',
      CLIENT_ORIGIN: 'http://localhost:5173',
      REQUIRE_SUPABASE_AUTH: 'true',
      SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_key',
    });

    const connectLiveSpy = vi.fn().mockResolvedValue({
      sendRealtimeInput: vi.fn(),
      sendToolResponse: vi.fn(),
      sendContextUpdate: vi.fn(),
      sendClientContent: vi.fn(),
      close: vi.fn(),
    });

    const wss = attachVoiceWebSocketServer(server, env, {
      connectLive: connectLiveSpy,
      authHandshakeTimeoutMs: 2500,
      verifyAccessToken: async (token) =>
        token === 'valid-supa-token'
          ? { ok: true, user: { userId: 'supa-u1', email: 'maya@formos.fit' } }
          : { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'Invalid token' },
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;

    try {
      // Case A: Sending audio before authenticating must be rejected immediately WITHOUT calling Gemini
      const unauthFrames: Array<Record<string, unknown>> = [];
      const wsUnauth = new WebSocket(`ws://127.0.0.1:${port}${VOICE_WS_PATH}`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      await new Promise<void>((resolve) => {
        wsUnauth.on('open', () => {
          wsUnauth.send(
            JSON.stringify({
              type: 'audio_chunk',
              data: 'AAAA',
              mimeType: 'audio/pcm;rate=16000',
            }),
          );
        });
        wsUnauth.on('message', (data) => {
          unauthFrames.push(JSON.parse(data.toString()) as Record<string, unknown>);
        });
        wsUnauth.on('close', () => resolve());
      });
      expect(unauthFrames.some((f) => f.code === 'unauthorized')).toBe(true);
      expect(connectLiveSpy).not.toHaveBeenCalled();

      // Case B: Sending valid auth frame opens Gemini Live session cleanly
      const authFrames: Array<Record<string, unknown>> = [];
      const wsAuth = new WebSocket(`ws://127.0.0.1:${port}${VOICE_WS_PATH}`, {
        headers: { Origin: 'http://localhost:5173' },
      });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for WS connected')), 3000);
        wsAuth.on('open', () => {
          wsAuth.send(JSON.stringify({ type: 'auth', accessToken: 'valid-supa-token' }));
        });
        wsAuth.on('message', (data) => {
          const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
          authFrames.push(parsed);
          if (parsed.type === 'status' && parsed.state === 'connected') {
            clearTimeout(timer);
            wsAuth.close();
            resolve();
          }
        });
      });
      expect(connectLiveSpy).toHaveBeenCalledTimes(1);
      expect(authFrames.some((f) => f.type === 'status' && f.state === 'connected')).toBe(true);
    } finally {
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('10. handles Supabase registration (including privacy-safe duplicate email), login errors, session restoration & refresh, and logout cleanup', async () => {
    const validSession = {
      access_token: makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600),
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'supa-real-1',
        email: 'athlete@formos.fit',
        email_confirmed_at: '2026-12-12T00:00:00.000Z',
        user_metadata: { full_name: 'Jordan Patel' },
        app_metadata: { provider: 'email' },
      },
    };

    const mockClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: validSession }, error: null }),
        refreshSession: vi.fn().mockResolvedValue({ data: { session: null }, error: new Error('expired') }),
        signUp: vi.fn(),
        signInWithPassword: vi.fn(),
        signOut: vi.fn().mockResolvedValue({ error: null }),
        resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
        updateUser: vi.fn().mockResolvedValue({ error: null }),
        onAuthStateChange: vi.fn().mockReturnValue({
          data: { subscription: { unsubscribe: vi.fn() } },
        }),
      },
    };

    const service = createSupabaseAuthService({
      getClient: () => mockClient as never,
      getConfigStatus: () => ({
        configured: true,
        url: 'https://demo.supabase.co',
        publishableKeyPresent: true,
        keySource: 'publishable',
        googleOAuthEnabled: false,
        error: null,
      }),
      isGoogleEnabled: () => false,
    });

    // Session restoration sets active user + access token
    const restored = await service.getInitialSession();
    expect(restored.status).toBe('authenticated');
    expect(restored.user?.fullName).toBe('Jordan Patel');
    expect(restored.user?.initials).toBe('JP');
    expect(getLatestAccessToken()).toBe(validSession.access_token);

    // Expired session whose refresh fails signs out cleanly without crash
    mockClient.auth.getSession.mockResolvedValueOnce({
      data: {
        session: {
          ...validSession,
          expires_at: Math.floor(Date.now() / 1000) - 60,
        },
      },
      error: null,
    });
    const expiredSnap = await service.getInitialSession();
    expect(expiredSnap.status).toBe('unauthenticated');
    expect(expiredSnap.notice).toContain('expired');

    // Registration: email confirmation flow + privacy-safe obfuscated duplicate handling
    mockClient.auth.signUp.mockResolvedValueOnce({
      data: { user: { ...validSession.user, identities: [{ id: '1' }] }, session: null },
      error: null,
    });
    const regOk = await service.signUp({
      fullName: 'Jordan Patel',
      email: 'jordan@formos.fit',
      password: 'Formos2026',
    });
    expect(regOk.ok).toBe(true);
    if (regOk.ok) expect(regOk.data?.requiresEmailConfirmation).toBe(true);

    mockClient.auth.signUp.mockResolvedValueOnce({
      data: { user: { ...validSession.user, identities: [] }, session: null },
      error: null,
    });
    const regDup = await service.signUp({
      fullName: 'Jordan Patel',
      email: 'existing@formos.fit',
      password: 'Formos2026',
    });
    expect(regDup.ok).toBe(true);
    expect(regDup.ok ? regDup.message : '').not.toContain('already exists');

    // Login: invalid credentials & network failure mapping
    mockClient.auth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials', code: 'invalid_credentials' },
    });
    const badLogin = await service.signInWithPassword({
      email: 'jordan@formos.fit',
      password: 'wrong',
    });
    expect(badLogin.ok).toBe(false);
    if (!badLogin.ok) expect(badLogin.error).toBe('Incorrect email or password.');

    mockClient.auth.signInWithPassword.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const netFail = await service.signInWithPassword({
      email: 'jordan@formos.fit',
      password: 'Formos2026',
    });
    expect(netFail.ok).toBe(false);
    if (!netFail.ok) expect(netFail.error).toContain('network');

    // Sign out clears token cleanly and resets runtime store scope
    const signOutRes = await service.signOut();
    expect(signOutRes.ok).toBe(true);
    expect(getLatestAccessToken()).toBeNull();
  });
});
