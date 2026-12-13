# FORMOS — Live Demonstration Runbook & Backup Playbook (Phase 5C.8 Release Freeze)

## 1. Pre-Demo Startup & Readiness Checklist

### Exact Startup Commands
Run from `FormOsv1/` in two terminals (or verify both background servers are listening):
1. **Backend Server (`:8787`)**:
   ```bash
   npm run dev:server
   ```
2. **Frontend Client (`:5173`)**:
   ```bash
   npm run dev:client
   ```
   *(Optional production preview smoke server: `npm run build && npm run preview -- --port 4173 --strictPort`.)*

### Pre-Flight Health & Hardware Verification
1. **Backend Health**: Open `http://localhost:8787/api/health` → expect `{"status":"ok","service":"formos-server","geminiConfigured":true}` (`GEMINI_API_KEYS` / `GEMINI_API_KEY` resolved server-side without ever being exposed to frontend JS).
2. **Browser Permissions**: Allow webcam and microphone access for `http://localhost:5173` in Chrome/Edge when prompted inside `/trainer`, `/live`, or `/onboarding`.
3. **Camera Positioning**: Place laptop camera `1.8–2.5 m` away at mid-torso height (`side_or_45_deg` for squats/planks, `side_profile` for push-ups) with even lighting so shoulders, elbows/hips, knees, and ankles stay in view.
4. **Audio Check**: Test speaker level so spoken cues do not echo into the microphone; use headphones if presenting in a loud venue.
5. **Existing LocalStorage Check**: Keep existing `formos.workout_sessions.v1`, `formos.recommendations.v1`, `formos.trainer_memory.v1`, and `formos.ml_dataset.v1` intact; do not clear legitimate records.

---

## 2. Three-Contrasting-Exercises Hackathon Demonstration Script (3–4 Minutes)

Focus cleanly on **Bodyweight Squat** (knee flexion + tempo verification + adaptive target), **Push-Up** (elbow flexion + hip-line posture cues), and **Forearm Plank** (timed isometric hold instead of reps) so judges immediately see distinct movement engines, 3D demonstrations, coaching, and analytics rather than a reskinned single counter.

1. **0:00–0:20 — Overview & Multi-Exercise Studio (`/overview`)**:
   - Open `http://localhost:5173/overview`. Highlight real local session totals, active exercise readiness, confirmed preferences (`Trainer remembers`), and zero fabricated telemetry.
2. **0:20–0:55 — Voice-First AI Trainer & Validated Tools (`/trainer`)**:
   - Click **Connect Gemini Live** (`TrainerOrb` transitions `disconnected → listening`).
   - Ask: *"What exercises can I perform?"* (`list_available_exercises` → 10 exercises).
   - Say: *"Remember that I prefer 60 seconds of rest."* → confirm via voice *"Yes"* or the persistent `GlobalConfirmationBanner` (`ConfirmationGate`) → stored in `formos.trainer_memory.v1`.
   - Say: *"Select push-ups"* (`select_exercise`) or keep Bodyweight Squat for your first live set.
3. **0:55–1:45 — Live Squat Tracking + 3D Reference (`/live?exercise=bodyweight_squat`)**:
   - Show the **lazy-loaded Interactive 3D Exercise Trainer** (`Exercise3DViewer`: play/pause, `0.5×`/`1×`/`1.5×`, Front/Side camera presets) beside the camera viewport.
   - Click **Enable Camera**, confirm MediaPipe 33-landmark skeleton overlay aligns in real time.
   - Click **Start Workout** (explicitly started—never auto-started on camera open) or say *"Start my workout"* + confirm.
   - Perform `3–6` controlled squats: point out real-time knee angle, depth classification, rep counter, deterministic visual + spoken coaching (`CoachingDecisionEngine` / browser `speechSynthesis` fallback if voice offline), and expandable **Trainer Feedback** timeline.
4. **1:45–2:25 — Voice-Controlled Rest & Contrast Exercise: Push-Up or Forearm Plank**:
   - Ask *"Give me 30 seconds of rest"* → navigates to `/rest` (single shared `AppRuntimeProvider` countdown timer) → say *"Extend rest"* (`+15s`) → click **Skip Rest** → click **End & Save** → inspect the saved report (`/report?sessionId=...`).
   - Open `/workouts` → select **Push-Up** (`push_up`) OR **Forearm Plank** (`forearm_plank`, isometric timed hold) → **Open Live Workout**:
     - Show the distinct procedural 3D form animation (prone floor push-up / forearm plank hold).
     - Perform a brief demo (or aligned plank hold accumulating `holdDurationMs` rather than fake reps), end & save cleanly.
5. **2:25–3:00 — Persistence, Verification & Simplified Diagnostics (`/records`, `/coaching/verification`, `/diagnostics`)**:
   - Open `/records` and switch between **Bodyweight Squat**, **Push-Up**, and **Forearm Plank** to show exercise-isolated personal records (never mixing hold seconds with rep counts).
   - Open `/coaching/verification` to explain real `3+3` baseline vs post-coaching SD math (and toggle the explicitly labeled **Synthetic Verification Preview** only if illustrating the formula with fewer than 6 natural reps).
   - Open `/diagnostics` (`/overview` header or sidebar) to show clean Sections **A–D** (`System Health`, `Live Workout Diagnostics`, `Machine Learning Status` clearly noting untrained dataset state, `System Capabilities`) with heavy developer panels collapsed cleanly.

---

## 3. Honest Backup & Recovery Playbook

| Issue During Demo | Immediate Honest Recovery Action |
|---|---|
| **Gemini Live unavailable / credential auth failed / no Wi-Fi** | FORMOS surfaces `"Voice AI is offline; camera exercise tracking and manual workout controls remain active."` Spoken coaching automatically falls back to browser `speechSynthesis` when supported; continue full multi-exercise tracking, rest timer, memory editing, and saving cleanly using manual UI buttons. |
| **Camera denied / locked by Zoom or OBS / poor lighting** | Close conflicting camera apps and click **Retry Camera** inside `CameraViewport`. Highlight FORMOS's `WORKOUT_CAMERA_REQUIRED` safety check preventing phantom counts without real video frames. |
| **Pose WASM init error** | Click **Retry Pose Model** directly inside `CameraViewport` (retries without reloading page state). |
| **WebGL unavailable / slow GPU** | Toggle **Low-Perf** inside `Exercise3DViewer` (switches cleanly to guided step instructions & camera placement notes). |
| **Custom ML auto-recognition requested** | Point directly to `/diagnostics` **Section C (Machine Learning Status)** (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`, `0` fake samples) and `/diagnostics/dataset` collector pipeline—explain manual selection + deterministic engines remain 100% functional without synthetic accuracy claims. |
| **Backend `:8787` stopped** | Overview, Progress, History, Reports, Records, Memory, Settings, and Live CV remain operational from `localStorage` with clear classified offline alerts. |
