# FORMOS — End-to-End Technical Architecture & Engineering Defense

## 1. Honest Current System Checkpoint
- **Automated Verification**: `npm run typecheck` (`4` configs, `0` errors), **`28` Vitest suites / `234` tests passing**, **`6` Python unit tests passing** (`1.203s`), production Vite build passing (`509.53 kB` entry JS + lazy `vendor-three` + 8 lazy diagnostics chunks), **`0` leaked API keys** in bundle/logs.
- **Confirmed Open Limitations (Never Conceal)**:
  1. **Custom Classifier Not Trained (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`)**: `ml/datasets/raw/` currently contains **`0` genuine consented participant recordings**. Manual exercise selection and deterministic tracking engines remain fully operational.
  2. **Physical Hardware Acceptance (`0/10`)**: All 10 exercises passed deterministic automated unit/integration checks; physical webcam, microphone, speaker, and visual Chrome acceptance remain **pending human execution** (`DevToolsActivePort` inactive).
  3. **Adaptive Progression & Phase 3E Verification Scope**: Adaptive target progression ([recommendationEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/recommendationEngine.ts)) and before/after tempo SD verification ([coachingVerificationEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/coachingVerificationEngine.ts)) currently evaluate **`bodyweight_squat`** only.
  4. **Local Persistence**: Sessions, recommendations, preferences, and dataset clips persist locally in browser `localStorage` rather than a multi-device cloud database.

---

## 2. Complete Input-to-Output Pipeline

```mermaid
flowchart TD
    CAM["Webcam Video (1 shared HTMLVideoElement in AppRuntimeProvider)"] --> MP["MediaPipe PoseLandmarker Lite (/models/pose_landmarker_lite.task GPU/CPU WASM)"]
    MP --> FRAME["PoseFrame: 33 normalized 2D + world_3d landmarks + visibility"]
    FRAME --> GATE["Active Workout Guard (status === 'active')"]
    GATE -->|"bodyweight_squat"| SQ["SquatEngine (EMA + Hysteresis FSM)"]
    GATE -->|"other 9 exercises"| EX["ExerciseEngineRegistry (9 deterministic engines)"]
    SQ --> SNAP["Live Snapshots (validReps, depth, tempo, measurements)"]
    EX --> SNAP
    SNAP --> COACH["CoachingDecisionEngine / MultiExerciseCoachingEngine (<0.45 confidence suppression + cooldowns)"]
    COACH --> VIS["Visual Banner + TrainerFeedbackPanel Timeline"]
    COACH --> DISP["VoiceCoachingDispatcher (Priority Queue)"]
    DISP -->|"Gemini Connected"| WS["WebSocket Proxy (/api/voice/ws -> gemini-3.8-live)"]
    DISP -->|"Offline / Fallback"| TTS["Browser Web Speech API (speechSynthesis)"]
    MIC["Microphone (AudioWorklet -> 16 kHz Int16 PCM base64)"] --> WS
    WS --> PLAY["24 kHz PCM16 Playback + Transcript + Tool Calls"]
    WS --> VAL["ActionExecutor + Zod + ConfirmationGate (30s TTL)"]
    VAL -->|"Confirmed"| STORE["Authoritative Zustand Store + localStorage"]
    SNAP -->|"WorkoutContextBridge"| WS
    STORE -->|"End & Save"| REPORT["Saved Session + PRs + Training Profile + Coaching Verification"]
```

---

## 3. Computer Vision Defense (Line-by-Line Source Grounding)

### 3.1 MediaPipe Pretrained Model & Initialization
FORMOS uses Google MediaPipe **`@mediapipe/tasks-vision`** (`PoseLandmarker`) with the bundled **`pose_landmarker_lite.task`** model (`5,777,746` bytes in `public/models/`) and local WASM runtime synchronized to `public/wasm`. Video frames stay 100% client-side in the browser; no camera video is ever uploaded to Gemini or our backend.

From [poseLandmarkerService.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/pose/poseLandmarkerService.ts):
- `runningMode: 'VIDEO'`, `numPoses: 1`, `minPoseDetectionConfidence: 0.5`, `minPosePresenceConfidence: 0.5`, `minTrackingConfidence: 0.5`, `outputSegmentationMasks: false`.
- **GPU-to-CPU Fallback**: Attempts `delegate: 'GPU'`; catches initialization error cleanly and falls back to `delegate: 'CPU'`.
- **Idempotent Lease (`acquirePoseLandmarkerLease`)**: Uses reference counting (`refCount`) so route switches and React `StrictMode` double-mounts never instantiate duplicate WASM pose graphs.

### 3.2 Landmark Outputs (`landmarks` vs `worldLandmarks`) & Visibility
MediaPipe outputs **33 BlazePose landmarks** in two coordinate frames:
1. `landmarks` (Normalized `image_2d`): `(x, y)` in `[0, 1]` relative to frame width/height, `visibility` in `[0, 1]`.
2. `worldLandmarks` (`world_3d`): Metric `(x, y, z)` meters centered around hip midpoint (`hip_midpoint`), free of camera aspect-ratio skew.

From [poseGeometry.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/poseGeometry.ts#L63-L106):
- Every landmark first checks `hasSufficientVisibility(imageLm, 0.45)` (`DEFAULT_MIN_VISIBILITY = 0.45`).
- If `worldLandmarks[index]` has finite coordinates, FORMOS prefers `world_3d`.
- If `worldLandmarks` are absent/incomplete, it falls back to `image_2d` and **aspect-corrects `x`** (`imageLm.x * imageAspectRatio`, `z = 0`) so non-square `16:9` frames do not distort joint angles, while omitting uncalibrated normalized `z`.

### 3.3 Vector Dot Product Joint-Angle Mathematics
From [poseGeometry.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/poseGeometry.ts#L111-L142):
```ts
const bax = a.x - b.x; const bay = a.y - b.y; const baz = a.z - b.z;
const bcx = c.x - b.x; const bcy = c.y - b.y; const bcz = c.z - b.z;
const normBA = Math.hypot(bax, bay, baz);
const normBC = Math.hypot(bcx, bcy, bcz);
if (normBA <= EPSILON || normBC <= EPSILON) return null;
const dot = bax * bcx + bay * bcy + baz * bcz;
const cosTheta = Math.max(-1, Math.min(1, dot / (normBA * normBC)));
return (Math.acos(cosTheta) * 180) / Math.PI;
```
For joint vertex $B$ connecting proximal segment $A$ and distal segment $C$, interior angle $\theta \in [0^\circ, 180^\circ]$ is:
$$\theta = \arccos\left(\operatorname{clamp}\left(\frac{\overrightarrow{BA} \cdot \overrightarrow{BC}}{\|\overrightarrow{BA}\|\|\overrightarrow{BC}\|}, -1, 1\right)\right) \cdot \frac{180^\circ}{\pi}$$

### 3.4 Smoothing, Hysteresis, FSM, Tracking Loss & Incomplete Rep Rejection
Inspecting [squatEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/squatEngine.ts) and [squatTypes.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/squatTypes.ts):
- **Exponential Moving Average (`ema`)**: $\hat{x}_t = \alpha x_t + (1 - \alpha)\hat{x}_{t-1}$ with `smoothingAlpha = 0.35` (`0.38–0.5` across other engines) dampens landmark jitter without multi-second lag.
- **Hysteresis**: Descent starts below `150°`, bottom enters at `<= 120°`, and bottom **exits** only when ascending past `120° + 8° = 128°` (`bottomExitHysteresisDeg: 8`). That `8°` band prevents rapid oscillation at the bottom threshold from firing false transitions.
- **Finite-State Machine**: `idle` → (`3` standing frames `>= 160°`) → `standing` → `descending` → `bottom` → `ascending` → `rep_completed` / `standing`.
- **Rep Validation & Incomplete Rejection**: Returning above `160°` without reaching `requiredBottomKneeAngleDeg <= 120°` increments `incompleteReps`, fires an `'incomplete_depth'` coaching signal, and rejects credit. Valid completion additionally requires `totalMs >= 700ms` (`minRepDurationMs`) and `500ms` inter-rep `cooldownMs`.
- **Temporary Tracking Grace vs Pause Reset**: Brief occlusion `< 600ms` (`temporaryTrackingGraceMs`) shifts active rep timers (`shiftActiveRepTimers`) cleanly so recovery pause time never inflates tempo; tracking loss `>= 600ms` or manual `pause()` clears mid-rep accumulators while retaining `validReps`.

---

## 4. Gemini Live Bidirectional Voice & Backend Proxy Architecture

```mermaid
sequenceDiagram
    participant U as User Mic & UI
    participant C as VoiceSessionManager (Browser)
    participant P as Node WS Proxy (/api/voice/ws)
    participant G as Gemini Live (gemini-3.8-live)
    participant A as ActionExecutor + ConfirmationGate

    U->>C: Connect -> AudioWorklet (16kHz Int16 PCM base64)
    C->>P: WebSocket Handshake (Origin validated, 12s timeout)
    P->>G: LiveConnect (GEMINI_API_KEYS[0], Voice: Puck, 25 FunctionDeclarations)
    loop Active Workout
        C->>P: audio_chunk + throttled workout_context (600ms) + coaching_cue
        P->>G: sendRealtimeInput / sendClientContent
    end
    G->>P: Audio (24kHz PCM16) + Transcript + toolCall
    P->>C: audio_chunk -> Float32 AudioContext playback
    P->>C: tool_call(id, name, args)
    C->>A: Zod validation + processedToolIds dedup + ConfirmationGate
    alt Unconfirmed sensitive action
        A-->>C: CONFIRMATION_REQUIRED (30s GlobalConfirmationBanner)
    else Confirmed or Read-only
        A-->>C: Mutate Zustand / localStorage & send tool_result
        C->>P: tool_result -> sendToolResponse
    end
```

- **Configured Model & Voice**: `GEMINI_LIVE_MODEL=gemini-3.8-live`, `GEMINI_LIVE_VOICE=Puck` ([env.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/env.ts), [voiceConfig.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/voiceConfig.ts)).
- **Audio Formats** ([audioCodec.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/voice/audioCodec.ts), [voiceTypes.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/voice/voiceTypes.ts)):
  - Capture: `AudioWorkletProcessor` resamples microphone Float32 mono audio to **16 kHz little-endian `Int16` PCM**, sent as base64 `audio/pcm;rate=16000`.
  - Playback: Receives **24 kHz `Int16` PCM** (`VOICE_OUTPUT_SAMPLE_RATE = 24000`) and decodes to Float32 `AudioBufferSourceNode` scheduling.
- **Anti-Echo & Interruption**: `VoiceCoachingDispatcher` checks `voiceStatus === 'speaking'`; only Priority 1 (`unstable_tracking`) may call `interruptPlayback()`, preventing cue chatter and feedback loops.
- **Offline Fallback**: When Gemini Live is disconnected/rate-limited, `VoiceCoachingDispatcher` routes spoken cues to browser Web Speech API (`window.speechSynthesis`, canceling prior utterances before speaking so cues never overlap).

---

## 5. Multi-Key Failover (`GeminiKeyPool`)
- Configured via `GEMINI_API_KEYS` (comma-separated, primary first) + `GEMINI_API_KEY` inside server `.env` only (`resolveGeminiApiKeys`).
- Inspecting [geminiKeyPool.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/geminiKeyPool.ts):
  - **Failover Allowed**: Switches to next authorized backup key **only on credential/authorization failures** (`401`, `403`, `API_KEY_INVALID`, `PERMISSION_DENIED`, `UNAUTHENTICATED`).
  - **Quota / Rate Limit Guard**: `429` / `RESOURCE_EXHAUSTED` returns `shouldFailover: false`, parses numeric or HTTP-date `Retry-After` headers into cooldown wait time, and **never rotates keys to bypass quota limits** (same Google Cloud project keys share project quotas regardless).
  - **Bounded Retries & Continuity**: Reconnects Gemini session internally (`state: 'reconnecting'`), preserves workout reps/holds and injects a fresh `WorkoutContext` summary + recent transcript context, deduplicates tool calls via `processedToolIds`, and cleanly keeps CV + manual workout UI + `speechSynthesis` active if all keys fail.

---

## 6. Interactive 3D Exercise Trainer
- **Architecture**: [Exercise3DViewer.tsx](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/components/fitness/Exercise3DViewer.tsx) lazy-loads [Exercise3DCanvas.tsx](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/components/three/Exercise3DCanvas.tsx) (`vendor-three` split bundle, `dpr={[1, 1.5]}`) so Three.js loads only when displayed and never blocks webcam pose inference.
- **Articulated Procedural Mannequin** ([ProceduralHuman3D.tsx](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/components/three/ProceduralHuman3D.tsx)): Hierarchical `THREE.Group` rig rotating pelvis/root position & pitch (`rootPos`, `rootRotX`, `rootRotY`), `torsoPitchX`, bilateral `shoulder` pitch/roll, `elbow` flexion, `hip` pitch/roll, `knee` flexion, and `ankle` pitch via `sampleProceduralExercisePose(exerciseId, animTime)`.
- **Controls & Fallback**: Play/pause, loop toggle, `0.5×`/`1×`/`1.5×` speed, Front/Side/Reset `OrbitControls` presets, expand/collapse, `Low-Perf` switch, `visibilitychange` background pause, `checkWebGLSupport()` guard, and `CanvasErrorBoundary` falling back cleanly to 2D image/step instructions.
- **Disclaimer**: Procedural geometric animations illustrate movement mechanics cleanly across all 10 exercises; they are **not clinical/biomechanical motion-capture validations**.

---

## 7. Real-Time Coaching, Verification, Adaptive Engine & Trainer Memory

### 7.1 Deterministic Coaching (`CoachingDecisionEngine` & `MultiExerciseCoachingEngine`)
- **Priority Hierarchy**: Priority `1` = Tracking (`unstable_tracking`), `2` = Posture/Alignment (`excessive_torso_lean`, `knee_alignment`), `3` = Depth/Range/Asymmetry (`shallow_depth`, `incomplete_repetition`, `movement_asymmetry`), `4` = Milestones & positive reinforcement.
- **Low-Confidence Suppression**: Any frame with `confidence < 0.45` suppresses form corrections cleanly so noisy landmarks never produce misleading posture cues.
- **Delivery Telemetry**: Visual banners record `visual_presented` receipts; spoken cues track `'queued' | 'playing' | 'completed' | 'interrupted' | 'failed' | 'disabled'` alongside `deliveryProvider` (`gemini_live`, `browser_speech_synthesis`, `visual_only`). Replay in `TrainerFeedbackPanel` invokes `speakBrowserUtterance` without appending duplicate entries to `coachingHistory`.

### 7.2 Closed-Loop Coaching Verification ([coachingVerificationEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/coachingVerificationEngine.ts))
Measures whether repetition duration variability changed after a genuinely delivered squat tempo cue (`±100 ms` change threshold):
- Requires **`3` valid baseline reps** before a presented tempo cue and **`3` valid comparable post-coaching reps** afterward within the same active set.
- Population standard deviation:
$$\sigma = \sqrt{\frac{1}{N}\sum_{i=1}^{N}(d_i - \bar{d})^2}$$
- **Illustrative Numerical Example (Not Real User Data)**: Suppose baseline durations `[1800, 3400, 2200]` ms ($\bar{d} = 2466.7$ ms, $\sigma_{\text{pre}} \approx 679.9$ ms) occur before `"Keep a steady tempo"`, followed by post-coaching durations `[2400, 2500, 2600]` ms ($\bar{d} = 2500$ ms, $\sigma_{\text{post}} \approx 81.6$ ms). Change $\Delta \sigma = -598.2$ ms (`~88%` SD reduction → `'consistency_improved'`).
- **Causal Restraint**: Verification outputs state explicitly that single-session pre/post measurements show observed association in timing variability, **not causal scientific proof**, and interrupt cleanly on pause, rest, tracking loss, or `< 3+3` samples (`insufficient_data`).

### 7.3 Adaptive Recommendations ([recommendationEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/recommendationEngine.ts))
- Evaluates `TrainingProfile` (`minSessionsForProgression: 3`, `beginnerStartingReps: 8`, `minSafeRepTarget: 5`, `maxSafeRepTarget: 25`, `+1` progression step, `-2` reduction step).
- **Squat-Specific Scope**: Currently models **`bodyweight_squat`** only. Non-squat histories receive `recommendationCategory: 'insufficient_data'` with `supportingEvidence.adaptive_model_scope = 'bodyweight_squat_only'`. Target updates require explicit user approval and lock when `workout.status === 'active'` (`WORKOUT_ACTIVE_TARGET_LOCKED`).

### 7.4 Persistent Trainer Memory ([trainerMemoryTypes.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/trainerMemoryTypes.ts))
- **7 Categories**: `fitness_goal`, `experience_level`, `equipment`, `preferred_workout_duration_min` (`5–180`), `preferred_rest_duration_sec` (`5–600`), `coaching_style`, `coaching_frequency`.
- **Why This Is Structured Memory (Not RAG or Weight Retraining)**: Confirmed preferences live as Zod-validated JSON records in `localStorage` (`formos.trainer_memory.v1`) retrieved deterministically by intent (`workout_prep`, `coaching`, `performance`, `general`). Zero vector embeddings or LLM fine-tuning occur. `preferred_rest_duration_sec` directly drives default rest countdowns when confirmed; unconfirmed `'suggested_preference'` items never alter live behavior until approved.

---

## 8. Backend APIs, Storage Keys & Singleton Frontend Architecture
- **Backend Endpoints**:
  - `GET /api/health` — Backend liveness + `geminiConfigured` boolean (zero secrets).
  - `GET /api/exercises` (`?exerciseId=&refresh=1`) — ExerciseDB adapter (`oss.exercisedb.dev/api/v1`) with bounded fetch, TTL caching, AGPL/non-commercial attribution, and automatic curated offline fallback.
  - `POST /api/training-profile/analyze` — Multi-exercise profile analyzer (`max 100` sessions, `max 64 KB`), supporting legacy `'squat'`, all 10 `SUPPORTED_EXERCISE_IDS`, separate timed-hold aggregation, and `400` rejection of unknown IDs.
  - `POST /api/recommendations/evaluate` & `POST /api/recommendations/analytics` — Deterministic recommendation & decision effectiveness analytics.
  - `WS /api/voice/ws` — Origin-checked Gemini Live proxy.
- **`localStorage` Namespaces**:
  - `formos.workout_sessions.v1`
  - `formos.recommendations.v1` & `formos.target_reps.v1`
  - `formos.trainer_memory.v1`
  - `formos.onboarding_completed.v1`
  - `formos.ml_dataset.v1` (developer dataset collector — isolated from user history & metrics)
- **Why Singleton Runtime (`AppRuntimeProvider` + `RuntimeRegistry`)**: Navigating across the **17 routes** (`/`, `/onboarding`, `/overview`, `/trainer`, `/workouts`, `/live`, `/rest`, `/report`, `/progress`, `/records`, `/history`, `/coaching/adaptive`, `/coaching/verification`, `/memory`, `/settings`, `/diagnostics`, `/diagnostics/dataset`) never closes the webcam stream, reloads MediaPipe WASM, drops Gemini Live voice, or splits the active rest timer because one `AppRuntimeProvider` owns hardware, WASM lease, `ActionExecutor`, and engines above the router (`RouteErrorBoundary` isolates secondary view crashes cleanly).

---

## 9. Security, Privacy & Responsible AI Boundaries
- Raw camera video stays inside browser RAM/Canvas; `localStorage` dataset collection is consent-gated (`DATASET_CONSENT_VERSION`), uses anonymous IDs (`^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$`), and omits raw video/images/audio/emails/keys.
- `GEMINI_API_KEY` / `GEMINI_API_KEYS` and `EXERCISEDB_API_KEY` remain server-side only (`sanitizeServerErrorMessage()` scrubs secrets before client responses/logs).
- **Non-Medical Scope**: FORMOS is a general fitness coaching tool, not HIPAA-certified or clinically cleared medical equipment. Physical checklists require comfortable ranges and immediate stop on pain or dizziness.
