# FORMOS — 3-Minute Live Demo Script & Contingency Playbook

**Servers Required:**
- Backend (`http://localhost:8787`, `/api/health` returning `status: "ok"`)
- Frontend (`http://localhost:5173`)

**Focus Exercises for Reliability:** `bodyweight_squat`, `push_up`, `forearm_plank`

---

## 1. Pre-Demo 60-Second Checklist (Do Before Stepping Up)
1. Confirm backend health (`GET http://localhost:8787/api/health` -> `status: "ok"`).
2. Open Chrome to `http://localhost:5173/` and verify zero fatal console errors.
3. Grant webcam and microphone permissions cleanly once so prompts don't stall live timing.
4. Keep `DevTools` closed unless showing `/diagnostics`, and verify camera orientation space (`~2 meters` full-body view).
5. Have one fallback option ready: **Exercise Selection + 3D Viewer + Manual/Simulation Flow** still works cleanly even if venue lighting/Wi-Fi breaks.

---

## 2. Step-by-Step 3-Minute Live Demo Sequence

### Step 1 — Overview & Exercise Selection (`0:00–0:35`)
- **Action:** Show `/` (Overview Dashboard), highlighting clean dark `#0F1115` + `#C7F950` aesthetic, TrainerOrb status pill, and quick navigation. Click to **`/exercises`** (`Exercises` library).
- **Narration:** *"Here is FORMOS running live. Our singleton runtime keeps camera, pose tracking, workout state, and voice status unified across 17 routes. From the exercise catalogue, all ten exercises separate demonstration status, deterministic tracking availability, and instructions."*
- **Show:** Briefly click between **Bodyweight Squat**, **Push-Up**, and **Forearm Plank** cards to show category differences (`repetitions` vs `timed_hold`).

### Step 2 — Animated 3D Exercise Demonstrator (`0:35–1:00`)
- **Action:** On **`/exercises`** (or exercise modal/preview panel), load **Bodyweight Squat** in the interactive 3D viewer (`Exercise3DViewer`). Toggle camera angle (front/side) and speed (`0.5x` / `1x`), then switch once to **Forearm Plank**.
- **Narration:** *"Each exercise ships with a lazy-loaded Three.js procedural 3D form demonstrator so the user sees ideal joint trajectories before stepping in front of the camera — notice how Forearm Plank demonstrates static horizontal alignment instead of a rep cycle."*

### Step 3 — Live Workout, Skeleton Overlay & Deterministic Squat Tracking (`1:00–1:45`)
- **Action:** Navigate to **`/live`** (`LiveSessionPage`) with **Bodyweight Squat** selected. Start camera -> wait for `ready` -> click **Start Workout** (note: camera never auto-starts workout!).
- **Action:** Perform **2 clean squats** side-on, plus **1 intentionally shallow squat** (~`140°` knee angle).
- **Narration:** *"Notice two things: first, MediaPipe runs locally in the browser — video never leaves the machine. Second, clean reps increment our counter and measure rep duration and depth, while our incomplete shallow rep is intentionally rejected and triggers a real-time visual + spoken depth cue."*
- **Point out live on screen:** Repetition count, real-time knee angle readout, tracking confidence badge, and Coaching Feedback history list.

### Step 4 — Voice Control & Rest Timer (`1:45–2:15`)
- **Action (if Gemini Live online):** Speak or trigger voice command: *"Start rest for 30 seconds"* or click **Rest**. Verify countdown on **`/rest`**. Speak/click **Skip Rest** or **Extend +15s**.
- **Action (fallback if voice offline):** Click **Take Rest** button manually to navigate cleanly to **`/rest`** and demonstrate **+15s** and **Skip Rest**.
- **Narration:** *"Our rest timer uses authoritative wall-clock timestamps inside the Zustand store and can be driven equally via UI or Gemini Live tool calls (`start_rest`, `extend_rest`, `skip_rest`). Notice how the live voice status stays truthful without blocking manual control."*

### Step 5 — Multi-Exercise Switch (Push-Up or Plank) & Workout Completion Report (`2:15–2:45`)
- **Action:** Return to `/live` -> end current squat set to generate saved session -> inspect **`/reports`** (or completion summary modal) showing **Rep Count, Coaching Feedback History, and Squat Verification status**.
- **Optional Quick Switch (if time):** Briefly select **Forearm Plank** (`timed_hold`) to show hold-seconds UI replacing rep count, or **Push-Up** showing elbow-angle metrics.
- **Narration:** *"Every completed session writes structured metrics and coaching cues locally into `localStorage`, updates per-exercise Personal Records, and never mixes timed-hold plank seconds into repetition totals."*

### Step 6 — Simplified Diagnostics & Responsible Honesty (`2:45–3:00`)
- **Action:** Click **`/diagnostics`** (`Diagnostics` lab) to show clean system telemetry (MediaPipe model status, Voice status, WorkoutContext JSON, and `/diagnostics/dataset` link).
- **Narration:** *"And for engineers or judges, our diagnostics lab exposes live telemetry and our consent-first 12-class ML dataset collector — keeping debug telemetry cleanly separated from the everyday athlete workflow."*

---

## 3. Exact Contingency & Fallback Playbook

| Live Failure Scenario | Immediate Verbal Script | Immediate Recovery Action |
|---|---|---|
| **1. Gemini Live Credentials Fail / Error Banner** | *"Notice our graceful degradation in action: all Gemini credentials failed authorization cleanly with explicit status feedback, while local CV tracking, manual controls, and browser speech synthesis remain 100% live."* | Continue demo using UI buttons + browser `speechSynthesis` spoken cues. Do **not** fumble in `.env` during live pitch. |
| **2. Venue Wi-Fi Drops Completely** | *"Because MediaPipe WASM, Pose Landmarker, Three.js, and our 10 deterministic engines all run locally on this machine, FORMOS works offline for computer vision and 3D coaching."* | Proceed seamlessly with `/exercises` (local catalogue fallback handles ExerciseDB), 3D viewer, `/live` webcam tracking, `/rest`, and `/reports`. |
| **3. Webcam Permission Denied or Camera Occluded** | *"FORMOS enforces explicit camera initialization and gracefully handles tracking loss — notice the safety gate automatically pauses active counting when landmarks drop."* | Demonstrate camera permission error banner + retry button; switch quickly to **Exercises 3D Viewer**, **Reports / History**, **Trainer Memory (`/memory`)**, and **Diagnostics** (or unit-test proof in terminal if permitted). |
| **4. Squat Rep Miscounted in Poor Venue Lighting** | *"In dim lighting, landmark visibility drops below our `0.45` threshold (`minVisibility: 0.45`), which intentionally suppresses unreliable counts rather than faking reps."* | Turn slightly toward brighter light / `45°–90°` profile angle, point out the live visibility/confidence warning badge — turns a quirk into proof of safety gating! |
| **5. Three.js WebGL Context Lost / Slow GPU** | *"Three.js renders inside an error-bounded lazy container so a graphics hiccup never crashes the workout engine."* | Refresh `/exercises` once; if GPU throttled, rely on live `/live` canvas overlay and exercise instruction cards. |
| **6. Judge Asks to See Trained Custom ML Classifier Live** | *"We engineered and parity-tested the 12-class, 118-feature Random Forest pipeline (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`), and intentionally blocked training rather than fabricating results on synthetic clips — let me show you `/diagnostics/dataset` where consented human clips are collected."* | Navigate straight to `/diagnostics/dataset` and show explicit consent gate, 12 class labels, valid/rejected frame counters, and schema validation. |
