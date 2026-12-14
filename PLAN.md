# Motion Studio Mobile Workstation — UI Transformation Backlog

**Branch:** `redesign/mobile-workstation-v2`  
**Target:** Phone-first professional compositing, motion design, and NLE experience drawing on the workflow principles of Foundry Nuke, Houdini, and After Effects.  
**Rule:** Preserve existing behavior unless a task explicitly changes it. One task per commit. No destructive changes. Keep `main` untouched until the branch is reviewed and deliberately merged.

## Phase 0 — Baseline, safety, and design contracts
- [x] P0-01 Keep this work isolated on the redesign branch; verify branch head before every batch of writes.
- [x] P0-02 Maintain a reproducible baseline record for web, native C++, Android unit tests, debug APK, and release APK.
- [x] P0-03 Define phone reference viewport classes (compact ≤360 dp, common 361–430 dp, large phone 431–600 dp) and tablet fallback.
- [x] P0-04 Define spacing, typography, radius, elevation, semantic colors, focus, selected, disabled, and error tokens.
- [x] P0-05 Audit global CSS for conflicting Tailwind utilities, duplicate tokens, stale selectors, and theme overrides; findings recorded in `docs/UI_CSS_AUDIT.md`.
- [x] P0-06 Add a design-system note describing mobile panel hierarchy, touch target policy, safe areas, and motion/reduced-motion behavior.
- [x] P0-07 Consolidate the duplicate workstation visual-system blocks into one canonical CSS section without changing responsive behavior.
- [x] P0-08 Remove the obsolete positional dock selectors; the canonical `.ms-editor-bottom-dock` wrapper now owns dock sizing.
- [x] P0-09 Remove the unused `--ms-phone-track-label-width` variable; `TimelinePanel.tsx` is the single source of truth.
- [x] P0-10 Remove decorative gradients/backdrop blur from editor chrome; retain only the functional alpha checkerboard.
- [x] P0-11 Preserve useful scroll affordances: removed global scrollbar suppression and restored thin scroll indicators on phones.

## Phase 1 — Editor shell and navigation
- [x] P1-01 Replace the crowded mobile workspace strip with a compact native workspace selector and explicit accessible label.
- [x] P1-02 Make Viewer / Properties navigation explicit with a labelled segmented control and programmatic pressed state.
- [x] P1-03 Establish semantic editor main regions for the active workspace and export surface, preserving the viewer → contextual tools → timeline DOM hierarchy.
- [x] P1-04 Adapt editor chrome, viewer minimum height, and timeline dock to short-height phone viewports; retain the existing dynamic viewport and safe-area shell sizing.
- [x] P1-05 Constrain the phone top bar with a shrinkable project-title region, fixed action rail, and compact workspace/pane controls.
- [x] P1-06 Keep save state, undo, redo, and export affordances discoverable at phone width (mobile Save icon + status dot; verified by full CI run #149).
- [x] P1-07 Fix the mobile timeline collapsed-state sizing so collapse actually releases the timeline height.
- [x] P1-08 Define and test mobile pane behavior across workspace changes and Export close/return transitions.

## Phase 2 — Composition viewer and direct manipulation
- [x] P2-01 Separate essential viewer controls from secondary scopes/roto/alpha controls on small screens (advanced tools grouped in a dedicated mobile menu).
- [x] P2-02 Add a deliberate viewer overflow/tool menu; anchor it as a fixed overlay so nested horizontal scrollers cannot clip it.
- [x] P2-03 Fit the composition canvas to the true available viewport dimensions.
- [ ] P2-04 Keep canvas aspect ratio and transform handles correct across portrait, landscape, and square compositions.
- [ ] P2-05 Prevent canvas clipping when layer quick actions expand.
- [ ] P2-06 Improve direct touch hit areas for move, scale, rotate, and selection handles.
- [x] P2-07 Harden pointer lifecycle across viewer, node graph, and timeline: pointer IDs, cancel/lost-capture rollback, no accidental clip reorder, atomic clip/project-duration restore, and touch-action isolation.
- [x] P2-08 Extract and test responsive client-to-composition coordinate mapping, including offset and zero-size canvas edge cases.
- [ ] P2-09 Make layer quick actions contextual and scrollable without hiding selected-layer identity.
- [ ] P2-10 Add accessible labels, state descriptions, and visible focus to viewer controls.
- [x] P2-11 Close the mobile viewer overflow menu with Escape and restore focus to its trigger.
- [x] P2-12 Verify transform-handle hit targets at 50%, 75%, 100%, 125%, and 150% viewer zoom.
- [ ] P2-13 Add orientation-change and viewport-resize regression tests for composition aspect ratio and coordinate mapping.
- [ ] P2-14 Test expanded contextual layer actions against canvas clipping and viewer resize.

## Phase 3 — Timeline as a professional mobile editing surface
- [ ] P3-01 Re-audit track label width, row heights, and compact clip labels at 320–430 dp.
- [ ] P3-02 Separate timeline navigation/transport controls from editing commands.
- [ ] P3-03 Make horizontal timeline pan, vertical track scroll, and ruler scrubbing predictable.
- [ ] P3-04 Audit trim and clip-move gestures for touch target size and pointer cancellation.
- [ ] P3-05 Verify playhead visibility and scrubbing precision at different zoom levels.
- [ ] P3-06 Improve selected track and clip state contrast without relying on color alone.
- [ ] P3-07 Make keyframe rows readable and collapsible on phones.
- [ ] P3-08 Reduce wasted empty timeline space while preserving a usable drag-to-scrub region.
- [ ] P3-09 Make add-layer/object tools useful on touch without overcrowding the timeline toolbar.
- [ ] P3-10 Add timeline geometry and drag/trim edge-case tests.

## Phase 4 — Properties, effects, and media
- [ ] P4-01 Convert the inspector into grouped, scannable property sections with clear selected-layer context.
- [ ] P4-02 Make numeric fields usable with Android keyboards and avoid viewport jumps.
- [ ] P4-03 Provide a deliberate control density hierarchy for transforms, appearance, compositing, masks, and expressions.
- [ ] P4-04 Give the effects browser search, category navigation, and predictable add/apply feedback.
- [ ] P4-05 Keep Chroma Key in its dedicated workflow rather than presenting it as an ordinary catalog effect.
- [ ] P4-06 Improve effect parameter controls for mobile (sliders, numeric entry, reset, enabled state).
- [ ] P4-07 Make media browser empty/loading/error/permission states clear and recoverable.
- [ ] P4-08 Test inspector behavior when selection is deleted, changed, or absent.
- [ ] P4-09 Add targeted tests for property editing and effect add/remove/toggle/update flows.

## Phase 5 — Node graph / compositing workspace
- [x] P5-01 Replace fixed graph dimensions with node-derived extents, scroll-based pan, and explicit zoom.
- [x] P5-02 Keep node cards readable and touch-selectable on phone screens with 44 px phone controls for bypass, delete, and connection ports.
- [x] P5-03 Provide a dedicated Graph / Properties mobile panel switch so node details use the full available phone surface instead of being stacked beneath the graph.
- [x] P5-04 Add a live dashed connection preview, accessible cycle/error feedback, and a clear Cancel Link action.
- [x] P5-05 Add Fit to Viewport and Frame Selected Node controls.
- [ ] P5-06 Preserve graph acyclicity and validate node/edge updates.
- [ ] P5-07 Test node graph layout, pan, zoom, connection, cycle-block, and deletion behavior.
- [ ] P5-08 Add keyboard navigation and selection semantics for node cards and graph ports.
- [ ] P5-09 Verify graph zoom and scroll restoration across workspace switches, project reloads, and viewport resize.
- [ ] P5-10 Add compact-phone touch tests that distinguish graph panning from node dragging and pointer cancellation.

## Phase 6 — Animation, 3D, color, audio, export workspaces
- [ ] P6-01 Make Animation workspace expose graph/keyframe controls clearly on a phone.
- [ ] P6-02 Make curve editor axes, handles, and keyframes touch-operable.
- [ ] P6-03 Simplify 3D workspace navigation while preserving viewport controls and selection.
- [ ] P6-04 Improve color workspace scope layout for portrait screens.
- [ ] P6-05 Improve audio mixer and waveform visibility at phone width.
- [ ] P6-06 Make export settings and progress readable without nested scrolling traps.
- [ ] P6-07 Add workspace-specific empty, busy, failed, and success states.
- [ ] P6-08 Verify transitions between Edit, Animation, Nodes, 3D, Color, Audio, Script, and Export.

## Phase 7 — Home, onboarding, and project management
- [ ] P7-01 Redesign project launcher hierarchy for a small phone screen.
- [ ] P7-02 Make New Project the clear primary action with Open and Import secondary.
- [ ] P7-03 Make starter templates a concise, horizontally navigable or compact grid section.
- [ ] P7-04 Improve recent-project cards and metadata for touch.
- [ ] P7-05 Add useful empty, search-no-results, and project-load error states.
- [ ] P7-06 Verify project open, rename, duplicate, delete, import, and template creation paths.

## Phase 8 — Performance, accessibility, and reliability
- [ ] P8-01 Profile React render churn in the timeline and viewer before adding memoization.
- [ ] P8-02 Avoid serializing large project/media payloads on high-frequency UI events.
- [ ] P8-03 Audit large media data URLs and localStorage quota failure handling.
- [ ] P8-04 Audit animation frame scheduling, playback cleanup, and background/foreground lifecycle.
- [ ] P8-05 Audit reduced-motion preference and disable nonessential transitions when requested.
- [ ] P8-06 Verify minimum 44 dp touch controls where practical and explain unavoidable dense controls.
- [ ] P8-07 Verify text contrast, keyboard focus, labels, and state semantics.
- [ ] P8-08 Add Android viewport regression checks for safe areas, scrolling, and keyboard resize.
- [ ] P8-09 Add error boundaries/recovery for malformed or incompatible project files.
- [ ] P8-10 Audit external font dependency and provide a stable offline fallback.

## Phase 9 — Native integration, verification, and release readiness
- [ ] P9-01 Document the current WebView + JNI architecture and its boundaries accurately.
- [ ] P9-02 Audit UI `MotionProject` versus native C++ session schema and enumerate mismatches.
- [ ] P9-03 Design a versioned adapter for project metadata, layers/tracks, keyframes, effects, and media references.
- [ ] P9-04 Replace embedded data URLs with native-readable persisted media references in a backward-compatible way.
- [ ] P9-05 Add bridge contract tests for load, seek, preview, export, errors, and cancellation.
- [ ] P9-06 Add Android instrumentation/smoke coverage for file picker, preview, and export where testable.
- [ ] P9-07 Verify APK artifacts and metadata are uploaded consistently for both debug and release builds.
- [ ] P9-08 Run a complete audit of all new code, accessibility, layout breakpoints, and regressions.
- [ ] P9-09 Update README and getting-started documentation to reflect verified capabilities only.
- [ ] P9-10 Record known limitations and a native-C++ Android UI migration plan without pretending it is already complete.

## Newly discovered backlog policy
When fewer than 10 unchecked tasks remain in the active phase, scan the codebase for TODO/FIXME, unsafe parsing, unhandled promise rejections, duplicated UI patterns, low-coverage interaction paths, slow render loops, accessibility gaps, and stale documentation. Add concrete tasks before continuing.

## Completion policy
A task is complete only when its code/documentation change is committed separately, the relevant tests pass, and the result is recorded in `STATE.md`. A CSS-only change does not count as a structural workflow improvement unless it is paired with verified layout/interaction behavior.


## Phase 10 — Findings from the 2026-12-13 follow-up audit
- [ ] P10-01 Add component-level tests for editor shell navigation, save affordance, and mobile pane state; current automated web tests primarily exercise engine modules.
- [x] P10-02 Define and test pane behavior: retain Viewer/Properties on same-workspace reselect, reset to Viewer on workspace changes.
- [x] P10-03 Replace fixed 1100×420 graph dimensions with node-derived canvas bounds, viewport fit, zoom selection, and scroll-based pan.
- [ ] P10-04 Add touch tests for node graph fit-to-content, pan/zoom, and selection on compact phones.
- [ ] P10-05 Add representative Android device smoke coverage for safe areas, system bars, keyboard resize, and gesture navigation.
- [x] P10-06 Add a visible saved/unsaved glyph plus a polite live-region status; do not rely on color alone.


## Phase 11 — Full product-wide UI reset (new primary direction)
**Reference set:** CapCut + Foundry Nuke + Houdini + After Effects. Use workflow principles, not copied brand assets. This phase supersedes the earlier graphite desktop-compression visual target. Build the actual mobile experience, not a CSS-only reskin.

- [x] P11-01 Rewrite the product design contract around the full mobile-first UI reset and map every existing screen (design contract committed separately).
- [ ] P11-02 Replace the legacy global style stack with a consistent token and component system; remove conflicting override layers safely.
- [ ] P11-03 Redesign global app navigation, safe-area handling, workspace switching, and contextual action shelves.
- [x] P11-04 Rebuild Project Hub: New Project, Open, Import, Recents, Templates, search, deliberate delete confirmation, image-backed previews, and empty/error states. Assets browser remains in P11-07.
- [x] P11-05 Rebuild the editor top bar, save/undo/redo/export controls, and labelled overflow; verified by Actions run #192.
- [ ] P11-06 Rebuild the Edit screen as a viewer-first, touch-first editing surface.
- [ ] P11-07 Rebuild the media browser and import tray with thumbnails, type filters, multi-select, and recoverable errors.
- [ ] P11-08 Rebuild the Edit contextual tool shelf (Media, Audio, Text, Overlay, Effects, Filters, Adjust) using existing capabilities only.
- [ ] P11-09 Rebuild the timeline dock, transport, ruler, track headers, clip visuals, and collapse/expand behavior.
- [ ] P11-10 Rebuild selected-clip actions and verify split, trim, move, delete, duplicate, speed, and volume flows.
- [ ] P11-11 Rebuild layer/object stack and selection identity across viewer, timeline, and inspector.
- [ ] P11-12 Rebuild the inspector with grouped, collapsible, touch-usable parameter sections and numeric entry.
- [ ] P11-13 Rebuild Effects browser with search, categories, favorites/recent, add/apply feedback, and parameter editing.
- [ ] P11-14 Preserve Chroma Key as its dedicated workflow and redesign that workflow separately from the generic effect catalog.
- [ ] P11-15 Rebuild Animation workspace: dope sheet, keyframes, property selection, and curve editor.
- [ ] P11-16 Rebuild Compositing workspace: channels, scopes, masks/roto, and contextual controls.
- [ ] P11-17 Rebuild Nodes workspace with a readable full-screen graph, node library, validated links, and parameter drawer.
- [ ] P11-18 Rebuild 3D workspace with viewport-first navigation and contextual outliner/object tools.
- [ ] P11-19 Rebuild Color workspace with usable scopes and grading controls.
- [ ] P11-20 Rebuild Audio workspace with touch-readable waveforms, tracks, mixer, and automation.
- [ ] P11-21 Rebuild Script workspace with editor, API help, output, and failure state.
- [ ] P11-22 Rebuild Export workspace and queue with clear presets, destination, progress, cancellation, and error recovery.
- [ ] P11-23 Rebuild Settings, project settings, snapshots, shortcuts, command palette, and all modal/sheet surfaces.
- [ ] P11-24 Define responsive behavior for compact phones, common phones, large phones, foldables, tablets, landscape, and keyboard-open layouts.
- [ ] P11-25 Establish accessible 44 dp touch controls, labels, focus, selected/disabled/bypass states, contrast, and reduced motion.
- [ ] P11-26 Audit every app surface for consistent typography, icon sizing, spacing, surface hierarchy, and destructive action confirmation.
- [ ] P11-27 Add component-level tests for primary navigation and home/editor flows; engine tests alone are insufficient.
- [ ] P11-28 Add viewer/timeline/graph geometry and gesture regression coverage across viewport classes.
- [ ] P11-29 Remove obsolete UI variants and CSS overrides only after replacement coverage is green.
- [ ] P11-30 Run a full visual/interaction audit on the finished app and record device-only validation still needed.

## Phase 12 — Current bug audit and reliability fixes
Only mark bugs complete when reproduced or covered by a regression test. Add newly confirmed defects before fixing them.

- [x] P12-01 Fix Home multi-file media import: the input accepts multiple files but the handler currently processes only the first file; regression-tested and verified in Actions run #186.
- [x] P12-02 Make project import validation visible and recoverable; malformed JSON and incompatible project shapes are rejected with clear, dismissible feedback, while older optional fields receive safe defaults.
- [x] P12-03 Make save/autosave failures observable and test storage quota / unavailable storage behavior; show retry guidance and a distinct failed state.
- [x] P12-04 Audit project/layer/node selection for stale IDs after project changes, deletion, undo/redo, and workspace remounts; reconciles to a valid object, clears stale node-link sources, and resets project-specific editor state.
- [ ] P12-05 Audit data-URL media storage, memory pressure, and cache cleanup on Android.
- [x] P12-06 Audit pointer capture, cancellation, lost capture, and component unmount cleanup across viewer, timeline, and graph; active gestures now roll back on owner teardown and are regression-covered.
- [ ] P12-07 Audit ID generation for collision safety in graph nodes, edges, layers, media, masks, keyframes, captions, snapshots, export jobs, and imported projects.
- [ ] P12-08 Audit stale async media/render responses and object URL cleanup.
- [ ] P12-09 Audit playback/audio scheduling and Android foreground/background lifecycle.
- [ ] P12-10 Audit media file type validation, large-file rejection, and Android document picker recovery.
- [ ] P12-11 Audit export failure, stop/cancel, and completion-state transitions.
- [ ] P12-12 Add boundary tests for timeline operations, project import/export round-trips, and malformed project recovery.


- [x] P12-13 Skip hidden pixel-probe canvas readbacks on phones and touch-driven pointer moves; verified by viewport/input regression tests and Actions run #204.

- [ ] P12-15 Pause transport/audio and cancel WebM recording when Android backgrounds the editor; test lifecycle policy and recorder cleanup.

- [ ] P12-16 Reject stale native render responses after project/version changes, release late decoded images, and dispose metadata-only media probes; add async lifecycle regression tests.

- [ ] P12-17 Move project collections with embedded media payloads from localStorage into IndexedDB, migrate legacy collections safely, serialize writes, and verify quota fallback.

- [ ] P12-18 Align autosave with the 10-minute project policy; keep edits visibly unsaved, persist on interval, and attempt a recovery save on Android background.

- [ ] P12-19 Prevent stale localStorage fallback copies from overwriting newer IndexedDB projects after an outage; fail closed when known primary storage is unavailable.

- [ ] P12-20 Remove misleading native render pause/cancel/progress controls until the bridge exposes real asynchronous progress and cancellation; report actual completion/failure state.

- [ ] P12-21 Connect Android Activity background/teardown to the native export cancellation token; verify partial-file cleanup and engine shutdown ordering on device.

## Phase 13 — Edit surface implementation units
These are finer-grained delivery units under P11-06/P11-08/P11-09; completing one does not imply the entire parent workspace is finished.

- [x] P13-01 Add a phone-first Edit action shelf between the stage and timeline; wire every action to a real existing operation and keep media import reachable outside desktop-only DOM.
- [x] P13-02 Rebuild the Composition Viewer toolbar and viewer-stage controls for compact touch use, with overflow for advanced channels/scopes; verified by Actions run #206.
- [x] P13-03 Redesign selected-layer quick actions as a contextual sheet with persistent layer identity and scrollable, accessible phone-sized tools; verified by Actions run #212.
- [x] P13-04 Rebuild timeline clip/action affordances for touch, separating selection, playhead navigation, and edit commands; trim boundaries are tested and actions are wired to existing editor operations.
- [ ] P13-05 Add a focused selected-clip/layer details surface with clear route back to the viewer.


- [ ] P13-06 Rebalance phone vertical space: viewer-first stage, single-row contextual layer strip, and remove duplicate bottom object shelf when Edit actions already expose creation tools.

## Phase 14 — Collision-resistant ID migration
- [ ] P14-01 Add a shared UUID-first ID generator with a safe legacy-WebView fallback and regression tests; migrate project, layer, keyframe, media, graph node/edge, marker, duplicate, split, and import IDs.
- [ ] P14-02 Migrate mask, roto, caption, snapshot, template, effect-instance, script-generated, and render-job IDs to the shared generator.
- [ ] P14-03 Reject imported duplicate IDs and dangling graph connections with clear import errors and regression tests.


- [x] P14-02 Migrate mask, roto, caption, template, effect-instance, script-generated, and render-job IDs to the shared generator. Snapshot and job IDs are included in this pass.
