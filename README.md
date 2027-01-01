# MotionStudio

Open-source NLE + motion graphics engine.

| Layer | Stack |
|-------|--------|
| UI | TypeScript + Tailwind (WebView on Android) |
| Engine | C++17 (`ms/MotionStudio_Rebuild/native/cpp`) |
| Bridge | JNI + `window.MotionStudioNative` |
| License | GPL-3.0 |

## Install the debug APK

1. [GitHub Actions](https://github.com/H1lol/Motion-Studio/actions) → latest **Android APK** run on `main`  
2. Artifact **MotionStudio-debug-apk** (and release when published) → install on device  
3. Package id: `com.motionstudio.app`

See **[GETTING_STARTED.md](GETTING_STARTED.md)** for bridge methods, export, and desktop builds.

## Web UI (dev)

```bash
npm install
npm run lint    # tsc --noEmit
npm test        # engine unit tests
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

### 3D model import
- The React 3D workspace imports GLB, self-contained glTF, OBJ, STL, and FBX models.
- Model binaries are stored as IndexedDB Blobs and referenced from 3D layers; they are not copied into the JSON project collection.
- The importer enforces a 1026 MiB per-file limit. Actual preview memory use depends on model complexity and the device GPU/RAM.
- Blender `.blend` source projects must be exported from Blender as GLB before importing. glTF files with external sidecar buffers or textures should also be exported as a self-contained GLB.

## Contributing / multi-agent

Several agents work in parallel. Read **[AGENT_COORD.md](AGENT_COORD.md)** before large UI edits.

Open review branches:

- [PR #1](https://github.com/H1lol/Motion-Studio/pull/1) — mobile workstation redesign  
- [PR #2](https://github.com/H1lol/Motion-Studio/pull/2) — mobile timeline + viewer fit  

Engine detail and milestones: `ms/MotionStudio_Rebuild/README.md`.
