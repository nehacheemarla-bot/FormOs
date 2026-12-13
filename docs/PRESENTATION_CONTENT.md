# FORMOS — Hackathon Presentation Slide Deck Content (10 Slides)

**Duration:** 5-Minute Team Presentation + 3-Minute Live Demo Reference  
**Rule:** Zero fabricated metrics. Every badge, module, and number matches the repository.

---

## Slide 1 — Title Slide
- **Title:** FORMOS — Voice-First Intelligent Personal Fitness Trainer
- **Subtitle:** Real-time local computer vision, deterministic biomechanics, interactive 3D coaching, and schema-validated Gemini Live intelligence.
- **Visual Recommendation:** Screenshot of the charcoal (`#0F1115`) & electric lime (`#C7F950`) **Overview Dashboard** (`/`) featuring the glowing `TrainerOrb` and quick-start metrics.
- **Timing:** `0:00–0:20` (20 sec)
- **Evaluates:** Presentation Clarity
- **Speaker Notes:** Welcome the judges. Introduce FORMOS as a local-first, voice-interactive personal trainer built for reliable form feedback, not an unverified AI wrapper. Anchor our core motto: *Observe locally, understand deterministically, converse naturally, act safely.*

---

## Slide 2 — The Problem & Target Users
- **Bullets:**
  - Solo home trainees lack real-time biomechanical form feedback.
  - Prerecorded videos cannot observe depth, lean, or incomplete reps.
  - Raw LLM chat interfaces cannot reliably count repetitions or protect workout state.
  - Target users: Self-guided bodyweight exercisers, remote trainees, and form-focused beginners.
- **Visual Recommendation:** Clean 3-column comparison graphic: *Passive Video (0 feedback)* vs *Raw LLM Chatbot (unreliable counts)* vs *FORMOS (local CV + constrained AI)*.
- **Timing:** `0:20–0:50` (30 sec)
- **Evaluates:** Problem Relevance, Real-World Impact
- **Speaker Notes:** Frame the gap cleanly without inventing market percentages: when someone trains alone at home on squats, push-ups, or planks, looking down at a screen breaks posture, and fitness apps that only offer passive timers can't tell a shallow squat from a clean rep.

---

## Slide 3 — Proposed Solution: FORMOS Architecture Overview
- **Bullets:**
  - **Local Perception:** MediaPipe Pose Landmarker (`33` landmarks) runs in-browser (`WASM/WebGL`).
  - **10 Exercise Engines:** Deterministic TypeScript state & hold trackers.
  - **Voice Co-Pilot:** Gemini Live WebSocket proxy (`16 kHz` in / `24 kHz` out) + `25` Zod tools.
  - **Adaptive Intelligence:** Persistent coaching history, `3+3` tempo verification, and 7-category memory.
- **Visual Recommendation:** High-level system block diagram (`Camera -> MediaPipe -> Engine -> Zustand Store -> UI/Coaching <-> VoiceSocket <-> Gemini Live`).
- **Timing:** `0:50–1:25` (35 sec)
- **Evaluates:** Technical Approach, Presentation Clarity
- **Speaker Notes:** Emphasize architectural discipline: webcam frames never leave the browser. Only structured workout telemetry and user audio pass to the Gemini Live proxy when voice mode is enabled.

---

## Slide 4 — Core Innovation: The 7-Stage Closed Loop
- **Bullets:**
  - **Observe:** 33 pose landmarks + visibility confidence gating (`>= 0.45`).
  - **Understand:** Vector dot-product joint angles, EMA smoothing, hysteresis FSMs.
  - **Coach:** Priority-sorted visual & spoken cues with duplicate & cooldown guards.
  - **Measure -> Verify -> Remember -> Adapt:** Rep metrics, `3+3` baseline-vs-post-cue consistency, 7 memory categories, and squat progression suggestions.
- **Visual Recommendation:** Horizontal 7-node chevron/loop diagram in `#C7F950` electric lime (`Observe -> Understand -> Coach -> Measure -> Verify -> Remember -> Adapt`).
- **Timing:** `1:25–2:05` (40 sec)
- **Evaluates:** Innovation, Technical Approach
- **Speaker Notes:** Explain why *"Observe through Adapt"* separates FORMOS from wrappers: deterministic math handles every measurement; AI handles conversational explanation and hands-free commands guarded by `ConfirmationGate` and `WORKOUT_ACTIVE_TARGET_LOCKED`.

---

## Slide 5 — Product Experience: 10 Exercises & Animated 3D Trainer
- **Bullets:**
  - **10 Supported Bodyweight Exercises:** Squat, Push-Up, Forward Lunge, Forearm Plank, Jumping Jack, High Knees, Mountain Climber, Crunch, Glute Bridge, Calf Raise.
  - **Interactive 3D Demonstrator:** Lazy-loaded procedural Three.js skeleton (`Exercise3DViewer`) with camera presets & play/pause/speed controls.
  - **17 Product Routes:** Overview, Planner, AI Trainer, Live Workout, Rest, Verification, Reports, Memory, and Diagnostics.
- **Visual Recommendation:** Side-by-side screenshot of `/exercises` catalogue / `Exercise3DViewer` alongside `/live` skeleton overlay.
- **Timing:** `2:05–2:40` (35 sec)
- **Evaluates:** Real-World Impact, Innovation
- **Speaker Notes:** Highlight that timed holds like **Forearm Plank** use accumulated valid-form seconds rather than fake rep counts, and `ExerciseDB` metadata integrates server-side with automatic offline catalogue fallback.

---

## Slide 6 — Technical Deep Dive: Safe Agentic Control & Audio Resilience
- **Bullets:**
  - **Zero Direct State Mutation:** Gemini outputs function calls -> Zod schema check -> `ConfirmationGate` (`9` gated + `1` conditional) -> `ActionExecutor`.
  - **Bounded Key Failover:** `GeminiKeyPool` switches authorized keys cleanly while respecting `Retry-After`.
  - **Graceful Degradation:** Voice failure never interrupts CV tracking, manual workout buttons, or browser `speechSynthesis` coaching.
- **Visual Recommendation:** Mermaid sequence flow of a voice tool call (`User Audio -> Gemini Live -> Backend Proxy -> Tool Schema + ConfirmationGate -> Zustand Store`).
- **Timing:** `2:40–3:20` (40 sec)
- **Evaluates:** Technical Feasibility, Technical Approach
- **Speaker Notes:** Point out why safety gates exist: if Gemini mishears *"cancel workout"* or *"delete all trainer memory"* mid-set, a 30-second single-use confirmation banner protects user data and workout state.

---

## Slide 7 — Real-Time Coaching, Persistence & Verification
- **Bullets:**
  - **Prioritized Coaching:** Safety & confidence gates override form cues; `2000ms` cooldowns prevent audio spam.
  - **Coaching Verification (Phase 3E):** Compares `3` valid baseline reps vs `3` post-cue reps using mean duration & population SD (*observed variability change*).
  - **Persistent History:** Feedback timeline saved into workout reports + `localStorage` compatibility (`formos.workout_sessions.v1`).
- **Visual Recommendation:** Screenshot of `/coaching/verification` or `/reports` showing saved metrics and coaching feedback log.
- **Timing:** `3:20–3:55` (35 sec)
- **Evaluates:** Innovation, Ethics & Responsible AI
- **Speaker Notes:** Be explicit about scientific honesty: Coaching Verification measures *observed tempo consistency changes* on squats and intentionally declines judgment on insufficient data instead of fabricating accuracy scores.

---

## Slide 8 — Engineering Feasibility, ML Pipeline & Honest Readiness
- **Bullets:**
  - **Automated Verification:** `234` Vitest tests (`28` files), `6` Python tests, TypeScript across `4` configs, clean Vite build (`509.53 kB` entry JS).
  - **Prepared ML Classifier:** 12-class, 118-feature Random Forest pipeline (`LeaveOneGroupOut`, JS/Python parity `<= 1e-5`) built & tested.
  - **Honest Blockers Stated Upfront:** `MODEL_TRAINING_BLOCKED_NO_REAL_DATA` (`0` real clips recorded yet); physical `10`-exercise webcam/mic E2E acceptance remains pending.
- **Visual Recommendation:** Clean 2-column Evidence & Readiness table: *Verified Engineering (234 tests, build, 25 tools)* vs *Pending Physical/Data Milestones (dataset recording, live hardware pass)*.
- **Timing:** `3:55–4:25` (30 sec)
- **Evaluates:** Technical Feasibility, Presentation Clarity
- **Speaker Notes:** Judges respect engineering honesty. Explain that we built `/diagnostics/dataset` with explicit participant consent so real multi-participant training can proceed cleanly without poisoning evaluation with synthetic data.

---

## Slide 9 — Scalability, Business Potential & Responsible AI
- **Bullets:**
  - **Scalable Economics:** Browser-side CV inference removes server video GPU costs.
  - **Extensible Architecture:** Clean `ExerciseTrackingEngine` registry and pluggable storage adapters (`LocalStorage*Adapter` -> future cloud sync).
  - **Privacy & Safety Boundaries:** Zero raw webcam frames stored or uploaded; explicit wellness/fitness scope (non-medical, non-diagnostic).
- **Visual Recommendation:** 3-pillar card layout: *Zero Video Bandwidth* | *Modular Engine Registry* | *Consent-First Local Privacy*.
- **Timing:** `4:25–4:45` (20 sec)
- **Evaluates:** Scalability, Business Potential, Ethics
- **Speaker Notes:** Mention potential freemium consumer coaching or gym-kiosk form literacy licensing in the future, grounded strictly in what the modular architecture supports without claiming unvalidated market figures.

---

## Slide 10 — Conclusion & Live Demo Invitation
- **Bullets:**
  - **Built & Verified Today:** 17 routes, 10 exercise engines, 10 procedural 3D animations, 25 agent tools, 234 passing tests.
  - **Live Demo Next:** Exercise selection & 3D demo -> Live Squat/Push-up/Plank tracking -> Voice timer & fallback resilience -> Workout report.
- **Visual Recommendation:** Minimal dark slide with glowing lime `TrainerOrb` and **Live Demo Routes Ready (`/exercises`, `/live`, `/rest`, `/reports`)**.
- **Timing:** `4:45–5:00` (15 sec)
- **Evaluates:** Presentation Clarity
- **Speaker Notes:** Transition confidently into the 3-minute live demo script (`DEMO_SCRIPT.md`), naming the exact exercises and fallback safeguards ready.
