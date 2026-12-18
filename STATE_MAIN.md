# Main lane session log — 2026-12-14

## Scope
Engine quality and procedural depth on `main` while UI redesign lives on PR branches.
Goal direction: Houdini/Nuke-class **node + expression + NLE** core (not a full DCC rewrite in one day).

## Done this session (batched)

### Timeline / NLE
- `quantizeTimeToFrame`, `splitLayerAtTime`, `trimLayerEdges`, `rollEdit`, `slipLayer`
- `closeTimelineGaps`, `findNearestEditPoint`, ripple delete + tests

### Expressions
- ease, pingpong, posterizeTime, radians/degrees, asin/acos/atan2, exp/log

### Scripting
- removeLayer, listEffects, setEffectParam, setWorkArea, setLayerTiming
- **applyGraphRecipe** + listGraphRecipes
- Neon / glitch / grade-stack / glow-merge script presets

### Node graph (procedural)
- `src/engine/nodeGraph.ts` — operator catalog, topo sort, upstream collect
- Recipes: grade stack, chroma key chain, glow merge, transform cascade
- Unit tests for operators, cycles, recipes

### Safety
- No auto-seeded samples on home
- Avoid `EditorShell` / `TimelinePanel` / `StarterHome` / `CompositionViewer` while PR #1/#2 open
- `AGENT_COORD.md` documents lanes

## Verify
```bash
npm run lint && npm test
# Actions → Android APK on main must be green
```

## Next on main
- Wire recipe picker into Nodes UI after redesign merge
- Device export/share smoke
- More native C++ effect parity if catalogue gaps appear
- Nested comps / GPU path (larger milestones)

## Mobile lane (freebuff, 2026-12-14)
- First bundle split: three.js / nodes / exporter load on demand (1.09 MB → 524 kB JS).
- Phone `⋯` menu exposes save, composition settings, snapshots, palette, shortcuts and settings.
- Light / high-contrast themes fixed: unlayered `:root` tokens were overriding every theme; hard-coded dark chrome replaced with tokens.
- Landscape: desktop tool rail hidden below 1024 px, timeline auto-folds under 520 px height and can expand again with a capped height.
- Storage quota failure now shows a warning instead of silently losing edits.
- APK workflow: version 2026.1.6 (code 8), debug + release artifacts.
- Atelier CSS moved to `src/atelier.css` and made theme-aware with CSS tokens. The deep ink palette now applies only to the dark themes, so light and high-contrast themes keep their own colors on home, editor and inspector (2026.1.7, code 9).
- More light-theme fixes: editor buttons, viewer canvas and the workspace bar no longer use hard-coded dark colors. Export warning text now uses the theme text color. The timeline quick-add bar got its `ms-object-toolbar` class, so it hides on phones as the Atelier CSS expects and the timeline gets the space back (2026.1.8, code 10).

---

# Main lane session log — 2026-12-15

## Scope
Molob beta-readiness: improve graph planning for complex compositions and add Android 10 minimum-version runtime coverage. UI redesign ownership remains on PR #1/#2; no competing edits were made to their editor files.

## Changes pushed to `main`
- `src/engine/nodeGraph.ts`: replace repeated `Array.shift()` calls in Kahn topological sorting with an indexed queue, avoiding repeated queue reindexing for wide compositor graphs.
- `src/engine/nodeGraph.test.ts`: add a 10,000-independent-node regression case to exercise wide-graph ordering and complete node retention.
- `.github/workflows/android.yml`: add an Android 10 (API 29, x86_64) emulator build/install/launch smoke job. It records a screenshot and logcat as a CI artifact.

## Verification state
- GitHub Actions run #253 was created for commit `2a71f1689e9446d88f740f6366a5a4f351495182`.
- At the time of this entry, the run was queued/pending and had not produced job results. Do not describe the emulator or test suite as passing until the run completes.
- This CI job is a cloud-runner test; it is not a persistent emulator or a claim of testing on a physical Android 10 phone.

## Next on main
- Review run #253, fix any failing TypeScript/native/Gradle/emulator step, and rerun.
- Inspect the Android 10 screenshot and crash log artifact.
- Continue with compositor memory/performance profiling and native render stress coverage only after the current CI baseline is green.


## Additional quality pass — 2026-12-15

- `ms/MotionStudio_Rebuild/native/cpp/engine/engine.cpp`: preview performance stats previously overwrote frame-cache usage with a constant zero. It now reports `frame_cache_->bytes()`.
- `ms/MotionStudio_Rebuild/native/cpp/tools/ms_engine_load_test.cpp`: assert that rendering a loaded project populates the cache-memory metric.
- Validation for the telemetry change is running in Android APK workflow run #255: https://github.com/H1lol/Motion-Studio/actions/runs/49588263583
- The earlier run #253 passed C++ CTest, TypeScript lint/tests, Android JVM tests, and the debug APK build before newer commits superseded it. Its release build and Android 10 emulator smoke had not completed when superseded; those are not counted as passes.


## Beta hardening follow-up — 2026-12-15 (run #258)

- CI run #255 completed the native C++ suite, TypeScript typecheck, web unit tests, Android JVM tests, debug APK, and release APK successfully. The API 29 emulator itself failed to boot: ADB repeatedly reported `device 'emulator-5554' not found` and the runner ended with `Timeout waiting for emulator to boot`. The app-install step never ran, so this was not an app crash result.
- `.github/workflows/android.yml`: pin the emulator job to Ubuntu 24.04, explicitly enable KVM, use a 900-second boot timeout, and configure a 2-core / 2 GB AVD. Revalidation is run #258: https://github.com/H1lol/Motion-Studio/actions/runs/49591350036
- `src/engine/effectPipeline.ts`: reuse three rotating pixel buffers across separable Gaussian blur passes instead of allocating a fresh full-frame typed array after every pass. This reduces full-frame allocation churn for multi-pass blur and glow operations while preserving the same pass order.
- `src/engine/effectPipeline.test.ts`: add a multi-pass edge-clamping regression asserting a uniform RGBA surface remains uniform after Gaussian blur.
- Do not call the blur optimization or Android 10 runtime smoke green until run #258 completes.


## CI and timeline follow-up — 2026-12-15 (runs #261–#262)

- Run #258 proved the Android 10 emulator can boot after KVM is enabled. Its app smoke script then failed because the emulator action parses the `script` input into individual shell commands; shell state such as `cd` and loop variables does not persist between lines.
- Added `.github/scripts/android-10-smoke.sh` and changed the workflow to invoke it as one command from the Android project working directory. It captures logcat on both success and failure, and captures the home screenshot after launch. Run #262 validates this correction: https://github.com/H1lol/Motion-Studio/actions/runs/49592772599
- Run #260 passed the TypeScript typecheck and native CTest after the typed-array annotations were fixed; its Android emulator job was superseded by the smoke-script correction before completion.
- PR #2 (`fix/mobile-timeline-viewer`): pointer cancellation now restores in-progress clip move/trim, audio-gain and scrub changes; if a cancelled clip drag extended the composition duration, the original duration is restored after the layer snapshot update. Validation run #261: https://github.com/H1lol/Motion-Studio/actions/runs/49592414495
- Blur-buffer rotation was independently compared against the previous multi-pass algorithm on several randomized dimensions/radii/pass counts; pixel output matched exactly. CI remains the authoritative repo verification.


## Emulator artifact pipeline — 2026-12-15 (run #265)

- PR validation run #261 passed native CTest, TypeScript typecheck, web unit tests, Android JVM tests, and debug/release APK builds. Its emulator job failed before installation because Gradle received HTTP 429 rate limits from Maven Central while rebuilding the app on a second runner.
- Refactored `.github/workflows/android.yml`: the primary build job now preserves the regular device debug APK, builds a separate `-Pemulator` x86_64-compatible debug APK, and uploads both alongside the release APK. The API 29 emulator job now depends on the build job, downloads the prebuilt emulator APK, and only installs/launches it. This removes the duplicate Gradle/Maven dependency fetch from the emulator runner.
- Added `.github/scripts/**` to push and pull-request path filters so smoke-script changes trigger CI.
- Runs #263 and #264 were invalid workflow attempts caused by a missing quote in the new path-filter entries; the quote was corrected in commit `e8602f6`. The next validation is run #265: https://github.com/H1lol/Motion-Studio/actions/runs/49594080997
- Beta tester protocol: `docs/MOLOB_BETA_TEST_PLAN.md` now provides a staged timeline/viewer/effects/compositing/export test sequence, severity levels, and a reproducible issue-report format. It also clearly records that the current UI is WebView/React/TypeScript hosted by Kotlin with a native C++ engine; this is not yet the target fully C++-rendered Android UI.


## ## Timeline rollback follow-up — PR #2, run #267

- Strengthened PR #2 beyond the first pointer-cancel patch: `TimelinePanel.tsx` now calls a single `onRestoreLayerAndDuration` callback to restore the clip timing and project duration atomically, avoiding stale project-snapshot races.
- The timeline also treats workspace unmount during an active gesture as cancellation and rolls back the clip/gain/scrub state.
- `EditorShell.tsx` implements the combined restoration in one `onChangeProject` update and clamps the playhead to the restored duration.
- Current PR head: `12e33f10e4c0fcd73aa972b39832fb47b34a20e4`. Validation run #267: https://github.com/H1lol/Motion-Studio/actions/runs/49594718540

## Editor terminal foundation — 2026-12-15 (run #279)

- Added native editor terminal interface and command interpreter:
  - `ms/MotionStudio_Rebuild/native/cpp/include/ms_terminal.hpp`
  - `ms/MotionStudio_Rebuild/native/cpp/commands/terminal.cpp`
- Current allow-listed commands: `help`, `project info`, `timeline list`, track add/remove, clip move/trim/remove/ripple-delete, effect add/remove/set, transport play/pause/seek, and undo/redo.
- Commands run through the native `Engine` methods, so successful edits participate in the same undo/redo history; there is no OS shell/process execution or arbitrary filesystem access.
- Added C ABI `ms_terminal_execute`, JNI `nativeTerminalExecute`, Kotlin WebView interface `executeCommand`, and TypeScript `executeNativeCommand`.
- Added `ms_terminal_test` covering project/timeline inspection, clip movement and undo, quoted track names, non-finite input rejection, malformed quoting, OS-shell command rejection, and C ABI access.
- Python runtime remains separate and is **not yet embedded**. Next Python phase should use CPython Android embedding or a supported Android distribution, with a measured APK/memory cost and a restricted `motionstudio` module. Do not ship Termux or a Linux kernel as a substitute for an embedded interpreter.
- GitHub Actions run #279: https://github.com/H1lol/Motion-Studio/actions/runs/49604222739
  - Native C++ build and CTest: passed.
  - TypeScript typecheck and web unit tests: passed.
  - Android JVM unit tests: passed.
  - Debug APK: building at last check; emulator/release stages not yet verified.
- Terminal UI is planned as a separate phone-friendly panel so the open editor redesign branches are not overwritten on `main`.

## Terminal UI follow-up — 2026-12-15 (run #282)

- Added `src/components/TerminalWorkspace.tsx`: phone-friendly command console with scrollback, clear output, input validation at the bridge boundary, and Up/Down command history navigation.
- Mounted it as a Terminal tab beside the existing Script editor in `src/components/ScriptWorkspace.tsx`. The existing procedural TypeScript-like script surface remains available; this is **not Python**.
- The terminal UI calls `executeNativeCommand` and returns native engine responses. It is not a Linux/Android shell.
- Run #279 passed native CTest, TypeScript, web tests, Android JVM tests, device debug APK and x86_64 emulator debug APK builds. The release APK step had not completed before subsequent source changes superseded it; do not count release packaging or Android 10 install/launch as validated by #279.
- Run #282 validates the Terminal UI + bridge integration: https://github.com/H1lol/Motion-Studio/actions/runs/49605119567. It was in progress at the time of this update.
- Python is still a planned embedded CPython runtime, not yet in the APK. Do not describe the current Script editor as a Python editor.

## Mobile-first Atelier UI redesign — 2026-12-16

- Began a full UI redesign on `main`; Python/runtime work is paused while UI takes priority.
- Added a new Atelier visual system in `src/index.css`: deep ink/navy panels, lavender focus states, a layered canvas stage, redesigned home/project cards, and more consistent viewer/timeline/inspector surfaces.
- Reworked editor navigation with workspace icons and a mobile horizontal workspace rail.
- Added a phone-first quick-action shelf for Select, Media, Audio, Text, Shape, Effects, Adjust and Graph.
- Reworked project launcher surfaces with a new hero, starter-template cards and project-card styling.
- Added explicit component styling hooks to the composition viewer, timeline panel/track/clip and inspector content.
- Files changed: `src/components/EditorShell.tsx`, `src/components/StarterHome.tsx`, `src/components/CompositionViewer.tsx`, `src/components/TimelinePanel.tsx`, `src/components/InspectorPanel.tsx`, `src/index.css`.
- Latest validation run: #291, commit `46b443de0796ca0fe64541ea4fd000c169804db4`: https://github.com/H1lol/Motion-Studio/actions/runs/49698994422. The preceding UI commits caused earlier builds #283–#290 to be superseded/cancelled while the batch was being pushed; #291 is the first run for the consolidated UI changes.
- Visual review on a physical Android device is still required. Do not call the redesign complete based on CSS or build success alone.

## UI polish pass — 2026-12-17 (freebuff, UI only)

- Phone layout fixes:
  - Color and Audio workspaces now always show the viewer on phones (their controls live in the bottom dock). Previously, opening Color/Audio from the "Panel" view hid the preview. The Viewer/Panel toggle is hidden for those workspaces and for Script/Nodes, where the old `div:last-child` rule also shrank the workspace tab strip.
  - The pane toggle now uses its own `ms-pane-toggle` class instead of `div:last-child`.
  - Phone scrollbars are fully hidden (the late desktop `scrollbar-width: thin` rule was overriding the phone rule, and the timeline had an inline thin scrollbar).
- Dialogs: one shared Atelier dialog style (`ms-dialog`, `ms-dialog-head`) for New Project, Settings, Composition, Snapshots, Shortcuts and Command Palette. Rounded surfaces, 40–46 px fields, larger type, soft focus ring on text fields (no white outline box), phone bottom sheets with a drag handle, and a top sheet for the command palette.
- Settings: theme cards now show a small swatch preview; accent chips show pressed state.
- Touch targets on phones: icon buttons (keyframe/expression toggles, layer reorder, quick strip, node bypass, timeline layer eye/expander) are 30–34 px; chips and mini buttons are 34 px; timeline layer labels are roomier; Color scope mode buttons and the timeline Add Layer / node Add menus are larger.
- Home: hero actions now form a 3-button grid (New Project full width, Open + Import side by side); home buttons are 40 px on desktop as well; card menu button is 36 px on phones.
- Viewer toolbar: fits one row on phones without clipping (composition meta hidden on phones; icons compacted under 380 px). Muted/duplicate/delete/FX quick actions enlarged.
- Version 2026.1.9 (code 11). Verified in the browser at 360×800, 390×844, 844×390, 1440×900 in Motion Dark, Studio Light and High Contrast. Physical-device touch feel is still unverified.

### UI polish pass follow-up (v2026.1.10, code 12)

- Fixed clipped pop-up menus: the timeline "Add Layer" menu and the node graph "Add" menu now use fixed positioning with outside-tap and Escape closing, so the scrolling toolbars no longer cut them off. The menus scroll when they are long.
- The phone "More actions" menu now closes on any outside tap (window pointer listener instead of a fixed overlay, which the top-bar backdrop blur limited to the bar). Its rows no longer inherit the top-bar chip button style.
- Script workspace on phones: the timeline is hidden there so code and console use the full height; the header wraps into a tabs row and a preset / Reset / Run row, so Run is always reachable; code text is larger.
- Animation graph editor: "Add keyframe" button is 44 px on phones.
- The "Drag corners…" mouse tip in the Move & Transform quick panel is hidden on phones.
- Workspace tab strip no longer shows a scrollbar on tablets.

### UI polish pass follow-up 2 (v2026.1.11, code 13)

- Graph Editor on phones: the curve now gets real height (the panel grows to about 46% of the screen while the curve is open), the layer name row is compact, and interpolation mode chips sit in one swipeable row. (Before, the curve was pushed out of the clipped panel.)
- Timeline clip menu and marker menu now use the larger menu style (44 px rows) and open fully inside the phone viewport; marker diamonds have a 24 px tap zone.
- Node graph: small port buttons ("src", "rgba", etc.) have 32 px tap rows; the node add-menu fix from the previous note still applies.
- 3D workspace on phones: shading mode chips are 32 px tall and all fit in the header (title hidden there).
- Every visible control in Edit, Compositing, Nodes, 3D, Color, Audio, Script and Export measured at least 30 px on a 360 px wide screen in the browser check.
- 3D and Nodes workspaces on phones (below 768 px): the stage / graph column now keeps its height (flex-basis 0) and the settings column below is capped at 40% and scrolls inside itself. Before this, the settings column grew to its full content height, the stage collapsed to 0 px and the graph could be squeezed. Classes: `ms-3d-root`, `ms-3d-stage`, `ms-3d-panel`, `ms-nodes-root`, `ms-nodes-graph`, `ms-nodes-panel`.

### UI polish pass follow-up 3 (v2026.1.12, code 14)

- Phone Edit layout: the selected-layer quick strip is now one swipeable row (was 2–3 wrapped rows), so the viewer keeps its height (canvas grew from ~110 px to ~187 px at 360×800). On ≤380 px wide screens the transport bar tightens so Previous / Play / Next / Loop all stay on screen.
- Color dock on phones: dock children no longer shrink (the scope header used to be covered by the histogram chart), and the scope mode row fits on one line with Reset.
- New Project dialog: the name field starts with "Untitled Project" (selected on focus), so Create works with one tap. Empty names still show the validation message.
- Android shell (MainActivity.kt, UI only): the WebView now pads itself by the system bars and display cutout via `setOnApplyWindowInsetsListener`. Android 15 (targetSdk 35) forces edge-to-edge and Android WebView reports `env(safe-area-inset-*)` as 0, so without this the top bar sat under the clock and the bottom dock under the gesture bar. The existing CSS env() rules stay harmless (0).

### UI polish pass follow-up 4 (v2026.1.13, code 15)

- Timeline touch long-press: holding a clip for ~0.5 s opens the clip action menu (Duplicate, Split, Start/End to Playhead, Hide/Lock, Ripple Delete, Delete); holding a marker pin opens the marker menu. A short vibration fires where supported. Moving the finger more than 8 px or lifting earlier cancels the press, so normal tap-to-select, drag and scrub are unchanged. (`clipLongPressRef` in TimelinePanel, `markerPressRef` / `markerLongPressRef`.)

### UI polish pass follow-up 5 (v2026.1.14, code 16)

- Motion and touch feedback: dialogs on phones slide up 200 ms, pop-up menus fade/scale in 120 ms (fill mode `backwards`, so no leftover transform), pressed buttons brighten slightly on touch screens (`@media (hover: none)`), and the default tap-highlight rectangle is removed. `prefers-reduced-motion` shortens these animations to almost zero.

## Native C++ UI migration — start (2026-12-18, freebuff)

User decision: remove TypeScript and JavaScript from the UI. The phone UI is now written in C++ (with C and Python for scripting). Plan: build the C++ UI beside the web UI, then switch the APK and delete TS/JS. See `docs/NATIVE_UI_MIGRATION.md`.

- **Step 1 (done, not yet wired into the APK):** new portable UI core at `native/cpp/include/ms_ui.hpp` + `native/cpp/ui/`:
  - `ui_theme.cpp` (deep-ink + light tokens, same values as the web `--ms-*`/`--at-*` tokens), `ui_draw.cpp` (draw list, text measure/elide, font roles from the APK's Inter / JetBrains Mono files), `ui_icons.cpp` (10 stroke icons, no image assets).
  - `ui_home.cpp` (Home: top bar, hero, New Project / Open / Import Media, 4 starter templates, Recent Projects, search, empty state), `ui_sheet.cpp` (New Project bottom sheet + small Studio settings sheet with Dark/Light switch), `ui_editor.cpp` (editor placeholder with Back), `ui_app.cpp` (state, hit regions, tap dispatch, name typing/backspace, Escape), `ui_soft_render.cpp` (software RGBA rasteriser for previews/tests).
  - Tools: `tools/ms_ui_preview.cpp` (offscreen frame -> raw RGBA), `native/python/tools/rgba_to_png.py` (RGBA -> PNG, stdlib only), `tools/ms_ui_test.cpp` (CTest `ms_ui_test`). CMake adds the UI sources to `ms_core`, registers `ms_ui_test`, and builds `ms_ui_preview` when `MS_BUILD_TESTS=ON`.
  - Local check: g++ 13 build clean at `-O2 -Wall -Wextra` (only the existing stb warning); `ms_ui_test` all checks passed; previews rendered at 390x844 (dark + light), 320x720 and compared with the web Home / New Project screenshots (`shots/native-*.png`). No Android SDK/NDK/JDK in this VM, so the APK was not rebuilt here; CI compiles the new sources through `ms_core`.
- **Not yet done:** Editor shell, Viewer/transport, Timeline/graph editor, Inspector, workspace screens (Animation, Compositing, Nodes, 3D, Color, Audio, Script, Export), engine bridge, NativeActivity + EGL/GLES backend, embedded Python, then removal of the TS UI, Vite and npm tasks. The web UI still ships unchanged until then.
