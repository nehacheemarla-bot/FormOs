# FORMOS — Exercise Registry Specification (10 Exercises)

| # | Internal ID | Display Name | Measurement | Primary Targets | Equipment | Recommended Camera | Auto Tracking (5C.1) | Classifier (5C.1) |
|---|---|---|---|---|---|---|---|---|
| 1 | `bodyweight_squat` | Bodyweight Squat | `repetitions` | Quadriceps, Gluteus maximus | bodyweight | `side_or_45_deg` | **Implemented** (`SquatEngine`) | Planned (5C.3) |
| 2 | `push_up` | Push-Up | `repetitions` | Pectoralis major, Triceps brachii | bodyweight | `side_profile` | Planned (5C.4) | Planned (5C.3) |
| 3 | `forward_lunge` | Forward Lunge | `repetitions` | Quadriceps, Gluteus maximus | bodyweight | `side_or_45_deg` | Planned (5C.4) | Planned (5C.3) |
| 4 | `forearm_plank` | Forearm Plank | `timed_hold` | Transverse abdominis, Rectus abdominis | bodyweight | `side_profile` | Planned (5C.4) | Planned (5C.3) |
| 5 | `jumping_jack` | Jumping Jack | `repetitions` | Deltoids, Calves, Hip abductors | bodyweight | `front_facing` | Planned (5C.4) | Planned (5C.3) |
| 6 | `high_knees` | High Knees | `repetitions` | Hip flexors, Quadriceps, Calves | bodyweight | `front_or_45_deg` | Planned (5C.4) | Planned (5C.3) |
| 7 | `mountain_climber` | Mountain Climber | `repetitions` | Rectus abdominis, Hip flexors | bodyweight | `side_profile` | Planned (5C.4) | Planned (5C.3) |
| 8 | `crunch` | Crunch | `repetitions` | Rectus abdominis | bodyweight | `side_profile` | Planned (5C.4) | Planned (5C.3) |
| 9 | `glute_bridge` | Glute Bridge | `repetitions` | Gluteus maximus, Hamstrings | bodyweight | `side_profile` | Planned (5C.4) | Planned (5C.3) |
| 10 | `calf_raise` | Calf Raise | `repetitions` | Gastrocnemius, Soleus | bodyweight | `side_or_45_deg` | Planned (5C.4) | Planned (5C.3) |

All external `exerciseDBId` values stay `null` locally until dynamically matched cleanly via `ExerciseDbService`, preventing fabricated external IDs.
