import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { loadServerEnv, resolveGeminiApiKeys } from '../server/env';
import {
  classifyGeminiFailure,
  GeminiCredentialManager,
} from '../server/geminiKeyPool';
import {
  attachVoiceWebSocketServer,
  type LiveSessionConnector,
  type LiveSessionLike,
  VOICE_WS_PATH,
} from '../server/voiceSocket';
import { runManualPauseWorkout, runManualStartRest } from '../src/features/agent/workoutLifecycleActions';
import type { VoiceAudioIO } from '../src/features/voice/voiceAudioClient';
import {
  VoiceSessionManager,
  type VoiceWebSocketLike,
} from '../src/features/voice/voiceSessionManager';
import type { VoiceConnectionState, VoiceErrorInfo } from '../src/features/voice/voiceTypes';
import { useAppStore } from '../src/stores/appStore';

function createFakeAudioIO() {
  const instance: VoiceAudioIO & {
    startCaptureCalls: number;
    clearPlaybackCalls: number;
    stopCalls: number;
  } = {
    startCaptureCalls: 0,
    clearPlaybackCalls: 0,
    stopCalls: 0,
    async requestAndPrepare() {},
    async startCapture() {
      instance.startCaptureCalls += 1;
    },
    enqueuePlayback() {},
    clearPlayback() {
      instance.clearPlaybackCalls += 1;
    },
    setPlaybackChangeHandler() {},
    async stop() {
      instance.stopCalls += 1;
    },
  };
  return instance;
}

class MockClientSocket implements VoiceWebSocketLike {
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  sent: string[] = [];
  closeCalls = 0;

  send(data: string): void {
    this.sent.push(data);
  }
  close(code?: number, reason?: string): void {
    this.closeCalls += 1;
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
  emitOpen(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  emitServerMessage(msg: unknown): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

describe('Gemini API Key Failover — Env, Quota Safety, Live WS Reconnect & Context Preservation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. resolves comma-separated GEMINI_API_KEYS with primary key first and deduplication', () => {
    const env = loadServerEnv({
      GEMINI_API_KEYS: '  AIzaPrimaryKey_111111111111111 , AIzaBackupKey_222222222222222 , AIzaPrimaryKey_111111111111111 , ',
      GEMINI_API_KEY: 'AIzaFallbackKey_33333333333333',
    });

    expect(resolveGeminiApiKeys(env)).toEqual([
      'AIzaPrimaryKey_111111111111111',
      'AIzaBackupKey_222222222222222',
      'AIzaFallbackKey_33333333333333',
    ]);

    const singleOnly = loadServerEnv({
      GEMINI_API_KEY: 'AIzaSingleKey_444444444444444',
      GEMINI_API_KEYS: '',
    });
    expect(resolveGeminiApiKeys(singleOnly)).toEqual(['AIzaSingleKey_444444444444444']);
  });

  it('2. classifies credential failures vs 429/Retry-After quotas strictly and prevents rotating on rate limits', () => {
    const auth401 = classifyGeminiFailure({ status: 401, message: 'API_KEY_INVALID' });
    expect(auth401.kind).toBe('credential_failure');
    expect(auth401.shouldFailover).toBe(true);

    const auth403 = classifyGeminiFailure(new Error('403 PERMISSION_DENIED: API key not valid'));
    expect(auth403.kind).toBe('credential_failure');
    expect(auth403.shouldFailover).toBe(true);

    const quota429 = classifyGeminiFailure({
      status: 429,
      headers: { 'Retry-After': '45' },
      message: 'RESOURCE_EXHAUSTED',
    });
    expect(quota429.kind).toBe('rate_limit_or_quota');
    expect(quota429.shouldFailover).toBe(false);
    expect(quota429.retryAfterMs).toBe(45_000);

    const manager = new GeminiCredentialManager(['key-1', 'key-2']);
    expect(manager.getActiveCredential().ok).toBe(true);

    // Failover succeeds once from key-1 -> key-2, then bounds/exhausts with zero infinite loops
    const firstSwitch = manager.failoverOnCredentialError(0);
    expect(firstSwitch).toEqual({
      switched: true,
      credential: { index: 1, label: 'credential #2', apiKey: 'key-2' },
    });
    const exhausted = manager.failoverOnCredentialError(1);
    expect(exhausted).toEqual({ switched: false, exhausted: true });
    expect(manager.getActiveCredential()).toMatchObject({
      ok: false,
      reason: 'all_credentials_failed',
    });
  });

  it('3. automatically switches to backup key on 401 credential failure, displays reconnecting status, preserves context, and never exposes keys', async () => {
    const server = createServer();
    const env = loadServerEnv({
      PORT: '8787',
      CLIENT_ORIGIN: 'http://localhost:5173',
      GEMINI_API_KEYS: 'AIzaSecretPrimary_AAAAAAAAAAAA,AIzaSecretBackup_BBBBBBBBBBBB',
    });

    const seenKeys: string[] = [];
    const seenInstructions: string[] = [];
    const sessionMocks: LiveSessionLike[] = [];

    const connectLive: LiveSessionConnector = async (params) => {
      seenKeys.push(params.apiKey ?? '');
      seenInstructions.push(String(params.config.systemInstruction ?? ''));

      if (params.apiKey === 'AIzaSecretPrimary_AAAAAAAAAAAA') {
        throw Object.assign(
          new Error('HTTP 401 API_KEY_INVALID for key=AIzaSecretPrimary_AAAAAAAAAAAA'),
          { status: 401 },
        );
      }

      const session: LiveSessionLike = {
        sendRealtimeInput: vi.fn(),
        sendClientContent: vi.fn(),
        sendToolResponse: vi.fn(),
        sendContextUpdate: vi.fn((ctx) => {
          if (typeof ctx.systemInstruction === 'string') {
            seenInstructions.push(ctx.systemInstruction);
          }
        }),
        close: vi.fn(),
      };
      sessionMocks.push(session);
      queueMicrotask(() => {
        params.callbacks.onmessage?.({ setupComplete: {} } as never);
      });
      return session;
    };

    const wss = attachVoiceWebSocketServer(server, env, { connectLive });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const received: unknown[] = [];
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}${VOICE_WS_PATH}`, {
          origin: 'http://localhost:5173',
        });
        ws.on('message', (raw) => {
          const text = raw.toString();
          expect(text).not.toContain('AIzaSecretPrimary');
          expect(text).not.toContain('AIzaSecretBackup');
          const msg = JSON.parse(text) as { type: string; state?: string };
          received.push(msg);
          if (msg.type === 'status' && msg.state === 'connected') {
            ws.close();
            resolve();
          }
        });
        ws.on('error', reject);
      });

      expect(seenKeys).toEqual([
        'AIzaSecretPrimary_AAAAAAAAAAAA',
        'AIzaSecretBackup_BBBBBBBBBBBB',
      ]);
      expect(received).toContainEqual({ type: 'status', state: 'connecting' });
      expect(received.some((m) => (m as { state?: string }).state === 'reconnecting')).toBe(true);
      expect(received).toContainEqual({ type: 'status', state: 'connected' });
    } finally {
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('4. recovers mid-session 403 error, restores workout + recent conversation context, and blocks duplicate replayed tools', async () => {
    const server = createServer();
    const env = loadServerEnv({
      PORT: '8787',
      CLIENT_ORIGIN: 'http://localhost:5173',
      GEMINI_API_KEYS: 'key-mid-1,key-mid-2',
    });

    let attempt = 0;
    let firstCallbacks: Parameters<LiveSessionConnector>[0]['callbacks'] | null = null;
    const restoredContextUpdates: string[] = [];

    const connectLive: LiveSessionConnector = async (params) => {
      attempt += 1;
      if (attempt === 1) {
        firstCallbacks = params.callbacks;
        const s1: LiveSessionLike = {
          sendRealtimeInput: vi.fn(),
          sendClientContent: vi.fn(),
          sendToolResponse: vi.fn(),
          sendContextUpdate: vi.fn(),
          close: vi.fn(),
        };
        queueMicrotask(() => {
          params.callbacks.onmessage?.({ setupComplete: {} } as never);
        });
        return s1;
      }

      const s2: LiveSessionLike = {
        sendRealtimeInput: vi.fn(),
        sendClientContent: vi.fn(),
        sendToolResponse: vi.fn(),
        sendContextUpdate: vi.fn((ctx) => {
          if (typeof ctx.systemInstruction === 'string') {
            restoredContextUpdates.push(ctx.systemInstruction);
          }
        }),
        close: vi.fn(),
      };
      queueMicrotask(() => {
        params.callbacks.onmessage?.({ setupComplete: {} } as never);
      });
      return s2;
    };

    const wss = attachVoiceWebSocketServer(server, env, { connectLive });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const states: VoiceConnectionState[] = [];
      const toolCallsExecuted: string[] = [];
      const audio = createFakeAudioIO();

      let realWs: WebSocket | null = null;
      const wsWrapper: MockClientSocket = new MockClientSocket();
      const voiceManager = new VoiceSessionManager(
        {
          onStateChange: (s) => states.push(s),
          onErrorChange: vi.fn(),
          onTranscriptUpdate: vi.fn(),
          onToolCall: async (call) => {
            toolCallsExecuted.push(call.id);
            return {
              success: true,
              tool: call.name,
              message: 'ok',
              data: {},
            };
          },
        },
        {
          createWebSocket: () => {
            realWs = new WebSocket(`ws://127.0.0.1:${port}${VOICE_WS_PATH}`, {
              origin: 'http://localhost:5173',
            });
            realWs.on('open', () => wsWrapper.emitOpen());
            realWs.on('message', (data) => {
              wsWrapper.onmessage?.({ data: data.toString() });
            });
            realWs.on('close', (code, reason) => {
              wsWrapper.onclose?.({ code, reason: reason.toString() });
            });
            wsWrapper.send = (payload: string) => {
              realWs?.send(payload);
            };
            wsWrapper.close = (code?: number, reason?: string) => {
              realWs?.close(code, reason);
            };
            return wsWrapper;
          },
          createAudioIO: () => audio,
        },
      );

      expect(await voiceManager.connect()).toBe(true);
      expect(audio.startCaptureCalls).toBe(1);

      // Send workout context + simulate conversation turn + execute tool call #1
      voiceManager.sendWorkoutContext({
        sessionId: 'sess-failover-1',
        sessionStatus: 'active',
        exerciseName: 'Bodyweight Squat',
        targetReps: 10,
        currentSet: 1,
        restRemainingSeconds: 0,
        validReps: 6,
        incompleteReps: 0,
        squatState: 'standing',
        currentDepth: 'Moderate',
        averageDepth: 'Moderate',
        latestTempo: '2-0-1',
        averageTempo: '2-0-1',
        latestFormFeedback: null,
        trackingStatus: 'tracking',
        trackingConfidence: 0.94,
        cameraStatus: 'active',
        trackingPaused: false,
        sessionDurationSec: 28,
        sessionSummary: null,
        latestVerification: null,
        trainerMemory: null,
        updatedAtIso: '2026-12-11T15:00:00.000Z',
      });

      firstCallbacks!.onmessage?.({
        serverContent: {
          inputTranscription: { text: 'How many squats have I done?', finished: true },
          outputTranscription: { text: 'You completed 6 valid squats.', finished: true },
        },
      } as never);

      // Deliver tool call tc-dedup-1 before failover
      firstCallbacks!.onmessage?.({
        toolCall: {
          functionCalls: [{ id: 'tc-dedup-1', name: 'get_workout_status', args: {} }],
        },
      } as never);

      await vi.waitFor(() => expect(toolCallsExecuted).toEqual(['tc-dedup-1']));

      // Trigger mid-session 403 credential error -> triggers failover to key-mid-2 cleanly
      firstCallbacks!.onerror?.({ message: '403 PERMISSION_DENIED: revoked key' } as never);

      await vi.waitFor(() => expect(states).toContain('reconnecting'));
      await vi.waitFor(() =>
        expect(restoredContextUpdates.some((txt) => txt.includes('valid_reps: 6'))).toBe(true),
      );
      expect(
        restoredContextUpdates.some((txt) => txt.includes('How many squats have I done?')),
      ).toBe(true);
      // Audio capture was NOT duplicated across failover reconnect
      expect(audio.startCaptureCalls).toBe(1);
      expect(audio.clearPlaybackCalls).toBeGreaterThanOrEqual(1);

      // Replaying same tool call ID across reconnect must NOT execute twice
      wsWrapper.emitServerMessage({
        type: 'tool_call',
        id: 'tc-dedup-1',
        name: 'get_workout_status',
        args: {},
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(toolCallsExecuted).toEqual(['tc-dedup-1']);

      await voiceManager.disconnect();
    } finally {
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('5. respects 429 Retry-After without rotating to backup key, and keeps workout + CV controls functional when all keys fail', async () => {
    // 5a: 429 quota error MUST NOT fail over to backup key
    const serverQuota = createServer();
    const envQuota = loadServerEnv({
      PORT: '8787',
      CLIENT_ORIGIN: 'http://localhost:5173',
      GEMINI_API_KEYS: 'key-q1,key-q2',
    });
    const keysTriedOnQuota: string[] = [];
    const wssQuota = attachVoiceWebSocketServer(serverQuota, envQuota, {
      connectLive: async (params) => {
        keysTriedOnQuota.push(params.apiKey ?? '');
        throw Object.assign(new Error('HTTP 429 RESOURCE_EXHAUSTED'), {
          status: 429,
          headers: { 'Retry-After': '20' },
        });
      },
    });
    await new Promise<void>((resolve) => serverQuota.listen(0, resolve));
    const quotaPort = (serverQuota.address() as { port: number }).port;

    try {
      const quotaMsgs: Array<{ type: string; code?: string }> = [];
      await new Promise<void>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${quotaPort}${VOICE_WS_PATH}`, {
          origin: 'http://localhost:5173',
        });
        ws.on('message', (d) => {
          const msg = JSON.parse(d.toString()) as { type: string; code?: string };
          quotaMsgs.push(msg);
        });
        ws.on('close', () => resolve());
      });
      expect(keysTriedOnQuota).toEqual(['key-q1']); // NEVER rotated to key-q2!
      expect(quotaMsgs.some((m) => m.code === 'quota_rate_limited')).toBe(true);
    } finally {
      wssQuota.close();
      await new Promise<void>((resolve) => serverQuota.close(() => resolve()));
    }

    // 5b: All credentials fail -> bounded exit, VoiceManager enters error cleanly, active workout/rest remain intact
    useAppStore.setState((s) => ({
      ...s,
      cameraStatus: 'active',
      squatSessionStartedAtMs: 1_000,
      workout: {
        ...s.workout,
        status: 'active',
        completedReps: 5,
        targetReps: 10,
      },
    }));

    const serverAllFail = createServer();
    const envAllFail = loadServerEnv({
      PORT: '8787',
      CLIENT_ORIGIN: 'http://localhost:5173',
      GEMINI_API_KEYS: 'bad-1,bad-2',
    });
    const triedAllFail: string[] = [];
    const wssAllFail = attachVoiceWebSocketServer(serverAllFail, envAllFail, {
      connectLive: async (params) => {
        triedAllFail.push(params.apiKey ?? '');
        throw Object.assign(new Error('401 API_KEY_INVALID'), { status: 401 });
      },
    });
    await new Promise<void>((resolve) => serverAllFail.listen(0, resolve));
    const failPort = (serverAllFail.address() as { port: number }).port;

    try {
      const voiceErrors: Array<VoiceErrorInfo | null> = [];
      let realWs: WebSocket | null = null;
      const audio = createFakeAudioIO();
      const wsWrapper = new MockClientSocket();
      const mgr = new VoiceSessionManager(
        {
          onStateChange: vi.fn(),
          onErrorChange: (e) => voiceErrors.push(e),
          onTranscriptUpdate: vi.fn(),
        },
        {
          createWebSocket: () => {
            realWs = new WebSocket(`ws://127.0.0.1:${failPort}${VOICE_WS_PATH}`, {
              origin: 'http://localhost:5173',
            });
            realWs.on('open', () => wsWrapper.emitOpen());
            realWs.on('message', (d) => wsWrapper.onmessage?.({ data: d.toString() }));
            realWs.on('close', (c, r) => wsWrapper.onclose?.({ code: c, reason: r.toString() }));
            wsWrapper.close = (c, r) => realWs?.close(c, r);
            return wsWrapper;
          },
          createAudioIO: () => audio,
        },
      );

      expect(await mgr.connect()).toBe(false);
      expect(triedAllFail).toEqual(['bad-1', 'bad-2']);
      expect(mgr.getState()).toBe('error');
      expect(voiceErrors[voiceErrors.length - 1]?.message).toContain(
        'All configured Gemini API credentials failed authorization',
      );

      // Verify workout state, rep count, pause, and rest timer stay 100% functional manually
      expect(useAppStore.getState().workout.completedReps).toBe(5);
      expect(runManualPauseWorkout().ok).toBe(true);
      expect(useAppStore.getState().workout.status).toBe('paused');
      expect(runManualStartRest(30).ok).toBe(true);
      expect(useAppStore.getState().workout.status).toBe('resting');
      expect(useAppStore.getState().workout.restRemainingSeconds).toBe(30);
    } finally {
      wssAllFail.close();
      await new Promise<void>((resolve) => serverAllFail.close(() => resolve()));
    }
  });
});
