# Full C++ UI — removed

> The C++ panel UI (`ui/panel_host.cpp`, `ui/panels/*`, `ui/edit_workspace.cpp`),
> its headers and the `ms_app` / `ms_shell` desktop shells were removed. The
> engine in `native/cpp` and the TypeScript/Tailwind web UI at the repository
> root are what ship; this document is kept as a design reference for the panel
> set that was dropped.

## Panels (14)

| Panel | Workspaces | Bound to |
|-------|------------|----------|
| PROJECT | Edit Motion Nodes Color | ProjectSession media/tracks |
| COMPOSITION | Edit Motion Nodes Color Render | ImageBuffer composite |
| TIMELINE | Edit Audio | tracks/clips + playhead |
| PROPERTIES | Edit Motion Nodes Color | Selection |
| LAYERS | Motion | LayerStack |
| EFFECTS & PRESETS | Motion Edit | MspRegistry + builtins |
| NODE GRAPH | Nodes | nodes/edges model |
| SCOPES | Color | luma analysis of viewer frame |
| GRADE | Color | exposure/contrast/sat/OCIO label |
| MIXER | Audio | strips |
| RENDER QUEUE | Render | jobs + backends |
| TERMINAL | Dev | real `popen` shell |
| COPILOT | Dev | local assist + suggestions |
| PROBLEMS | Dev Render | Error bus |

## Workspaces
Edit · Motion · Nodes · Color · Audio · Render · Dev

Visibility is enforced by `workspace_mask()` — empty panels are not “shown empty”; they are **hidden**.

## Build

The panel sources and the `ms_app` shell no longer exist. Build the engine and
its test suite instead:

```bash
cmake -S native/cpp -B native/cpp/build -DCMAKE_BUILD_TYPE=Release -DMS_BUILD_TESTS=ON
cmake --build native/cpp/build -j"$(nproc)"
ctest --test-dir native/cpp/build --output-on-failure
```
