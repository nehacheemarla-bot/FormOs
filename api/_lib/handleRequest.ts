import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadServerEnv } from '../../server/env.js';
import { handleFormosHttpRequest } from '../../server/trainingProfileRoute.js';

/**
 * Wraps the shared FORMOS HTTP request handler for Vercel Node.js Functions,
 * normalizing relative handler URLs when needed and reading runtime env vars safely.
 */
export function createVercelApiHandler(expectedPath: string) {
  return async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!req.url || !req.url.startsWith('/api/')) {
      const qIndex = (req.url ?? '').indexOf('?');
      const query = qIndex >= 0 ? (req.url ?? '').slice(qIndex) : '';
      req.url = `${expectedPath}${query}`;
    }
    const env = loadServerEnv(process.env, { loadDotEnv: false });
    await handleFormosHttpRequest(req, res, env);
  };
}
