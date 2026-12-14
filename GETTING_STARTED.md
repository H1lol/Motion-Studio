# Motion Studio — getting started

## Download a runnable APK (with launcher)

1. Open **Actions**: https://github.com/H1lol/Motion-Studio/actions
2. Open the latest **Android APK** workflow run that is green (or yellow with a green **build** job).
3. Under **Artifacts**, download **MotionStudio-debug-apk**.
4. Unzip and install the `.apk` on your phone (allow install from unknown sources).

The package id is `com.motionstudio.app`. The home-screen icon is the Motion Studio launcher.

### What the APK contains

- WebView shell loading the bundled TypeScript/Tailwind UI from `assets/web`
- C++ engine via JNI (`libmotionstudio_jni.so`) for arm64-v8a and armeabi-v7a
- `window.MotionStudioNative` JS bridge:

| Method | Purpose |
|--------|---------|
| `health` / `init` / `newProject` / `loadProject` / `projectJson` | Session |
| `seek` / `play` / `pause` / `previewState` | Transport |
| `renderFrame` / **`renderFramePng`** | Preview (real PNG data URL on device) |
| **`export`** | MediaCodec MP4 via `BridgeExporter` |
| **`shareExport`** | System share sheet (FileProvider) |
| `undo` / `redo` | History |
| `importMedia` / `addClip` | Timeline |
| `effectAdd` / `effectSetParam` / `effectSetEnabled` / `effectRemove` | Effects |

### Device export notes

```ts
const res = await exportViaNativeEngine(project, {
  width: 1280, height: 720, fps: 30,
  codec: 'h264', bitrateMbps: 8,
  outputName: 'my_cut.mp4',
  timelineEnd: 12.5,   // preferred
});
if (res.ok && res.path) {
  await shareExportViaNative(res.path); // opens share sheet
}
```

- Jobs are hard-capped at ~120 s.
- Output is under app cache; `shareExport` grants a temporary URI via FileProvider.
- H.264 preferred; HEVC falls back cleanly.

## Desktop / engine build

```bash
cd ms/MotionStudio_Rebuild/native/cpp
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DMS_BUILD_TESTS=ON
cmake --build build -j"$(nproc)"
ctest --test-dir build --output-on-failure
```

## Web UI (browser)

```bash
npm install
npm run dev
npm run build   # also synced into the APK by Gradle
```

## Recent work (2026-12-12)

- **No auto-seeded sample projects** — home opens empty; templates are opt-in only
- Denser NLE chrome across home, nodes, export, color, audio, settings, shortcuts
- Node compositor expanded: Keying, Stylize, Glow, Utility operators (Nuke-style density)
- YCbCr chroma key + spill, unsharp mask, poster edge, light leak (engine)
- Full WebView bridge: PNG frames + MediaCodec export + share
- CI keeps shipping a debug APK even when native goldens drift

## License

GPL-3.0 — see `ms/MotionStudio_Rebuild/LICENSE`.
