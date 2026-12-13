# FORMOS — Comprehensive Ten-Exercise Engine & Biomechanical Threshold Reference

All ten exercise tracking engines implement the shared deterministic `ExerciseTrackingEngine` interface ([exerciseEngineTypes.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/exerciseEngineTypes.ts)) and are registered inside [exerciseEngineRegistry.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/exerciseEngineRegistry.ts). Every threshold below is extracted directly from source code and reflects engineering heuristics, **not** clinical/medical standards.

---

## Summary Comparison Table

| # | Exercise ID | Measurement | Orientation | Key Landmarks | Min Vis. | Primary Signal & Thresholds | States |
|---|---|---|---|---|---|---|---|
| 1 | `bodyweight_squat` | Repetitions | `side_or_45_deg` | Hip, Knee, Ankle, Shoulder (`11,12,23–28`) | `0.45` | Knee angle: stand `>=160°`, descend `<150°`, bottom `<=120°`, hyst `8°`, rep `>=700ms` | `idle`, `standing`, `descending`, `bottom`, `ascending`, `rep_completed` |
| 2 | `push_up` | Repetitions | `side_profile` | Shoulder, Elbow, Wrist, Hip, Ankle (`11–16,23–28`) | `0.45` | Elbow angle: ext `>=150°`, desc `<140°`, bottom `<=105°`, asc `>115°`, rep `>=500ms`, line dev `<=25°` | `idle`, `ready`, `extended`, `descending`, `bottom`, `ascending` |
| 3 | `forward_lunge` | Repetitions (L/R) | `side_or_45_deg` | Hip, Knee, Ankle, Shoulder (`11,12,23–28`) | `0.45` | `min(L,R knee)`: stand `>=155°`, desc `<142°`, lower `<=105°`, asc `>118°`, rep `>=550ms`, side diff `>=8°` | `idle`, `ready`, `standing`, `descending`, `lowered`, `ascending` |
| 4 | `forearm_plank` | **Timed Hold** (`ms`) | `side_profile` | Shoulder, Elbow, Wrist, Hip, Ankle (`11–16,23–28`) | `0.45` | Torso horiz `>=55°`, shoulder-hip-ankle dev `<=25°`, elbow `[50°,130°]`, step cap `<=500ms` | `idle`, `ready`, `alignment_deviation`, `valid_hold` |
| 5 | `jumping_jack` | Repetitions | `front_facing` | Shoulder, Wrist, Hip, Ankle (`11,12,15,16,23,24,27,28`) | `0.45` | Normalized by torso scale: wrist elev open `>=0.25`/closed `<=-0.35`; ankle spread `>=0.65`/`<=0.45`, rep `>=350ms` | `idle`, `ready`, `closed`, `opening`, `open`, `closing` |
| 6 | `high_knees` | Repetitions (L/R) | `front_or_45_deg` | Shoulder, Hip, Knee (`11,12,23–26`) | `0.45` | Normalized knee lift `(hipY - kneeY)/torsoScale`: raised `>=-0.15`, neutral `<=-0.45`, gap `>=220ms` | `idle`, `ready`, `knee_drive` |
| 7 | `mountain_climber` | Repetitions (L/R) | `side_profile` | Shoulder, Hip, Knee (`11,12,23–26`) | `0.45` | Torso horiz `>=50°`; hip flexion driven `<=105°`, extended return `>=145°`, gap `>=220ms` | `idle`, `ready`, active alternating drive |
| 8 | `crunch` | Repetitions | `side_profile` | Shoulder, Hip, Knee (`11,12,23–26`) | `0.45` | Hip angle (ignores nose): rest `>=115°`, flex `<105°`, peak `<=82°`, release `>92°`, rep `>=450ms` | `idle`, `ready`, `resting_supine`, `flexing`, `peak_crunch`, `lowering` |
| 9 | `glute_bridge` | Repetitions | `side_profile` | Shoulder, Hip, Knee (`11,12,23–26`) | `0.45` | Hip extension: lower `<=125°`, lift `>134°`, elevated `>=158°`, exit `<148°`, rep `>=500ms` | `idle`, `ready`, `lowered`, `lifting`, `elevated`, `lowering` |
| 10 | `calf_raise` | Repetitions | `side_or_45_deg` | Ankle, Heel, Foot Index (`11,12,23,24,27–32`) | `0.45` | Baseline heel delta `(footIndexY - heelY)/torsoScale`: enter `>=+0.015`, peak `>=+0.025`, return `<=+0.008`, rep `>=350ms` | `idle`, `insufficient_foot_visibility`, `lowered`, `raising`, `raised`, `lowering` |

---

## Why Forearm Plank Tracking Fundamentally Differs From Repetition Counting
Repetition engines wait for cyclic kinematic extrema (`starting posture → concentric/eccentric inflection → hysteresis return → minRepDurationMs`) before crediting `validReps += 1`. **Forearm Plank** has no cyclic rep completion: a participant sustains a stationary isometric posture.
In [plankEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/plankEngine.ts):
1. Each frame evaluates three simultaneous posture gates: horizontal torso inclination `>= 55°`, shoulder–hip–ankle alignment deviation `<= 25°`, and forearm elbow angle in `[50°, 130°]`.
2. **Only when all three gates hold** does `holdDurationMs` advance by `dt = min(500ms, frame.timestampMs - lastValidHoldTimestampMs)`.
3. If hips sag/pike (`alignmentDev > 25°`), tracking drops (`handleTrackingLoss`), or workout state pauses/rests, `lastValidHoldTimestampMs` resets to `null` and `holdDurationMs` stops advancing cleanly—preserving previously earned hold time without adding phantom seconds.
4. Backend analysis ([trainingProfileAnalyzer.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/server/trainingProfileAnalyzer.ts)) and Personal Records ([workoutStorage.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/services/workoutStorage.ts)) aggregate `validHoldDurationMs` and `longest_hold_sec` independently so hold seconds are **never mixed with repetition totals**.

---

## Individual Exercise Technical Profiles

### 1. Bodyweight Squat (`bodyweight_squat`)
- **Files**: [squatEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/squatEngine.ts), [squatTypes.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/squatTypes.ts), [squatAnalysis.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/squatAnalysis.ts), Adapter in [exerciseEngineRegistry.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/exerciseEngineRegistry.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Hips `23,24`, Knees `25,26`, Ankles `27,28` (`side_or_45_deg`).
- **Algorithm & Thresholds**: Composite EMA knee angle (`alpha = 0.35`, world_3d preferred, aspect-corrected image_2d fallback). Standing calibration requires `3` frames `>= 160°`. Descent `< 150°`, bottom `<= 120°`, bottom exit `> 128°` (`8°` hysteresis), min rep `700 ms`, cooldown `500 ms`. Depth bands (`squatAnalysis.ts`): Deep `<= 85°`, Moderate `<= 105°`, Shallow `<= 120°` (+ image hip displacement `>= 0.04`).
- **Coaching Rules**: `excessive_torso_lean` (`> 42°`), `left_right_asymmetry` (`> 15°`), `knee_alignment_deviation` (ratio `< 0.78` or offset `> 0.45`), `incomplete_depth`, tempo CV cues, `2000 ms` feedback cooldown.
- **Limitations & Tests**: Side-only occlusion can distort `knee_alignment` in 2D fallback; thresholds are heuristics. Tested in `tests/phase2.squat.test.ts` (`12` tests), `tests/phase5c1`, `tests/phase5c8`.

### 2. Push-Up (`push_up`)
- **Files**: [pushUpEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/pushUpEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Elbows `13,14`, Wrists `15,16`, Hips `23,24`, Ankles `27,28` (`side_profile`).
- **Algorithm & Thresholds**: Bilateral smoothed elbow angle (`alpha = 0.38`) + `computeBodyLineDeviationDeg`. `EXTENDED_ANGLE_DEG = 150`, `DESCEND_ENTER_DEG = 140`, `BOTTOM_ANGLE_DEG = 105`, `ASCEND_EXIT_DEG = 115`, `MIN_REP_DURATION_MS = 500`, `MAX_ALIGNMENT_DEVIATION_DEG = 25`.
- **Feedback Rules**: `body_alignment` warning when shoulder-hip-ankle line deviates `> 25°`, plus incomplete-depth candidate when extending without passing `105°`.
- **Limitations & Tests**: Front-facing camera view compresses elbow Z depth when `worldLandmarks` are noisy; side view recommended. Tested in `tests/phase5c3_6`, `phase5c7`, `phase5c8`.

### 3. Forward Lunge (`forward_lunge`)
- **Files**: [lungeEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/lungeEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Hips `23,24`, Knees `25,26`, Ankles `27,28` (`side_or_45_deg`).
- **Algorithm & Thresholds**: Smooths `min(leftKnee, rightKnee)` (`alpha = 0.35`). `STANDING_ANGLE_DEG = 155`, `DESCEND_ENTER_DEG = 142`, `LOWERED_ANGLE_DEG = 105`, `ASCEND_EXIT_DEG = 118`, `MIN_REP_DURATION_MS = 550`. Attributes `leftReps` vs `rightReps` when side difference `>= 8°`.
- **Feedback Rules**: `torso_alignment` warning if upright inclination `> 35°`; incomplete lunge warning if standing without `<= 105°`.
- **Limitations & Tests**: Rapid bilateral jumping switch without upright standing return can be missed. Tested in `tests/phase5c3_6`, `phase5c8`.

### 4. Forearm Plank (`forearm_plank`)
- **Files**: [plankEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/plankEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Elbows `13,14`, Wrists `15,16`, Hips `23,24`, Ankles `27,28` (`side_profile`).
- **Algorithm & Thresholds**: Isometric gate `MIN_TORSO_HORIZONTAL_DEG = 55`, `MAX_ALIGNMENT_DEVIATION_DEG = 25`, `MIN_ELBOW_DEG = 50`, `MAX_ELBOW_DEG = 130`, `MAX_FRAME_STEP_MS = 500`. Accumulates `holdDurationMs`.
- **Feedback Rules**: `hip_alignment` warning (`alignment_deviation` state) when hips sag or pike past `25°`, pausing hold accrual until aligned.
- **Limitations & Tests**: Requires full-body side view from head to ankles on mat. Tested in `tests/phase5c3_6`, `phase5c7`, `phase5c8`.

### 5. Jumping Jack (`jumping_jack`)
- **Files**: [jumpingJackEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/jumpingJackEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Wrists `15,16`, Hips `23,24`, Ankles `27,28` (`front_facing`).
- **Algorithm & Thresholds**: Torso-scale normalized image metrics (`alpha = 0.45`): `OPEN_WRIST_ELEVATION >= 0.25`, `CLOSED_WRIST_ELEVATION <= -0.35`, `OPEN_ANKLE_SPREAD >= 0.65`, `CLOSED_ANKLE_SPREAD <= 0.45`, `MIN_REP_DURATION_MS = 350`.
- **Feedback Rules**: `arm_elevation` candidate if closing without full overhead + leg spread; incomplete cycle counted safely.
- **Limitations & Tests**: Arms raised out of vertical camera frustum can lower wrist landmark visibility. Tested in `tests/phase5c3_6`, `phase5c8`.

### 6. High Knees (`high_knees`)
- **Files**: [highKneesEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/highKneesEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Hips `23,24`, Knees `25,26` (`front_or_45_deg`).
- **Algorithm & Thresholds**: Independent bilateral phase tracking (`leftPhase`/`rightPhase` in `neutral | raised`), `alpha = 0.5` EMA over `(hipY - kneeY)/torsoScale`. `RAISED_LIFT_NORM = -0.15`, `NEUTRAL_LIFT_NORM = -0.45`, `MIN_REP_GAP_MS = 220`. Requires leg return to neutral before next credit.
- **Feedback Rules**: Tracking loss alert on occluded hips/knees.
- **Limitations & Tests**: Very high cadence (`>4.5 Hz`) on low-FPS (`<15 FPS`) webcams can skip peak frames. Tested in `tests/phase5c3_6`, `phase5c8`.

### 7. Mountain Climber (`mountain_climber`)
- **Files**: [mountainClimberEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/mountainClimberEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Hips `23,24`, Knees `25,26` (`side_profile`).
- **Algorithm & Thresholds**: Requires plank torso posture (`MIN_TORSO_HORIZONTAL_DEG = 50°`) before counting alternating hip flexion (`DRIVEN_HIP_ANGLE_DEG <= 105°`, `EXTENDED_HIP_ANGLE_DEG >= 145°`, `MIN_REP_GAP_MS = 220`, EMA `0.45`).
- **Feedback Rules**: `torso_alignment` warning if hips rise above `50°` horizontal inclination threshold.
- **Limitations & Tests**: Opposite-side knee furthest from side camera may momentarily occlude under dark clothing. Tested in `tests/phase5c3_6`, `phase5c8`.

### 8. Crunch (`crunch`)
- **Files**: [crunchEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/crunchEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Hips `23,24`, Knees `25,26` (`side_profile`).
- **Algorithm & Thresholds**: Tracks **strictly shoulder–hip–knee torso flexion** (`alpha = 0.35`) and **ignores `NOSE`/head landmarks** so neck/head nodding never credits false crunches. `RESTING_HIP_ANGLE_DEG = 115`, `FLEX_ENTER_DEG = 105`, `PEAK_CRUNCH_DEG = 82`, `RELEASE_EXIT_DEG = 92`, `MIN_REP_DURATION_MS = 450`.
- **Feedback Rules**: `incomplete_repetition` warning when torso lowers without reaching `<= 82°`.
- **Limitations & Tests**: Floor mat contrast with clothing should stay clear for hip detection. Tested in `tests/phase5c3_6`, `phase5c8`.

### 9. Glute Bridge (`glute_bridge`)
- **Files**: [gluteBridgeEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/gluteBridgeEngine.ts)
- **Landmarks & Orientation**: Shoulders `11,12`, Hips `23,24`, Knees `25,26` (`side_profile`).
- **Algorithm & Thresholds**: Supine shoulder–hip–knee extension (`alpha = 0.35`). `LOWERED_HIP_ANGLE_DEG = 125`, `LIFT_ENTER_DEG = 134`, `ELEVATED_BRIDGE_DEG = 158`, `LOWER_EXIT_DEG = 148`, `MIN_REP_DURATION_MS = 500`.
- **Feedback Rules**: `hip_extension` cue when hips return to floor below `158°`.
- **Limitations & Tests**: Side-on camera height near floor level gives clearest hip extension arc. Tested in `tests/phase5c3_6`, `phase5c8`.

### 10. Calf Raise (`calf_raise`)
- **Files**: [calfRaiseEngine.ts](file:///c:/Users/NEHA%20CHEEMARLA/OneDrive/Desktop/FormOSv1/FormOsv1/src/engines/calfRaiseEngine.ts)
- **Landmarks & Orientation**: Ankles `27,28`, Heels `29,30`, Foot Index `31,32` (`side_or_45_deg`).
- **Algorithm & Thresholds**: Strictly verifies ankle, heel, and toe visibility `>= 0.45` (`insufficient_foot_visibility` if feet are cropped—never fabricates reps from partial shins). Self-calibrates standing baseline `(footIndexY - heelY)/torsoScale` and smooths elevation delta (`alpha = 0.45`): `RAISE_ENTER_DELTA = +0.015`, `PEAK_RAISE_DELTA = +0.025`, `LOWER_RETURN_DELTA = +0.008`, `MIN_REP_DURATION_MS = 350`.
- **Feedback Rules**: Explicit `tracking_lost` framing prompt `"Step back slightly so heels and toes remain clearly visible in camera frame."` when lower feet exit view.
- **Limitations & Tests**: Small vertical pixel delta (`0.025` torso units) requires whole-body camera distance cleanly capturing shoes/feet. Tested in `tests/phase5c3_6`, `phase5c8`.
