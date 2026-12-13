# FORMOS — Phase 7A: Supabase Authentication & User Identity Guide

**Phase 7A Scope:** User Authentication, Route Protection, User-Scoped Local Persistence, and Server-Side Token Validation (no cloud database table migration yet).

---

## 1. Environment Variables (`.env` / `.env.example`)

| Variable | Side | Purpose | Required |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Frontend | Public Supabase project URL (`https://<project-ref>.supabase.co`) | Yes for Auth |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend | Browser-safe Supabase publishable key (`sb_publishable_...`) | Yes (or anon key) |
| `VITE_SUPABASE_ANON_KEY` | Frontend | Legacy browser-safe anon key fallback | Optional fallback |
| `VITE_SUPABASE_GOOGLE_OAUTH_ENABLED` | Frontend | Set `true` **only** when Google OAuth is enabled in Supabase Dashboard | Optional (`false`) |
| `SUPABASE_URL` | Backend | Public Supabase project URL used for `/auth/v1/user` verification | Falls back to `VITE_SUPABASE_URL` |
| `SUPABASE_PUBLISHABLE_KEY` | Backend | Public publishable key (`apikey` header for `/auth/v1/user`) | Falls back to `VITE_*` |
| `REQUIRE_SUPABASE_AUTH` | Backend | When `true`, forces strict `401` / WS rejection even if credentials are missing | `false` in unconfigured dev |

> [!CAUTION]
> **Security Rule:** NEVER place `SUPABASE_SERVICE_ROLE_KEY`, secret keys (`sb_secret_...`), or database passwords inside `.env` / `VITE_*` frontend variables. `src/lib/supabaseClient.ts` explicitly rejects `service_role` JWTs and `sb_secret_*` tokens if misconfigured.

---

## 2. Exact Supabase Dashboard Configuration Steps

1. Create or open your project at **Supabase Dashboard → Authentication**.
2. Go to **Project Settings → API** (or **API Keys**) and copy:
   - **Project URL** → `VITE_SUPABASE_URL` & `SUPABASE_URL`
   - **Publishable key** (`sb_publishable_...`, or legacy `anon` public key) → `VITE_SUPABASE_PUBLISHABLE_KEY` & `SUPABASE_PUBLISHABLE_KEY`
3. Go to **Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:5173` (or deployed HTTPS origin)
   - **Additional Redirect URLs:**
     - `http://localhost:5173/auth/callback`
     - `http://localhost:5173/reset-password`
     - `http://localhost:5173/login`
     - `http://localhost:4173/auth/callback` (if using `vite preview`)
     - `http://localhost:4173/reset-password` (if using `vite preview`)
4. Go to **Authentication → Providers → Email**:
   - Ensure **Email** provider is enabled.
   - Choose whether **Confirm email** is enabled (FORMOS supports both email confirmation and instant login cleanly).
5. *(Optional)* Go to **Authentication → Providers → Google**:
   - Configure Client ID/Secret cleanly if desired, then set `VITE_SUPABASE_GOOGLE_OAUTH_ENABLED=true`. While `false`, FORMOS hides the Google button rather than showing a broken action.
6. Restart both `npm run dev:server` and `npm run dev:client` after updating `.env`.

---

## 3. Architecture & Route Protection

### Key Modules Created
- [`src/lib/supabaseClient.ts`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/lib/supabaseClient.ts): Validated singleton `SupabaseClient` (`persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: true`, `flowType: 'pkce'`, `storageKey: 'formos.supabase.auth.v1'`).
- [`src/features/auth/authTypes.ts`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/auth/authTypes.ts): Typed auth status (`loading | authenticated | unauthenticated | misconfigured`), user profile, and adapter contracts.
- [`src/features/auth/authService.ts`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/auth/authService.ts): Registration (`full_name` metadata + obfuscated duplicate safety), password sign-in, sign-out, recovery email/password update, PKCE code exchange, open-redirect sanitizer (`sanitizeInternalRedirectPath`), and access-token bridge.
- [`src/features/auth/AuthProvider.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/auth/AuthProvider.tsx): Single subscription lifecycle (`onAuthStateChange`), token expiry handling, active-workout sign-out confirmation, runtime cleanup hooks, and cross-account store reset.
- [`src/features/auth/ProtectedRoute.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/auth/ProtectedRoute.tsx): Guards protected routes without ever mounting `AppRuntimeProvider` (webcam, MediaPipe, mic, or voice WebSocket) for unauthenticated users.
- Auth UI routes: `/login` ([`LoginPage.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/pages/LoginPage.tsx)), `/register` ([`RegisterPage.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/pages/RegisterPage.tsx)), `/forgot-password` ([`ForgotPasswordPage.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/pages/ForgotPasswordPage.tsx)), `/reset-password` ([`ResetPasswordPage.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/pages/ResetPasswordPage.tsx)), `/auth/callback` ([`AuthCallbackPage.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/pages/AuthCallbackPage.tsx)).

### Public vs Protected Routes
- **Public (never mounts camera/mic/workout runtime):**
  - `/` (`LandingPage`), `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/callback`
- **Protected (requires authenticated session, preserves validated internal `redirect` param):**
  - `/onboarding`, `/overview`, `/trainer`, `/workouts`, `/live`, `/rest`, `/coaching/adaptive`, `/coaching/verification`, `/memory`, `/progress`, `/records`, `/history`, `/report`, `/settings`, `/diagnostics`, `/diagnostics/dataset`

---

## 4. User-Scoped Browser Storage & Legacy Data Isolation

All user-specific persistence in [`userStorageScope.ts`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/services/userStorageScope.ts) scopes `localStorage` keys cleanly by authenticated Supabase user ID:

| Domain | User-Scoped Key Pattern | Legacy Anonymous Key |
|---|---|---|
| Workout sessions | `formos.user.<USER_ID>.workout_sessions.v1` | `formos.workout_sessions.v1` |
| Trainer memory | `formos.user.<USER_ID>.trainer_memory.v1` | `formos.trainer_memory.v1` |
| Recommendations | `formos.user.<USER_ID>.recommendations.v1` | `formos.recommendations.v1` |
| Onboarding completion | `formos.user.<USER_ID>.onboarding_completed.v1` | `formos.onboarding_completed.v1` |
| Target repetitions | `formos.user.<USER_ID>.target_reps.v1` | `formos.target_reps.v1` |
| Spoken coaching toggle | `formos.user.<USER_ID>.spoken_coaching_enabled.v1` | `formos.spoken_coaching_enabled.v1` |

- **ML Dataset Isolation:** `formos.ml_dataset.v1` remains strictly browser-local and is never uploaded to Supabase.
- **Account Switching Guard:** `setActiveStorageUserScope(userId)` increments `activeScopeEpoch`, resets transient Zustand workout/coaching/verification/memory state via `switchUserAccountScope(userId)`, and blocks inflight async operations (`captureStorageWriteToken` / `isStorageWriteTokenCurrent`) from writing prior-account responses into a newly signed-in account.
- **Legacy Preservation:** Anonymous records under `formos.*` are NEVER automatically assigned to the first signed-in user. Users can inspect and explicitly trigger **Import Into My Account** from [`SettingsPage.tsx`](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/pages/SettingsPage.tsx).
- **Honest Security Limitation:** User-scoped browser `localStorage` prevents accidental account mixing on shared browsers, but is **not** a secure multi-user database or substitute for server-side database tables with Row Level Security (Phase 7B+ scope).

---

## 5. Server-Side Token Validation (`server/supabaseAuth.ts`)

- Protected HTTP routes (`POST /api/training-profile/analyze`, `POST /api/recommendations/evaluate`, `POST /api/recommendations/analytics`) and Gemini Live WebSocket (`/api/voice/ws`) verify Supabase JWTs server-side via `GET ${SUPABASE_URL}/auth/v1/user` (`Authorization: Bearer <token>` + `apikey: <publishableKey>`) whenever `isBackendAuthRequired(env)` is active (`SUPABASE_URL` + key set, or `REQUIRE_SUPABASE_AUTH=true`).
- `/api/voice/ws` validates the Bearer token on upgrade or the initial `{ type: 'auth', accessToken }` WS frame **before** checking `GeminiKeyPool` or establishing any Gemini Live session, preventing unauthenticated quota consumption without exposing tokens in URL query strings.
- **Honest Dev State Limitation:** When `.env` lacks Supabase configuration (`supabaseAuthConfigured: false`, `backendAuthEnforced: false`), backend endpoints report unauthenticated dev status on `/api/health` (`backendAuthEnforced: false`) and must **not** be treated as production-secured until Supabase credentials or `REQUIRE_SUPABASE_AUTH=true` are active.
