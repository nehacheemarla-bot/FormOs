function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function getEnvVar(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return typeof env?.[key] === 'string' ? env[key].trim() : '';
  } catch {
    return '';
  }
}

/**
 * Resolves an HTTP API endpoint path against optional VITE_API_BASE_URL (used only when the
 * static frontend is hosted on a separate origin from the persistent Node.js backend).
 */
export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getEnvVar('VITE_API_BASE_URL');
  return base ? `${trimTrailingSlash(base)}${normalizedPath}` : normalizedPath;
}

/**
 * Resolves the Gemini Live WebSocket endpoint cleanly across Vite dev, Vite preview,
 * same-origin reverse proxy (wss://), or explicit VITE_WS_BASE_URL / VITE_API_BASE_URL.
 */
export function buildVoiceWsUrl(): string {
  const explicitWs = getEnvVar('VITE_WS_BASE_URL');
  if (explicitWs) {
    const clean = trimTrailingSlash(explicitWs);
    return clean.endsWith('/api/voice/ws') ? clean : `${clean}/api/voice/ws`;
  }

  const explicitApi = getEnvVar('VITE_API_BASE_URL');
  if (explicitApi) {
    const wsFromApi = trimTrailingSlash(explicitApi).replace(/^http(s?):\/\//i, 'ws$1://');
    return `${wsFromApi}/api/voice/ws`;
  }

  if (typeof window === 'undefined') {
    return 'ws://localhost:5173/api/voice/ws';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/voice/ws`;
}
