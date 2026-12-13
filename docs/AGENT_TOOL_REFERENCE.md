# FORMOS — All 25 Validated Agent Tools & Key Failover Jury Reference

## 1. Why Gemini Cannot Directly Mutate Workout State
Gemini Live (`gemini-3.8-live`) runs purely as an intent & conversation engine behind a WebSocket proxy ([voiceSocket.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/voiceSocket.ts)). When Gemini issues a function call:
1. **Schema Barrier**: [toolSchemas.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/agent/toolSchemas.ts) validates arguments with strict **Zod** schemas (`UNKNOWN_TOOL` / `INVALID_ARGUMENTS` rejected immediately).
2. **Idempotency Barrier**: `VoiceSessionManager` tracks `processedToolIds` (`phase5a.releaseReadiness.test.ts`) so WebSocket reconnects or failover replays never execute a mutating tool twice.
3. **FSM & Hardware Barrier**: [actionExecutor.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/agent/actionExecutor.ts) calls the same shared transition validators (`workoutLifecycle.ts`) as manual UI buttons (e.g., blocking `start_workout` without active camera or modifying targets during active workouts via `WORKOUT_ACTIVE_TARGET_LOCKED`).
4. **Application-Enforced Confirmation Barrier ([confirmationGate.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/features/agent/confirmationGate.ts))**: Sensitive tools require BOTH `user_confirmed=true` AND an actual browser-verified affirmative speech utterance (`"yes"`, `"confirm"`, `"go ahead"`, etc.) or manual click in `GlobalConfirmationBanner` (`30s` single-use TTL). Gemini cannot spoof `user_confirmed=true` on its own.

---

## 2. Complete 25-Tool Registry Matrix (`REGISTERED_TOOL_NAMES` === `FORMOS_FUNCTION_DECLARATIONS`)

| # | Tool Name | Purpose | Zod Input Schema | Conf. Gate? | State Changes & Returned Output | Common Failure Codes |
|---|---|---|---|---|---|---|
| 1 | `start_workout` | Start active tracked set | `{ workout_type?: enum('squat', ...10 IDs), user_confirmed: bool }` | **Yes** | `idle/ready` → `active`; starts timer & session ID | `TRACKING_UNAVAILABLE`, `WORKOUT_ALREADY_ACTIVE`, `CONFIRMATION_REQUIRED` |
| 2 | `pause_workout` | Pause active session cleanly | `{ reason?: string(1..160) }` | No | `active` → `paused`; freezes rep/hold engines | `WORKOUT_NOT_ACTIVE`, `WORKOUT_ALREADY_PAUSED` |
| 3 | `resume_workout` | Resume paused/resting workout | `{ user_confirmed: bool }` | **Yes** | `paused/resting` → `active` (preserving reps/holds) | `WORKOUT_NOT_PAUSED`, `CONFIRMATION_REQUIRED` |
| 4 | `end_workout` | Finish set & persist record once | `{ user_confirmed: bool }` | **Yes** | → `completed` / `incomplete`; saves `localStorage` once | `WORKOUT_NOT_ACTIVE`, `WORKOUT_ALREADY_FINISHED`, `CONFIRMATION_REQUIRED` |
| 5 | `cancel_workout` | Abort set cleanly as cancelled | `{ user_confirmed: bool, reason?: string }` | **Yes** | → `cancelled`; records cancelled status without PR credit | `WORKOUT_NOT_FOUND`, `CONFIRMATION_REQUIRED` |
| 6 | `start_rest_timer` | Start authoritative countdown | `{ seconds?: int(5..600), reason?: string }` | No | `active/paused` → `resting`; sets `restEndsAtMs` | `REST_ALREADY_ACTIVE`, `INVALID_ARGUMENTS` |
| 7 | `extend_rest_timer` | Add seconds to active rest | `{ additional_seconds: int(5..300) }` | No | Extends `restEndsAtMs` & `restTotalSeconds` | `REST_NOT_ACTIVE`, `INVALID_ARGUMENTS` |
| 8 | `skip_rest_timer` | End rest early & resume active | `{}` | No | `resting` → `active`; resumes counting | `REST_NOT_ACTIVE` |
| 9 | `get_workout_status` | Read live exercise-scoped metrics | `{}` | No | Read-only; returns exercise ID, reps or hold `s`, confidence, measurements | None |
| 10 | `get_coaching_verification` | Read Phase 3E tempo SD result | `{}` | No | Read-only; returns baseline vs post SD or `insufficient` status | None |
| 11 | `get_personal_records` | Read exercise-isolated PRs | `{ metric: enum('max_repetitions'\|'best_session'\|'best_squat_depth'\|'longest_hold_sec'), exercise_id?: enum(10) }` | No | Read-only; returns PR strictly from stored completed sessions | `INVALID_ARGUMENTS` |
| 12 | `get_workout_history` | List newest saved sessions | `{ limit: int(1..20) }` | No | Read-only; returns bounded history summary array | `INVALID_ARGUMENTS` |
| 13 | `save_workout_note` | Append note to active/saved set | `{ note: string(1..300), session_id?: string }` | No | Mutates active notes or persisted session note in storage | `WORKOUT_NOT_FOUND`, `PERSISTENCE_FAILED` |
| 14 | `get_latest_workout_recommendation` | Read latest target suggestion | `{}` | No | Read-only; returns latest stored recommendation summary | None |
| 15 | `explain_workout_recommendation` | Read rationale & evidence | `{ recommendation_id?: string }` | No | Read-only; returns rationale, warnings & evidence map | `RECOMMENDATION_NOT_FOUND` |
| 16 | `get_recommendation_analytics` | Fetch accept/dismiss rates | `{}` (async `executeAsync`) | No | Calls `/api/recommendations/analytics` without inventing stats | `ANALYTICS_UNAVAILABLE` |
| 17 | `approve_workout_recommendation` | Apply pending squat target | `{ recommendation_id: string, user_confirmed: bool }` | **Yes** | Updates `targetReps` + `recommendations` storage as `'approved'` (`voice`) | `WORKOUT_ACTIVE_TARGET_LOCKED`, `RECOMMENDATION_ALREADY_RESOLVED`, `RECOMMENDATION_SUPERSEDED`, `CONFIRMATION_REQUIRED` |
| 18 | `dismiss_workout_recommendation` | Dismiss pending recommendation | `{ recommendation_id: string, user_confirmed: bool }` | **Yes** | Marks `'dismissed'` (`voice`); suppresses identical re-prompts | `RECOMMENDATION_NOT_FOUND`, `RECOMMENDATION_ALREADY_RESOLVED`, `CONFIRMATION_REQUIRED` |
| 19 | `get_trainer_memory` | Read confirmed/pending prefs | `{ category?: enum(7), intent?: enum }` | No | Read-only; retrieves intent-filtered preferences | `INVALID_ARGUMENTS` |
| 20 | `save_trainer_preference` | Save validated preference | `{ category: enum(7), value: string\|number\|string[], user_confirmed: bool }` | **Yes** | Persists to `formos.trainer_memory.v1` + updates Zustand revision | `INVALID_ARGUMENTS`, `CONFIRMATION_REQUIRED`, `PERSISTENCE_FAILED` |
| 21 | `delete_trainer_preference` | Delete 1 category or clear all | `{ category?: enum(7), clear_all?: bool, user_confirmed: bool }` | **Yes** | Deletes confirmed record(s) without erasing workout history | `MEMORY_NOT_FOUND`, `CONFIRMATION_REQUIRED` |
| 22 | `list_available_exercises` | Return all 10 FORMOS exercises | `{}` | No | Read-only; lists names, measurement types, orientation & 3D flags | None |
| 23 | `select_exercise` | Switch active exercise & 3D demo | `{ exercise_id: enum(10), user_confirmed?: bool }` | **Only when workout active/paused/resting** | Resets stale snapshot, switches engine & 3D reference | `INVALID_ARGUMENTS`, `CONFIRMATION_REQUIRED` |
| 24 | `get_exercise_instructions` | Read setup, cues & safety notes | `{ exercise_id?: enum(10) }` | No | Read-only; defaults to current exercise if omitted | `INVALID_ARGUMENTS` |
| 25 | `update_hold_target` | Set plank hold target (`10–300s`) | `{ hold_seconds: int(10..300) }` | No | Updates `workout.holdTargetSeconds` when idle/ready | `WORKOUT_ACTIVE_TARGET_LOCKED`, `INVALID_ARGUMENTS` |

---

## 3. Bounded Multi-Key Credential Failover (`GeminiKeyPool`)
- **Configuration**: `GEMINI_API_KEYS` (comma-separated, primary first) + backward-compatible `GEMINI_API_KEY` ([env.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/env.ts)). Keys are opaque indices (`credential #1`, `credential #2`) in logs—never leaked to clients or bundles.
- **Credential-Only Rotation** ([geminiKeyPool.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/geminiKeyPool.ts)): Switches keys strictly on `401`, `403`, `API_KEY_INVALID`, `PERMISSION_DENIED`, or `UNAUTHENTICATED`.
- **Quota & `Retry-After` Respect**: On `429` / `RESOURCE_EXHAUSTED`, respects `Retry-After` headers and **does not rotate keys**—since keys in the same project share quota limits, rotating cannot and should not circumvent quotas.
- **Resilient Fallback**: When all keys fail (`all_credentials_failed`), UI notifies the user cleanly (`"Voice AI is offline; camera exercise tracking and manual workout controls remain active."`) while CV tracking, `speechSynthesis`, timers, and persistence continue unhindered.
