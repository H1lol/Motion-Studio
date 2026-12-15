# Motion Studio Python Scripting & Command Workspace

**Status:** Proposed implementation plan — not yet shipped.

## Product goal

Add an optional advanced workspace for creators who prefer typing over touch editing. It complements the normal mobile editor; it must never replace or obstruct the visual timeline, viewer, inspector, or node graph.

The workspace has two related but distinct surfaces:

1. **Python Script Editor** — write and run `.py` scripts against a documented Motion Studio API.
2. **MS Command Terminal** — type concise editor commands for common operations, inspect results, and chain supported commands.

This is an in-app creative-workstation console, **not** a general Android/Linux shell.

## UX proposal

- Add a `Script` workspace entry and a collapsible `Terminal` panel in the editor.
- Phone-first layout: editor and preview remain accessible; terminal can open as a bottom sheet or full-screen workspace with a one-tap return to the composition.
- Script editor: syntax highlighting, line numbers, indentation, find/replace, snippets, Run, Stop, Save, and a read-only output/error panel.
- Terminal: command history, autocomplete, command help, clear output, and structured success/error messages.
- Include starter scripts and a searchable API reference. Never auto-run scripts when a project opens.
- Make scripting explicitly optional; a project must remain fully editable without Python installed/enabled.

## Python API direction

Expose a versioned, documented `motionstudio` module. Initial API should be deliberately small and typed:

- `project`: read project metadata and duration; create/rename/save a project.
- `timeline`: list tracks/clips; add, move, trim, split, and remove clips.
- `effects`: list available effects; add/remove effects and set validated parameters.
- `keyframes`: create and edit supported transform/opacity keyframes.
- `render`: submit an export job and query progress/cancel it.
- `ui`: optional progress and log messages; no arbitrary UI or filesystem access.

Illustrative future script (API sketch only; not executable in current builds):

```python
import motionstudio as ms

project = ms.project.current()
clip = ms.timeline.find_clip("intro")
ms.effects.add(clip, "glow", intensity=0.35)
ms.timeline.set_clip_start(clip, 1.0)
ms.log("Intro treatment applied")
```

The Python API must call the same validated project/engine operations as the UI. It must not mutate internal state behind the editor's back. Changes should participate in undo/redo and mark the project dirty exactly like touch operations.

## Terminal command direction

Start with a small editor-specific command grammar, for example:

```text
help
project info
timeline list
clip select "intro"
clip move "intro" --to 1.0
clip trim "intro" --end 4.5
effect add "intro" glow --intensity 0.35
keyframe add "intro" opacity --at 0 --value 0
render status
```

Commands must be parsed into typed operations and routed through the same validation/undo system as touch and Python. Do not implement terminal commands by passing strings to a system shell.

## Android runtime and architecture investigation

Current repository architecture is a TypeScript/Tailwind WebView UI, Android Kotlin host/bridge, and C++17 engine via JNI. It is not currently a pure C++ UI.

Before selecting a Python runtime, run a small Android proof-of-concept and compare:
- embedded CPython through the Android NDK versus an Android-supported embedding distribution such as Chaquopy;
- ABI coverage for the app's supported Android devices;
- APK/AAB size impact, cold-start and memory cost;
- compatibility with the app's minimum Android 10 (API 29) target;
- licensing, maintenance, offline operation, and security update path.

Do not add a heavyweight runtime to every install until the size and performance cost is measured. Prefer an optional scripting runtime/downloadable component if technically and legally practical, while keeping core editor features offline and available without it.

## Security and reliability requirements

- Never expose `os.system`, `subprocess`, arbitrary shell execution, Android intents, raw JNI pointers, or unrestricted reflection to scripts.
- Run scripts off the UI thread with cancellation, progress, bounded execution time, memory limits where feasible, and clear crash isolation.
- Use a project-scoped virtual filesystem only if file access is needed; require explicit user permission for import/export locations.
- Validate every argument and effect parameter at the native/API boundary.
- Ask before destructive or expensive actions such as deleting many clips, overwriting media, or starting a large render.
- No network access by default. Any future network capability must be separately permissioned.
- Log script output and errors; never silently swallow failures.
- Opening a project never executes project-provided code automatically. Treat scripts from downloaded projects as untrusted.

## Delivery phases

### Phase 0 — architecture and runtime spike
- [ ] Confirm current Android module, bridge, project transaction, and undo/redo interfaces.
- [ ] Build a minimal Android Python runtime spike and record APK size, memory, startup, ABI, and API-29 results.
- [ ] Define the typed command-operation contract shared by UI, terminal, and scripts.

### Phase 1 — command terminal foundation
- [ ] Implement command parser, help, history, autocomplete, and structured output.
- [ ] Add read-only commands first: project info, timeline list, clip/effect inspection.
- [ ] Add validated edit commands with undo/redo and tests.
- [ ] Add terminal UI as an optional phone-friendly workspace.

### Phase 2 — Python scripting
- [ ] Integrate the selected runtime behind a feature boundary.
- [ ] Expose versioned `motionstudio` APIs for project, timeline, effects, keyframes, and logs.
- [ ] Add script editor, run/stop, output panel, snippets, and API docs.
- [ ] Add cancellation, execution limits, permissions, and untrusted-script safeguards.

### Phase 3 — advanced workflows
- [ ] Add batch editing, reusable macros, and user script presets.
- [ ] Add render queue scripting and progress callbacks.
- [ ] Add regression tests on Android 10 and a current Android version.
- [ ] Measure performance and package size on a 4 GB RAM baseline device.

## Definition of done

- Normal touch editing works unchanged when scripting is disabled or unavailable.
- Terminal and Python use the same validated operations and undo/redo history as the visual UI.
- No arbitrary OS shell or unrestricted filesystem/network access is exposed.
- Script cancellation, errors, and long-running work do not freeze the editor.
- Android 10+ install, runtime, ABI, and real-device tests pass.
- APK/AAB size and memory impact are measured and documented.
- User documentation includes command help, Python API reference, examples, and security limitations.
