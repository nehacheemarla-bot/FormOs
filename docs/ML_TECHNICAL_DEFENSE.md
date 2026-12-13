# FORMOS — Custom Machine Learning Pipeline & Model Status Defense

## 1. Clear Separation of AI Layers (Avoid Jury Confusion)

| Layer | Technology | Role in FORMOS | Trained by Team? | Current Availability |
|---|---|---|---|---|
| **Pose Estimation** | Google MediaPipe `PoseLandmarker` (`pose_landmarker_lite.task`, WASM) | Extracts 33 2D/3D skeletal landmarks per video frame in-browser | **No** (Pretrained upstream) | **LIVE / ACTIVE** |
| **Exercise Tracking & Counting** | `SquatEngine` + 9 deterministic kinematic/FSM engines (`ExerciseEngineRegistry`) | Counts valid reps/holds, detects incomplete reps, measures angles & coaching cues | **N/A** (Deterministic geometry & rules) | **LIVE / ACTIVE (10/10)** |
| **Conversational Voice & Tool Orchestrator** | Gemini Live API (`gemini-3.8-live`) + 25 Zod tools | Understands natural speech, invokes validated tools, speaks context-aware responses | **No** (Pretrained API + system prompts) | **LIVE / ACTIVE** (when key configured & connected) |
| **Custom Auto-Exercise Classifier** | scikit-learn `RandomForestClassifier` exported to JSON for browser inference (`AutoExerciseRecognizer`) | Predicts which of 12 classes the user is performing (`10 exercises + idle + unknown`) from 2s landmark windows | **Prepared (Reproducible Pipeline)** | **BLOCKED — `0` REAL CLIPS (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`)** |

> **Honest Headline**: FORMOS **has not fabricated training data, weights, or fake accuracy percentages**. Zero genuine human dataset clips exist in `ml/datasets/raw/`, so automatic exercise classification stays honestly disabled (`"Custom classifier awaiting training data. Manual exercise tracking is available."`) while manual selection + deterministic tracking work 100%.

---

## 2. Consented Dataset Collection Pipeline (`/diagnostics/dataset`)
- **UI Collector** ([DatasetCollectorPage.tsx](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/pages/DatasetCollectorPage.tsx)) reuses the single shared webcam & MediaPipe runtime (`subscribePoseFrames`).
- **Privacy & Consent**: Requires explicit participant consent (`DATASET_CONSENT_VERSION`), anonymous participant IDs (`^[a-zA-Z0-9][a-zA-Z0-9_-]{1,31}$`), and stores **pose landmarks only** in isolated `formos.ml_dataset.v1`—never raw images, video frames, audio, names, or API keys. Cannot record during active workouts or pollute user `workout_sessions`.
- **Sampling Strategy**: ~`15 FPS` target capture rate using real frame timestamps (never duplicating frames), rejecting corrupted or occluded frames cleanly.
- **12 Recognition Classes** (`RECOGNITION_CLASS_LABELS`): The 10 supported exercises (`bodyweight_squat`, `push_up`, `forward_lunge`, `forearm_plank`, `jumping_jack`, `high_knees`, `mountain_climber`, `crunch`, `glute_bridge`, `calf_raise`) + **`idle`** + **`unknown`**.

---

## 3. Pose Normalization & `118`-Feature Engineering Parity
Both TypeScript (`src/ml/poseNormalization.ts`, `src/ml/featureExtraction.ts`, `src/ml/temporalWindowing.ts`) and Python (`ml/scripts/pose_features.py`) share identical mathematics (verified by automated parity tests):

1. **Pose Normalization (`poseNormalization.ts`)**:
   - Checks visibility `>= 0.45` (`DEFAULT_MIN_VISIBILITY`), preferring metric `worldLandmarks` and falling back to aspect-corrected `image_2d`.
   - Centers all landmarks around hip midpoint $\mathbf{h}_{\text{mid}} = \frac{1}{2}(\mathbf{h}_L + \mathbf{h}_R)$:
     $$\mathbf{p}'_i = \frac{\mathbf{p}_i - \mathbf{h}_{\text{mid}}}{s_{\text{torso}}}$$
     where scale $s_{\text{torso}} = \|\mathbf{s}_{\text{mid}} - \mathbf{h}_{\text{mid}}\|$ (`MIN_TORSO_SCALE = 1e-4`) normalizes across participant height and camera distance.

2. **`21` Per-Frame Base Features (`FRAME_FEATURE_NAMES`)**:
   - **18 static spatial/angular features**: L/R knee angles, L/R hip angles, L/R elbow angles, L/R shoulder angles, torso inclination deg, normalized hip height Y, wrist elevation relative to shoulder, knee elevation relative to hip, ankle separation norm, wrist separation norm, shoulder–hip Y alignment, hip–ankle Y alignment, L–R knee angle asymmetry, L–R hip angle asymmetry.
   - **3 velocity features**: `mean_knee_angle_velocity_deg_s`, `mean_hip_angle_velocity_deg_s`, `wrist_elevation_velocity_s`.

3. **`118` Ordered Temporal Window Features (`WINDOW_FEATURE_MANIFEST`)**:
   - Sliding temporal windows: **`windowDurationMs = 2000`** (`2.0 s`), **`windowStrideMs = 500`** (`0.5 s`), requiring **`>= 15` valid frames** and **`validSampleRatio >= 0.5`**.
   - Summarizes each of the `18` static features across **`6` statistics** (`mean`, `std`, `min`, `max`, `range`, `delta`) = **`108` features**.
   - Summarizes each of the `3` velocity features across **`3` statistics** (`mean_abs`, `std`, `max_abs`) = **`9` features**.
   - Plus **`1`** quality scalar (`valid_sample_ratio`) → **`108 + 9 + 1 = 118` exact features**.

---

## 4. Participant-Grouped Training, Export & Safe Browser Inference
From [train_exercise_classifier.py](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/ml/scripts/train_exercise_classifier.py) & [autoExerciseRecognizer.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/ml/autoExerciseRecognizer.ts):
- **Empty/Synthetic Gate**: `load_raw_clips(input_path, reject_synthetic=True)` rejects synthetic fixtures; when `0` clips exist, writes `MODEL_TRAINING_BLOCKED_NO_REAL_DATA` report cleanly without creating weight files.
- **Leak-Free Splitting (`split_dataset.py`)**: All windows from a single `participantId` remain in either `train_dev` OR `test` (never split across both), evaluated on development via `LeaveOneGroupOut` cross-validation and single-pass held-out test reporting.
- **Model Hyperparameters**: `RandomForestClassifier(n_estimators=100, max_depth=12, min_samples_leaf=2, class_weight="balanced", random_state=42)` + median `SimpleImputer`.
- **Browser JSON Export & Parity**: Serializes decision trees + `imputerMedians` to pure JSON; `randomForestBrowserInference.ts` runs deterministic tree traversal in TypeScript without needing Python or ONNX Runtime in the browser. `tests/phase5c3_6.multiExerciseAnd3D.test.ts` + Python tests verify prediction probability parity (`<= 1e-5` max difference on temp fixtures).
- **Safe Confidence Gating**: `AutoExerciseRecognizer` rejects predictions below **`DEFAULT_CLASSIFIER_MIN_CONFIDENCE = 0.72`** as `'unknown'`, filters `'idle'`, requires **`3` consecutive stable windows** (`REQUIRED_STABLE_WINDOWS = 3`) before suggesting an exercise switch, and **never switches an active workout silently without user confirmation**.
