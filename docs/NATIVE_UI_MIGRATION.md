# Native C++ UI migration

**Decision (2026-12-18):** the phone UI moves from TypeScript/React/WebView to
pure C++ (with C and Python for scripting). The TypeScript UI stays in place
and keeps shipping while the C++ UI is built beside it. When the C++ screens
cover the app, the web UI, Vite and npm are removed from the build and the APK
switches to the NativeActivity shell.

## Target stack

| Layer | Language | Where |
|-------|----------|-------|
| UI layout, widgets, input, hit testing | C++17 | `native/cpp/ui/`, public API `include/ms_ui.hpp` |
| UI drawing on Android | C++ (EGL + OpenGL ES 3) | `android/app/src/main/cpp/` (next step) |
| Engine, compositor, timeline model, text | C++17 (existing) | `native/cpp/` |
| Scripting workspace, tools | Python (embedded CPython, C) | `native/python/` |
| Android glue (lifecycle, keyboard, file picker, audio, MediaCodec) | small Kotlin layer | `android/.../kotlin/` (kept minimal; NativeActivity removes the WebView) |

The C++ UI core is portable. `App::layout()` builds a `DrawList` of simple
commands (rounded rects, gradients, lines, rings, glows, text) and records
`Hit` regions. A backend paints the list:

- `render_software()` — RGBA rasteriser for desktop preview and tests (already
  in place, uses the existing stb_truetype text module and Inter / JetBrains
  Mono fonts from `android/app/src/main/res/font`).
- Android GLES backend — to be added with the NativeActivity shell. It maps
  1 dp to `density` pixels and draws the same command list.

## Progress

### Step 1 — core, Home, New Project (done, not yet in the APK)

- `include/ms_ui.hpp`: colours, deep-ink and light theme tokens (same values as
  the web `--ms-*` / `--at-*` tokens), `DrawList`, `App`, `Hit`, actions.
- `ui/ui_theme.cpp`, `ui/ui_draw.cpp`, `ui/ui_icons.cpp`: tokens, draw-list
  builder, text measuring and 10 vector icons drawn as strokes (no images).
- `ui/ui_home.cpp`: Home screen — top bar with gear, hero card, New Project,
  Open, Import Media, 4 starter templates, Recent Projects, search field and
  the empty state with Create Project / Import Media.
- `ui/ui_sheet.cpp`: New Project bottom sheet (name, preset cycle, FPS cycle,
  duration cycle, colour swatch, Color & Audio row, Cancel / Create, blank-name
  error) and a small Studio settings sheet with the Dark / Light switch.
- `ui/ui_editor.cpp`: Editor placeholder with back button; replaced screen by
  screen in the next steps.
- `ui/ui_app.cpp`: navigation, hit testing, tap dispatch, text input for the
  name field, Escape handling.
- `ui/ui_soft_render.cpp`: software rasteriser for previews and tests.
- Tools: `tools/ms_ui_preview.cpp` (writes raw RGBA), Python
  `native/python/tools/rgba_to_png.py` (raw RGBA to PNG), `tools/ms_ui_test.cpp`
  (unit test, registered with CTest as `ms_ui_test`).
- Local check 2026-12-18: built with g++ 13 at `-O2 -Wall -Wextra` (only the
  pre-existing stb_truetype warning), `ms_ui_test` all checks passed, Home and
  sheets rendered at 390x844 (dark + light) and 320x720 and compared with the
  web screenshots. No Android SDK/NDK/JDK in this VM, so the APK was not built
  here; CI builds the new sources through `ms_core`.

### Step 2 — Editor shell, viewer and transport (done, not yet in the APK)

- `ui/ui_editor.cpp`: top bar (Back, logo image, project title, Export
  button), scrollable workspace tab strip (Edit, Animation, Compositing,
  Nodes, 3D, Color, Audio, Script) with auto-scroll to the active tab and
  drag scrolling, viewer with composition canvas and animated title preview,
  transport bar (timecode, previous/next frame, Play/Pause, loop), and the
  Export panel (format, resolution, frame rate, duration). Nodes, 3D, Color,
  Audio and Script show a placeholder card until they are ported.
- `App`: workspace state, playhead (`current_time`), Play/Pause, step frame,
  loop, `tick(dt)` playback advance, Export toggle that returns to the last
  workspace, Escape closes Export first.
- `ui/ui_icons.cpp`: added cursor, activity, layers, branch, cube, palette,
  code, download, play, pause, loop and step icons.
- Tests in `ms_ui_test`: top bar, tabs, strip drag, Export round-trip,
  transport behaviour, small-phone fit, Editor software render.

### Step 3 — Timeline and graph editor (done, not yet in the APK)

- `ui/ui_timeline.cpp` (new): timeline dock under the viewer in Edit and
  Compositing — header with layer count and Curves chip, time ruler with
  major/minor ticks and a draggable playhead timecode bubble, layer label
  column, track rows with grid, clip blocks (colour tag, name, keyframe dots,
  trim grips on the selected clip) and the playhead line. The graph editor
  dock in Animation has + Key / Reverse / Timeline chips, property chips with
  key counts (X, Y, Scale, Rotation, Opacity), interpolation chips (Linear,
  Ease In, Ease Out, Bezier, Hold), and a curve plot with the playhead,
  keyframe points, value labels and an empty-state add button.
- `App`: `Layer`, `Keyframe`, `Interp`, `Prop` model; `layers`,
  `selected_layer`, `graph_prop`, `selected_key`; timeline/graph geometry
  fields; `seek()` and `eval_prop()`; actions `ActGraphProp`, `ActGraphMode`,
  `ActGraphKey`, `ActGraphAddKey`, `ActGraphReverse`. New projects and
  templates seed three starter layers with keyframes.
- Gestures in `ui_app.cpp`: ruler scrub (stops playback), tap clip or label to
  select a layer, drag a clip to move it (frame snapped, clamped to the
  composition), drag either clip edge to trim (end fixed on left trim, minimum
  length 2 frames or 0.1 s), graph keyframe tap to select and seek, tap empty
  plot to seek. Long-press menu added in Step 4.
- Tests in `ms_ui_test`: timeline layout, ruler scrub, clip select, move,
  clamp, trim end/start/min length, graph dock, curve drawing, keyframe
  select, interpolation chips, + Key insert/update, Reverse, property switch
  and empty state, small-phone fit, graph software render.

### Step 4 — Inspector, quick layer strip, clip long-press menu (done, not yet in the APK)

- `ui/ui_inspector.cpp` (new): quick layer strip under the viewer (42 dp):
  sideways-scrolling layer pills with colour dots select a layer; three
  buttons on the right open the inspector (Adjust), duplicate or delete the
  selected layer. Inspector dock: header with layer name, Reset and
  Timeline/Curves chips, five transform rows (X, Y, Scale, Rotation, Opacity)
  with a keyframe diamond (amber at the playhead, accent when keyed, dim when
  empty), label, slider and live value. Slider ranges match the web inspector
  (X ±960 px, Y ±540 px, Scale 10–300 %, Rotation ±180°, Opacity 0–100 %).
- `ui/ui_timeline.cpp`: `layout_clip_menu()` — clip long-press popup with the
  clip name and Duplicate, Split at Playhead (disabled when the playhead is
  not inside the clip), Ripple Delete and Delete, plus an outside-tap scrim.
- `App`: `inspector_open`, quick strip / inspector / clip menu state and
  geometry, `set_prop_value()` (updates the key at the playhead or adds one),
  `toggle_prop_key()`, `has_key_at_playhead()`, `can_split_layer()`;
  actions `ActLayerSelect`, `ActLayerDuplicate`, `ActLayerDelete`,
  `ActLayerRippleDelete`, `ActLayerSplit`, `ActInspectorToggle`,
  `ActInspectorReset`, `ActPropKey`, `ActClipMenuClose`. `default_prop_value()`
  makes unkeyed Scale and Opacity show 100 %.
- Gestures in `ui_app.cpp`: pill scroll and tap, inspector slider drag, and
  long press on a clip (0.48 s hold counted by `tick()`, cancelled by a drag)
  opens the clip menu; Duplicate inserts `<name> Copy` above the clip, Split
  cuts at the frame-snapped playhead into `<name>` and `<name> (2)` with a
  boundary key so the curve stays continuous, Delete removes the clip, Ripple
  Delete also slides clips that start at or after the removed clip's end left
  by its length. Escape closes the clip menu, then the inspector, then leaves.
- `ui/ui_icons.cpp`: added sliders, copy, trash, diamond and scissors icons.
- Tests in `ms_ui_test`: quick strip placement, pills, Adjust / Duplicate /
  Delete, inspector rows, slider drag updating and adding keys, diamond
  toggle, Reset, Animation inspector, Escape order, small-phone fit, long-press
  timing, menu items, split halves and keys, duplicate, delete, ripple delete
  gap closing, outside tap, Escape, drag cancel, inspector software render.
- Previews: `shots/native-inspector-390.png`,
  `native-inspector-light-390.png`, `native-inspector-anim-390.png`,
  `native-clip-menu-390.png` (gitignored).

### Next steps

1. **Workspaces**: Nodes, 3D, Color (scopes), Audio (mixer), Script (embedded
   Python coming with the runtime step).
2. **State bridge**: connect `App` actions to the C++ engine's project session
   (open, save, undo, render frame into the viewer canvas).
3. **Android shell**: NativeActivity + EGL/GLES backend + input (touch,
   keyboard text via `InputConnection`), move the fonts into assets, drop the
   WebView and the Vite/npm Gradle tasks, then delete `src/` TS/JS.
4. **Python**: embed CPython for the Script workspace (planned separately in
   `docs/PYTHON_SCRIPTING_AND_TERMINAL_PLAN.md`).

## Build / preview (desktop)

```bash
# in ms/MotionStudio_Rebuild/native/cpp
# ms_ui_preview + ms_ui_test are built by CMake when MS_BUILD_TESTS=ON:
cmake -S . -B build -DMS_BUILD_TESTS=ON
cmake --build build --target ms_ui_preview ms_ui_test
./build/ms_ui_preview --width 390 --height 844 --out /tmp/ui.rgba [--sheet newproject|settings] [--light] [--tap X,Y]
python3 ../python/tools/rgba_to_png.py /tmp/ui.rgba 390 844 /tmp/ui.png
```
