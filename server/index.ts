import { createServer } from 'node:http';
import { loadServerEnv } from './env.js';
import { handleFormosHttpRequest } from './trainingProfileRoute.js';
import { attachVoiceWebSocketServer } from './voiceSocket.js';

const getLatestEnv = () => loadServerEnv(process.env, { loadDotEnv: true });
const env = getLatestEnv();

export function createFormosServer(serverEnv = env) {
  const server = createServer((req, res) => {
    void handleFormosHttpRequest(req, res, serverEnv === env ? getLatestEnv() : serverEnv);
  });
  attachVoiceWebSocketServer(server, serverEnv, {
    getEnv: serverEnv === env ? getLatestEnv : undefined,
  });
  return server;
}

const server = createFormosServer(env);

server.listen(env.PORT, () => {
  console.log(`[formos-server] listening on http://localhost:${env.PORT}`);
});
