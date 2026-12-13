import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { getAllowedOrigins, loadServerEnv } from '../server/env';
import { attachVoiceWebSocketServer, VOICE_WS_PATH } from '../server/voiceSocket';
import { buildApiUrl, buildVoiceWsUrl } from '../src/app/runtimeConfig';

describe('Phase 5B — Production Deployment Config & Origin Enforcement', () => {
  it('resolves same-origin relative API and WebSocket URLs safely by default', () => {
    expect(buildApiUrl('/api/health')).toBe('/api/health');
    expect(buildApiUrl('api/training-profile/analyze')).toBe('/api/training-profile/analyze');
    expect(buildVoiceWsUrl()).toMatch(/^wss?:\/\/.*\/api\/voice\/ws$/);
  });

  it('allows configured primary + comma-separated origins on WebSocket upgrade and rejects unknown origins', async () => {
    const env = loadServerEnv({
      PORT: '8787',
      CLIENT_ORIGIN: 'https://formos.example.com',
      ALLOWED_ORIGINS: 'http://localhost:4173, https://staging.formos.example.com',
      GEMINI_API_KEY: '',
    });

    expect(getAllowedOrigins(env)).toEqual([
      'https://formos.example.com',
      'http://localhost:4173',
      'https://staging.formos.example.com',
    ]);

    const server = createServer();
    const wss = attachVoiceWebSocketServer(server, env);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const previewPayload = await new Promise<string>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}${VOICE_WS_PATH}`, {
          origin: 'http://localhost:4173',
        });
        ws.on('message', (data) => resolve(data.toString()));
        ws.on('error', reject);
      });
      expect(JSON.parse(previewPayload)).toMatchObject({
        type: 'error',
        code: 'missing_api_key',
      });

      const rejectedEvil = await new Promise<boolean>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}${VOICE_WS_PATH}`, {
          origin: 'https://untrusted.example.net',
        });
        ws.on('unexpected-response', (_req, res) => {
          resolve(res.statusCode === 403);
        });
        ws.on('error', () => resolve(true));
      });
      expect(rejectedEvil).toBe(true);
    } finally {
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
