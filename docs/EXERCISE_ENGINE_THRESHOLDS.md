# FORMOS — Exercise Engine Heuristic Thresholds & Calibration

> **Important Disclosure**: All joint angles and normalized distance thresholds below are computer-vision engineering heuristics with EMA smoothing, hysteresis, and minimum duration gates—not medical or universal anatomical standards.

| Exercise ID | Start / Baseline State | Peak / Trigger Threshold | Hysteresis Return | Min Cycle / Safety Gate |
|---|---|---|---|---|
| `bodyweight_squat` | Standing knee `>= 155°` | Depth proxy `< 115°` (Moderate/Deep) | Ascend `> 110°` -> Standing | Verified Phase 2 `SquatEngine` constants |
| `push_up` | Extended elbow `>= 150°` | Bottom elbow `<= 105°` | Ascend `> 115°` -> `>= 150°` | `>= 500 ms`; alignment dev warning `> 25°` |
| `forward_lunge` | Bilateral knee `>= 155°` | Lowered min knee `<= 105°` | Ascend `> 118°` -> `>= 155°` | `>= 550 ms`; L/R tagged when delta `>= 8°` |
| `forearm_plank` | Torso horizontal `>= 55°` | Line deviation `<= 25°`, elbow `50°–130°` | Pause hold on deviation | `dt` capped at `<= 500 ms/frame`; tracking loss halts timer |
| `jumping_jack` | Wrist `<= -0.35`, ankle `<= 0.45` | Open: wrist `>= 0.25` & ankle `>= 0.65` | Closing -> closed baseline | `>= 350 ms` min rep cycle |
| `high_knees` | Knee lift `<= -0.45` torso units | Raised lift `>= -0.15` rel hip | Must pass `<= -0.45` before next count | `>= 220 ms` gap between alternating counts |
| `mountain_climber` | Horizontal plank torso `>= 50°` | Knee drive hip angle `<= 105°` | Return hip `>= 145°` | `>= 220 ms` gap; counts L/R drives separately |
| `crunch` | Supine hip angle `>= 115°` | Peak flexion `<= 82°` | Release `> 92°` -> `>= 115°` | `>= 450 ms`; uses hip angle (ignores head bobbing) |
| `glute_bridge` | Floor rest hip angle `<= 125°` | Elevated bridge `>= 158°` | Lowering `< 148°` -> `<= 125°` | `>= 500 ms` full hip extension gate |
| `calf_raise` | Standing baseline `(footY - heelY)/S` | Peak lift delta `>= +0.025` | Return delta `<= +0.008` | `>= 350 ms`; requires ankle/heel/foot visibility `>= 0.45` |
