# FORMOS — Team Technical Revision Cheat Sheet

> Designed so **every member of the 4-person team** can answer jury questions cleanly, even outside their primary module.

---

## 1. Quick System Map & Key Files
- **Singleton Runtime & Pipeline**: [src/app/AppRuntimeProvider.tsx](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/app/AppRuntimeProvider.tsx) — owns the single webcam `<video>`, MediaPipe WASM lease, `VoiceSessionManager`, `WorkoutContextBridge`, `ActionExecutor`, coaching & verification engines across all 17 routes.
- **MediaPipe Setup**: [src/features/pose/poseLandmarkerService.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/pose/poseLandmarkerService.ts) — `pose_landmarker_lite.task` (`GPU → CPU` fallback, `VIDEO` mode, confidence `0.5`).
- **3D Vector Math**: [src/engines/poseGeometry.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/poseGeometry.ts) — prefers `world_3d` meters, aspect-corrects `image_2d` (`x * aspectRatio`), min landmark visibility `0.45`.
- **10 Tracking Engines**: [src/engines/squatEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/squatEngine.ts) + 9 engines registered in [src/engines/exerciseEngineRegistry.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/exerciseEngineRegistry.ts).
- **Coaching & Speech**: [src/engines/coachingEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/coachingEngine.ts), [src/engines/multiExerciseCoachingEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/multiExerciseCoachingEngine.ts), [src/features/voice/voiceCoachingDispatcher.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/voice/voiceCoachingDispatcher.ts), [src/features/voice/browserSpeechService.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/voice/browserSpeechService.ts).
- **Verification & Adaptive Backend**: [src/engines/coachingVerificationEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/coachingVerificationEngine.ts), [server/trainingProfileAnalyzer.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/trainingProfileAnalyzer.ts), [server/recommendationEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/recommendationEngine.ts).
- **Voice Proxy, Tools & Failover**: [server/voiceSocket.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/voiceSocket.ts), [server/geminiKeyPool.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/geminiKeyPool.ts), [src/features/agent/toolSchemas.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/agent/toolSchemas.ts), [src/features/agent/confirmationGate.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/agent/confirmationGate.ts), [src/features/agent/actionExecutor.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/agent/actionExecutor.ts).
- **3D Reference**: [src/components/fitness/Exercise3DViewer.tsx](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/components/fitness/Exercise3DViewer.tsx), [src/components/three/exercise3DAnimations.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/components/three/exercise3DAnimations.ts).
- **ML Pipeline**: [src/ml/poseNormalization.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/poseNormalization.ts), [src/ml/temporalWindowing.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/temporalWindowing.ts), [ml/scripts/train_exercise_classifier.py](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/ml/scripts/train_exercise_classifier.py), [src/ml/autoExerciseRecognizer.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/autoExerciseRecognizer.ts).

---

## 2. Core Formulas & Exact Numbers to Memorize
- **Joint Angle**: $\theta = \arccos(\operatorname{clamp}(\frac{\overrightarrow{BA}\cdot\overrightarrow{BC}}{\|\overrightarrow{BA}\|\|\overrightarrow{BC}\|}, -1, 1)) \cdot \frac{180^\circ}{\pi}$.
- **EMA Smoothing**: $y_t = \alpha x_t + (1-\alpha)y_{t-1}$ (Squat $\alpha = 0.35$).
- **Key Thresholds**: Min landmark visibility **`0.45`**; Squat stand **`>= 160°`**, bottom **`<= 120°`**, hysteresis **`8°`**, min rep **`700ms`**; Push-up ext **`>= 150°`**, bottom **`<= 105°`**; Plank horiz **`>= 55°`**, align dev **`<= 25°`**; Calf raise delta **`+0.025`** torso units (requires visible heel + toe!).
- **Coaching Verification**: `3` valid baseline reps vs `3` valid post-cue reps; Population SD $\sigma = \sqrt{\frac{1}{N}\sum(d_i-\bar{d})^2}$; meaningful change heuristic **`±100 ms`**.
- **Audio & Voice**: Mic **`16 kHz` `Int16` PCM**, Speaker **`24 kHz` `Int16` PCM**, Gemini model **`gemini-3.8-live`** (`Puck`), **`25` validated tools**, ConfirmationGate TTL **`30s`**.
- **ML Pipeline**: **`12` classes**, hip-centered torso-scaled landmarks, **`21` frame features** → **`118` window features** (`2000ms` window / `500ms` stride / `>=15` frames / `>=0.5` ratio), Random Forest (`100` trees, `max_depth=12`), confidence gate **`>= 0.72`**, **`3` stable windows**.
- **Storage Keys**: `formos.workout_sessions.v1`, `formos.recommendations.v1`, `formos.target_reps.v1`, `formos.trainer_memory.v1`, `formos.onboarding_completed.v1`, `formos.ml_dataset.v1`.

---

## 3. Must-Know Architectural Answers & Fail-Safe Playbook
- **Why Singleton Runtime?** Prevents spawning multiple webcams/WASM graphs/WS sockets when navigating across `/workouts`, `/live`, `/rest`, `/report`.
- **Why Separate LLM From Tracking?** LLMs cannot count fast video frames accurately or be trusted with raw state writes. CV math counts deterministically at local frame rate; Gemini receives summarized state via `WorkoutContextBridge` and requests **Zod-validated + confirmation-gated** tools.
- **ML Blocker Answer**: We refused to fabricate synthetic training accuracy. `ml/datasets/raw/` has `0` human recordings (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`), so manual exercise switching & deterministic tracking handle 100% of live tracking cleanly while the 118-feature pipeline waits for consented data.
- **Live Demo Failure Rules**: Gemini down → use manual Start/Rest/End + browser `speechSynthesis`; WebGL off → toggle `Low-Perf`; Camera blocked → `WORKOUT_CAMERA_REQUIRED` explains why phantom reps aren't counted.

---

## 4. Glossary
- **Hysteresis**: Adding an exit offset (`+8°` on squats) so noisy joint signals hovering near a threshold don't double-trigger states.
- **EMA (Exponential Moving Average)**: Lightweight smoothing filter weighting recent frames by $\alpha$.
- **`worldLandmarks` vs `landmarks`**: Metric 3D meters (`world_3d`) vs normalized 2D image `[0,1]` pixels (`image_2d`).
- **ConfirmationGate**: Deterministic server-independent check forcing explicit `"yes"` / UI click before sensitive tool state writes execute.
- **`WORKOUT_ACTIVE_TARGET_LOCKED`**: Safety rule preventing adaptive rep/hold targets from changing mid-workout.
