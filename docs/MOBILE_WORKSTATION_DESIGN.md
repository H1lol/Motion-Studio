# Motion Studio — Full Mobile UI Redesign Contract

**Revision:** 2.0 — full product-wide reset  
**Target:** Android phones first, then foldables and tablets; portrait and landscape  
**Reference workflows:** CapCut, Foundry Nuke, Houdini, and After Effects  
**Rule:** Borrow interaction principles, not proprietary assets or exact screens. Motion Studio must have a coherent identity and preserve its existing project/engine capabilities.

## 1. Product direction

Motion Studio should feel like a purpose-built mobile creative studio, not a desktop workstation compressed into a phone. The design combines:

- **CapCut:** fast project entry, approachable media-first workflows, thumb-reachable action shelves, direct clip operations, and a timeline that remains understandable on a small screen.
- **Nuke:** a focused composition viewer, clear channel/view controls, compositing context, precise layer selection, and a graph that communicates image flow.
- **Houdini:** procedural thinking, node relationships, parameter-driven tools, reusable networks, and a graph workspace with room to inspect connections.
- **After Effects:** layer hierarchy, transform/keyframe workflows, timing precision, animation curves, and contextual property controls.

These are interaction references, not claims of parity. Do not imitate brand assets, iconography, or proprietary artwork.

## 2. Non-negotiable design principles

1. **Phone-first, not desktop-shrunk.** Design around touch, reach, safe areas, and limited vertical space. Dense desktop controls become focused tool shelves or dedicated surfaces.
2. **The content stays visible.** The viewer/graph/3D stage is the primary surface. Controls must not permanently consume the space needed to judge the work.
3. **One active task at a time.** Keep the current workspace and selected object obvious. Hide unrelated controls until requested.
4. **Progressive disclosure.** Frequent actions stay reachable; specialist settings open as a contextual drawer, bottom sheet, or dedicated workspace.
5. **Touch targets first.** Aim for at least 44×44 dp for frequently used actions; use larger targets for primary gestures. Small visual handles may have larger invisible hit areas.
6. **Preserve precision.** Touch shortcuts must not remove numeric entry, frame-accurate timecode, snapping, keyframes, curves, or explicit node parameters.
7. **Clear state.** Selected, active, disabled, bypassed, locked, saving, failed, and exporting states need labels or semantics as well as color.
8. **No ornamental UI.** Avoid decorative belts, oversized cards, persistent gradients, glass blur, neon glows, redundant labels, and tiny desktop-style buttons.
9. **Fast feedback.** Prefer immediate local response, coalesced high-frequency updates, and bounded render work. Never sacrifice editing correctness for animation.
10. **Document safety.** Retain project IDs, layer/node schemas, callbacks, undo/redo, persistence, import/export, and native bridge behavior unless a separately tested migration is approved.

## 3. Visual language

- **Base:** deep neutral charcoal/graphite; separate surfaces through restrained luminance steps and crisp borders.
- **Brand accent:** restrained Motion Studio lavender for primary action, selection, and active workspace only. Avoid turning every button purple.
- **Semantic colors:** amber for playhead/keyframes, cyan/blue for media and graph flow, green for successful states, orange for warnings, red for destructive/error states.
- **Typography:** clear project/title hierarchy, readable 12–14 dp control labels, monospaced timecode and numeric values, no dense all-caps paragraphs.
- **Shape:** compact 8–12 dp control radii; larger rounded bottom sheets and modal surfaces; consistent hit areas.
- **Motion:** short, purposeful transitions; honor reduced-motion preference. No animation may block touch response.
- **Surfaces:** flat and layered, not card-heavy. The canvas itself retains its own neutral viewer background/checkerboard.

## 4. App information architecture

### Project hub

- A clear **New Project** primary action, plus Open Project and Import Media.
- Recent projects with visible thumbnails/aspect ratio, name, modified time, and a predictable overflow menu.
- Separate, browsable Templates and Assets entry points; no fake metrics or promotional hero copy.
- Search and empty states that provide a next action.
- Project operations (rename, duplicate, download/export, delete) remain reachable and deletion is deliberate.

### Editor shell

- **Top app bar:** Back, project title, save state, undo, redo, export. Rare commands (snapshots, composition settings, shortcuts, global settings) move into a labelled overflow surface.
- **Workspace switcher:** compact, scrollable and icon-labelled. It must not compete with the selected-object tool shelf. Preserve Edit, Animation, Compositing, Nodes, 3D, Color, Audio, and Script.
- **Primary stage:** composition viewer, graph, 3D viewport, scope, or editor appropriate to the active workspace. The active stage gets the largest useful region.
- **Contextual action shelf:** changes with the selection and workspace. Examples include Media, Audio, Text, Overlay, Effects, Filters, Adjust, Transform, Keyframe, and node-specific commands, but only expose actions that are implemented.
- **Timeline dock:** available from editing/animation/audio tasks; collapsible with an actual height reduction. Keep ruler, playhead, track identity, and selected clip readable.
- **Detail surface:** inspector, effects, media, and object/layer details open as a focused drawer or full-height panel on phones. Use split panes only when the viewport genuinely has room.

### Edit workflow on a phone

1. Import or choose media from the media tray.
2. Preview remains visible while the user adds text, audio, overlays, shapes, or effects.
3. The timeline shows the selected clip/track and a clear playhead. Clip selection reveals a contextual action shelf.
4. Common operations (split, trim, delete, duplicate, speed, volume, animation, effects) are reachable without navigating through unrelated panels.
5. Advanced compositing and keyframe controls remain available from focused workspaces rather than crowding the default Edit screen.

### Specialist workspaces

| Workspace | Main surface | Context |
|---|---|---|
| Edit | Composition viewer + timeline | Media, layer stack, clip tools, effects |
| Animation | Dope sheet / curve editor | Selected property, keyframes, interpolation |
| Compositing | Composition viewer | Channels, masks, roto, effects |
| Nodes | Procedural graph | Node library, selected-node parameters, graph validation |
| 3D | 3D stage | Outliner, transform, camera and light controls |
| Color | Image viewer + scopes | Grade controls, channel and scope selection |
| Audio | Waveforms + mixer | Track routing, gain, automation |
| Script | Code/editor surface | API help, diagnostics, output |
| Export | Job-focused delivery surface | Format, dimensions, quality, destination, progress/errors |

## 5. Interaction contracts

### Viewer and layers
- Keep the composition aspect ratio across portrait, landscape, square, and resized viewports.
- Use a stable render backing-store size and avoid unnecessary canvas reallocations.
- Separate visible gizmo size from its hit target. Keep effective touch targets comfortable at all zoom levels.
- Pointer down/move/up/cancel/lost capture must have a single, tested lifecycle. A cancelled gesture restores the original document state.
- Selection and layer identity remain visible when contextual actions expand.

### Timeline
- Separate horizontal time navigation, vertical track scrolling, and ruler scrubbing.
- Clip bodies, trim edges, playhead, keyframes, and track controls have unambiguous hit regions.
- Preserve frame snapping and exact numeric time. Support undoable split, trim, move, ripple, duplicate, and delete operations.
- Avoid uncontrolled React renders or expensive work for every pointer event.

### Node graph
- Graph pan, zoom, node drag, port connection, selection, and context menu gestures must not conflict.
- Show a connection preview and explicit validation feedback. Prevent cycles, invalid ports, and stale endpoints.
- Provide fit-to-content and frame-selection operations; keep node properties in a separate focused surface on compact phones.

### Import, save, and export
- Multiple selected files must not be silently dropped.
- Invalid, unsupported, oversized, or unreadable files produce a recoverable message.
- Saving/exporting must report success or failure honestly. Storage quota errors and cancelled jobs must not look like success.
- Async media/render results must be ignored when stale or after a component has unmounted.

## 6. Responsive behavior

| Viewport | Policy |
|---|---|
| Compact phone ≤360 dp | One primary panel, scrollable action shelf, concise timeline labels, bottom-sheet details |
| Common phone 361–430 dp | Viewer-first editor with compact timeline and one contextual detail surface |
| Large phone / narrow foldable 431–640 dp | More timeline/inspector room; avoid fixed desktop columns |
| Tablet / wide foldable >640 dp | Adaptive viewer + inspector split when both remain useful |
| Landscape | Rebalance height: compact bars, larger stage width, independently scrollable timeline/details |
| Keyboard visible | Keep active numeric/text input visible and preserve editor state; avoid trapping the user behind the IME |

Do not use CSS width as a substitute for device detection when behavior can be expressed with responsive layout and measured available space.

## 7. Migration and engineering constraints

- The current repository UI is React/TypeScript rendered in an Android WebView and bridged to the C++17 engine through JNI. Redesign the existing UI without claiming the native-C++ touch UI migration is already complete.
- Keep the current project model and engine responsibilities intact while the visual shell is rebuilt.
- Extract reusable controls and layout primitives only when their behavior is clear and tested.
- Avoid adding a new UI framework or runtime dependency for styling convenience.
- Every structural task gets focused tests and a separate commit. Build and test the exact pushed commit through GitHub Actions.
- Keep all work on `redesign/mobile-workstation-v2`. Leave `main` untouched and PR #1 draft until the complete audit and device validation are addressed.

## 8. Definition of done

The redesign is not complete because a dark theme or a few panels look polished. It is complete only after every app surface listed above has a coherent phone-first layout; major touch flows are tested; the project, media, timeline, graph, inspector, and export flows remain functional; bugs found during the audit are fixed; the full CI suite is green on the final branch head; and known device-only limitations are explicitly recorded.
