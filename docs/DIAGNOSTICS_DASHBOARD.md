# FORMOS Phase 5C.7 — Simplified Feasibility Laboratory & System Diagnostics

## 1. Objective
Consolidate `/diagnostics` (`src/features/diagnostics/Phase0StatusView.tsx`) into a clean, operator-friendly 4-section dashboard aligned with the FORMOS charcoal (`#101110`) and electric lime (`#C7F950`) design system, while keeping all heavy developer debug panels collapsed by default and lazy-loaded on demand.

## 2. Primary Dashboard Sections (Default View)
1. **A. System Health**: Displays live status badges for Backend API (`/api/health` + manual recheck button), Camera lifecycle, MediaPipe Pose Model + GPU/CPU delegate, Gemini Live voice proxy + credential status, active Exercise Tracking Engine readiness, ExerciseDB offline-fallback status, lazy Three.js 3D Renderer readiness, and browser `localStorage` session availability.
2. **B. Live Workout Diagnostics**: Displays active workout lifecycle status, selected exercise display name, tracking confidence, average landmark visibility, pose inference FPS, movement state, and **exercise-appropriate primary output** (`Valid repetitions` for repetition exercises vs `Valid hold duration` for `forearm_plank` — never leaking squat depth onto non-squat exercises), plus latest visual coaching event and spoken delivery channel/stage.
3. **C. Machine Learning Status**: Displays live classifier readiness (`AutoExerciseRecognizer`), model version, `12` recognition classes (`10 exercises + idle + unknown`), live dataset clip & participant counts from `LocalStorageDatasetAdapter` (`0` synthetic metrics), evaluation status, `"Custom classifier awaiting training data. Manual exercise tracking is available."` notice when untrained, and direct **Open Dataset Collector** navigation (`/diagnostics/dataset`).
4. **D. System Capabilities**: Summarizes current registered counts (`10` catalogue exercises, `10` deterministic tracking engines, `10` procedural 3D animations, `25` validated agent tools, `7` trainer memory categories) alongside honest status separating automated verification from pending physical hardware validation.

## 3. Collapsed Advanced Developer Diagnostics
All heavy technical labs remain functional and isolated inside four default-collapsed accordions (`aria-expanded="false"`) backed by `React.lazy` + `<Suspense>`:
- **Camera Hardware, Pose Landmarks & Raw Telemetry**: lazy `CameraPosePanel`, mount/unmount camera lab toggle, raw `poseTelemetry` JSON.
- **Exercise Engine Lab, Coaching Decisions & Synthetic Verification**: lazy `SquatLabPanel`, `CoachingPanel`, `CoachingVerificationPanel`.
- **Voice Proxy, Context Bridge, Tool Logs & Event Stream**: lazy `VoiceAssistantPanel`, `WorkoutContextDebugPanel`, executed tool logs & recent `diagnostics` stream.
- **Training Profile Internals, Recommendation Lifecycle & Trainer Memory**: lazy `TrainingProfilePanel`, `TrainerMemoryPanel`, `localStorage` namespace/revision diagnostics, and raw `workout` + `autoRecognition` JSON.

Lazy-splitting the 8 heavy developer panels reduced the Vite entry bundle (`dist/assets/index-*.js`) from `654.25 kB` (`145.62 kB` gzip) down to `508.39 kB` (`117.50 kB` gzip).
