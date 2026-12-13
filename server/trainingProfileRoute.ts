import type { IncomingMessage, ServerResponse } from 'node:http';
import type { z } from 'zod';
import { isSupportedExerciseId } from '../src/exercises/exerciseRegistry.js';
import { getAllowedOrigins, HealthResponseSchema, resolveGeminiApiKeys, sanitizeServerErrorMessage, type ServerEnv } from './env.js';
import { defaultExerciseDbService } from './exerciseDbService.js';
import { computeRecommendationAnalytics } from './recommendationAnalytics.js';
import { generateWorkoutRecommendation } from './recommendationEngine.js';
import {
  RecommendationAnalyticsRequestSchema,
  RecommendationAnalyticsResponseSchema,
  RecommendationEvaluateRequestSchema,
} from './recommendationTypes.js';
import { analyzeTrainingProfile } from './trainingProfileAnalyzer.js';
import {
  MAX_PROFILE_REQUEST_BYTES,
  TrainingProfileAnalyzeRequestSchema,
} from './trainingProfileTypes.js';

import {
  extractBearerToken,
  isBackendAuthRequired,
  isSupabaseServerAuthConfigured,
  verifySupabaseAccessToken,
  type AccessTokenVerifier,
} from './supabaseAuth.js';

export interface FormosHttpHandlerDeps {
  verifyAccessToken?: AccessTokenVerifier;
}

export const TRAINING_PROFILE_ANALYZE_PATH = '/api/training-profile/analyze';
export const RECOMMENDATION_EVALUATE_PATH = '/api/recommendations/evaluate';
export const RECOMMENDATION_ANALYTICS_PATH = '/api/recommendations/analytics';
export const EXERCISES_CATALOG_PATH = '/api/exercises';

function sendJson(res: ServerResponse, statusCode: number, body: unknown, extraHeaders?: Record<string, string>): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json', ...extraHeaders });
  res.end(JSON.stringify(body));
}

function readJsonBodyWithLimit(
  req: IncomingMessage,
  maxBytes: number,
): Promise<{ ok: true; raw: string } | { ok: false; status: number; code: string; message: string }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        chunks.length = 0;
        resolve({
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: `Request body exceeds the ${maxBytes}-byte limit.`,
        });
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve({
        ok: true,
        raw: Buffer.concat(chunks).toString('utf8'),
      });
    });

    req.on('error', (error: Error) => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        status: 400,
        code: 'READ_ERROR',
        message: error.message || 'Unable to read request body.',
      });
    });
  });
}

async function parseValidatedJsonRequest<TSchema extends z.ZodTypeAny>(
  req: IncomingMessage,
  res: ServerResponse,
  schema: TSchema,
): Promise<z.infer<TSchema> | null> {
  let parsedJson: unknown;
  const reqWithPreparsedBody = req as IncomingMessage & { body?: unknown };

  // Support serverless runtimes (such as Vercel Node Functions) that pre-parse req.body
  // and drain the request stream before invoking the handler.
  if (reqWithPreparsedBody.body !== undefined) {
    if (typeof reqWithPreparsedBody.body === 'string') {
      if (Buffer.byteLength(reqWithPreparsedBody.body, 'utf8') > MAX_PROFILE_REQUEST_BYTES) {
        sendJson(
          res,
          413,
          {
            error: 'PAYLOAD_TOO_LARGE',
            message: `Request body exceeds the ${MAX_PROFILE_REQUEST_BYTES}-byte limit.`,
          },
          { Connection: 'close' },
        );
        return null;
      }
      try {
        parsedJson = JSON.parse(reqWithPreparsedBody.body);
      } catch {
        sendJson(res, 400, {
          error: 'INVALID_JSON',
          message: 'Request body must be valid JSON.',
        });
        return null;
      }
    } else if (Buffer.isBuffer(reqWithPreparsedBody.body)) {
      if (reqWithPreparsedBody.body.length > MAX_PROFILE_REQUEST_BYTES) {
        sendJson(
          res,
          413,
          {
            error: 'PAYLOAD_TOO_LARGE',
            message: `Request body exceeds the ${MAX_PROFILE_REQUEST_BYTES}-byte limit.`,
          },
          { Connection: 'close' },
        );
        return null;
      }
      try {
        parsedJson = JSON.parse(reqWithPreparsedBody.body.toString('utf8'));
      } catch {
        sendJson(res, 400, {
          error: 'INVALID_JSON',
          message: 'Request body must be valid JSON.',
        });
        return null;
      }
    } else {
      const approxBytes = Buffer.byteLength(JSON.stringify(reqWithPreparsedBody.body), 'utf8');
      if (approxBytes > MAX_PROFILE_REQUEST_BYTES) {
        sendJson(
          res,
          413,
          {
            error: 'PAYLOAD_TOO_LARGE',
            message: `Request body exceeds the ${MAX_PROFILE_REQUEST_BYTES}-byte limit.`,
          },
          { Connection: 'close' },
        );
        return null;
      }
      parsedJson = reqWithPreparsedBody.body;
    }
  } else {
    const bodyResult = await readJsonBodyWithLimit(req, MAX_PROFILE_REQUEST_BYTES);
    if (!bodyResult.ok) {
      sendJson(
        res,
        bodyResult.status,
        {
          error: bodyResult.code,
          message: bodyResult.message,
        },
        bodyResult.status === 413 ? { Connection: 'close' } : undefined,
      );
      return null;
    }

    try {
      parsedJson = JSON.parse(bodyResult.raw);
    } catch {
      sendJson(res, 400, {
        error: 'INVALID_JSON',
        message: 'Request body must be valid JSON.',
      });
      return null;
    }
  }

  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    sendJson(res, 400, {
      error: 'INVALID_REQUEST',
      message: validated.error.issues
        .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
        .join('; '),
    });
    return null;
  }

  return validated.data;
}

/**
 * Shared HTTP request handler for FORMOS backend API endpoints.
 * Preserves GET /api/health and handles /api/training-profile/analyze,
 * /api/recommendations/evaluate, and /api/recommendations/analytics.
 */
export async function handleFormosHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  env: ServerEnv,
  deps: FormosHttpHandlerDeps = {},
): Promise<void> {
  const allowedOrigins = getAllowedOrigins(env);
  const requestOrigin = req.headers.origin;
  const matchedOrigin =
    requestOrigin && allowedOrigins.includes(requestOrigin)
      ? requestOrigin
      : (env.CLIENT_ORIGIN || 'http://localhost:5173');
  res.setHeader('Access-Control-Allow-Origin', matchedOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    const authConfigured = isSupabaseServerAuthConfigured(env);
    const authRequired = Boolean(deps.verifyAccessToken) || isBackendAuthRequired(env);

    if (req.method === 'GET' && req.url === '/api/health') {
      const payload = HealthResponseSchema.parse({
        status: 'ok',
        service: 'formos-server',
        geminiConfigured: resolveGeminiApiKeys(env).length > 0,
        supabaseAuthConfigured: authConfigured,
        backendAuthEnforced: authRequired,
        timestamp: new Date().toISOString(),
      });
      sendJson(res, 200, payload);
      return;
    }

    const requestUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

    const enforceProtectedRequestAuth = async (): Promise<boolean> => {
      if (!authRequired) return true;
      const token = extractBearerToken(req);
      if (!token) {
        sendJson(res, 401, {
          error: 'UNAUTHORIZED',
          message: 'Authentication required. Include a valid Bearer access token.',
        });
        return false;
      }
      const verifyFn = deps.verifyAccessToken ?? verifySupabaseAccessToken;
      const verified = await verifyFn(token, env);
      if (!verified.ok) {
        sendJson(res, verified.status, {
          error: verified.code,
          message: verified.message,
        });
        return false;
      }
      return true;
    };
    if (req.method === 'GET' && requestUrl.pathname === EXERCISES_CATALOG_PATH) {
      const exerciseIdParam = requestUrl.searchParams.get('exerciseId') ?? undefined;
      if (exerciseIdParam && !isSupportedExerciseId(exerciseIdParam)) {
        sendJson(res, 400, {
          error: 'INVALID_EXERCISE_ID',
          message: `Unsupported exerciseId "${exerciseIdParam}".`,
        });
        return;
      }
      const forceRefresh = requestUrl.searchParams.get('refresh') === '1';
      const catalog = await defaultExerciseDbService.getCatalogue(env, {
        exerciseId: exerciseIdParam,
        forceRefresh,
      });
      sendJson(res, 200, catalog);
      return;
    }

    if (req.method === 'POST' && requestUrl.pathname === TRAINING_PROFILE_ANALYZE_PATH) {
      if (!(await enforceProtectedRequestAuth())) return;
      const data = await parseValidatedJsonRequest(req, res, TrainingProfileAnalyzeRequestSchema);
      if (!data) return;

      const profile = analyzeTrainingProfile(
        data.sessions,
        data.referenceNowIso ?? new Date().toISOString(),
        { recentWindowSize: data.recentWindowSize },
      );

      sendJson(res, 200, profile);
      return;
    }

    if (req.method === 'POST' && requestUrl.pathname === RECOMMENDATION_EVALUATE_PATH) {
      if (!(await enforceProtectedRequestAuth())) return;
      const data = await parseValidatedJsonRequest(req, res, RecommendationEvaluateRequestSchema);
      if (!data) return;

      const recommendation = generateWorkoutRecommendation(
        data.trainingProfile,
        data.currentTargetReps,
        data.config,
        data.referenceNowIso ?? new Date().toISOString(),
      );

      sendJson(res, 200, recommendation);
      return;
    }

    if (req.method === 'POST' && requestUrl.pathname === RECOMMENDATION_ANALYTICS_PATH) {
      if (!(await enforceProtectedRequestAuth())) return;
      const data = await parseValidatedJsonRequest(req, res, RecommendationAnalyticsRequestSchema);
      if (!data) return;

      const analytics = computeRecommendationAnalytics(
        data.records,
        data.referenceNowIso ?? new Date().toISOString(),
        { sessions: data.sessions },
      );

      const validatedResponse = RecommendationAnalyticsResponseSchema.parse(analytics);
      sendJson(res, 200, validatedResponse);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    if (!res.headersSent) {
      const message = sanitizeServerErrorMessage(
        error instanceof Error ? error.message : 'Unexpected internal server error.',
      );
      sendJson(res, 500, {
        error: 'INTERNAL_ERROR',
        message,
      });
    }
  }
}
