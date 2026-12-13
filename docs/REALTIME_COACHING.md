# FORMOS — Real-Time Visual & Spoken Coaching System (Phase 5C.6)

## 1. Dual Deterministic Coaching Pipeline
- **Bodyweight Squat**: Preserves verified `CoachingDecisionEngine` (`src/engines/coachingEngine.ts`) including tempo CV trends, depth, torso lean, knee-ankle alignment, and rep-tempo verification (`CoachingVerificationEngine`).
- **Multi-Exercise Coaching (`src/engines/multiExerciseCoachingEngine.ts`)**: Consumes normalized `ExerciseEngineSnapshot` candidates (`tracking_lost`, `body_alignment`, `torso_alignment`, `hip_alignment`, `arm_elevation`, `hip_extension`, `incomplete_repetition`) + timed-hold 15s milestones and rep-rhythm reinforcement across all remaining 9 exercises with cooldowns & deduplication.
- Tracking quality warnings are always prioritized over form tweaks when required landmarks lose visibility.

## 2. Spoken Delivery & Honest Fallback (`VoiceCoachingDispatcher` + `browserSpeechService.ts`)
- **Primary Voice Channel**: Active Gemini Live WebSocket session (`sendCue`).
- **Deterministic Offline/Fallback Channel**: Browser Web Speech API (`window.speechSynthesis`, via `speakBrowserUtterance`), enabled automatically when Gemini Live is disconnected or errored while `spokenCoachingEnabled === true`.
- **Lifecycle Tracking**: Accurately updates `spokenDeliveryState` (`queued` -> `playing` -> `completed` | `interrupted` | `failed` | `disabled`) and `deliveryProvider` (`gemini_live` | `browser_speech_synthesis` | `visual_only`) without confusing queuing with playback completion.
- Visual feedback remains independent whenever spoken coaching is disabled.
