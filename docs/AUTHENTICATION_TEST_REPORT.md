# FORMOS — Phase 7A Authentication Test Report

**Phase:** Phase 7A — Supabase Authentication and User Identity  
**Gate Status:** **CONDITIONAL PASS** *(All 244 automated Vitest checks across 29 files, TypeScript check across 4 configs, production build, secret scan, and 6 Python ML tests passed cleanly; live end-to-end registration/login/refresh/logout/account-switching against a hosted Supabase project remains **PENDING** because live `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` credentials are not configured in `.env`.)*

---

## 1. Automated Verification Summary

| Check | Command | Outcome | Observed Result |
|---|---|---|---|
| **TypeScript Validation** | `npm run typecheck` | **PASSED** (Exit `0`) | Zero errors across `tsconfig.app.json`, `tsconfig.node.json`, `tsconfig.server.json`, `tsconfig.tests.json` |
| **Vitest Suite** | `npx vitest run` | **PASSED** (Exit `0`) | **29 passed (29)** test files, **244 passed (244)** tests (`234` existing preserved + `10` new Phase 7A suites in `tests/phase7a.authentication.test.ts`) |
| **Production Build** | `npm run build` | **PASSED** (Exit `0`) | `vite v8.4.2` built `3028` modules in `7.42s`; `index` `551.13 kB` (`128.97 kB` gzip), `vendor-supabase` `218.88 kB` (`56.77 kB` gzip), lazy `vendor-three` `930.92 kB` (`245.85 kB` gzip) |
| **Python ML Tests** | `python -m unittest discover -s ml/scripts -p "test_*.py" -v` | **PASSED** (Exit `0`) | `Ran 6 tests in 5.377s — OK` |
| **Bundle Secret Scan** | `Select-String dist\assets\*.js` | **PASSED** | Zero live API keys, service-role secrets, or DB passwords in build artifacts (validator prefix checks `'sb_secret_'` only) |
| **Backend Health Endpoint** | `GET http://localhost:8787/api/health` | **PASSED** | `{"status":"ok","service":"formos-server","geminiConfigured":true,"supabaseAuthConfigured":false,"backendAuthEnforced":false,...}` |

---

## 2. Phase 7A Automated Test Cases (`tests/phase7a.authentication.test.ts`)

| ID | Test Scenario | Status | What Was Verified |
|---|---|---|---|
| **7A-1** | Supabase config & safety guards | **PASS** | Missing URL/key messages, malformed protocol rejection, `service_role` JWT & `sb_secret_` credential rejection, legacy `anon` & `publishable` support, `googleOAuthEnabled` default `false` |
| **7A-2** | Redirect & password validation | **PASS** | `sanitizeInternalRedirectPath` rejects `https://`, `//`, `/javascript:`, `/login`, `/register`; password complexity rules; initials generation |
| **7A-3** | Protected routes & zero unauth hardware | **PASS** | Unauthenticated `/overview` and loading `/live` block workspace & verify `runtimeRegistry.getRegistrationCount() === 0`; public `/`, `/login`, `/register` render cleanly; hidden non-functional Google OAuth button |
| **7A-4** | User-scoped `localStorage` & legacy data | **PASS** | Full isolation across `formos.user.<USER_ID>.*` for workouts, trainer memory, recommendations, target reps, and onboarding completion; legacy key untouched until explicit opt-in import |
| **7A-5** | Cross-account inflight async write guard | **PASS** | Simulates inflight recommendation fetch under User A, switches to User B before resolution, and verifies User B storage stays unpolluted |
| **7A-6** | Authenticated profile UI | **PASS** | Renders authenticated display name (`Maya Lin`), email, initials avatar (`ML`), Sign Out button, and scoped key names in `/settings` |
| **7A-7** | Frontend Bearer token & server token verifier | **PASS** | Sends `Authorization: Bearer <jwt>` on `fetchTrainingProfile`, rejects expired JWT (`TOKEN_EXPIRED` `401`), verifies valid token via mocked `/auth/v1/user` |
| **7A-8** | HTTP backend `401` enforcement | **PASS** | Rejects missing/invalid Bearer tokens (`401 UNAUTHORIZED`) on `POST /api/training-profile/analyze`, keeps `/api/health` public (`backendAuthEnforced: true`), allows verified `200` |
| **7A-9** | Voice WebSocket auth gate (`401`/close `1008`) | **PASS** | Rejects pre-auth `audio_chunk` without invoking `Gemini` `connectLive`, and establishes live proxy session only after valid `{ type: 'auth', accessToken }` |
| **7A-10** | Registration, duplicate safety, login & sign-out | **PASS** | Mocked `SupabaseClient`: session restoration, expired refresh sign-out, confirmation-required sign-up, privacy-safe duplicate handling (obfuscated `identities: []`), invalid credential & network errors, sign-out token clear |

---

## 3. Manual End-to-End Supabase Checklist (Pending Live Credentials)

| Check ID | Scenario | Status | Prerequisite |
|---|---|---|---|
| **MAN-7A-1** | Live registration with email confirmation & `full_name` metadata | **PENDING** | Configure real `VITE_SUPABASE_URL` & `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env` |
| **MAN-7A-2** | Live sign-in -> personalized onboarding (`formos.user.<ID>.onboarding_completed.v1`) | **PENDING** | Real Supabase user project |
| **MAN-7A-3** | Browser reload session restoration & token refresh (`onAuthStateChange`) | **PENDING** | Real Supabase user project |
| **MAN-7A-4** | Password recovery (`/forgot-password` -> email link -> `/reset-password`) | **PENDING** | Supabase redirect URLs configured |
| **MAN-7A-5** | Active-workout logout confirmation -> camera/mic stop + redirect `/login` | **PENDING** | Live browser session |
| **MAN-7A-6** | Account A -> Account B switch verifying zero history/memory crossover | **PENDING** | Two real test accounts |
