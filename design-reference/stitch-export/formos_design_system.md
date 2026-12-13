---
name: "FORMOS — Athletic Conversational Intelligence"
description: "A dark, high-contrast athletic design system pairing deep obsidian surfaces and selective electric lime energy with Space Grotesk and Manrope typography for voice-first AI personal training."
---

## Overview

FORMOS embodies **Athletic Conversational Intelligence**—a calm, focused, and deeply personal fitness technology experience that feels like working with an attentive human coach rather than operating a software dashboard. Built for everyday athletes and committed movers training at home or in the gym, the interface balances editorial clarity with real-time computer vision and voice interaction.

The visual language relies on deep charcoal surfaces, generous negative space, crisp typographic hierarchy, and restrained **Electric Lime** (`#C7F950`) accents reserved exclusively for primary actions, active workout states, personal achievements, and the FORMOS intelligence orb.

## Colors

FORMOS uses a dark-first palette anchored by deep obsidian neutrals (`#101110`, `#171917`, `#1C1E1C`) to eliminate harsh glare during low-light training sessions and let camera feeds, skeletal landmarks, and the intelligence orb stand out naturally.

- **Primary (`#C7F950`)**: Electric Lime—used selectively for primary CTAs, active workout indicators, personal records, and the AI trainer's signature orb. Paired with `#101110` text (`on-primary`) for crisp legibility.
- **Surfaces (`#101110` → `#171917` → `#1C1E1C`)**: Three tonal surface tiers create subtle structural depth without heavy shadows or glowing borders.
- **Text Hierarchy (`#F5F5F5`, `#A3A7A0`, `#858985`)**: Off-white primary text prevents halation against dark backgrounds, supported by sage-gray secondary and muted tones.
- **Semantic States (`#56D69A`, `#F5B84B`, `#FF6464`)**: Reserved strictly for verified form/completion, coaching cautions, and error/reconnection states.

```yaml
colors:
  primary: "#C7F950"
  on-primary: "#101110"
  primary-container: "#263500"
  on-primary-container: "#D8FF7F"
  surface: "#101110"
  surface-container-low: "#171917"
  surface-container: "#1C1E1C"
  surface-container-high: "#232623"
  on-surface: "#F5F5F5"
  on-surface-variant: "#A3A7A0"
  muted: "#858985"
  outline: "#2C302C"
  outline-variant: "#222522"
  success: "#56D69A"
  on-success: "#101110"
  warning: "#F5B84B"
  on-warning: "#101110"
  error: "#FF6464"
  on-error: "#101110"
```

## Typography

FORMOS pairs **Space Grotesk** for expressive editorial headings and tabular performance metrics with **Manrope** for readable body copy, labels, and interface controls. Headings favor medium (`500`) and semibold (`600`) weights over heavy bolding to maintain an athletic, refined tone. All workout timers, repetition counters, and measurements use `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Space Grotesk"
    fontSize: 56px
    fontWeight: 500
    lineHeight: 62px
    letterSpacing: -1.5px
  display-lg-mobile:
    fontFamily: "Space Grotesk"
    fontSize: 32px
    fontWeight: 500
    lineHeight: 38px
    letterSpacing: -0.75px
  display-md:
    fontFamily: "Space Grotesk"
    fontSize: 44px
    fontWeight: 500
    lineHeight: 50px
    letterSpacing: -1px
  display-md-mobile:
    fontFamily: "Space Grotesk"
    fontSize: 30px
    fontWeight: 500
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Space Grotesk"
    fontSize: 36px
    fontWeight: 500
    lineHeight: 42px
    letterSpacing: -0.75px
  headline-lg-mobile:
    fontFamily: "Space Grotesk"
    fontSize: 28px
    fontWeight: 500
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Space Grotesk"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-sm:
    fontFamily: "Space Grotesk"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.25px
  metric-xl:
    fontFamily: "Space Grotesk"
    fontSize: 48px
    fontWeight: 600
    lineHeight: 52px
    letterSpacing: -1px
  metric-xl-mobile:
    fontFamily: "Space Grotesk"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.5px
  metric-md:
    fontFamily: "Space Grotesk"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.5px
  title-lg:
    fontFamily: "Manrope"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Manrope"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Manrope"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Manrope"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Manrope"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Manrope"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.2px
  label-md:
    fontFamily: "Manrope"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.4px
  label-sm:
    fontFamily: "Manrope"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.5px
```

## Layout & Spacing

FORMOS follows a strict **8-point spacing system** (`8, 16, 24, 32, 48, 64px`) with **4px** and **12px** increments for tight component internals.

- **Landing & Editorial Pages**: Max-width `1200px` centered container with `64px`–`96px` vertical section breathing room on desktop and `24px` horizontal gutters on mobile.
- **Application Shell**: Compact `240px` left sidebar on desktop (`1280px+`) paired with a fluid main canvas, collapsing to a focused minimal header during active `Live Session` workouts so the camera feed commands full attention.
- **Density**: Generous whitespace and clear typographic contrast separate sections before reaching for borders.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
  4xl: 64px
```

## Elevation & Depth

Hierarchy is established through **tonal surface stepping** (`#101110` base → `#171917` secondary → `#1C1E1C` elevated) and subtle `1px` structural borders (`#2C302C`).

- **No decorative shadows**: Avoid heavy drop shadows, neon outer glows, and frosted glassmorphism.
- **Restraint**: Let contrast, whitespace, and clean `1px` borders define interactive boundaries.

## Shapes

Cards use generous `16px` (`lg`) to `20px` (`xl`) corner radii to feel approachable and modern, while buttons and inputs use `12px` (`md`) or full pill (`full`) radii for primary voice and coaching actions.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Motion in FORMOS communicates live athletic presence and conversational state without distraction.

- **Interactive Feedback**: Buttons, toggles, and nav items respond within `120ms` using `transform`, `opacity`, and color transitions only.
- **Intelligence Orb**: Expresses trainer state through organic, controlled motion—a slow breathing pulse when Idle, expanding concentric rings when Listening, smooth orbital rotation when Thinking, and a synchronized waveform when Speaking.
- **Accessibility**: Honor `prefers-reduced-motion` by reducing continuous orb animations to subtle opacity shifts.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  orb-pulse:
    duration: 2400ms
    delay: 0ms
    timingFunction: ease-in-out
```

## Voice & Content Strategy

FORMOS speaks like a calm, knowledgeable personal trainer who remembers your history and respects your effort.

- **Tone**: Intelligent, encouraging, direct, and grounded. Never robotic, clinical, or hyper-excited.
- **Capitalisation**: Sentence case across all headings, buttons, navigation items, and labels. The brand wordmark `formos.` is always lowercase.
- **Action Labels**: Verb-first, outcome-focused labels (`Meet your trainer`, `Start live session`, `Reconnect camera`) rather than generic `Submit` or `OK`.
- **Numbers & Metrics**: Use `tabular-nums` for all rep counts, tempos, timers, and percentages.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
