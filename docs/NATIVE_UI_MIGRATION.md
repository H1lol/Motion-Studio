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

### Next steps

1. **Timeline + graph editor**: ruler, tracks, clips, playhead, drag / trim,
   long-press menus, keyframe curve editor.
2. **Inspector** and the quick layer strip under the viewer.
3. **Workspaces**: Nodes, 3D, Color (scopes), Audio (mixer), Script (embedded
   Python coming with the runtime step).
4. **State bridge**: connect `App` actions to the C++ engine's project session
   (open, save, undo, render frame into the viewer canvas).
5. **Android shell**: NativeActivity + EGL/GLES backend + input (touch,
   keyboard text via `InputConnection`), move the fonts into assets, drop the
   WebView and the Vite/npm Gradle tasks, then delete `src/` TS/JS.
6. **Python**: embed CPython for the Script workspace (planned separately in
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
