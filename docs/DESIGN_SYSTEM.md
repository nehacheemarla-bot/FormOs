# FORMOS — Product Design System (Stitch Alignment)

> **Source of Truth**: Extracted from [`design-reference/stitch-export/formos_design_system.md`](../design-reference/stitch-export/formos_design_system.md) and verified across all 16 HTML screen exports (`design-reference/stitch-export/*/code.html`).
>
> **Note on Missing Sub-Assets**: The external `@components/*.html` sticker-sheet files referenced in `formos_design_system.md` are not present locally; inline component patterns in the 16 `code.html` exports serve as the concrete markup reference.

---

## 1. Brand Identity & Design Principles

- **Wordmark**: `formos.` (always lowercase in brand headers)
- **Tagline**: *Your form. Your progress. Your trainer.*
- **Visual Direction**: **Athletic Conversational Intelligence** — dark-first obsidian surfaces, subtle `1px` tonal borders, generous negative space, crisp typographic hierarchy, and restrained Electric Lime (`#C7F950`) reserved exclusively for primary CTAs, active workout indicators, personal records, and the AI trainer orb.
- **Anti-Patterns to Avoid**: Heavy drop shadows, neon outer glows, unnecessary glassmorphism, fake charts/stats, distracting decorative animations during workouts, and generic AI robot illustrations.

---

## 2. Design Tokens (Tailwind v4 `@theme` — Implemented in Phase 4B)

Implemented in `src/index.css` (`@theme` tokens) and `index.html` (`Space Grotesk` and `Manrope` fonts with safe system fallbacks), replacing the Phase 0 dark-navy defaults (`#0b1120`) while keeping `Phase0StatusView` readable under `/diagnostics`.

### Color Palette

| Token | Hex | Semantic Usage |
|---|---|---|
| `--color-surface` | `#101110` | Primary application canvas background |
| `--color-surface-container-low` | `#171917` | Sidebar, secondary surfaces, subtle grouped containers |
| `--color-surface-container` | `#1C1E1C` | Elevated cards and interactive panels |
| `--color-surface-container-high` | `#232623` | Hover states, active pills, emphasized sub-surfaces |
| `--color-primary` | `#C7F950` | Electric Lime primary CTAs, active workout states, PR badges, orb core |
| `--color-on-primary` | `#101110` | High-contrast text/icons on primary `#C7F950` controls |
| `--color-primary-container` | `#263500` | Muted lime tint container (badges, subtle active accents) |
| `--color-on-primary-container` | `#D8FF7F` | Text/icons inside `primary-container` |
| `--color-on-surface` | `#F5F5F5` | Primary headings and body copy |
| `--color-on-surface-variant` | `#A3A7A0` | Secondary copy, subtitles, metadata labels |
| `--color-muted` | `#858985` | Tertiary hints, timestamps, disabled text |
| `--color-outline` | `#2C302C` | `1px` structural card and button borders |
| `--color-outline-variant` | `#222522` | Hairline dividers inside cards |
| `--color-success` | `#56D69A` | Verified completion, valid reps, target achieved |
| `--color-warning` | `#F5B84B` | Coaching cautions, low-confidence warnings, pending confirmations |
| `--color-error` | `#FF6464` | Tracking loss, disconnection, validation/execution errors |

*Consistency Check*: All 16 Stitch `code.html` files use this exact palette with zero conflicting color hexes.

### Typography & Numerals

- **Headings & Prominent Metrics**: `Space Grotesk` (weights `500`, `600`, `700`; avoid heavy `800`/`900` weights)
- **Body, Labels & Controls**: `Manrope` (weights `400`, `500`, `600`)
- **Tabular Numerals (`font-variant-numeric: tabular-nums`)**: Mandatory on all timers, rep counts, knee angles, tempo durations, SD values, and record counts so numbers never jitter mid-set.
- **Iconography Resolution**: Stitch HTML references Google `Material Symbols Outlined` via CDN, while `package.json` bundles `lucide-react@^1.89.0`. Phase 4B maps all icons to `lucide-react` components to avoid external font-network dependency and icon flash.

### Spacing, Radii, Elevation & Motion

- **Spacing Scale**: Strict 8-point grid (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px`); desktop app shell uses a `240px` left sidebar (`1280px+`) collapsing cleanly during active `Live Session` mode.
- **Border Radii**: `sm: 8px`, `DEFAULT/md: 12px`, `lg: 16px`, `xl: 20px`, `full: 9999px` (pills, orb, primary voice CTA).
- **Elevation**: Tonal stepping (`#101110` → `#171917` → `#1C1E1C`) + `1px solid #2C302C` borders; no drop shadows.
- **Motion & Accessibility**:
  - Interactive transitions: `120ms ease-out` (`transform`, `opacity`, color only).
  - Surface entry: `240ms cubic-bezier(0.2, 0, 0, 1)`.
  - Orb pulse: `2400ms ease-in-out`.
  - Mandatory `@media (prefers-reduced-motion: reduce)` downgrade to subtle opacity transitions.
  - High-contrast focus ring (`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`).

---

## 3. Component Inventory (Target Design System for Phase 4B+)

| Component | Target Layer | Reuses Existing / Source | Key Requirements |
|---|---|---|---|
| `Button`, `IconButton` | `components/ui/` | New (replaces ad-hoc Tailwind buttons) | Variants: `primary` (`#C7F950`), `secondary` (`#1C1E1C` + `#2C302C`), `ghost`, `danger` (`#FF6464`); `min-h-11` hit targets in workout screens |
| `Card` | `components/ui/` | New | Tonal tiers (`low`, `default`, `high`), `16px`/`20px` radius, `1px` border |
| `Input`, `Select`, `Tabs`, `Badge` | `components/ui/` | New | Bound strictly to semantic status tones & category schemas |
| `Modal`, `ConfirmationDialog`, `Toast` | `components/ui/` | New; binds `ConfirmationGate` | Surfaces `pendingConfirmation` (voice + manual grant/cancel) consistently anywhere in app |
| `EmptyState`, `ErrorState`, `SkeletonLoader` | `components/ui/` | New | Explicit unavailable/empty messaging instead of fabricated placeholders |
| `MetricCard` | `components/ui/` | New | `Space Grotesk` + `tabular-nums` for reps, tempo, SD, PRs |
| `NavigationItem`, `StatusIndicator` | `components/ui/` | New | Sidebar links + live camera/voice/backend status dots |
| `TrainerOrb` | `components/voice/` | New (backed by `voiceStatus` + `agentActivity`) | Strictly reflects real connection/mic/playback/tool-execution states |
| `VoiceControlBar` | `components/voice/` | Uses `VoiceRuntimeContext` | Connect, disconnect, reconnect, pending confirmation inline controls |
| `TranscriptMessage` | `components/voice/` | Backed by `voiceTranscript` | Distinguishes user speech vs assistant speech; omits fake text box unless protocol added |
| `CameraViewport`, `SkeletonOverlay` | `components/fitness/` | Extracted from `CameraPosePanel` + `poseRenderer.ts` | Attaches to single root `MediaStream` + `usePoseTracking` without resetting engine on route change |
| `RepCounter`, `RestTimer` | `components/fitness/` | Backed by `squatSnapshot` + root rest timer | Tabular numerals; rest timer displays `(pref)` vs explicit override cleanly |
| `CoachingCard` | `components/fitness/` | Backed by `coachingLatestEvent` + `coachingHistory` | Shows severity, message, spoken delivery status (`visual_presented` / `voice_*`) |
| `RecommendationCard` | `components/fitness/` | Extracted from `TrainingProfileView` | Shows category, confidence, `Approve` / `Dismiss`, `WORKOUT_ACTIVE_TARGET_LOCKED` notice |
| `VerificationCard` | `components/fitness/` | Reuses `CoachingVerificationView` | Real before/after tempo metrics + isolated synthetic preview opt-in |
| `PreferenceCard` | `components/fitness/` | Reuses `TrainerMemoryView` | 7 categories, confirmation gates, provenance tags, delete/clear controls |
| `WorkoutActionCard`, `SessionHistoryCard` | `components/fitness/` | Uses `workoutLifecycleActions` + `StoredWorkoutSession` | Real completion status (`completed`/`incomplete`/`cancelled`), notes, rep/tempo metrics |
