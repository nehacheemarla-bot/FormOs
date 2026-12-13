# FORMOS — Interactive Animated 3D Exercise Trainer (Phase 5C.5)

## 1. Architecture & Lazy Bundle Loading
- **Lazy Three.js Canvas (`Exercise3DCanvas.tsx` wrapped via `React.lazy` in `Exercise3DViewer.tsx`)**: Dynamically imports `@react-three/fiber`, `@react-three/drei`, and `three` into an isolated Vite chunk (`vendor-three`), keeping initial app startup and landing screens fast.
- **Procedural Articulated Mannequin (`ProceduralHuman3D.tsx` + `exercise3DAnimations.ts`)**:
  - Uses connected skeletal groups (`pelvis -> torso -> head + shoulders/elbows + hips/knees/ankles`) driven by deterministic sinusoidal/keyframe joint curves specific to each of the ten exercises (`squat`, `push_up`, `forward_lunge`, `forearm_plank`, `jumping_jack`, `high_knees`, `mountain_climber`, `crunch`, `glute_bridge`, `calf_raise`).
  - Honest disclosure rendered inside the viewer: *"Illustrative procedural 3D articulated mannequin movement reference; not an external rigged GLB or medically validated biomechanical model."*
- **Interactive Controls & Resource Safety**:
  - Play, Pause, Restart, Loop toggle, 0.5× / 1× / 1.5× speed, Orbit rotate & zoom, Front / Side / Reset camera presets, Expand / Collapse, and Low-Performance mode toggle.
  - DPR capped at `[1, 1.5]`; animation updates pause when `hidden` or browser tab is backgrounded (`visibilitychange`).
  - Falls back cleanly when WebGL is unavailable or Low-Performance mode is active to permitted 2D GIF metadata (`"2D GIF Reference (Not 3D)"`) or structured text steps.
- **Live Split-Screen Integration (`LiveSessionPage.tsx`)**: Combines ~62% webcam/skeleton feed (`lg:col-span-7`) with ~38% interactive 3D trainer (`lg:col-span-5`) on desktop viewports, stacking cleanly on mobile without hiding controls.
