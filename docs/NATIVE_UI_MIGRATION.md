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

### Step 5 — Workspaces: Nodes, 3D, Color, Audio, Script (done, not yet in the APK)

- `ui/ui_workspaces.cpp` (new): shared workspace state and widgets —
  `seed_workspaces()` (default graph, grade, mixer, script, layer 3D/audio
  fields), slider rows (`slider_row`, `mini_slider`, `chip_button`,
  `draw_meter`), `set_ws_slider()` / `ws_dragging_slider()`, the Look LUT and
  sample script tables, `run_script()` and `run_terminal_command()`.
- `ui/ui_nodes.cpp` (new): Nodes workspace — bar with node/edge counts and
  Layout / Add chips, graph canvas with dot grid, node cards (category colour
  dot, title, input / output ports, OFF badge when bypassed), bezier edges,
  drag to move a card, tap an output port then an input port to connect
  (cycles are blocked with a notice; tapping an input with no link removes its
  edge), Add menu with the eight categories (Color, Blur, Keying, Stylize,
  Glow, Transform, Merge, Utility) and an outside-tap scrim. Inspector panel:
  category `id`, parameter sliders per category (Grade, Blur, ChromaKey, Glow,
  Stylize, Transform, Merge mix + Blend cycle), Unlink chips for the node's
  edges, and the graph summary (`→ Out · C 110% · B 8px`).
- `ui/ui_stage3d.cpp` (new): 3D workspace — title + Reset row, shading chips
  (Wireframe, Solid, Material, Rendered), viewport with a perspective grid
  that follows Orbit Y, projected layer shapes for the five geometry kinds
  (plane card with name, studio rig, torus knot, heightfield, particle cloud)
  using the layer transform and X/Y/Scale keys, selection brackets, layer
  chip strip, geometry cycle chip and sliders (Z Depth, Rotate X/Y,
  Roughness, Metalness, Camera FOV, Orbit Y).
- `ui/ui_color.cpp` (new): Color workspace — Reset chip, scope mode chips
  (Hist, Parade, Wave, Vector), scope card drawing synthetic bins from the
  grade and playhead (four curves, parade bars, waveform blocks, vectorscope
  ring with dots), Look LUT cycle chip, and ten sliders (Exposure, Contrast,
  Saturation, Temp, Tint, Highlights, Shadows, Lift, Gain, LUT Mix). Content
  scrolls vertically on short screens.
- `ui/ui_audio.cpp` (new): Audio workspace — Tone chip, PEAK readout, Master
  card (waveform bars, level meter, Gain slider) and one card per layer:
  Solo / Mute, meter, Gain, Pan, Fade In / Out, three-band EQ (L, M, H). The
  card list scrolls vertically when it does not fit.
- `ui/ui_script.cpp` (new): Script workspace — Script | Terminal surface
  chips; Script surface: preset cycle chip, Reset and Run, code editor with
  line numbers and a focus caret, Console with the error banner and log
  lines; Terminal surface: log with kind prefixes, input row with Run and a
  Clear chip. Typing goes through `type_text()` / `key_backspace()` (Enter in
  the terminal runs the command).
- Actions added: `ActNodeSelect`, `ActNodeAddMenu`, `ActNodeAddMenuClose`,
  `ActNodeAdd`, `ActNodeBypass`, `ActNodeDelete`, `ActNodeAutoLayout`,
  `ActNodeOut`, `ActNodeIn`, `ActNodeUnlink`, `ActNodeBlend`, `ActShading`,
  `ActStageReset`, `ActGeomCycle`, `ActScopeMode`, `ActGradeReset`,
  `ActLutCycle`, `ActAudioTone`, `ActAudioSolo`, `ActAudioMute`,
  `ActScriptSurface`, `ActScriptPreset`, `ActScriptReset`, `ActScriptRun`,
  `ActScriptFocus`, `ActTerminalFocus`, `ActTerminalRun`, `ActTerminalClear`.
- `App`: `nodes`, `edges`, `selected_node`, `node_add_menu`, `node_link_from`,
  `node_notice`, `node_canvas_rect`; `shading_mode`, `orbit_yaw`,
  `orbit_pitch`, `camera_fov`; `grade`, `scope_mode`; `master_gain_db`,
  `audio_tone`; `script_surface`, `script_preset`, `script_code`,
  `script_focus`, `script_logs`, `script_error`, `term_entries`, `term_input`,
  `term_focus`; `page_scroll`, `page_scroll_max`, `page_rect`, `ws_sliders`
  (`SliderRegion` rows registered by the layouts and dragged in
  `ui_app.cpp`). `Layer` gains 3D fields (`z`, `rot_x`, `rot_y`, `geometry`,
  `roughness`, `metalness`) and mixer fields (`audio_gain`, `audio_pan`,
  `fade_in`, `fade_out`, `eq_low/mid/high`, `muted`, `solo`).
- `ui/ui_app.cpp`: slider drag priority, node card drag, page scroll drag,
  script / terminal text routing, Escape closes the node Add menu, cancels a
  pending link, then drops code / terminal focus before leaving the editor.
- `ui/ui_icons.cpp`: added refresh, terminal, eye, eye-off and unlink icons.
- Script presets: five sample scripts from the web editor. Run applies the
  Cinema Teal & Orange preset natively to the grade (contrast 114, saturation
  112, Teal & Orange LUT at 75%); the other presets log the layer count and
  report that the Python runtime is not connected yet (CPython step).
  Terminal commands: `help`, `clear`, `layers`, `project`, `grade`.
- Tests in `ms_ui_test`: Nodes (default graph, menu, add, slider drag, bypass,
  port linking, cycle block, Merge inputs and Blend, unlink, delete rules,
  auto layout, card drag, Escape, 320 dp fit), 3D (shading, geometry cycle,
  layer strip, all sliders, Reset, 320 dp fit), Color (scope modes and plots,
  all ten sliders, Look cycle, Reset, page scroll, 320 dp fit), Audio (master
  gain, Solo / Mute, track sliders, Tone, page scroll, empty state, 320 dp
  fit), Script (preset cycle, Reset, focus + typing + backspace, Run for the
  cinema and Python presets, terminal commands and errors, Clear, surfaces,
  Escape order, 320 dp fit), and software renders of all five workspaces.
- Previews: `shots/native-nodes-390.png`, `native-3d-390.png`,
  `native-color-390.png`, `native-color-vector-390.png`, `native-audio-390.png`,
  `native-script-390.png`, `native-terminal-390.png` (gitignored).

### Step 6 — State bridge: App <-> C++ engine (done, not yet in the APK)

- `ui/ui_bridge.cpp` + `ui/ui_bridge.hpp` (new): the App model is copied into
  the engine's `ProjectSession` and the engine's snapshot undo is used as the
  undo stack.
  - **Layers -> clips**: every App layer becomes a text clip on the engine's
    video track (bottom layer first, so App index 0 stays on top). Text content
    is the layer name, colour is the layer tag, and the X / Y / Scale / Opacity
    keyframes become the engine motion curves (`pos_x`, `pos_y`, `scale`,
    `rotation`, `opacity`, clip-local seconds). Layer 3D fields and audio
    mixer fields travel in the clip record (`layer_ui`); they are stored but
    not rendered yet. The node graph travels in the document `ui_state` block
    (also stored, not composited).
  - **Preview units**: the engine composites translation keys and text sizes in
    render pixels, so while a project is open the bridge keeps them in preview
    pixels (frame 480 px wide, `kBridgePreviewW`; scale = 480 / project width,
    clamped 0.25..1). `save_project()` converts clips to project pixels before
    writing the `.msproj` file and back afterwards; `open_project()` reads the
    file in project pixels.
  - **Grade + Look + tint**: `ColorGrade` maps to the engine master grade
    (contrast and saturation / 100, temperature and shadows / highlights / 50,
    lift, gamma, gain). Tint is engine master state (`set_grade_tint()`,
    -1..1; stored, not applied to pixels yet). The Look chip loads
    `assets/looks/*.cube` into the engine look slot with the LUT intensity as
    strength; the engine owns the look slot, resolved path and strength
    (`set_look_preset()`, `load_look()`, `look_path()`, `look_strength()`).
    All of it is written into the document `master` object, so save, open and
    engine undo / redo restore the Look with no side stack. Shaders and LUT
    files load from `MS_UI_TEXT_FONT_DIR` / `MS_UI_LOOKS_DIR` (CMake) or
    `set_ui_engine_dirs()` (Android shell).
  - **Render into the viewer**: `bridge_render_viewer()` syncs the App, seeks
    the engine to the playhead, renders the frame at the preview size and
    publishes it as the named image `viewer` (`set_ui_image()` in
    `ui/ui_image.cpp`). `layout_viewer()` renders on demand when
    `needs_frame` is set and draws `viewer` inside the rounded canvas; the
    synthetic title card is only the fallback when no frame exists.
  - **Undo / redo**: `bridge_push_undo()` syncs the engine and calls
    `ProjectSession::push_undo()` before every undoable App edit (layer
    delete / duplicate / ripple delete / split, inspector slider drag, key
    toggle, graph key add / reverse / mode, timeline clip move / trim, every
    workspace slider drag, grade reset, Look cycle, cinema script run, node
    add / delete / bypass / link / unlink / blend / layout / card drag, 3D
    shading / geometry / stage reset, audio tone / mute / solo). `undo()` /
    `redo()` restore the engine snapshot and mirror clips, grade, Look, tint,
    layer 3D / audio fields and the node graph back into the App.
- `App` API (`ms_ui.hpp`): `open_project(path)`, `save_project(path)` /
  `save_project()`, `undo()`, `redo()`, `can_undo()`, `can_redo()`,
  `render_viewer_frame()`, fields `project_path`, `open_path` (path handed in
  by the host file picker), `bridge_notice` and `project_dirty`. `App` is now
  non-copyable (it owns the bridge). New actions `ActUndo`, `ActRedo`,
  `ActSave`; `ActHomeOpen` opens `open_path` when set.
- `ui/ui_editor.cpp`: top bar gets Save and Undo icon buttons left of Export,
  and the title shows a dot (`•`) while the project has unsaved edits. The
  last open / save / undo message shows as a pill at the bottom-left of the
  viewer. `ActSheetCreate` and `ActTemplate` start a new engine project.
- `ui/ui_icons.cpp`: added Undo and Save icons.
- `ui/ui_app.cpp`: bridge calls for new project / template, `ActUndo`,
  `ActRedo`, `ActSave`, `ActHomeOpen`, and undo snapshots at the edit sites.
- `tools/ms_ui_preview.cpp`: `--open FILE`, `--save FILE`, `--undo N` flags;
  prints layers, viewer frame size, dirty flag, path and notice.
- Tests in `ms_ui_test`: engine preview frame size and content, layer -> clip
  mapping, frame change over the playhead, viewer image command, delete ->
  undo -> redo (layers, timing, names, keys, colour, engine clips), inspector
  drag key mirrored at preview scale and undone, grade slider mirrored and
  undone, Look load and undo, save without a path notice, save in document
  units (`tx_size` 128, `keys_pos_y` `[[0, 60,`), open in a fresh App (title,
  layers, timing, colour, keys, grade, notice, clean undo stack, rendered
  frame, live seek), open of a missing file, Home Open with a picked path,
  New Project reset, Vertical Story 1080x1920 -> 480x852 frame. The test links
  `ms_engine.hpp` through `ui_bridge.hpp`; UI node types are qualified there.
- Previews: `shots/native-bridge-1-390.png` (saved notice, engine frame),
  `shots/native-bridge-2-390.png` (opened project), `shots/native-bridge-3-390.png`
  (after deleting the Title layer: dirty dot, two layers rendered) (gitignored).

### Step 6b — Remaining App state in the engine document (done, not yet in the APK)

- `include/ms_project.hpp`: `MasterState` gains `tint`, `look`, `look_strength`
  and `look_path`; `ClipInfo` gains `ClipUiState ui` (3D stage and audio
  fields); `ClipMotion` gains a `rotation` curve; new `UiDocState`,
  `UiNodeState` and `UiEdgeState` hold the workspace state (3D stage, audio
  master, node graph) in `ProjectSession::ui_state()`.
- `engine/project_session.cpp`: writes / reads `keys_rotation`, the clip
  `layer_ui` object, the master tint / look fields and the root `ui_state`
  object. Older documents without these keys load with defaults.
- `engine/engine.cpp` + `include/ms_engine.hpp`: the engine owns the look
  slot, path and strength (`set_look_preset`, `set_look_strength`,
  `load_look`, `clear_look`, `look_path`, `look_preset`) and the grade tint
  (`set_grade_tint`, `grade_tint`). `sync_master_state()` writes them and
  `apply_master_state()` reloads the LUT on load, open and undo / redo.
- `ui/ui_bridge.cpp`: the parallel `LookAux` undo / redo stack and the
  `look_loaded` cache are removed. `bridge_sync()` syncs clips, grade and the
  `ui_state` block. `pull_ui()` mirrors the workspace state back after open /
  undo / redo. Rotation keys map 1:1 (degrees).
- Tests in `ms_ui_test`: Look, tint, rotation keys, layer 3D / audio fields,
  3D stage, audio master and node graph survive save and open; Look and node
  edits undo / redo through the engine snapshot only.
- Previews: `shots/doc-state-editor-390.png`, `shots/doc-state-color-390.png`,
  `shots/doc-state-nodes-390.png` (gitignored).

### Step 7 — preview in every workspace (done, not yet in the APK)

- `ui/ui_editor.cpp`: Nodes, 3D, Color, Audio and Script get a compact
  `LIVE PREVIEW` strip under the workspace tabs (`layout_mini_viewer`,
  104 dp): the engine frame for the playhead in a rounded canvas on the
  left, timecode and "Tap to open Edit" on the right. Tapping the strip
  opens the Edit workspace (full viewer). The workspace layout starts below
  the strip. Edit, Animation and Compositing keep the full viewer.
- Tests in `ms_ui_test`: every workspace renders the preview frame and shows
  the strip, tapping the strip opens Edit, and the strip fits 320 dp without
  shrinking the Nodes canvas below 100 dp.
- Previews: `shots/preview-nodes-390.png`, `preview-color-390.png`,
  `preview-3d-390.png`, `preview-audio-390.png`, `preview-script-390.png`
  (gitignored).

### Step 8 — Kdenlive projects and Blender meshes (done, not yet in the APK)

- `include/ms_interop.hpp`, `interop/interop.cpp` (new, in `ms_core`):
  self-contained readers with no MLT or Blender dependency.
  - `kdenlive_read()` parses a Kdenlive / MLT XML project (`.kdenlive`,
    `.mlt`): profile size and frame rate, producers and chains (resource,
    service, `kdenlive:clipname`), playlists (entries, in / out, blanks) and
    the project tractor (tracks, `hide="video"` audio tracks). Times accept
    MLT clocks and frame counts. FBX / USD are not read here.
  - `mesh_read()` reads Blender mesh exports: OBJ (vertices, faces, bounds),
    STL binary and ASCII (triangles, bounds), GLB and glTF (POSITION
    accessor count and min / max from the JSON chunk). `.fbx`, `.usd`,
    `.usda` and `.usdc` return a notice that says to export GLB or OBJ.
- `ui/ui_bridge.cpp`: `bridge_import_kdenlive()` turns the parsed project into
  a new App / engine project: title from the file name, size and fps from the
  profile, duration from the last clip, video tracks become layers (top track
  first, clip name and timing kept, a colour tag per track), audio-only
  tracks are skipped and counted in the notice. `bridge_import_mesh()` adds a
  selected layer on top with `geometry = 5` (imported mesh), path, vertex /
  face counts and bounds, opens the 3D workspace, pushes an undo snapshot so
  undo removes the layer, and syncs the engine.
- `include/ms_ui.hpp`, `ui/ui_app.cpp`: `Layer` gains `mesh_path`,
  `mesh_vertices`, `mesh_faces`, `mesh_min`, `mesh_max`; `App` gains
  `doc_width` / `doc_height` (imported size, 0 = preset) and `import_file()`.
  `open_project()` routes `.kdenlive` / `.mlt` and mesh paths to the right
  importer, so Home Open and the host file picker work with all three kinds.
  `ActHomeImport` imports `open_path` (or shows a notice when it is empty).
- `ui/ui_editor.cpp`: document size helper uses the imported size for the
  canvas aspect, the resolution chip and the Export panel. The mini preview
  strip shows the last import notice instead of the hint while it shows.
- `ui/ui_stage3d.cpp`: geometry list gains `Imported Mesh`; the stage draws
  a wireframe box scaled from the mesh bounds with the vertex count below it.
  The geometry cycle reaches the mesh shape only for mesh layers.
- `include/ms_project.hpp`, `engine/project_session.cpp`: `ClipUiState` gains
  the mesh fields; the clip `layer_ui` record stores them under `"mesh"`
  when present, so save, open and undo keep an imported mesh layer.
- Tests in `ms_ui_test`: Kdenlive reader (profile, video / audio tracks,
  clip names, in / out, blanks), import (title, size, fps, duration, layer
  order, timing, notice, clean undo stack, 16:9 preview frame, saved and
  reopened as `.msproj`), Home Open / Import with a Kdenlive path, a bad file
  notice; OBJ, binary STL and GLB readers; mesh import (selected layer,
  geometry, counts, bounds, notice in the strip, 3D labels, undo / redo,
  geometry cycle, saved `"mesh"` record and reopen), Home Import with a GLB,
  and the FBX notice.
- Previews: `shots/import-kdenlive-390.png`, `shots/import-mesh-390.png`
  (gitignored).

### Step 9 — rotation and tint in the renderer (done, not yet in the APK)

- `media/timeline_player.cpp`, `include/ms_timeline_player.hpp`: the clip
  transform now includes the `rotation` curve (degrees, clockwise about the
  frame centre). `clip_transform()` takes an optional `rotation` output;
  parenting folds each ancestor's rotation in (the angles add and the child's
  offset turns with the ancestors). `blit_transformed()` takes a rotation and
  inverse-maps every pixel about the frame centre; a zero rotation runs the
  old code path unchanged, so existing renders are byte-identical.
  `hit_test()` turns the tap point back into the unrotated clip box and
  `clip_bounds()` returns the axis-aligned box around the turned clip, so the
  pick, the outline box and the picture always agree.
- `color/finishing.cpp`, `include/ms_finishing.hpp`: `GradeSettings` gains
  `tint` (-1..1, a green against magenta shift of the green channel, with a
  smaller opposite shift on red and blue). Exposure / contrast / saturation
  at their defaults skip the `ColorPipeline::apply_grade()` pass, so a
  tint-only grade is exact.
- `engine/engine.cpp`: `render_frame()` runs the finishing grade when the
  grade pass is on or the master tint is non-zero (tint used to be stored
  but never reached the pixels); `render_signature()` mixes the tint.
- `ui/ui_bridge.cpp`: `bridge_sync()` gives every clip an id (1..N, bottom
  first). Bridge clips used to carry id 0, so the preview pick and the
  selection outline could not name a clip.
- Tests in `ms_ui_test`: a tint-only grade changes the rendered frame and
  undo restores it; a rotation key is copied into the engine curve, changes
  the frame, gives clip bounds equal to the turned 480x270 box and keeps the
  frame centre pickable; bridge clips carry an id.
- Previews: `shots/engine-tpl-390.png`, `shots/engine-rot-390.png` (title
  turned 18 degrees), `shots/engine-tint-390.png` (master tint 0.5)
  (gitignored).

### Step 10 — the node graph in the renderer (done, not yet in the APK)

- `ui/ui_bridge.cpp`: `build_comp_graph()` maps the Nodes workspace graph
  onto the engine comp graph (`Engine::comp_graph()`) on every sync. Comp
  Input becomes a `Read` node with an empty path, so it reads the timeline
  composite. Color becomes `Grade` (exposure, contrast / 100, saturation /
  100), Blur becomes `Blur` (radius), Transform becomes `Transform` (rotate,
  scale / 100) and Merge becomes `Merge` (mix). Keying, Stylize, Glow and
  Utility nodes, and every bypassed node, pass their first input straight
  through to their outputs. `set_comp_active()` turns the comp on only while
  the graph holds a real effect node: the default Comp Input -> Media Out
  graph keeps the plain timeline render path.
- `include/ms_node_graph.hpp`, `graph/node_graph.cpp`: `NodeGraph::clear()`
  (keeps the read provider) and the `Grade` op gains an optional
  `saturation` parameter (default 1.0 leaves the pass untouched).
- Tests in `ms_ui_test`: the default graph does not cook a comp; a wired Blur
  node makes the comp active and changes the rendered frame; a bypassed node
  passes the plain frame through; un-bypassing blurs the frame again; a Merge
  node over the composite and the blurred branch changes the picture; an
  empty graph returns the plain timeline frame.
- Previews: `shots/engine-nodes-plain-390.png` (default graph in the Nodes
  workspace) and `shots/engine-nodes-390.png` (Grade 150 / 125 / +0.3 EV then
  Blur 10 wired before Media Out) (gitignored).

### Step 11 — Android shell, first cut (started; in the APK, not yet the default launcher)

- `include/ms_ui_shell.hpp`, `ui/ui_shell.cpp` (new, in `ms_core`): portable
  host shell. Owns one `App`; `shell_resize()` maps surface pixels to dp with
  the display density and picks a raster scale (density, capped so a frame
  stays within `kShellMaxPixels` = 1,000,000 pixels, never below 1 px/dp).
  `shell_pointer_down/move/up` convert surface pixels to dp and call the App;
  `shell_text` / `shell_key` (0 backspace, 1 enter, 2 escape / back) feed the
  keyboard; `shell_tick` advances playback and the long-press timer and
  reports `shell_animating`; `shell_render` lays out the App and rasterises
  the scaled draw list (`scale_draw_list`) into an RGBA8 frame only when the
  App needs one. `shell_pick_result` / `shell_save_file` hand picked paths to
  `open_project` / `import_file` / `save_project(path)`; `shell_wants_keyboard`
  tells the host when a text field has focus; `shell_take_save` hands back the
  path of a finished save; `shell_set_asset_dirs` feeds the UI fonts, engine
  text fonts and Look LUT folders.
- `include/ms_ui.hpp`, `ui/ui_app.cpp`: `Pick` (None / Open / Import / Save)
  and `App::pick_request`, set when Home Open, Home Import or Save needs a
  file picker; `App::save_done` / `save_done_path` record a finished save for
  the host; `App::animating()` exposes the timer need.
- `ui/ui_soft_render.cpp`: `blend()` fast path for fully opaque pixels (no
  divisions, same rounding). Existing renders are byte-identical.
- `android/app/src/main/cpp/ms_ui_egl.h/.cpp` (new): EGL display, GLES 2
  context and window surface on the SurfaceView window; the shell frame is
  uploaded as one RGBA texture (`glTexImage2D` / `glTexSubImage2D`, linear
  filtering) and drawn as a full-view quad flipped so frame row 0 is the top.
- `android/app/src/main/cpp/ms_ui_jni.cpp` (new): JNI entry points for
  `com.motionstudio.app.nativeui.NativeUi` (`nativeStart`, `nativeResize`,
  `nativeStop`, `nativePointer`, `nativeText`, `nativeKey`, `nativePicked`,
  `nativeTick`, `nativeAnimating`). Each call runs on the UI thread, applies
  the event to the shell, presents a new frame when there is one, then
  answers the shell: picker request -> `onPickRequest(kind)`, keyboard focus
  -> `onKeyboard(show)`, finished save -> `onSaveDone(path)`.
- `android/app/src/main/cpp/CMakeLists.txt`: new `motionstudio_ui` shared
  library (JNI glue + EGL presenter, links `ms_core`, `motionstudio_native`,
  EGL, GLESv2, android, log) -> `libmotionstudio_ui.so` in the APK.
- Kotlin `com.motionstudio.app.nativeui` (new):
  - `NativeUi`: loads `motionstudio_ui`, external functions, `@JvmStatic`
    callbacks `onPickRequest` / `onKeyboard` / `onSaveDone`.
  - `NativeUiDirs`: copies the UI fonts (from `res/font` raw resources),
    `assets/text` and `assets/looks` into `filesDir/native_ui` once (refreshed
    when the size differs), because the C++ text renderer reads plain files.
  - `NativeUiActivity`: FrameLayout + SurfaceView padded by the system bars
    and cutout; touch -> `nativePointer`; a custom SurfaceView +
    InputConnection turns soft / hardware keyboard text into `nativeText` /
    `nativeKey` (composing text is shown live and rolled back with
    backspaces); Back -> `nativeKey(2)` then `finish()`; a 33 ms ticker runs
    only while `nativeAnimating()`. System file picker: Open / Import copy
    the picked document into `filesDir/picked/<name>` and pass that path;
    Save opens `ACTION_CREATE_DOCUMENT`, native saves to `cacheDir/save_out/
    <name>`, `onSaveDone` copies that file into the picked document.
- `AndroidManifest.xml`, `app/proguard-rules.pro`: `NativeUiActivity` is a
  second launcher entry (label "Motion Studio Native"); the WebView
  `MainActivity` stays the default launcher. R8 keeps the `nativeui` classes.
- `tools/ms_ui_preview.cpp`: `--density D` renders through the shell path at
  device density and prints the frame size, raster time and per-command cost.
- Tests in `ms_ui_test`: surface pixels -> dp, bounded frame size and pixel
  budget, redraw only when needed, tap in surface pixels opens the New
  Project sheet, typed text / backspace / Escape, template frame, playback
  tick and animation flag, save picker request -> picked path saves and hands
  the path back, direct save hands the path back, Home Open picker -> project
  opens, cancelled picker shows a notice, Import picker, terminal focus +
  Enter, Escape returns Home and is not handled there, draw-list scaling.
- Local check 2026-12-22 (g++ 13, `-O3`): `ms_ui_test` all 618 checks pass;
  the shell frame at 390x844 dp / density 3 is 680x1471 px (scale 1.743) and
  rasterises in about 90 ms on the test VM (editor) / 85 ms (Home); the plain
  preview path is byte-identical to before the `blend()` fast path. No Android
  SDK/NDK/JDK in this VM: the APK was not built or run here; CI builds
  `libmotionstudio_ui.so` and the Kotlin sources.
- Previews: `shots/android-shell-home.png`, `shots/android-shell-edit.png`
  (shell frame at 680x1471, downscaled copies `-390.png`) (gitignored).

### Step 12 — UI polish pass (2026-12-25)

Visual upgrade of the native C++ UI, with node-editor and 3D-viewport
conventions borrowed from desktop tools (Blender-style node cards, node
dot grid, colour sockets, navigation gizmo, filled active buttons).

- Icons (`ui_internal.hpp`, `ui_icons.cpp`): new stroke icons `Plug` (puzzle),
  `Sun`, `Moon`.
- Home (`ui_home.cpp`): a Plugins button sits left of the settings gear and
  opens the new Plugins sheet; the New Project and Create Project buttons now
  draw a plus icon instead of a text "+"; the primary button gets a soft
  accent under-glow and a top highlight line.
- Plugins sheet (`Sheet::Plugins`, `ActHomePlugins`, `ui_sheet.cpp`): lists
  the built-in effect modules that ship in the engine grouped into 8 packs
  (Blur & Sharpen, Color, Stylize, Keying, Distort, Screen FX, Motion & Looks,
  Channel; 40 modules, ids matching `effects/cpu_effects*`), then installed
  `.msp` plugins from `MspRegistry::instance().list()` (empty state when none).
  Row height adapts to the screen height; blurbs hide on short screens.
- Settings sheet (`ui_sheet.cpp`): theme segment has Moon / Sun icons, the
  active half is a filled accent pill; new ABOUT card with the logo, app name
  and `Native C++ UI · GPL-3.0`.
- Editor top bar (`ui_editor.cpp`): new settings gear (opens the same Studio
  settings sheet) left of Undo; Back 34 dp, logo 24 dp, icon buttons 32 dp so
  the project title still fits on a 390 dp screen. The active workspace tab is
  now a filled accent pill with dark ink instead of a tinted outline.
- Timeline (`ui_timeline.cpp`): Curves chip has the curve icon; clips have a
  rounded body, a lighter tag stripe, a top sheen line, stronger fill on the
  selected clip, rounded trim grips, brighter keyframe diamonds; selected row
  gets an accent edge; the playhead shows a time bubble on the ruler
  (clamped inside the track area).
- Node graph (`ui_nodes.cpp`): dot grid backdrop; cards have a drop shadow, a
  category-coloured title band with white title, an accent outline plus halo
  when selected; sockets are yellow colour sockets (filled when connected,
  ring when open); edges are coloured by the source node category and 2 dp
  thick; the Add button is a filled accent pill with the plus icon (ring when
  the menu is open).
- 3D workspace (`ui_stage3d.cpp`): navigation gizmo in the viewport corner
  (ring, axis lines, X/Y/Z balls that tilt with the orbit), a
  `User Perspective · <shading>` label pill top-left, and a filled accent
  pill for the active shading chip.
- Tool: `ms_ui_preview --sheet plugins`; `shots/ui_*.png` previews (gitignored).
- Check: `ms_ui_test` all 618 checks pass; previews checked at 390x844 in dark
  and light themes. No Android SDK here: the APK still needs a CI build and a
  device look at the new screens.

### Step 13 — Add layer + native expression engine (2026-12-25)

UI:

- Timeline header: a round accent `+` button left of the Curves chip adds a
  text layer at the playhead (`ActLayerAdd` → `App::add_layer()`). The new
  layer sits on top, is selected, lasts up to 3 s inside the comp, and carries
  a short rise (Y 36 → 0, ease out) and fade-in (Opacity 0 → 100) so it moves
  like a title from the first frame. A press pushes one undo step.

Engine:

- New keyframe expression engine `include/ms_expression.hpp`,
  `anim/expression.cpp` (in `ms_core`). `Expression::parse()` builds a small
  tree once; `eval(ExprVars)` runs per frame with no allocation. Grammar:
  numbers (decimals, exponent), variables `time`/`t`, `value`/`v`, `frame`,
  `fps`, `seed`, `pi`, `e`; operators `+ - * / % ^` (power, right
  associative), comparisons, `&& || !`, ternary `a ? b : c`; functions sin,
  cos, tan, asin, acos, atan, atan2, sqrt, abs, floor, ceil, round, sign, exp,
  log, pow, min, max (lists), clamp, lerp, linear, ease, smoothstep, pingpong,
  radians, degrees and `wiggle(seed[, freq, amp])` (seeded, deterministic sine
  octaves). Parse errors carry a reason (`unknown name`, `missing ')'`, wrong
  argument count, trailing text, depth limit); a domain error gives NaN.
- Script workspace, preset 0 (Oscillating Pulse Expression) now runs on the
  device: it parses `100 + sin(time * 3) * 10`, samples it 8 times a second
  over the selected layer's clip and bakes the result into Scale keys (undo
  step pushed first). The log reads
  `Applied pulse expression to <layer>`. Presets 1, 3 and 4 still report that
  the Python runtime is not connected.
- Terminal console: new `expr <math>` (evaluates at the playhead with the
  selected layer's clip-local `time`, prints `= 109.975  (time 0.50 s)`) and
  `bake <prop> <math>` (prop = x, y, scale, rotation, opacity; samples 8 times
  a second over the selected layer's clip and writes the keys, undo step
  pushed first). Parse and domain errors print a red line; `help` lists both.
- New focused test `ms_expression_test` (58 checks: precedence, power,
  functions, wiggle determinism and bounds, comparisons, ternary, parse and
  domain errors, the one-shot `evaluate()` helper). Registered with CTest.
- `ms_ui_test`: the quick strip / timeline checks are unchanged; the Script
  block now checks that preset 0 bakes scale keys that follow the expression,
  and the Terminal block checks `expr`, `bake` and their error lines.
  Checks: local build OK, `ms_expression_test` 58 ok, `ms_ui_test` all checks
  passed, previews viewed (`shots/ui_edit2.png`, `shots/ui_script.png`).

### Step 14 — UI bug fixes (2026-12-26)

- Timeline header: the playhead timecode now sits left of the new `+` button
  (it was drawn under the button on 390 dp and narrower screens).
- Timeline clip gestures keep keyframes with the clip: moving a clip shifts
  every key by the same time; trimming drops keys outside the new clip and
  adds a boundary key that holds the curve value at the new edge. Before,
  the engine ignored the out-of-range keys and undo/redo lost them.
- Nodes: the open Add menu now blocks the canvas and the sliders behind it.
  A touch beside the menu closes it instead of dragging the node under it.
- Home scrolls when the content is taller than the screen (short phones): the
  empty-state card and its Create Project / Import Media buttons are reachable.
  The top bar stays fixed and is drawn over the scrolled content.
- Starter templates now reset the workspace state (`seed_workspaces()`) like
  a new project does; before, a template kept the previous project's nodes,
  grade and script.
- New Project sheet: the Duration field shows a chevron like FPS and Preset;
  the dead "Color & Audio" disclosure became a plain section label.
- `ms_ui_test`: new checks for Home scroll, clip-move key shift, trim
  boundary key and the Add-menu touch guard. All checks pass.

### Step 15 — Effect stack in the Compositing workspace (2026-12-26)

- Compositing now has its own dock: the effect stack of the selected layer
  (`ui/ui_effects.cpp`). The header shows `Effects · <layer>`, a Clear chip
  when the stack has effects, and an accent `+ Add` chip.
- Effect picker: eight built-in CPU effects that ms_core can render — Glow,
  Blur, Bright / Contrast, Saturation, Hue Shift, Vignette, Film Grain,
  Pixelate. Defaults are visible, not identity (Glow 0.5 / 8 px, Blur 4 px,
  Saturation 1.4, ...). Tapping an item adds it to the selected layer, closes
  the picker and pushes one undo step. Tapping outside or Escape closes it;
  while it is open it blocks the sliders and scrolling behind it.
- Each effect card has the effect name, Up / Down (stack order), an eye button
  (bypass) and a trash button (remove), plus one slider per parameter. Card
  lists taller than the dock scroll by drag (`page_scroll`). Stack order runs
  top to bottom, as the engine applies it.
- Engine sync (`ui/ui_bridge.cpp`): `Layer::effects` (`ClipEffect{id, enabled,
  p0, p1}`) becomes the clip's `motion.effects` (`EffectOp` with the parameter
  names the dispatcher reads), and undo / redo / open pull the stack back
  from the engine. The document already saves clip effects, so they survive
  save and open. Duplicate and Split copy the stack.
- Actions: `ActFxAddMenu`, `ActFxAddMenuClose`, `ActFxAdd`, `ActFxToggle`,
  `ActFxRemove`, `ActFxMove`, `ActFxClear`; sliders use
  `SlFxBase + effect * 2 + param`.
- `ms_ui_test`: new block for the effects dock (picker items, add, slider,
  bypass, order, picker guard, undo, clear, remove, duplicate). The check that
  Compositing keeps the timeline dock now checks the effects dock. All checks
  pass; previews viewed (`shots/bug/fx_empty.png`, `fx_menu.png`,
  `fx_glow.png`, `fx_two.png`, `fx_small.png`). The Glow and Blur effects are
  visible on the preview title.

### Step 16 — Edit the layer text in the inspector (2026-12-26)

- `Layer::text` holds the on-screen text, apart from the timeline label
  (`Layer::name`). Seeded layers and `+ Add` layers start with text = name;
  Duplicate and Split copy the text as they copy the rest of the layer.
- Inspector: a new TEXT field row above the five transform rows shows the
  selected layer's text. Tap it to focus (accent outline and a block cursor),
  type to append, Backspace to remove the last character. A tap elsewhere,
  Escape, a layer change or closing the inspector drops the focus.
- One undo step per typing session, pushed before the first change, so undo
  brings back the text the layer had when the field was focused.
- Engine sync (`ui/ui_bridge.cpp`): the clip text is `Layer::text` (the name
  when the text is empty), and undo / redo / open read the text back from
  the engine clip.
- Action `ActLayerText`; the preview tool now opens the inspector before its
  `--tap` list, so `--inspector --tap X,Y --type TEXT` can show the edit.
- `ms_ui_test`: checks for the field, focus, typing, backspace, engine text
  sync, Escape order, tap-outside blur and undo. All checks pass; previews
  viewed (`shots/bug/insp_text.png`, `insp_type.png`, `insp_small.png`): the
  typed text ` My Film` shows on the preview title as `TEXT MY FILM`.

### Step 17 — Expression panel in the graph editor (2026-12-26)

- Animation workspace: the graph editor header now has an `Expr` chip left of
  `+ Key`, `Reverse` and `Timeline`. The four chips measure themselves like
  the property chips, so they fit at 320 dp without covering the title.
- Tapping `Expr` opens a panel under the header: field (focused, block
  cursor), `Run` button and a one-line grammar hint
  (`time, value, frame, fps, seed; sin, cos, clamp, lerp, wiggle`). The field
  starts with `100 + sin(time * 3) * 10`. Enter runs it too.
- Run bakes the expression with the native `ms_expression` engine into the
  property shown in the curve editor (8 samples a second, linear keys),
  pushes one undo step and closes the panel. A parse or domain error keeps
  the panel open and shows the message in red. A tap outside or Escape
  closes the panel first.
- `App::apply_graph_expression(src)` is the shared entry point;
  `expr_open`, `expr_focus`, `expr_text`, `expr_error` are the panel state;
  actions `ActExprMenu`, `ActExprClose`, `ActExprFocus`, `ActExprRun`.
- Dense curves: a track with more than 24 keys (a baked expression holds
  90+) draws small points and only shows a value label when its neighbours
  are at least 46 px away, so the labels no longer pile up.
- `ms_ui_test`: checks for the chip, open + focus, sample text, typing, bad
  expression error, Run baking keys, curve value, undo and both close paths.
  All checks pass; previews viewed (`shots/bug/anim_expr.png`,
  `anim_baked.png`, `anim_expr_small.png`).

### Step 19

**Timeline visual pass and magnetic snapping.** `layout_timeline()` now draws a
sunken ruler, a Snap toggle chip in the ruler's left cell (magnet icon, lit in
the accent colour when on, action `ActTlSnap`), alternating row bands, a
selected-row accent bar, gradient clips with a colour halo when selected, a
keyframe rail with diamonds, trim grips, a clip length readout, and a glowing
playhead bubble. While a drag is held by a snap target, a vertical accent guide
and a diamond marker show the target time.

Magnetic snapping (`App::tl_snap`, on by default) pulls a dragged clip edge,
a trimmed end or the scrubbed playhead to the nearest target within 10 dp:
the composition start and end, the playhead (not for scrubbing) and the edges
of the other clips. `App::tl_snap_active` / `tl_snap_time` carry the guide to
layout and clear when the finger lifts.

## Step 18 — Whole-UI visual pass 1: style kit (2026-12-28)

- New draw primitive `DrawList::round_rect_grad_v` (top-to-bottom gradient;
  the soft renderer paints it).
- Theme tokens: `card_top`, `card_bot` (elevated card gradient), `recess`
  (sunken strips and wells), `shadow` (drop shadow), `accent_soft` (accent
  wash), for the dark and light palettes.
- Style kit in `ui_theme.cpp` (declared in `ui_internal.hpp`): `ui_shadow`
  (four soft layers), `ui_card` (shadow + gradient + top highlight + border),
  `ui_well`, `ui_glass`, `ui_label`, and `ws_header` (46 dp bar with an
  accent icon badge, title and sub text).
- Editor chrome: top bar gradient, accent Export button with glow, sunken tab
  strip with elevated active pill, quick strip on `panel`, viewer canvas with
  shadow and highlight, glass resolution pill, transport bar gradient, round
  Play button with glow, round chips behind step and loop buttons.
- Sliders (`slider_row`, `mini_slider`): 6 dp track, accent gradient fill,
  soft glow and a white knob with an accent core.
- Home: hero with shadow and gradient, glowing New Project button, starter
  cards as elevated cards with tinted mini posters (violet, sky, rose, amber),
  well search field, elevated empty-state card, top bar gradient.
- Popups (clip menu, expression panel, effect picker) and effect cards use
  `ui_card`; picker rows have a soft fill and a tinted dot. Audio cards use
  `ui_card`. Sheet surface has a gradient and shadow; Create button has a
  glow. Effects dock empty state has a halo badge, title and hint.
- Nodes, 3D Stage, Color, Audio and Script headers use `ws_header`.
- `ms_ui_test`: all checks pass. Previews viewed in `shots/ui/` (home dark,
  light and 320 wide, edit, animation, compositing, nodes, 3D, color, audio,
  script, inspector, sheet, picker).

- _Pass 2 (same day):_ `dock_badge` gives the Timeline, Effects and Inspector dock
  headers the same accent icon badge as the workspace headers. Starter poster
  tiles scale down (34 dp) on narrow phones so the titles fit at 320 dp.

### Next steps

1. **Android shell, remaining work**: run the shell on a device / emulator
   (touch feel, soft keyboard, pickers, Back, rotation, insets); replace the
   CPU raster + textured-quad presenter with a per-command GLES renderer (the
   raster is the frame-time cost: about 90 ms per redraw on the test VM at
   680x1471, more on a phone); make the native UI the only launcher and drop
   the WebView, the Vite/npm Gradle tasks, then delete `src/` TS/JS; add the
   screens the web UI still owns (export, real media import) before the
   switch.
2. **Engine rendering coverage**: the renderer now applies rotation, tint and
   the node graph (preview and viewer render). Next: map the audio mixer
   fields to the mix, give the Transform / Merge nodes their missing knobs
   (translation, opacity, blend modes) in the engine comp, and cook the comp
   in the export path too.
3. **Python**: embed CPython for the Script workspace (planned separately in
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
