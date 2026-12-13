# FORMOS — Team Presentation Scripts (5-Minute & 2-Minute)

**Team:** 4 Presenters (Roles aligned across Product, CV/Biomechanics, Agentic Voice/AI, and Verification/QA)  
**Target Tempo:** Natural conversational pacing (~130 words/minute)

---

## Part A: 5-Minute 4-Member Team Presentation Script

### Role Assignment
- **Member 1 (Product Lead & Opening/Closing):** Problem, solution vision, UX, business/scalability, conclusion (`0:00–0:55` and `4:25–5:00`)
- **Member 2 (Computer Vision & 3D Lead):** MediaPipe pipeline, 10 deterministic engines, plank vs rep logic, 3D animations (`0:55–2:15`)
- **Member 3 (Agentic AI & Voice Systems Lead):** Gemini Live, 25 Zod tools, `ConfirmationGate`, `GeminiKeyPool`, fallbacks (`2:15–3:25`)
- **Member 4 (Intelligence, ML & QA Lead):** Coaching engine, Phase 3E `3+3` verification, Trainer Memory, ML pipeline status, test evidence (`3:25–4:25`)

---

### Member 1 — Opening, Problem & Vision (`0:00–0:55`)
> *[Slide 1 & Slide 2]*
> "Good afternoon, judges. We're presenting **FORMOS** — a voice-first intelligent personal fitness trainer built to close the feedback gap in solo workouts.
>
> When someone exercises alone at home using prerecorded videos or basic timer apps, nothing watches their movement quality — shallow squats look the same as clean reps, and looking sideways at a phone mid-plank breaks posture. On the other hand, pure LLM chatbots can't inspect joint geometry and easily hallucinate rep counts.
>
> FORMOS solves this by uniting local computer vision, deterministic biomechanical engines, animated 3D demonstrations, and schema-constrained Gemini Live voice coaching inside one privacy-preserving web app. Let me hand over to **[Member 2]** to explain how we observe and measure movement locally."

*Handoff cue:* **"…hand over to [Member 2] to explain how we observe and measure movement locally."**

---

### Member 2 — Computer Vision, 10 Engines & 3D Trainer (`0:55–2:15`)
> *[Slide 3, Slide 4 & Slide 5]*
> "Thanks, **[Member 1]**. Our core architectural rule is simple: **video never leaves the user's device.**
>
> Inside our singleton `AppRuntimeProvider`, MediaPipe Pose Landmarker (`pose_landmarker_lite.task`) runs locally in the browser using WebGL GPU with automatic CPU fallback, extracting `33` pose landmarks per frame. Using `3D` world coordinates when valid — or aspect-ratio-corrected `2D` coordinates — we compute exact joint angles via vector dot-product math, smooth jitter with an exponential moving average, and gate noisy landmarks below `0.45` visibility.
>
> Rather than hardcoding a single movement, we built an `ExerciseEngineRegistry` powering **ten deterministic engines**: Bodyweight Squat, Push-Up, Forward Lunge, Forearm Plank, Jumping Jack, High Knees, Mountain Climber, Crunch, Glute Bridge, and Calf Raise. Nine track cyclical movement states with hysteresis and incomplete-rep rejection, while Forearm Plank measures accumulated valid-alignment hold seconds so resting mid-workout isn't rewarded.
>
> Before and alongside live tracking, users inspect our lazy-loaded procedural **Three.js 3D demonstrator** (`Exercise3DViewer`) across all ten exercises. Next, **[Member 3]** will walk through how Gemini Live turns this biomechanics telemetry into safe, hands-free coaching."

*Handoff cue:* **"Next, [Member 3] will walk through how Gemini Live turns this biomechanics telemetry into safe, hands-free coaching."**

---

### Member 3 — Gemini Live, 25 Agent Tools & Resilience (`2:15–3:25`)
> *[Slide 6]*
> "Thanks, **[Member 2]**. With Gemini Live, we didn't want a fragile AI wrapper — we built a constrained agentic architecture.
>
> Microphone audio streams at `16 kHz` Int16 PCM through a dedicated Node WebSocket proxy to Gemini Live (`gemini-3.8-live`), receiving `24 kHz` spoken coaching back. Every second or on state shifts, `WorkoutContextBridge` injects concise real-time telemetry — current exercise, live reps or hold time, camera readiness, and top trainer preferences.
>
> Critically, Gemini **cannot** directly alter workout state or fabricate rep counts. Every one of our **25 registered agent tools** passes strict Zod validation, `ActionExecutor`, and `ConfirmationGate`. Destructive or disruptive tools — like ending a workout, clearing trainer memory, or switching an active exercise — trigger a single-use, 30-second UI confirmation before executing.
>
> On reliability, our `GeminiKeyPool` provides bounded credential failover on authorization errors while respecting `Retry-After` headers. And if Gemini or the internet drops completely, computer vision tracking, manual controls, and browser `speechSynthesis` coaching keep working offline. Over to **[Member 4]** on verification, memory, and engineering readiness."

*Handoff cue:* **"Over to [Member 4] on verification, memory, and engineering readiness."**

---

### Member 4 — Coaching Verification, Memory, ML Status & QA (`3:25–4:25`)
> *[Slide 7 & Slide 8]*
> "Thanks, **[Member 3]**. Beyond live cues, FORMOS answers a tough coaching question: *did a cue measurably change consistency?*
>
> Our Phase 3E `CoachingVerificationEngine` records `3` valid baseline squats before a cue and `3` subsequent reps afterward, reporting mean duration and population standard deviation as an *observed variability change* — declining to score whenever fewer than three clean reps exist on either side.
>
> Across sessions, persistent feedback history feeds workout reports, exercise-specific personal records, squat progression recommendations locked during active sets (`WORKOUT_ACTIVE_TARGET_LOCKED`), and `7` confirmed Trainer Memory categories stored cleanly in `localStorage`.
>
> On ML: we engineered a complete `12`-class, `118`-feature Random Forest classification and inference parity pipeline (`6/6` Python tests passing), plus a consent-first `/diagnostics/dataset` collector. To be completely transparent with the jury: our classifier training is intentionally blocked (`MODEL_TRAINING_BLOCKED_NO_REAL_DATA`) because zero genuine human recordings exist yet, and we refused to fabricate accuracy on fake data. Across the codebase, **234 automated Vitest tests across 28 test files**, four TypeScript configurations, and our production Vite bundle (`509.53 kB` main chunk) pass, while physical webcam/mic acceptance across all 10 exercises remains pending. Back to **[Member 1]** to wrap up."

*Handoff cue:* **"Back to [Member 1] to wrap up."**

---

### Member 1 — Business, Ethics, Summary & Demo Transition (`4:25–5:00`)
> *[Slide 9 & Slide 10]*
> "Thanks, **[Member 4]**. Because all pose inference runs inside the user's browser, FORMOS scales with zero cloud video GPU bandwidth, keeps camera pixels private on the user's machine, and frames every metric clearly as wellness coaching — never medical diagnosis.
>
> In summary, FORMOS unites 17 product routes, 10 deterministic exercise engines, 10 3D animations, 25 schema-validated agent tools, and 234 automated tests into one working platform. We'd now love to show you FORMOS live in action."

---

## Part B: 2-Minute Emergency Solo/Fast Pitch Script

> "Solo home workouts fail without real-time feedback, and passive fitness apps or raw LLM chatbots can't measure joint angles or enforce clean rep quality.
>
> **FORMOS** is a local-first, voice-interactive personal trainer built around a deterministic biomechanical core plus constrained AI. Inside the browser, MediaPipe Pose Landmarker extracts 33 landmarks locally — no video frames ever leave the user's machine. Those landmarks drive **ten exercise-specific engines** — covering squats, push-ups, lunges, timed-hold forearm planks, jumping jacks, high knees, mountain climbers, crunches, glute bridges, and calf raises — using vector dot-product angles, EMA smoothing, hysteresis, and incomplete-rep rejection.
>
> Before and during training, users preview **10 procedural Three.js 3D demonstrations** and talk hands-free with **Gemini Live** over our Node WebSocket proxy. Gemini reads live workout telemetry and can invoke **25 Zod-validated agent tools**, with `ConfirmationGate` protecting high-impact actions like cancelling workouts or clearing the `7`-category local Trainer Memory. If voice or API keys go offline, computer vision, manual controls, and browser `speechSynthesis` coaching continue uninterrupted.
>
> Post-set, FORMOS logs structured reports, checks `3+3` squat tempo variability, updates per-exercise personal records, and exposes a consent-first ML dataset pipeline (`12` classes, `118` features) ready for real participant data. Backed by **234 passing Vitest tests**, **6 Python ML tests**, and clean TypeScript builds — with hardware acceptance and dataset recording openly marked pending — FORMOS demonstrates disciplined, privacy-first fitness engineering. Let's jump into the live demo."
