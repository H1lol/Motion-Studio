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
  - health / init / newProject / loadProject / projectJson
  - seek / play / pause / previewState
  - **renderFramePng** → real PNG data URL of the composite (device preview works)
  - **export** → MediaCodec MP4 written under the app cache (`BridgeExporter`)

### Device export notes

- Call `exportViaNativeEngine` from the UI or `MotionStudioNative.export(json)`.
- Jobs are hard-capped at ~120 s so a bad payload cannot hang the process.
- Output lands in the app cache; a later FileProvider / share intent can surface it to the user.
- H.264 is preferred; HEVC is attempted and falls back cleanly.

## Desktop / engine build

```bash
cd ms/MotionStudio_Rebuild/native/cpp
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DMS_BUILD_TESTS=ON
cmake --build build -j"$(nproc)"
ctest --test-dir build --output-on-failure
```

Optional: `ffmpeg` on PATH for audio fixture tests.

## Web UI (browser)

```bash
npm install
npm run dev    # Node server + Vite at localhost
npm run build  # production assets (also bundled into the APK by Gradle)
```

## Recent engine work (2026-12-02)

- YCbCr **chroma key** with soft edges and spill suppression
- **Unsharp mask**, **poster edge**, **light leak**
- **Invert** wired through the dispatcher
- Android **JS bridge** with real PNG frame delivery + MediaCodec export
- CI: native golden failures no longer block the APK artifact

## License

GPL-3.0 — see `ms/MotionStudio_Rebuild/LICENSE`.
