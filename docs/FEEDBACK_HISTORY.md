# FORMOS — Persistent Feedback History & Replay (Phase 5C.6)

## 1. Extended Data Model (`coachingTypes.ts` & `workoutStorage.ts`)
Each `CoachingDecisionEvent` / `StoredCoachingEventSummary` carries:
- `id`, `sessionId`, `exerciseId`
- `timestampMs`, `relativeSessionMs`
- `repIndex` (repetition number) or `holdDurationMs`
- `message`, `category`, `severity`, `triggeringMetric` / `measuredValue`
- `visualDeliveryStatus`, `spokenDeliveryStatus`, `spokenDeliveryState`, `deliveryProvider`

Legacy squat sessions missing these fields continue loading seamlessly via `migrateLegacyWorkoutSession()`.

## 2. Timeline & Replay UI (`TrainerFeedbackPanel.tsx` & `WorkoutReportPage.tsx`)
- Renders live prioritized cue highlight + scrollable session timeline.
- Filterable by `category` (`tracking`, `form_correction`, `tempo`, `reinforcement`, `milestone`, `recovery`) and `exerciseId` across all 10 exercises.
- Interactive **Replay** button triggers `speakBrowserUtterance` locally without appending duplicate entries to `coachingHistory` or localStorage.
