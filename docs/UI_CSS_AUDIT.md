# UI CSS Audit — 2026-12-12

**Audited branch:** `redesign/mobile-workstation-v2`  
**Audited commit:** `2c6bbb52f21261f4fa79cc1c8c22d8ec25d4e81c`  
**Scope:** `src/index.css`, component class hooks, and the canonical mobile UI specification.

## Summary

The current stylesheet works in CI but has accumulated multiple override layers. Most of the cascade is intentional at runtime, yet it is harder than necessary to reason about and a few selectors are too broad. Do not delete the older rules wholesale: several of them still provide touch sizing, scroll behavior, or the Viewer/Properties switcher.

## Findings

1. **Theme palette is defined twice.** The base theme definitions are in `@layer base` at the top of the file (roughly lines 5–99). A later unlayered workstation block redefines most `--ms-*` colors for Motion Dark and Dark (roughly lines 485–499). The later block wins for overlapping declarations, while less common tokens such as checkerboard and playhead remain sourced from the first block. This split is easy to break when adding a theme token.

2. **Phone layout is spread over multiple media-query blocks.** Relevant regions at the audited commit: the original phone rules around lines 335–385, a legacy mobile shell block around 440–479, the detailed workstation block around 659–737, and viewport-contract/collapse overrides around 747–790. Repeated selectors include `.ms-editor-main`, `.ms-editor-stage`, `.ms-editor-viewport`, `.ms-home-main`, and `.ms-timeline-panel`. The final matching rule wins; future changes need to preserve this ordering until consolidation is tested.

3. **Overly broad editor-dock selector.** `.ms-editor-main > :last-child` appears in the legacy mobile rules and targets whichever element happens to be last, not specifically the timeline/export dock. The component now has an explicit `.ms-editor-bottom-dock` wrapper. The broad selector should be replaced with that stable hook.

4. **Decorative visual effects exceed the canonical visual brief.** The workstation blocks use radial/linear gradients and `backdrop-filter: blur` on the shell and headers. The repository's canonical prompt says to avoid excessive gradients and glassmorphism, and prioritizes useful preview space and purposeful pixels. Replace these effects with flat surfaces and restrained elevation as part of the visual refinement.

5. **Viewport label token is unused.** `--ms-phone-track-label-width` is set at each phone breakpoint but the actual timeline label width is selected in TypeScript in `TimelinePanel.tsx`. Two independent definitions can drift. Prefer one source of truth.

6. **Global mobile scrollbar suppression hides affordances.** The original phone media query sets `scrollbar-width: none` and zeroes WebKit scrollbars for all elements. This makes horizontal navigation less discoverable and removes vertical scroll feedback from property-heavy panels. Limit suppression to intentionally horizontal, touch-scrollable strips; leave vertical content scrollable and discoverable.

7. **Token adoption is incomplete.** The shared spacing, typography, radius and elevation tokens now exist, but many components still use literal pixel values and colors. This is acceptable as a foundation task; adopt tokens component-by-component rather than a risky global replacement. Focus and disabled-state tokens are already wired to editor/home controls.

## Safe consolidation order

1. Replace broad dock selectors with the explicit component hook.
2. Remove the unused label-width custom property and keep the TypeScript width function as the current source of truth (or move the measurement to a shared helper with tests).
3. Move the Viewer/Properties switcher rules into the main mobile shell block.
4. Consolidate duplicate phone media queries by component, preserving the original range-input thumb sizing and minimum touch targets.
5. Consolidate dark theme palette declarations into the original theme block; verify all four themes.
6. Replace gradient/blur decoration with flat panel surfaces and semantic elevation tokens.
7. Re-run typecheck, web tests, Vite build and Android CI; inspect narrow phone, large phone, tablet, and light/high-contrast layouts.

## Evidence-based limitations

- No physical Android device or browser screenshot harness was available during this audit.
- GitHub CI confirms source/build health, not visual correctness at each viewport.
- The CSS audit is based on source cascade order and component markup, not a claim that every possible screen size has been visually tested.
