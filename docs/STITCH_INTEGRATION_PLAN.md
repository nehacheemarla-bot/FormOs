# FORMOS — Phase 4A: Google Stitch Design Integration Plan & Product Architecture

> **Status**: Phase 4A Audit Complete; **Phases 4B, 4C, 4D & 5A Implemented** (Design System, Singleton `AppRuntimeProvider`, Typed Router + Query Params, `ProductShell`, `LiveWorkoutLayout`, all 16 Functional Stitch Screens, `RouteErrorBoundary`, vendor chunk splitting, and `RELEASE_READINESS.md`). Phase 5B hardware validation awaits user approval.
>
> **Authoritative Design Source**: [`design-reference/stitch-export/`](../design-reference/stitch-export/) (`formos_design_system.md` + 16 HTML screen exports). Live remote Stitch link (`https://stitch.google.com/projects/7113272267021961917`) was not accessed directly; all 16 exported `code.html` files and `formos_design_system.md` were inspected locally.

---

## 1. Repository & Baseline Assessment

### Tech Stack & Dependencies (`package.json`)
- **Frontend**: React `^19.3.1`, TypeScript `~7.0.2`, Vite `^8.4.0`, `@tailwindcss/vite` `^4.3.5`, `lucide-react` `^1.89.0`, `zustand` `^5.1.0`, `@mediapipe/tasks-vision` `^1.3.0`, `zod` `^4.6.7`.
- **Backend**: Node.js (`v24.11.0`), `ws` `^8.23.2`, `@google/genai` `^3.9.0`, proxied by Vite (`/api` HTTP + WS → `http://localhost:8787`).
- **Routing**: No routing library installed today; `src/App.tsx` renders `<Phase0StatusView />` directly.
- **Test Harness**: Vitest `^5.1.2` across `17` automated test files (`169` passing tests).

### Existing Implemented Functionality (Must Preserve)
- **Phase 0–2**: `App.tsx`, `Phase0StatusView.tsx`, `appStore.ts`, `contracts.ts`, webcam lifecycle (`useCameraStream.ts`), MediaPipe Pose Landmarker (`poseLandmarkerService.ts`, `usePoseTracking.ts`, `poseRenderer.ts`), deterministic squat analysis (`poseGeometry.ts`, `squatAnalysis.ts`, `squatEngine.ts` — squats only).
- **Phase 3A–3C**: Gemini Live WebSocket proxy (`server/voiceSocket.ts`, `server/voiceProtocol.ts`, `server/voiceConfig.ts`), audio codecs/playback (`voiceAudioClient.ts`, `voiceSessionManager.ts`, `useVoiceConnection.ts`), `WorkoutContextBridge`, `ConfirmationGate`, `ActionExecutor` (**21 registered tools** in `toolSchemas.ts`), `CoachingDecisionEngine` (`coachingEngine.ts`), `VoiceCoachingDispatcher`.
- **Phase 3D–3D.2.3**: Backend training profile (`trainingProfileAnalyzer.ts`, `trainingProfileRepository.ts`, `trainingProfileRoute.ts`), adaptive recommendations (`recommendationEngine.ts`, `recommendationStorage.ts`, `recommendationAnalytics.ts`, `WORKOUT_ACTIVE_TARGET_LOCKED`), unified lifecycle (`workoutLifecycle.ts`, `workoutLifecycleActions.ts`), timestamp rest timer, `completed`/`incomplete`/`cancelled` classification (`workoutStorage.ts`, `formos.workout_sessions.v1`, `formos.recommendations.v1`).
- **Phase 3E**: `CoachingVerificationEngine` (`3+3` squat tempo consistency stats, population SD, `±100 ms` heuristic, delivery boundary tracking, `get_coaching_verification`, isolated synthetic demo preview).
- **Phase 3F**: Persistent trainer memory (`trainerMemoryTypes.ts`, `trainerMemoryEngine.ts`, `trainerMemoryStorage.ts`, `formos.trainer_memory.v1`, 7 preference categories, confirmation-gated `save_trainer_preference` & `delete_trainer_preference`, read-only `get_trainer_memory`, rest default & `coaching_frequency` integration, `TrainerMemoryPanel.tsx`).

### Coupling Audit: Reusable Logic vs Lab Coupling
- **Pure / Already Decoupled (`src/engines/*`, `src/services/*`, `server/*`, `workoutLifecycleActions.ts`)**: Framework-free deterministic engines and storage adapters ready for immediate reuse.
- **Pure Presentational Views Already Extracted**: `TrainingProfileView`, `CoachingVerificationView`, and `TrainerMemoryView` cleanly accept props + callbacks, allowing easy visual restyling in Stitch layouts without rewriting business logic.
- **Tightly Coupled Lab Components Requiring Extraction in Phase 4B**:
  1. `CameraPosePanel.tsx` directly instantiates and owns `SquatEngine`, `CoachingDecisionEngine`, `CoachingVerificationEngine`, `useCameraStream`, and `usePoseTracking`, resetting/stopping them on unmount.
  2. `useVoiceConnection.ts` instantiates `VoiceSessionManager`, `WorkoutContextBridge`, `ActionExecutor` (`ConfirmationGate`), and `VoiceCoachingDispatcher` per hook invocation; mounting it in multiple routes/headers would create duplicate WebSockets and duplicate mic streams.
  3. `SquatLabPanel.tsx` owns the `250ms` `tickRestTimer` interval and `500ms` active duration ticker; unmounting `SquatLabPanel` freezes countdown updates.

---

## 2. Design Reference Availability

| Asset Category | Local Status | Details |
|---|---|---|
| Global Design Tokens | **Present** | `design-reference/stitch-export/formos_design_system.md` |
| Screen HTML Exports | **Present (16/16)** | `design-reference/stitch-export/formos_*/code.html` (all 16 screens inspected) |
| Component Sticker Sheets | **Missing locally** | `@components/{badge,button,card,input-field,typography}.html` referenced in `formos_design_system.md` do not exist in `design-reference/`; inline classes inside the 16 `code.html` files cover equivalent markup |
| PNG Screenshots / Remote Stitch | **Not present / Not fetched** | Rely solely on inspected HTML/CSS tokens and copy from `code.html` exports |

### Visual Token Differences & Resolution
- Stitch `code.html` files import `Space Grotesk`, `Manrope`, and `Material Symbols Outlined` via Google Fonts and define Tailwind custom colors inline.
- `FormOsv1` already bundles `lucide-react` and `@tailwindcss/vite` v4.
- **Resolution**: Keep `@tailwindcss/vite` v4 `@theme` tokens in `src/index.css` aligned 1:1 with `formos_design_system.md`, load `Space Grotesk` + `Manrope`, map Stitch icons cleanly to `lucide-react`, and strip all illustrative demo names (`"Dwarak"`, `"dwarak@formos.app"`), multi-exercise demo cards (`Reverse Lunge`, `Glute Bridge`), and fake preview toggles out of real product views.

---

## 3. Screen-to-Function Mapping Matrix (16 Stitch Screens)

Classification Legend: **T** = Implemented & automatically tested | **U** = Implemented, manual check pending | **P** = Partially implemented | **N** = Not implemented | **D** = Design-only (must NOT be faked)

| # | Screen Name & Export (`design-reference/stitch-export/...`) | Proposed Route / View ID | Existing React Components | Engine & Service Dependencies | Zustand Selectors | Validated Actions & Tools | Persistence | Loading / Empty / Error States | Missing Functionality | Priority / Complexity / Risk |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | **Landing page** (`formos_landing_page/code.html`) | `/` (initial entry or `?view=landing`) | None (new presentational page; optional orb badge) | Local profile check (`trainerMemoryStorage`, `workoutStorage`) | `serverHealth`, `trainerMemoryRecords` | Navigate to `/onboarding` or `/overview` (no auth) | Reads `localStorage` presence (`formos.trainer_memory.v1`) | Static copy; CTA switches to *Resume workspace* if sessions/prefs exist | Live orb interactive demo states in hero are decorative/sim unless user starts real voice; multi-exercise claims excluded | **P2** / Low / Low (**D** marketing wrapper around **T** single-profile app) |
| 2 | **Personalized onboarding** (`formos_personalized_onboarding/code.html`) | `/onboarding` | Reuses validation & UI concepts from `TrainerMemoryView` | `trainerMemoryEngine`, `useCameraStream`, `VoiceSessionManager` | `trainerMemoryRecords`, `cameraStatus`, `voiceStatus`, `voiceError` | `runManualSavePreference` (`save_trainer_preference`) | `formos.trainer_memory.v1` | Camera/mic permission prompts, invalid bounds error, skip action | Weekly training days (`2/3/4/5`) & freeform injury-text planner have no schema in 7 `TrainerMemoryCategory` fields (**N**); voice answer flow works via normal session once connected | **P2** / Medium / Low (**T** for 7 prefs; **P** for onboarding flow) |
| 3 | **Home dashboard (Overview)** (`formos_overview_home_dashboard/code.html`) | `/overview` | Reuses selectors from `TrainingProfilePanel`, `TrainerMemoryPanel`, `SquatLabPanel` | `trainingProfileClient`, `trainerMemoryEngine`, `recommendationStorage` | `workout`, `serverHealth`, `voiceStatus`, `trainerMemoryRecords`, `recommendationRevision`, `lastSavedSessionId` | `runManualStartWorkout`, `approveRecommendationInUI`, `dismissRecommendationInUI` | `formos.workout_sessions.v1`, `formos.recommendations.v1`, `formos.trainer_memory.v1`, `formos.target_reps.v1` | Profile fetch skeleton, empty history (*No completed workouts yet*), backend unreachable banner | User name `"Dwarak"` (**D**); typed chat box `"Or type a message..."` (**N** in `ClientVoiceMessage`); multi-exercise daily plan (**N**) | **P0** / Medium / Medium (**T** data & actions; **P** dashboard shell) |
| 4 | **Immersive AI Trainer** (`formos_ai_trainer/code.html`) | `/trainer` | Refactored `VoiceAssistantPanel` | `VoiceRuntimeContext` (`VoiceSessionManager`, `ActionExecutor`, `ConfirmationGate`, `WorkoutContextBridge`) | `voiceStatus`, `voiceError`, `voiceTranscript`, `agentActivity`, `pendingConfirmation`, `toolLogs`, `lastPublishedWorkoutContext` | `connect`, `disconnect`, `reconnect`, `confirmPendingAction`, `cancelPendingAction`, all 21 voice tools | Indirect via tool calls (`workoutStorage`, `recommendationStorage`, `trainerMemoryStorage`) | Requesting permission, connecting spinner, empty transcript, mic denied/error banner, pending confirmation prompt | Typed text chat input `"Reply by text instead..."` (**N**); mic mute toggle (`volume_off`) (**N**); distinct LLM thinking packet (**N**) | **P0** / High / High (**U** live voice; **T** tool/bridge/gate logic) |
| 5 | **Workout planner** (`formos_workout_planner/code.html`) | `/workouts` | Reuses target/rec/pref selectors from `SquatLabPanel`, `TrainingProfilePanel` | `trainerMemoryEngine`, `recommendationStorage`, `workoutLifecycle` | `workout` (`exerciseId`, `targetReps`, `status`), `trainerMemoryRecords`, `recommendationRevision`, `cameraStatus` | `runManualStartWorkout`, `approveRecommendationInUI`, `dismissRecommendationInUI` | `formos.target_reps.v1`, `formos.recommendations.v1`, `formos.trainer_memory.v1` | Active workout target lock notice (`WORKOUT_ACTIVE_TARGET_LOCKED`), no rec empty state | Multi-exercise sequences (`Reverse Lunge`, `Glute Bridge`), multi-set planner, reorder/add exercise (**N** — squat-only MVP) | **P1** / Low / Low (**T** single-exercise squat prep + rec target; **N** multi-exercise) |
| 6 | **Live workout session** (`formos_live_session/code.html`) | `/live` | Extracted `CameraViewport` + `SkeletonOverlay` + `SquatLabPanel` controls + `CoachingPanel` banner | Root `SquatEngine`, `CoachingDecisionEngine`, `CoachingVerificationEngine`, `useCameraStream`, `usePoseTracking`, `workoutLifecycle` | `cameraStatus`, `poseEngine`, `poseTelemetry`, `trackingConfidence`, `workout`, `squatSnapshot`, `coachingLatestEvent`, `voiceStatus`, `pendingConfirmation` | `runManualStartWorkout`, `pause`, `resume`, `end`, `cancel`, `startRest`, voice tool equivalents | Saves via `workoutStorage` on end/cancel | Camera initializing/denied, tracking lost banner, low-confidence pause/warning | Inline typed command bar `"Or type a command..."` (**N**); `+1 rep` debug chip excluded from live mode | **P0** / High / High (**T** engines/state; **U** hardware CV + live voice) |
| 7 | **Rest and recovery** (`formos_rest_and_recovery/code.html`) | `/rest` (or modal/view when `workout.status === 'resting'`) | Controls extracted from `SquatLabPanel` | `workoutLifecycle` (`computeRestRemainingSeconds`, `validateExtendRest`, `validateSkipRest`), `trainerMemoryEngine` | `workout` (`restRemainingSeconds`, `currentSet`, `targetReps`, `status`), `restTotalSeconds`, `restReason`, `trainerMemoryRecords` | `runManualStartRest`, `runManualExtendRest` (`+15s`/`+30s`), `runManualSkipRest`, `runManualResumeWorkout` | `formos.trainer_memory.v1` (`preferred_rest_duration_sec`) | Active countdown, auto-resume transition when 0, invalid extend bound error (`MAX_REST_SECONDS`) | Set denominator `"Set 03 of 03"` (**N** — `workout.currentSet` increments dynamically with no fixed max sets); explicit duration override slider/input helpful | **P0** / Low / Medium (**T** timestamp timer & actions) |
| 8 | **Adaptive coaching** (`formos_adaptive_coaching/code.html`) | `/coaching/adaptive` (or embedded section) | `TrainingProfileView` recommendation & history blocks | `recommendationEngine`, `recommendationAnalytics`, `trainingProfileClient` | `workout.status`, `workout.targetReps`, `recommendationRevision` | `approveRecommendationInUI`, `dismissRecommendationInUI`, `approve_workout_recommendation`, `dismiss_workout_recommendation` | `formos.recommendations.v1`, `formos.target_reps.v1` | Analyzing state, `insufficient_data` notice, duplicate dismissal notice, `WORKOUT_ACTIVE_TARGET_LOCKED` warning | Stitch UI buttons for ad-hoc mid-set adaptations (*Reported fatigue*, *Lighten Set 03*) beyond target-rep recs (**P** — `reduced_target`/`recovery_consideration` exist, arbitrary mid-set load weight doesn't) | **P1** / Low / Low (**T** backend + client + voice tools) |
| 9 | **Coaching verification** (`formos_coaching_verification/code.html`) | `/coaching/verification` | `CoachingVerificationView` (`CoachingVerificationPanel.tsx`) | `CoachingVerificationEngine`, `workoutStorage` (`coachingVerifications`) | `verificationSnapshot`, `lastSavedSessionId` | `get_coaching_verification` (voice read-only), `onToggleDemoPreview` (strictly labeled fixture) | `formos.workout_sessions.v1` | Idle waiting for 3 reps, collecting 3+3, insufficient data, interrupted (`camera_disconnected`/`paused`), synthetic warning badge | Inline Q&A box `"Ask about this measurement..."` (**N** — users ask via Voice) | **P1** / Low / Low (**T** engine, math & persistence; **U** live trigger) |
| 10 | **Workout completion report** (`formos_workout_completion_report/code.html`) | `/report/:sessionId` (or `/report`) | Extracted completion banner from `SquatLabPanel` + session/verification/rec summaries | `workoutStorage`, `coachingVerificationEngine`, `trainingProfileClient` | `lastCompletionOutcome`, `lastSavedSessionId`, `squatSnapshot`, `coachingHistory`, `verificationSnapshot` | `runManualSaveNote` (`save_workout_note`), `confirmPendingSuggestion` | `formos.workout_sessions.v1`, `formos.trainer_memory.v1` | Completed vs Incomplete vs Cancelled classification banner, storage error retry | Reverse Lunge / Glute Bridge rows (**N**); *Listen to summary* TTS playback outside Gemini Live turn (**N** unless requested via Voice) | **P1** / Low / Low (**T** classification & persistence) |
| 11 | **Progress analytics** (`formos_progress/code.html`) | `/progress` | `TrainingProfileView` profile & recommendation analytics sections | `trainingProfileClient` (`POST /api/training-profile/analyze`, `POST /api/recommendations/analytics`), `workoutStorage` | `lastSavedSessionId`, `recommendationRevision`, `serverHealth` | `onRefresh`, `onRetryAnalytics` | `formos.workout_sessions.v1`, `formos.recommendations.v1` | Loading state, empty state (`totalCompletedWorkouts === 0`), backend offline error message | Interactive 7d/30d/90d date-range & multi-exercise filters (**P** — backend supports `7d`/`30d`/`all` analytics windows for recommendations and `recentWindowSize` N sessions for profile, NOT arbitrary date pickers or SVG multi-exercise charts yet) | **P1** / Medium / Low (**T** backend analytics; **P** chart UI) |
| 12 | **Personal records** (`formos_personal_records/code.html`) | `/records` | None (presentational wrapper around `workoutStorage.computePersonalRecords`) | `workoutStorage` (`computePersonalRecords`, `loadSessions`), `trainingProfileAnalyzer` | `lastSavedSessionId`, `workout.status` | `get_personal_records` (voice tool) | `formos.workout_sessions.v1` | Empty milestone state when zero completed sessions | Multi-exercise tabs (`Reverse Lunge`) (**N**); only 3 record metrics exist (`max_repetitions`, `best_session`, `best_squat_depth`) | **P1** / Low / Low (**T** deterministic PR math) |
| 13 | **Workout history** (`formos_workout_history/code.html`) | `/history` | Extracted session list / `TrainingProfilePanel` / `workoutStorage` | `workoutStorage` (`loadSessions`, `appendSessionNote`) | `lastSavedSessionId`, `currentSessionNotes` | `get_workout_history`, `save_workout_note` | `formos.workout_sessions.v1` | Empty history state, session search/status filter (client-side) | Delete single session (**N** in `WorkoutStorageAdapter`), side-by-side session comparison (**N**), auto-vs-manual source filter (**N**) | **P1** / Medium / Low (**T** `loadSessions`; **N** delete/compare) |
| 14 | **Trainer memory** (`formos_trainer_memory/code.html`) | `/memory` | `TrainerMemoryView` (`TrainerMemoryPanel.tsx`) | `trainerMemoryEngine`, `trainerMemoryStorage` | `trainerMemoryRecords`, `memoryRevision` | `runManualSavePreference`, `delete`, `clear`, `resolvePending`, voice memory tools | `formos.trainer_memory.v1` | Empty state, pending isolation notice, storage/validation error banner, clear confirmation modal | Freeform arbitrary fact string input `"Add a training preference..."` (**P** — must map to validated schema among 7 supported categories) | **P1** / Low / Low (**T** Phase 3F) |
| 15 | **Settings and privacy** (`formos_settings_privacy/code.html`) | `/settings` | Partial controls from `CoachingPanel`, `TrainerMemoryPanel`, `CameraPosePanel` | `trainerMemoryStorage`, `useCameraStream`, permission queries, `appStore` | `coachingEnabled`, `spokenCoachingEnabled`, `trainerMemoryRecords`, `cameraStatus`, `voiceStatus` | `setCoachingEnabled`, `setSpokenCoachingEnabled`, `runManualSavePreference`, `runManualClearPreferences` | `formos.trainer_memory.v1`, `formos.spoken_coaching_enabled.v1` | Clear confirmation modal, browser-only persistence disclaimer, permission test result | Editable user name/email/account (**N**), cloud sync (**N**), workout history bulk delete/JSON export (**N** unless added explicitly) | **P1** / Medium / Low (**P** memory & coaching toggles; **N** account/export) |
| 16 | **Technical diagnostics** (`formos_technical_diagnostics/code.html`) | `/diagnostics` | Existing `Phase0StatusView` + `WorkoutContextDebugPanel` + all lab sub-panels | All engines, backend `/api/health`, `/api/training-profile/analyze`, `/api/recommendations/*`, `WorkoutContextBridge` | Full `useAppStore()` telemetry, diagnostics log, `toolLogs`, `serverHealth` | Health check, context eval, isolated synthetic verification preview | Reads all 3 storage keys read-only | Unreachable backend warning, model init status | Keep existing `Phase0StatusView` intact as an isolated route (`do not delete laboratory`) rather than cloning its debug widgets | **P0** / Low / Low (**T** / **U** preserved laboratory) |

---

## 4. Proposed Application Architecture & Navigation

### Proposed Directory Layout (Preserving Existing Working Modules)
Keep existing `src/engines/`, `src/services/`, `src/stores/`, `src/types/`, `server/`, and feature logic (`src/features/{agent,camera,coaching,diagnostics,memory,pose,profile,voice,workout}/`) intact; introduce clean presentation/app shell folders incrementally in Phase 4B–4D:

```text
src/
├── app/
│   ├── router.ts                # Typed lightweight route registry + history/hash sync
│   └── AppRuntimeProvider.tsx   # Single owner of Camera, Pose, Engines, Voice & Timers
├── layouts/
│   ├── ProductShell.tsx         # 240px desktop sidebar + responsive drawer + global Voice/Confirm bar
│   └── LiveWorkoutLayout.tsx    # Distraction-free full-canvas workout shell (collapses sidebar)
├── components/
│   ├── ui/                      # Stitch design-system primitives (Button, Card, Modal, Badge, MetricCard...)
│   ├── voice/                   # TrainerOrb, VoiceControlBar, TranscriptMessage
│   └── fitness/                 # CameraViewport, SkeletonOverlay, RepCounter, RestTimer, CoachingCard...
├── pages/                       # Thin Stitch page adapters reading store + runtime context
├── features/                    # Existing modules (retained; logic separated from lab views)
├── engines/                     # Existing pure deterministic engines (unchanged)
├── services/                    # Existing localStorage adapters (unchanged keys)
└── stores/                      # Existing single authoritative appStore (unchanged contract)
```

### Routing Recommendation
- **Choice**: Zero-dependency typed client router (`src/app/router.ts`) backed by `window.location.hash` or History API (`pushState` + `popstate`) rather than adding `react-router-dom`.
- **Rationale**: Vite SPA static serving + dev proxy works cleanly without adding dependencies; browser Back/Forward and deep links (`/diagnostics`, `/live`, `/overview`) remain bookmarkable.
- **Shell Structure**:
  - **Public / Pre-Workspace**: `/` (Landing) and `/onboarding` (Personalization & hardware permission check) render without the full sidebar.
  - **Product Shell (`240px` left sidebar)**: Links directly matching Stitch exports: `Overview` (`/overview`), `AI Trainer` (`/trainer`), `Workouts` (`/workouts`), `Progress` (`/progress`), `Personal Records` (`/records`), `History` (`/history`), `Trainer Memory` (`/memory`), `Settings` (`/settings`), plus subtle bottom link to `Diagnostics Lab` (`/diagnostics`).
  - **Distraction-Free Live Shell**: `/live` and `/rest` collapse the sidebar and maximize webcam/skeleton visibility or rest countdown + primary action bar (`Pause`, `Rest`, `End`), while keeping a persistent global `PendingConfirmation` banner visible whenever Gemini requests a confirmed tool.

---

## 5. Shared Runtime Ownership Strategy (Zero Duplicate Instances)

### Critical Defect Prevented
Today, `CameraPosePanel` owns `useCameraStream`, `usePoseTracking`, `SquatEngine`, `CoachingDecisionEngine`, and `CoachingVerificationEngine`; `useVoiceConnection` owns `VoiceSessionManager`, `ActionExecutor`, `WorkoutContextBridge`, and `VoiceCoachingDispatcher`; `SquatLabPanel` owns the `250ms` `tickRestTimer` interval. Mounting them inside page routes would drop the camera, cut off Gemini Live voice, or freeze rest timers whenever the user navigates between `/overview`, `/trainer`, `/live`, and `/rest`.

### Authoritative Singleton Ownership Model (`AppRuntimeProvider` in `src/App.tsx`)
Mount **`<AppRuntimeProvider>`** once above the router in `App.tsx`:
1. **Single Zustand Store (`useAppStore`)**: Authoritative state for `workout`, `squatSnapshot`, `verificationSnapshot`, `trainerMemoryRecords`, `voiceStatus`, `pendingConfirmation`, `coachingLatestEvent`.
2. **Single Voice & Agent Runtime**: One `VoiceSessionManager`, one `BrowserVoiceAudioIO` mic/playback stream, one `ActionExecutor` + `ConfirmationGate`, one `WorkoutContextBridge`, and one `VoiceCoachingDispatcher`. Exposed via `VoiceRuntimeContext` (`useVoiceRuntime()`). **Global ConfirmationGate UI** in `ProductShell` ensures spoken `"Yes"` or manual `Confirm`/`Cancel` works regardless of which screen is visible.
3. **Single Camera & CV Pipeline**: One `useCameraStream` (`MediaStream`) and `usePoseTracking` + `SquatEngine` + `CoachingDecisionEngine` + `CoachingVerificationEngine` managed at the runtime provider level (activated on demand when entering camera readiness/live session, or explicitly tested in Onboarding/Diagnostics, and explicitly stopped/released only when user clicks **Stop Camera**, cancels/completes session cleanly if desired, or unmounts the tab). Any active `<CameraViewport>` page binds its `<video ref>` to the shared `MediaStream` and renders landmarks on its own `<canvas>` via `poseRenderer.ts` without recreating engines.
4. **Single Authoritative Rest & Session Timer**: One root `useEffect` in `AppRuntimeProvider` runs `tickRestTimer(Date.now())` (`250ms`) whenever `workout.status === 'resting'`, so rest countdown & auto-resume work seamlessly whether viewing `/live`, `/rest`, `/overview`, or `/diagnostics`.
5. **Lifecycle & Hardware Safety**: Navigation **never** turns on camera or mic implicitly; camera transitions `idle → ready` only after explicit camera start; disconnecting camera during `active` or `resting` still auto-pauses the workout safely; `beforeunload` still tears down WebSocket and media tracks.

---

## 6. Trainer Orb State Mapping (Data-Grounded Only)

| Orb Visual State | Authoritative Application Condition | Honest Behavior Rule |
|---|---|---|
| **Disconnected** | `voiceStatus === 'disconnected'` | Static dimmed outline; CTA: *Start Voice* |
| **Connecting** | `voiceStatus === 'requesting_permission' \|\| 'connecting' \|\| 'reconnecting'` | Subtle pulse + spinner label |
| **Idle** | `voiceStatus === 'connected'` and `workout.status !== 'active'` | Gentle breathing pulse (`2400ms`) |
| **Monitoring Workout** | `(voiceStatus === 'connected' \|\| 'listening') && workout.status === 'active'` | Calm steady lime ring indicating live pose + context awareness |
| **Listening** | `voiceStatus === 'listening'` and `agentActivity !== 'executing_action'` | Concentric listening rings tied to active mic capture state |
| **Processing (Tool Execution Only)** | `agentActivity === 'requesting_action' \|\| agentActivity === 'executing_action'` | Smooth orbital rotation **only** during real tool dispatch (no fake "Thinking" during silent audio latency) |
| **Speaking** | `voiceStatus === 'speaking'` | Waveform pulse driven strictly by `BrowserVoiceAudioIO` playback state |
| **Error** | `voiceStatus === 'error'` | `--color-error` (`#FF6464`) ring + explicit error banner + *Reconnect* |
| **Muted (Not Yet Supported)** | Missing in `BrowserVoiceAudioIO` | Omit/disable mute state until mic track gating (`setMuted`) is implemented in Phase 4C |

---

## 7. Product User Flows (A–H) vs Existing Actions

| Flow | Path & Existing Backend/Store Support | Missing Step / Gap to Address in Phase 4B–4D |
|---|---|---|
| **A — First-time Experience** | `/` → `/onboarding` → `runManualSavePreference` (7 categories) + camera/mic check → `/overview` | Add lightweight onboarding-completed flag (`formos.onboarding_done.v1` or check existing prefs/sessions) so returning users land on `/overview` cleanly; omit unsupported weekly frequency |
| **B — Start Workout** | `/overview` or `/trainer` → *"Start a squat workout"* or click **Start Workout** → `ConfirmationGate` (if voice) → camera active (`idle → ready`) → `active` | If user says *"Start workout"* before camera is active, current lifecycle requires `cameraStatus === 'active'` (`WORKOUT_CAMERA_REQUIRED`); smooth UI transition to `/live` camera prompt resolves this clearly |
| **C — Live Coaching** | `/live` active squats → `SquatEngine` rep events → `CoachingDecisionEngine` → `CoachingCard` + `VoiceCoachingDispatcher` → `CoachingVerificationEngine` (`3+3`) | Needs distraction-free `LiveWorkoutLayout` & large tabular telemetry cards; core logic 100% ready |
| **D — Rest** | `active` → `runManualStartRest` / `start_rest_timer` (uses `preferred_rest_duration_sec` default if omitted) → `/rest` countdown → `extend` / `skip` / auto-resume | Lift `tickRestTimer` out of `SquatLabPanel` into `AppRuntimeProvider` so `/rest` stays synchronized |
| **E — Adaptive Recommendation** | `POST /api/training-profile/analyze` → `/coaching/adaptive` or `/workouts` → `approveRecommendationInUI` / `dismissRecommendationInUI` (or voice) → target applied if not `WORKOUT_ACTIVE_TARGET_LOCKED` | Fully backed by Phase 3D.2.2; UI only needs Stitch card adapters |
| **F — Workout Completion** | `runManualEndWorkout` / `end_workout` → `classifyWorkoutSessionStatus` → persist once to `formos.workout_sessions.v1` → `/report` → `/history` | Add clean route navigation to `/report` when `lastCompletionOutcome` transitions to finalized |
| **G — Persistent Memory** | Voice `"Remember 60s rest"` → `ConfirmationGate` → `save_trainer_preference` → reload → `get_trainer_memory` + `retrieveRelevantTrainerContext` → applies to rest & coaching | Fully backed by Phase 3F; add Settings quick-edit hooks |
| **H — Recovery** | Camera disconnect → auto-pause (`camera_disconnected`) + coaching verification interruption (`interrupted`); Voice disconnect → safe `disconnected`/`error` banner while manual CV workout continues | Fully backed by Phase 3D.2.3 & Phase 3E; expose clear reconnect banners inside `ProductShell` and `LiveWorkoutLayout` |

---

## 8. Integration Risks, Data Integrity & Security Rules

### Top Integration Risks
1. **Duplicate Hardware / Socket Ownership** *(High)*: Calling `useCameraStream` or `useVoiceConnection` in multiple pages will fail device locks or duplicate Gemini bills. *Mitigation*: Enforce `AppRuntimeProvider` singleton before any multi-screen routing.
2. **Hardcoded Stitch Prototype Values** *(High)*: Stitch HTML includes sample `"Dwarak"`, `94 reps`, `Reverse Lunge`, `Glute Bridge`, and SVG chart data. *Mitigation*: Bind every display field exclusively to real `appStore`, `workoutStorage`, `recommendationStorage`, and `trainerMemoryStorage` selectors; show explicit empty/unavailable states when zero sessions exist.
3. **Missing Capabilities Presented as Working UI** *(Medium)*: Typed chat inputs (`"Reply by text..."`), mic mute toggle, individual session delete, workout export, and multi-exercise planning do not exist in backend/protocol contracts today. *Mitigation*: Omit non-functional inputs in Phase 4B/4C or explicitly label planned items/disable them rather than shipping dead controls.
4. **Hiding `ConfirmationGate` During Navigation** *(Medium)*: If confirmation banner only lives on `/trainer`, voice confirmations triggered on `/overview` or `/live` could go unseen. *Mitigation*: Render pending confirmation banner/modal globally inside `ProductShell` & `LiveWorkoutLayout`.

### Security & Privacy Preservation
- Keep `GEMINI_API_KEY` strictly server-side (`server/env.ts` + `/api/voice/ws`).
- Keep MediaPipe inference 100% local in the browser; never upload raw video/audio to `training-profile` endpoints.
- Preserve `ConfirmationGate`, `WORKOUT_ACTIVE_TARGET_LOCKED`, and separate `localStorage` keys (`formos.workout_sessions.v1`, `formos.recommendations.v1`, `formos.trainer_memory.v1`).

---

## 9. Prioritized Implementation Sequence (Hackathon-Optimized)

1. **Phase 4B — Design System, Singleton Runtime & Application Shell** *(Implemented)*
   - Implemented Tailwind `@theme` tokens & fonts (`src/index.css`, `index.html`) per [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md).
   - Built reusable `src/components/ui/*` primitives (`Button`, `IconButton`, `Card`, `Badge`, `Input`, `Select`, `Modal`, `ConfirmationDialog`, `EmptyState`, `ErrorState`, `SkeletonLoader`, `MetricCard`, `NavigationItem`, `StatusIndicator`, `SectionHeader`, `BrandLogo`) plus `TrainerOrb`, `GlobalConnectionStatus`, `GlobalConfirmationBanner`.
   - Extracted `AppRuntimeProvider` + `runtimeRegistry` (single Voice + Camera + Pose + Engines + Global Rest Timer).
   - Built `src/app/router.ts` (SPA History router; production static hosting must rewrite `/overview`, `/diagnostics`, etc. to `index.html`), `ProductShell`, `OverviewPage`, and preserved `/diagnostics` (`Phase0StatusView`).
2. **Phase 4C — Core Live Product & Hackathon Demo Path** *(Implemented)*
   - Connected `/trainer` (`AITrainerPage`), `/live` (`LiveSessionPage` + `LiveWorkoutLayout` + `CameraViewport`), `/rest` (`RestRecoveryPage` synced with authoritative rest timer), `/coaching/adaptive` (`AdaptiveCoachingPage`), `/coaching/verification` (`CoachingVerificationPage` + isolated synthetic preview), and `/memory` (`TrainerMemoryPage`).
   - Full end-to-end workout demonstration loop wired across `Overview ↔ AI Trainer ↔ Live Session ↔ Rest ↔ Adaptive Coaching / Verification ↔ Trainer Memory`.
3. **Phase 4D — Supporting Product Screens** *(Implemented)*
   - Implemented `/report` (`WorkoutReportPage` + `?sessionId=` query parsing), `/progress` (`ProgressPage` with `completed`-only `7d`/`30d`/`all` totals + offline fallback), `/records` (`PersonalRecordsPage` across 3 deterministic squat PR categories), `/history` (`WorkoutHistoryPage` newest-first searchable/filterable sessions + malformed-record notice), `/onboarding` (`OnboardingPage` for 7 validated preferences + `formos.onboarding_completed.v1` + skip cleanly writing zero records), `/settings` (`SettingsPage`), `/` (`LandingPage`), and honest single-exercise `bodyweight_squat` `/workouts` (`WorkoutPlannerPage`).
   - Removed temporary `4D` navigation badges from `ProductShell.tsx` and linked `LiveSessionPage` completion cards + `OverviewPage` history directly to `/report?sessionId=...`.
4. **Phase 5A — Reliability, Recovery, Security, Performance & Responsive Refinement** *(Implemented)*
   - Hardened `VoiceSessionManager` (`connectTimeoutMs` + duplicate `tool_call` replay protection), `usePoseTracking`/`CameraViewport` (`retryPoseModel` recovery), `AppRuntimeProvider` (auto-clearing expired `ConfirmationGate` banners), `trainerMemoryEngine` (`[5, 600]` bounds in `resolveEffectiveRestSeconds`), `appStore` (`MAX_REST_SECONDS` clamp on extend), and `server/env.ts` (`sanitizeServerErrorMessage`).
   - Added `RouteErrorBoundary`, `Modal` trigger focus restoration, scrollable desktop sidebar (`lg:max-h-screen`), and Rolldown vendor chunk splitting in `vite.config.ts` (`980.62 kB` → `497.87 kB` entry JS chunk). Documented full audit and demo playbook in [`RELEASE_READINESS.md`](./RELEASE_READINESS.md).
5. **Phase 5B — Hardware End-to-End Validation & Demo Freeze**
   - Execute full physical webcam/mic/speaker checks, Task 2 CV validation, Phase 3D.2.3/3E/3F walkthroughs, production build, and live demo rehearsal.
