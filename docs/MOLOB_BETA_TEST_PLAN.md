# Motion Studio — Molob Beta Test Plan

**Purpose:** A controlled, reproducible first stress test of Motion Studio by an experienced creator. This is a test protocol, not a claim that every feature is already production-ready.

## Current architecture note

The current repository build is an Android Kotlin host containing a WebView-based React/TypeScript interface, connected to the native C++ engine. It is **not yet a fully C++-rendered Android UI**. Treat this beta as a test of the current editor workflows and native engine integration, not as proof that the longer-term pure-C++ Android UI target has been completed.

## 1. Build handoff gate

Do not send an APK until all of the following are true for the same commit:

- [ ] Android native C++ build and CTest pass.
- [ ] TypeScript typecheck and web UI unit tests pass.
- [ ] Android JVM unit tests pass.
- [ ] Debug and release APKs build successfully.
- [ ] Android 10 (API 29) emulator smoke installs and launches the APK.
- [ ] The release APK is downloaded from the successful Actions artifact and its commit SHA is recorded.
- [ ] A fresh copy of the test project is backed up before testing.

The Android 10 emulator smoke is only a launch check. It is not a physical-device compatibility certification or a sustained performance benchmark.

## 2. Device and project details to record

Before testing, record:

- Device model and chipset.
- Android version and security patch.
- RAM and free internal storage.
- Display resolution and refresh rate.
- Motion Studio version, APK type (debug/release), and source commit SHA.
- Project resolution, frame rate, duration, layer count, effect count, and compositor node count.
- Whether the test is on a fresh install or an upgrade.

Use duplicate projects for destructive stress tests. Never use the only copy of important work.

## 3. Test sequence

### A. Launch, project safety, and recovery

1. Cold-launch the app three times.
2. Create a project, save it, close it, and reopen it.
3. Import one image, one video, and one audio file using the Android picker.
4. Background the app and return to it during an edit.
5. Rotate the device if the app supports the orientation.
6. Force-stop and reopen a saved test project.

**Pass:** no crash, no blank startup, no missing saved edits, and no permanently stuck loading state.

### B. Timeline interaction stress

1. Create at least 20 layers with staggered start times.
2. Move clips repeatedly across tracks.
3. Trim both ends of clips at the beginning, middle, and end of the project.
4. Expand keyframe rows, then reorder primary tracks.
5. Scrub while the timeline is horizontally scrolled.
6. Interrupt a drag with an Android system gesture or app switch; verify the edit rolls back.
7. Undo and redo after completed edits.
8. Save, reopen, and compare clip timing.

**Pass:** no accidental keyframe-row reorder, no clips jumping to unexpected tracks, no stuck pointer/drag state, and no lost edits.

### C. Viewer and composition stress

Use separate copies at 720p, 1080p, and (if the device can reasonably handle it) 4K.

1. Test landscape, portrait, and square compositions.
2. Fit the canvas, change zoom, and resize the available viewer area.
3. Move, scale, and rotate selected layers near every canvas edge.
4. Expand contextual layer actions and verify the canvas remains visible.
5. Toggle grid, safe areas, transparency checkerboard, and viewer channels.
6. Play, pause, step frame-by-frame, and scrub through a layered scene.

**Pass:** correct aspect ratio, no clipped canvas, no stale preview, and selection handles remain aligned with the rendered layer.

### D. Heavy effects and compositing

Start with a short 1080p project and increase complexity gradually. Save a checkpoint after each level.

| Level | Test |
|---|---|
| 1 | One effect on one layer |
| 2 | Five effects stacked on one layer |
| 3 | Ten effects across five layers |
| 4 | Twenty effects across ten layers |
| 5 | A demanding stack using blur, glow/bloom, keying, sharpen, color adjustments, and animated parameters |
| 6 | A node graph with serial chains, branches, merges, and multiple outputs where supported |

At each level:

- Preview at least 10 seconds of motion.
- Scrub both forward and backward.
- Toggle effects on and off.
- Change effect parameters during playback and while paused.
- Save, close, and reopen the project.
- Export a short sample and compare it with the preview.

**Pass:** no crash, corrupted project, stuck render, missing layer, or severe persistent visual corruption. Record preview frame drops and export duration rather than relying on subjective impressions alone.

Do not assume that a large graph-planning unit test proves the renderer can process the same graph in real time.

### E. Export and file integrity

1. Export a short 720p / 30 fps sample.
2. Export a 1080p / 30 fps sample.
3. If supported by the device, test a higher frame rate and a longer project.
4. Cancel one export and verify the UI returns to a usable state.
5. Share the completed MP4 through Android's share sheet.
6. Open the exported files in a separate player and inspect the start, middle, and end.

**Pass:** export completes or cancels cleanly, the MP4 opens in another player, duration and audio are plausible, and no partial file is presented as a successful export.

## 4. What to capture for every failure

- Screen recording showing the steps immediately before the issue.
- Exact project copy that reproduces it (remove private media first).
- Device model, Android version, and free RAM/storage.
- Project dimensions, frame rate, layer/effect/node counts.
- Whether the issue occurs every time or intermittently.
- Approximate time to reproduce.
- Exported output file if the issue concerns rendering or export.
- Android logcat, if available.

Do not send private footage or personal media unless the owner explicitly approves it.

## 5. Severity

- **P0 — Stop test:** data loss, project corruption, security/privacy issue, repeated crash on launch.
- **P1 — Release blocker:** black preview, broken export, app crash during normal editing, timeline edits applied to the wrong clip.
- **P2 — Major:** severe lag, wrong effect output, unusable touch gesture, persistent layout obstruction.
- **P3 — Polish:** spacing, icon, label, or minor animation issue with a safe workaround.

Fix P0/P1 issues before expanding the test to more complex projects.

## 6. Feedback format

For each issue, send:

```text
Issue title:
Severity:
Device / Android:
Motion Studio version + commit:
Project resolution / fps:
Layers / effects / nodes:
Steps to reproduce:
Expected:
Actual:
Frequency:
Screen recording / project copy / logs:
```

## 7. Test etiquette

- Ask the tester to use a duplicate project and keep the original untouched.
- Do not ask for a public endorsement or a positive review; ask for honest technical feedback.
- Do not describe an unverified feature as finished.
- Thank the tester for time spent reproducing failures, not only for finding bugs.
- Share a new APK only when its source commit and CI results are known.
