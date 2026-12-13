# Motion Studio — Mobile Workstation Design Contract

**Status:** Working design contract for the redesign branch  
**Scope:** Android phones first, then foldables/tablets; portrait and landscape.  
**Product goal:** A serious mobile motion-design, VFX, compositing, 3D, and NLE workstation inspired by professional workflows in After Effects, Nuke, and Houdini, while retaining Motion Studio's own visual identity. These are workflow references, not claims of parity.

## 1. Product and interaction principles

1. **The frame is the focus.** The composition viewer must remain large enough to judge the result. UI chrome must never steal space without a clear editing purpose.
2. **Workspace means task.** Edit, Animation, Compositing, Nodes, 3D, Color, Audio, Script/Dev, and Export expose the panels needed for that task and suppress unrelated panels.
3. **One panel, one job.** The timeline answers when; the viewer answers what the frame looks like; the inspector answers what the current selection is; the graph answers how processing is connected; the media browser answers which source assets exist.
4. **Density is progressive.** Frequent controls stay visible. Rare controls move into a clearly labelled overflow menu, bottom sheet, or contextual panel. Do not solve density by making controls tiny.
5. **Selection is contextual.** Properties and effects always identify the selected layer/node. Global settings do not appear in the inspector.
6. **State is explicit.** Selected, active, bypassed, disabled, locked, failed, saving, and exporting states need both visual and semantic indications; color alone is insufficient.
7. **No decorative chrome.** Avoid giant cards, excessive gradients, glass blur, neon, ornamental belts, and unneeded labels. Use flat graphite surfaces, restrained borders, purposeful spacing, and elevation only for overlays.
8. **Preserve the document.** UI refactors retain current project IDs, data structures, callbacks, autosave, undo/redo, and import/export semantics unless a separately tested migration changes them.

## 2. Mobile screen hierarchy

### Editor shell

- **Top app bar:** Back, project name, save state, undo, redo, export. Settings and less-used commands may be in an overflow surface.
- **Workspace navigation:** At phone and narrow-tablet widths, use a compact native workspace selector with an explicit label; at wide desktop widths, retain the horizontal tab row. Keep Viewer/Properties as a separate segmented pane control so the two navigation levels do not compete.
- **Primary work surface:** A large composition viewer or the active workspace's primary canvas.
- **Contextual controls:** Short, horizontally scrollable tool strip for actions relevant to the current selection. No multi-row control jungle.
- **Timeline dock:** Persistent when editing time-based content, with a real collapse/expand affordance. Collapsed state must release its height, not just hide its children.
- **Properties / library surface:** A contextual panel or bottom sheet, with clear Inspector, Effects, and Media sections. Keep the viewer visible when the task benefits from simultaneous feedback; use a full-height detail surface only where the available height requires it.

### Workspace responsibilities

| Workspace | Primary focus | Contextual panels |
|---|---|---|
| Edit | Composition and timeline | Layer stack, inspector, media |
| Animation | Keyframes and curves | Dope sheet, graph editor, selected property |
| Compositing | Image processing | Layer effects, masks, viewer channels |
| Nodes | Node network | Viewer, selected-node properties; phone layout uses a Graph / Properties panel switch |
| 3D | 3D stage | Outliner, object properties, camera/light tools |
| Color | Grading image | Scopes, grade controls |
| Audio | Sound and timing | Mixer, waveforms, track controls |
| Script / Dev | Project automation and diagnostics | Script editor, output, problems |
| Export | Delivery job | Presets, render queue, output details |

## 3. Viewport classes

The CSS viewport width is used as a practical layout signal in Android WebView. These are responsive classes, not device model detection.

| Class | CSS viewport width | Layout policy |
|---|---:|---|
| Compact phone | ≤360 px | Minimum chrome, compact layer rail, scrollable tool strips, single-column panel content |
| Common phone | 361–430 px | Standard mobile layout, 132 px timeline label rail |
| Large phone / narrow foldable | 431–640 px | More breathing room, wider timeline labels, larger controls |
| Tablet / wide foldable | ≥641 px | Adaptive split panels when they preserve useful viewer area; avoid desktop-style fixed three-column compression |

The timeline label width is computed in `TimelinePanel.tsx` from its measured viewport width: 112 px at ≤360 px, 132 px at 361–430 px, 152 px at 431–640 px, and the desktop constant above that range. This TypeScript function is the single source of truth; do not duplicate these values in CSS.

## 4. Composition viewer

- Viewer toolbar should expose only essential controls: composition identity/dimensions, channel, and zoom/fit.
- Secondary tools (A/B wipe, roto, alpha checker, guides, grid, exposure/gain) belong in an overflow panel or compact tool sheet.
- Canvas must preserve composition aspect ratio and fit the actual available stage after system bars and safe areas.
- Transform overlays appear only for the active selection. Hit targets must be larger than the visible handle.
- Direct manipulation supports move, scale, and rotate. Pointer capture, pointer-up, pointer-cancel, and lost capture must always clear transient drag state.
- Playback controls and timecode are available near the viewer/timeline boundary without adding a decorative bar.

## 5. Timeline interaction

- Keep the ruler and playhead legible; use monospaced time values and consistent frame/time snapping.
- Track label rail remains sticky while horizontal time scrolling. Timeline pan and vertical track scrolling must remain independent.
- Clip move, trim-start, trim-end, gain adjustment, and ruler scrub have separate hit areas and clear selected states.
- Track row height should support touch without wasting vertical space. Expanded keyframe rows should be compact but readable.
- Empty timeline space may be used for scrubbing but must not dominate the visible track area.
- Collapse must reduce the timeline to its toolbar height and keep the expand control reachable.
- Implement/document pinch zoom and two-axis scroll before claiming mobile gesture parity.

## 6. Inspector, effects, and media

- Inspector sections: Transform, Blending, Effects, Masks, 3D, Motion, Audio, Advanced. Sections collapse independently.
- Numeric fields and sliders stay paired for precision; keyboard entry must not strand the user behind a resized viewport.
- Keyframe toggles sit next to animatable properties.
- Effects browser provides search, categories, favorites/recent, and clear add/apply/remove feedback.
- Chroma Key remains a dedicated editing workflow with its own controls, not an ordinary catalog effect.
- Media browser distinguishes imported assets, project assets, generated assets, missing/relinkable assets, and unsupported files.
- Empty/loading/error states include a clear action to recover.

## 7. Node graph

- Graph canvas supports pan, zoom, fit-to-content, selection, multi-selection, grouping, rerouting, and duplication.
- Node properties are contextual to the selected node.
- Gesture contract: one finger pans when starting on empty graph space; two fingers zoom; tap selects; long press opens a context menu; port drag connects; double tap opens node properties.
- Drag interactions must support pointer cancellation and preserve graph acyclicity.
- On phone, graph and node properties must not compete for the same touch surface; use a dedicated detail drawer or panel mode.

## 8. Visual system and tokens

- Surfaces: near-black graphite panels, subtly separated by borders. Use flat fills; gradients and glass blur are not part of the default chrome.
- Accent: restrained lavender/violet, reserved for active selection, primary actions, and keyframe highlights.
- Timeline playhead, keyframes, node categories, warnings, and errors use separate semantic colors.
- Typography: compact but readable labels, distinct panel headings, monospaced timecode/numeric fields.
- Spacing: multiples of 4 px; use the shared `--ms-space-*` tokens.
- Radius: subtle 4–12 px; larger only for modal/sheet surfaces.
- Elevation: overlays and menus only; permanent panels use surface/border distinction rather than heavy shadows.
- Focus ring must remain visible. High contrast is not allowed to remove focus or status distinctions.
- Reduced-motion preference disables nonessential transitions and animations.

## 9. Safe areas and Android behavior

- Respect `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` in the app shell.
- Keep all interactive surfaces clear of Android status and navigation regions.
- Avoid relying on hover; every important action has a touch path.
- Keep scroll containers bounded so the document body does not move behind the editor.
- When the keyboard opens, preserve access to the active field and provide a path back to the viewer.
- Do not block the editor if optional scripts, fonts, network resources, or shell features are unavailable.

## 10. Quality gates

A UI task is accepted only when:
- Existing TypeScript typecheck and web tests pass.
- Native C++ CTest and Android unit tests pass for UI changes that enter the APK.
- Debug and release APK builds succeed.
- A focused interaction test or repeatable manual test covers the changed behavior.
- Narrow phone, common phone, large phone, and tablet behavior are considered.
- No project data is lost or silently migrated.
- Known limitations are recorded; CI green is not described as physical-device validation.

## 11. Out-of-scope claims

The current shipped Android shell is WebView-based. Visual and interaction improvements in this branch do not satisfy the longer-term native C++-drawn Android UI requirement. Nuke/Houdini/After Effects equivalence also cannot be claimed from UI appearance alone; it depends on dependable engine behavior, media handling, graph evaluation, animation precision, and render quality.


## 7. Verified responsive controls added in the redesign branch

- The mobile viewer groups A/B wipe, roto, exposure, alpha/checkerboard, grid, and safe-area controls behind a fixed overlay opened by the More trigger. The overlay is anchored below the mobile chrome and must remain outside nested horizontal-scroll clipping.
- The Nodes workspace uses node-derived canvas extents, explicit zoom choices, and Fit to viewport. The graph and inspector are separate Graph / Properties surfaces on phones; desktop retains the side-by-side layout.
- On short-height phone windows, editor chrome and the timeline dock reduce their heights while preserving the safe-area shell and a reachable collapsed timeline.
