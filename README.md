# MotionStudio

Open-source NLE + motion graphics engine.

| Layer | Stack |
|-------|--------|
| UI | TypeScript + Tailwind (WebView on Android) |
| Engine | C++17 (`ms/MotionStudio_Rebuild/native/cpp`) |
| Bridge | JNI + `window.MotionStudioNative` |
| License | GPL-3.0 |

## Install the debug APK

1. [GitHub Actions](https://github.com/H1lol/Motion-Studio/actions) → latest **Android APK** run  
2. Artifact **MotionStudio-debug-apk** → install on device  
3. Package id: `com.motionstudio.app`

See **[GETTING_STARTED.md](GETTING_STARTED.md)** for bridge methods, export, and desktop builds.

## Web UI (dev)

```bash
npm install
npm run dev
npm run build   # Gradle syncs dist/ into the APK
```

## Engine (desktop)

```bash
cd ms/MotionStudio_Rebuild/native/cpp
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DMS_BUILD_TESTS=ON
cmake --build build -j"$(nproc)"
ctest --test-dir build --output-on-failure
```

## Product notes

- Home opens **empty** — no auto-seeded sample projects. Starter templates are opt-in.
- Dense NLE chrome: timeline, nodes (Keying / Stylize / Glow / Utility), color scopes, audio mixer, export queue.
- Effects: chroma key + spill, unsharp, poster-edge, light leak, grain, and more (CPU path).
- Device export: MediaCodec MP4 via bridge + FileProvider share sheet.

Engine detail and milestones: `ms/MotionStudio_Rebuild/README.md`.
