import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  GoogleGenAI,
  Modality,
  type LiveCallbacks,
  type LiveConnectConfig,
  type LiveServerMessage,
  type LiveSendClientContentParameters,
  type LiveSendRealtimeInputParameters,
  type LiveSendToolResponseParameters,
  type LiveClientContextUpdate,
} from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import {
  getAllowedOrigins,
  resolveGeminiApiKeys,
  sanitizeServerErrorMessage,
  type ServerEnv,
} from './env.js';
import {
  extractBearerToken,
  isBackendAuthRequired,
  verifySupabaseAccessToken,
  type AccessTokenVerifier,
} from './supabaseAuth.js';
import {
  classifyGeminiFailure,
  GeminiCredentialManager,
  type AuthorizedGeminiCredential,
} from './geminiKeyPool.js';
import {
  FORMOS_SYSTEM_INSTRUCTION,
  formatCoachingCuePrompt,
  formatWorkoutContextInstruction,
  GEMINI_OUTPUT_SAMPLE_RATE,
} from './voiceConfig.js';
import { parseClientVoiceMessage, type ServerVoiceMessage } from './voiceProtocol.js';
import {
  FORMOS_FUNCTION_DECLARATIONS,
  validateToolCallArguments,
  type RegisteredToolName,
} from './voiceTools.js';

export const VOICE_WS_PATH = '/api/voice/ws';
const TOOL_CALL_TIMEOUT_MS = 8000;

export interface LiveSessionLike {
  sendRealtimeInput: (params: LiveSendRealtimeInputParameters) => void;
  sendClientContent: (params: LiveSendClientContentParameters) => void;
  sendToolResponse: (params: LiveSendToolResponseParameters) => void;
  sendContextUpdate: (params: LiveClientContextUpdate) => void;
  close: () => void;
}

export type LiveSessionConnector = (params: {
  model: string;
  apiKey?: string;
  config: LiveConnectConfig;
  callbacks: LiveCallbacks;
}) => Promise<LiveSessionLike>;

export interface VoiceSocketDependencies {
  connectLive?: LiveSessionConnector;
  credentialManager?: GeminiCredentialManager;
  getEnv?: () => ServerEnv;
  toolCallTimeoutMs?: number;
  verifyAccessToken?: AccessTokenVerifier;
  authHandshakeTimeoutMs?: number;
}

interface PendingToolCallEntry {
  name: RegisteredToolName;
  timer: NodeJS.Timeout;
}

function sendJson(ws: WebSocket, payload: ServerVoiceMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isAllowedOrigin(req: IncomingMessage, env: ServerEnv): boolean {
  const origin = req.headers.origin;
  if (!origin) {
    return false;
  }
  return getAllowedOrigins(env).includes(origin);
}

function formatResumeInstruction(
  baseInstruction: string,
  recentTurns: ReadonlyArray<{ role: 'user' | 'assistant'; text: string }>,
): string {
  if (recentTurns.length === 0) return baseInstruction;
  const lines = recentTurns.map((t) => `${t.role === 'user' ? 'User' : 'FORMOS'}: ${t.text}`);
  return `${baseInstruction}\n\n[RECENT CONVERSATION CONTEXT BEFORE RECONNECT]\n${lines.join('\n')}`;
}

/**
 * Attaches the backend-managed Gemini Live API WebSocket proxy to the existing HTTP server.
 * Registers the 21 FORMOS tools, enforces credential-only failover without bypassing quotas,
 * validates arguments/results, and keeps Gemini API keys strictly server-side.
 */
export function attachVoiceWebSocketServer(
  httpServer: HttpServer,
  env: ServerEnv,
  deps: VoiceSocketDependencies = {},
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });
  const toolTimeoutMs = deps.toolCallTimeoutMs ?? TOOL_CALL_TIMEOUT_MS;
  let activeEnv = env;
  let keysFingerprint = resolveGeminiApiKeys(env).join('\n');
  let credentialManager =
    deps.credentialManager ?? new GeminiCredentialManager(resolveGeminiApiKeys(env));

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const requestUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (requestUrl.pathname !== VOICE_WS_PATH) {
      socket.destroy();
      return;
    }

    if (!isAllowedOrigin(req, activeEnv)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs: WebSocket, req: IncomingMessage) => {
    if (deps.getEnv) {
      activeEnv = deps.getEnv();
      const nextKeys = resolveGeminiApiKeys(activeEnv);
      const nextFingerprint = nextKeys.join('\n');
      if (nextFingerprint !== keysFingerprint) {
        keysFingerprint = nextFingerprint;
        credentialManager = new GeminiCredentialManager(nextKeys);
      } else {
        const currentStatus = credentialManager.getActiveCredential();
        if (!currentStatus.ok && currentStatus.reason === 'all_credentials_failed') {
          credentialManager.resetFailedCredentials();
        }
      }
    }

    const authRequired = Boolean(deps.verifyAccessToken) || isBackendAuthRequired(activeEnv);
    const upgradeToken = extractBearerToken(req);
    let authVerified = !authRequired;
    let authInFlight = false;
    let authTimer: NodeJS.Timeout | null = null;
    let closedByClient = false;

    const clearAuthTimer = () => {
      if (authTimer) {
        clearTimeout(authTimer);
        authTimer = null;
      }
    };

    const rejectUnauthorizedWs = (message: string) => {
      clearAuthTimer();
      sendJson(clientWs, {
        type: 'error',
        code: 'unauthorized',
        message,
      });
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(1008, 'Unauthorized');
      }
    };

    let sentConnected = false;
    let geminiSession: LiveSessionLike | null = null;
    let latestContextInstruction: string | null = null;
    let pendingContextInstruction: string | null = null;
    let lastSentContextInstruction: string | null = null;
    let failoverCount = 0;
    const maxFailovers = Math.max(0, credentialManager.getKeyCount() - 1);
    const recentTurns: Array<{ role: 'user' | 'assistant'; text: string }> = [];
    const pendingToolCalls = new Map<string, PendingToolCallEntry>();

    const recordTurn = (role: 'user' | 'assistant', text: string) => {
      const cleaned = sanitizeServerErrorMessage(text.trim());
      if (!cleaned) return;
      const last = recentTurns[recentTurns.length - 1];
      if (last && last.role === role) {
        last.text = `${last.text} ${cleaned}`.slice(-400);
      } else {
        recentTurns.push({ role, text: cleaned.slice(-400) });
        if (recentTurns.length > 6) {
          recentTurns.shift();
        }
      }
    };

    const clearPendingToolCalls = () => {
      for (const entry of pendingToolCalls.values()) {
        clearTimeout(entry.timer);
      }
      pendingToolCalls.clear();
    };

    const cleanupGemini = () => {
      clearPendingToolCalls();
      if (geminiSession) {
        try {
          geminiSession.close();
        } catch {
          // Ignore close errors on already-terminated sessions.
        }
        geminiSession = null;
      }
    };

    // Wait until startAuthenticatedVoiceSession() emits connecting after auth passes.

    const connectLive: LiveSessionConnector =
      deps.connectLive ??
      ((params) => {
        const ai = new GoogleGenAI({
          apiKey: params.apiKey,
          httpOptions: { apiVersion: 'v1beta' },
        });
        return ai.live.connect({
          model: params.model,
          config: params.config,
          callbacks: params.callbacks,
        });
      });

    const openUpstreamSession = (cred: AuthorizedGeminiCredential, isFailover = false) => {
      if (closedByClient || clientWs.readyState !== WebSocket.OPEN) return;

      let attemptSettled = false;
      sentConnected = false;
      lastSentContextInstruction = null;

      const handleUpstreamFailure = (rawErr: unknown, phase: 'connect' | 'runtime' | 'close') => {
        if (closedByClient || attemptSettled) return;
        attemptSettled = true;
        cleanupGemini();

        const classified = classifyGeminiFailure(rawErr);

        if (classified.kind === 'rate_limit_or_quota') {
          const retryMs = classified.retryAfterMs ?? 15_000;
          credentialManager.markQuotaBlocked(retryMs);
          const waitSec = Math.max(1, Math.ceil(retryMs / 1000));
          sendJson(clientWs, {
            type: 'error',
            code: 'quota_rate_limited',
            message: `Gemini quota or rate limit reached. Respecting Retry-After (${waitSec}s) without rotating keys; camera and manual workout controls remain active.`,
          });
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close(1011, 'Quota or rate limit reached');
          }
          return;
        }

        if (classified.kind === 'credential_failure') {
          if (failoverCount < maxFailovers) {
            const decision = credentialManager.failoverOnCredentialError(cred.index);
            if (decision.switched) {
              failoverCount += 1;
              console.warn(
                `[formos-server] Gemini Live ${cred.label} failed authorization; failing over to ${decision.credential.label}.`,
              );
              sendJson(clientWs, {
                type: 'status',
                state: 'reconnecting',
                reason: `Gemini ${cred.label} unauthorized; reconnecting with backup ${decision.credential.label}...`,
              });
              if (latestContextInstruction) {
                pendingContextInstruction = formatResumeInstruction(
                  latestContextInstruction,
                  recentTurns,
                );
              } else if (recentTurns.length > 0) {
                pendingContextInstruction = formatResumeInstruction(
                  FORMOS_SYSTEM_INSTRUCTION,
                  recentTurns,
                );
              }
              openUpstreamSession(decision.credential, true);
              return;
            }
          } else {
            credentialManager.failoverOnCredentialError(cred.index);
          }

          console.warn(
            `[formos-server] Gemini Live ${cred.label} failed authorization (${classified.safeSummary}); no authorized backup keys remain.`,
          );
          sendJson(clientWs, {
            type: 'error',
            code: 'all_credentials_failed',
            message: `All configured Gemini API credentials failed authorization (${classified.safeSummary}). Voice AI is offline; camera exercise tracking and manual workout controls remain active.`,
          });
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close(1011, 'All credentials failed');
          }
          return;
        }

        if (phase === 'close') {
          sendJson(clientWs, {
            type: 'closed',
            reason: classified.safeSummary || 'Gemini Live session closed.',
          });
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close(1000, 'Upstream closed');
          }
          return;
        }

        sendJson(clientWs, {
          type: 'error',
          code: phase === 'connect' ? 'gemini_connect_failed' : 'gemini_live_error',
          message: classified.safeSummary,
        });
        if (phase === 'connect' && clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011, 'Upstream connection failed');
        }
      };

      const sessionInstruction = isFailover && latestContextInstruction
        ? formatResumeInstruction(latestContextInstruction, recentTurns)
        : FORMOS_SYSTEM_INSTRUCTION;

      connectLive({
        model: activeEnv.GEMINI_LIVE_MODEL,
        apiKey: cred.apiKey,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: activeEnv.GEMINI_LIVE_VOICE,
              },
            },
          },
          systemInstruction: sessionInstruction,
          tools: [{ functionDeclarations: FORMOS_FUNCTION_DECLARATIONS }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (closedByClient || attemptSettled) return;

            if (message.setupComplete && !sentConnected) {
              sentConnected = true;
              sendJson(clientWs, { type: 'status', state: 'connected' });
            }

            if (message.toolCallCancellation?.ids && message.toolCallCancellation.ids.length > 0) {
              const cancelledIds: string[] = [];
              for (const id of message.toolCallCancellation.ids) {
                const pending = pendingToolCalls.get(id);
                if (pending) {
                  clearTimeout(pending.timer);
                  pendingToolCalls.delete(id);
                  cancelledIds.push(id);
                }
              }
              if (cancelledIds.length > 0) {
                sendJson(clientWs, { type: 'tool_cancel', ids: cancelledIds });
              }
            }

            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
              for (const fnCall of message.toolCall.functionCalls) {
                const callId = fnCall.id || randomUUID();
                const rawName = fnCall.name ?? '';
                const validated = validateToolCallArguments(rawName, fnCall.args);

                if (!validated.ok) {
                  geminiSession?.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: rawName || 'unknown',
                        response: { error: validated.error },
                      },
                    ],
                  });
                  continue;
                }

                const timer = setTimeout(() => {
                  const stillPending = pendingToolCalls.get(callId);
                  if (!stillPending) return;
                  pendingToolCalls.delete(callId);
                  geminiSession?.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: stillPending.name,
                        response: {
                          error: {
                            success: false,
                            tool: stillPending.name,
                            code: 'TOOL_EXECUTION_FAILED',
                            message: 'Action timed out waiting for the application response.',
                          },
                        },
                      },
                    ],
                  });
                }, toolTimeoutMs);

                pendingToolCalls.set(callId, { name: validated.tool, timer });
                sendJson(clientWs, {
                  type: 'tool_call',
                  id: callId,
                  name: validated.tool,
                  args: validated.args as Record<string, unknown>,
                });
              }
            }

            const serverContent = message.serverContent;
            if (!serverContent) return;

            if (serverContent.interrupted) {
              sendJson(clientWs, { type: 'interrupted' });
            }

            if (serverContent.modelTurn?.parts) {
              for (const part of serverContent.modelTurn.parts) {
                if (part.inlineData?.data) {
                  sendJson(clientWs, {
                    type: 'audio_chunk',
                    data: part.inlineData.data,
                    sampleRate: GEMINI_OUTPUT_SAMPLE_RATE,
                  });
                }
              }
            }

            if (serverContent.inputTranscription?.text) {
              recordTurn('user', serverContent.inputTranscription.text);
              sendJson(clientWs, {
                type: 'transcript',
                role: 'user',
                text: serverContent.inputTranscription.text,
                finished: serverContent.inputTranscription.finished,
              });
            }

            if (serverContent.outputTranscription?.text) {
              recordTurn('assistant', serverContent.outputTranscription.text);
              sendJson(clientWs, {
                type: 'transcript',
                role: 'assistant',
                text: serverContent.outputTranscription.text,
                finished: serverContent.outputTranscription.finished,
              });
            }

            if (serverContent.turnComplete) {
              sendJson(clientWs, { type: 'turn_complete' });
            }
          },
          onerror: (err: ErrorEvent) => {
            handleUpstreamFailure(err, 'runtime');
          },
          onclose: (event: CloseEvent) => {
            handleUpstreamFailure(event, 'close');
          },
        },
      })
        .then((session) => {
          if (closedByClient || attemptSettled || clientWs.readyState !== WebSocket.OPEN) {
            session.close();
            return;
          }
          geminiSession = session;
          const contextToApply =
            pendingContextInstruction ??
            (isFailover && latestContextInstruction
              ? formatResumeInstruction(latestContextInstruction, recentTurns)
              : null);
          if (contextToApply && contextToApply !== lastSentContextInstruction) {
            lastSentContextInstruction = contextToApply;
            session.sendContextUpdate({ systemInstruction: contextToApply });
            pendingContextInstruction = null;
          }
          if (!sentConnected) {
            sentConnected = true;
            sendJson(clientWs, { type: 'status', state: 'connected' });
          }
        })
        .catch((error: unknown) => {
          handleUpstreamFailure(error, 'connect');
        });
    };

    const startAuthenticatedVoiceSession = () => {
      if (closedByClient || clientWs.readyState !== WebSocket.OPEN) return;

      const initialLookup = credentialManager.getActiveCredential();
      if (!initialLookup.ok) {
        if (initialLookup.reason === 'quota_rate_limited') {
          const waitSec = Math.max(1, Math.ceil((initialLookup.retryAfterMs ?? 15_000) / 1000));
          sendJson(clientWs, {
            type: 'error',
            code: 'quota_rate_limited',
            message: `Gemini quota or rate limit cooldown active. Respecting Retry-After (${waitSec}s) without rotating keys.`,
          });
          clientWs.close(1008, 'Gemini quota rate limited');
        } else if (initialLookup.reason === 'all_credentials_failed') {
          sendJson(clientWs, {
            type: 'error',
            code: 'all_credentials_failed',
            message:
              'All configured Gemini API credentials failed authorization. Voice AI is unavailable; camera and manual workout controls remain active.',
          });
          clientWs.close(1008, 'All Gemini credentials unauthorized');
        } else {
          sendJson(clientWs, {
            type: 'error',
            code: 'missing_api_key',
            message:
              'GEMINI_API_KEY / GEMINI_API_KEYS is not configured on the server. Add it to .env and restart dev:server.',
          });
          clientWs.close(1008, 'Missing Gemini API key');
        }
        return;
      }

      sendJson(clientWs, { type: 'status', state: 'connecting' });
      openUpstreamSession(initialLookup.credential);
    };

    const authenticateTokenAndStart = (token: string) => {
      if (authVerified || authInFlight || closedByClient) return;
      authInFlight = true;
      const verifyFn = deps.verifyAccessToken ?? verifySupabaseAccessToken;
      void verifyFn(token, activeEnv)
        .then((res) => {
          authInFlight = false;
          if (closedByClient || clientWs.readyState !== WebSocket.OPEN) {
            clearAuthTimer();
            return;
          }
          if (!res.ok) {
            rejectUnauthorizedWs(res.message);
            return;
          }
          clearAuthTimer();
          authVerified = true;
          startAuthenticatedVoiceSession();
        })
        .catch(() => {
          authInFlight = false;
          rejectUnauthorizedWs('Failed to verify Supabase access token.');
        });
    };

    if (!authRequired) {
      startAuthenticatedVoiceSession();
    } else if (upgradeToken) {
      authenticateTokenAndStart(upgradeToken);
    } else {
      authTimer = setTimeout(() => {
        if (!authVerified && !closedByClient) {
          rejectUnauthorizedWs('Authentication token required before starting Gemini Live voice.');
        }
      }, deps.authHandshakeTimeoutMs ?? 5_000);
    }

    clientWs.on('message', (rawData) => {
      const parsed = parseClientVoiceMessage(rawData.toString());
      if (!parsed) {
        sendJson(clientWs, {
          type: 'error',
          code: 'invalid_message',
          message: 'Unsupported or malformed voice message.',
        });
        return;
      }

      if (parsed.type === 'disconnect') {
        closedByClient = true;
        clearAuthTimer();
        cleanupGemini();
        clientWs.close(1000, 'Client disconnected');
        return;
      }

      if (parsed.type === 'auth') {
        if (!authRequired) {
          return;
        }
        authenticateTokenAndStart(parsed.accessToken);
        return;
      }

      if (!authVerified) {
        rejectUnauthorizedWs('Authenticate with a valid Supabase token before sending voice data.');
        return;
      }

      if (parsed.type === 'workout_context') {
        const nextInstruction = formatWorkoutContextInstruction(
          FORMOS_SYSTEM_INSTRUCTION,
          parsed.context,
        );
        latestContextInstruction = nextInstruction;
        if (nextInstruction === lastSentContextInstruction) {
          return;
        }
        if (!geminiSession) {
          pendingContextInstruction = nextInstruction;
          return;
        }
        lastSentContextInstruction = nextInstruction;
        geminiSession.sendContextUpdate({ systemInstruction: nextInstruction });
        return;
      }

      if (!geminiSession) {
        return;
      }

      if (parsed.type === 'coaching_cue') {
        const prompt = formatCoachingCuePrompt(parsed.cue);
        try {
          geminiSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: prompt }] }],
            turnComplete: true,
          });
        } catch (error) {
          const detail = sanitizeServerErrorMessage(
            error instanceof Error ? error.message : 'Failed to deliver coaching cue to Gemini.',
          );
          sendJson(clientWs, {
            type: 'error',
            code: 'coaching_delivery_failed',
            message: detail,
          });
        }
        return;
      }

      if (parsed.type === 'tool_result') {
        const pending = pendingToolCalls.get(parsed.id);
        if (!pending || pending.name !== parsed.name) {
          sendJson(clientWs, {
            type: 'error',
            code: 'invalid_tool_result',
            message: 'Ignored stale, duplicate, or mismatched tool result.',
          });
          return;
        }
        clearTimeout(pending.timer);
        pendingToolCalls.delete(parsed.id);
        geminiSession.sendToolResponse({
          functionResponses: [
            {
              id: parsed.id,
              name: parsed.name,
              response: parsed.result.success
                ? { output: parsed.result }
                : { error: parsed.result },
            },
          ],
        });
        return;
      }

      if (parsed.type === 'audio_chunk') {
        geminiSession.sendRealtimeInput({
          audio: {
            data: parsed.data,
            mimeType: parsed.mimeType,
          },
        });
      } else if (parsed.type === 'audio_end') {
        geminiSession.sendRealtimeInput({ audioStreamEnd: true });
      }
    });

    clientWs.on('close', () => {
      closedByClient = true;
      clearAuthTimer();
      cleanupGemini();
    });

    clientWs.on('error', () => {
      closedByClient = true;
      clearAuthTimer();
      cleanupGemini();
    });
  });

  return wss;
}
