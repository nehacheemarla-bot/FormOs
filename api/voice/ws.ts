import { createServer } from 'node:http';
import { loadServerEnv } from '../../server/env.js';
import { attachVoiceWebSocketServer, VOICE_WS_PATH } from '../../server/voiceSocket.js';

const getRuntimeEnv = () => loadServerEnv(process.env, { loadDotEnv: false });

const server = createServer((_req, res) => {
  res.writeHead(426, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      error: 'UPGRADE_REQUIRED',
      message: 'Connect using WebSocket upgrade on /api/voice/ws.',
    }),
  );
});

// Normalize root upgrade paths in case the serverless wrapper strips the function mount path.
server.on('upgrade', (req) => {
  if (!req.url || !req.url.startsWith('/api/')) {
    const qIndex = (req.url ?? '').indexOf('?');
    const query = qIndex >= 0 ? (req.url ?? '').slice(qIndex) : '';
    req.url = `${VOICE_WS_PATH}${query}`;
  }
});

attachVoiceWebSocketServer(server, getRuntimeEnv(), {
  getEnv: getRuntimeEnv,
});

export default server;
