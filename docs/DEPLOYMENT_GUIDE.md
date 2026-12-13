# FORMOS — Production Deployment & Demo Freeze Guide

## 1. Deployment Architecture

FORMOS consists of two cooperating runtimes:

1. **Static Frontend (`dist/`)**:
   - Built via `npm run build` (`vite build` + automatic `prebuild` MediaPipe WASM sync into `public/wasm/` → `dist/wasm/`).
   - Serves React SPA assets, `/models/pose_landmarker_lite.task` (`5.78 MB`), and `/wasm/*` MediaPipe binaries cleanly over **HTTPS** *(mandatory in production for `getUserMedia` camera & microphone permissions)*.
   - Requires SPA fallback routing (`/* → /index.html` HTTP 200) so direct reloads on `/overview`, `/live`, `/report?sessionId=...`, `/diagnostics`, etc. resolve through `src/app/router.ts`.
   - **Recommended Static Hosts**: Cloudflare Pages, Vercel Static, Netlify, or Nginx static site behind TLS.

2. **Persistent Backend Node.js Server (`server/index.ts`)**:
   - Hosts REST endpoints (`/api/health`, `/api/training-profile/analyze`, `/api/recommendations/evaluate`, `/api/recommendations/analytics`) AND persistent WebSocket proxy `/api/voice/ws` upgrading to Gemini Live API (`@google/genai`).
   - **Critical Hosting Rule**: Deploy ONLY on a **persistent stateful Node.js runtime with WebSocket support** (e.g., Render Web Service, Railway, Fly.io, Cloud Run with WebSockets/session affinity, or a VPS behind Nginx/Caddy). **Do NOT deploy `/api/voice/ws` into stateless short-lived serverless functions** (e.g. standard Vercel Serverless / AWS Lambda), which terminate WebSocket upgrade connections.

---

## 2. Production Environment Variables

### Backend (Server-Side Only — Never Expose to Client)
```env
PORT=8787
CLIENT_ORIGIN=https://your-frontend-domain.com
ALLOWED_ORIGINS=https://your-frontend-domain.com,http://localhost:4173
GEMINI_API_KEY=<server-only-secret>
GEMINI_LIVE_MODEL=gemini-3.8-live
GEMINI_LIVE_VOICE=Puck
```

### Frontend (Optional Public Build-Time Vars — Only Needed If Hosted Cross-Origin)
If frontend and backend share the same domain via reverse proxy (e.g., Nginx forwarding `/api/*` → `:8787`), leave these unset. If hosted on separate origins, set non-secret public endpoints at Vite build time:
```env
VITE_API_BASE_URL=https://api.your-domain.com
VITE_WS_BASE_URL=wss://api.your-domain.com/api/voice/ws
```
- Verified in `src/app/runtimeConfig.ts`: both fall back seamlessly to same-origin `/api/...` and `ws(s)://<host>/api/voice/ws`.

---

## 3. Production Smoke Verification Results (`vite preview`)

Executed against built `dist/` via `npm run preview -- --port 4173 --strictPort` paired with backend `:8787`:
- All `16` SPA routes (`/`, `/onboarding`, `/overview`, `/trainer`, `/workouts`, `/live`, `/rest`, `/coaching/adaptive`, `/coaching/verification`, `/report?sessionId=smoke`, `/progress`, `/records`, `/history`, `/memory`, `/settings`, `/diagnostics`) returned `HTTP 200` with module bundle `/assets/index-x9y24Tu8.js`.
- `/wasm/vision_wasm_internal.js` (`336,957` bytes) & `/models/pose_landmarker_lite.task` (`5,777,746` bytes) loaded `HTTP 200`.
- Proxied `GET /api/health` returned `{"status":"ok","service":"formos-server","geminiConfigured":true}`.
- Proxied `POST /api/training-profile/analyze` returned validated `TrainingProfile` JSON (`200`).
- Post-build JS scan across `6` chunks (`984,694` bytes) confirmed `0` exposed secrets.

---

## 4. Storage Origin Isolation & Demo Freeze Status

- **Storage Origin Scope**: All persisted user records (`formos.workout_sessions.v1`, `formos.recommendations.v1`, `formos.trainer_memory.v1`, `formos.onboarding_completed.v1`) live inside browser `localStorage` scoped strictly to origin (`http://localhost:5173`, `http://localhost:4173`, or `https://...`). Data recorded on `localhost:5173` does **not** automatically carry over to a deployed HTTPS domain or different port.
- **Git Checkpoint & Untracked `.env` Verification**:
  - Current `HEAD` base commit: `d4a56c21b8384f40c981b1ad3a18a203a416e8e1`.
  - `.env` stays untracked and ignored by `.gitignore` (`git ls-files .env*` tracks `.env.example` only).
  - Recommended Demo Freeze Commit Message (once human hardware tests finish & you are ready to commit):
    ```text
    feat: finalize FORMOS MVP (Phases 3D-5B) — unified lifecycle, verification, memory, Stitch 16-screen UI & release hardening
    ```
  - **Local Hackathon Demo Priority**: No external hosting account was created or deployed without your approval; `http://localhost:5173` + `http://localhost:8787` remain the prioritized, zero-latency hackathon demonstration setup.
