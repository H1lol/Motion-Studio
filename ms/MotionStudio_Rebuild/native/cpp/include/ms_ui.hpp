#pragma once
/**
 * Motion Studio native UI (C++17).
 *
 * This is the phone UI that replaces the TypeScript/React web UI. It is a
 * portable core: layout builds a list of draw commands, and a backend
 * rasterises that list. The Android backend draws the list with OpenGL ES on
 * a NativeActivity surface; the desktop backend (render_software) paints into
 * an ImageBuffer so the same screens can be previewed and tested off-device.
 *
 * Units are device-independent pixels (dp): 1 dp = 1 CSS pixel of the old web
 * UI. The Android backend scales the list by the display density.
 */
#include "ms_image.hpp"
#include "ms_text.hpp"
#include <array>
#include <atomic>
#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace ms {
namespace ui {

// ---------------------------------------------------------------- colour ----

struct Colour {
  float r = 0.f, g = 0.f, b = 0.f, a = 1.f;
};

/** 0xRRGGBB with an optional alpha (0..1). */
inline Colour hex(uint32_t v, float a = 1.f) {
  return {((v >> 16) & 255) / 255.f, ((v >> 8) & 255) / 255.f, (v & 255) / 255.f, a};
}
inline Colour mix(Colour a, Colour b, float t) {
  return {a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t,
          a.a + (b.a - a.a) * t};
}
inline Colour with_alpha(Colour c, float a) {
  c.a = a;
  return c;
}

// ----------------------------------------------------------------- theme ----

/** Colour tokens. The names follow the web UI's --ms-* / --at-* tokens. */
struct Theme {
  Colour bg, panel, panel_alt, surface, border, border_strong;
  Colour text, text_muted, text_dim;
  Colour accent, accent_strong, accent_fg;
  Colour viewer_bg, selection, playhead, scrim;
  Colour line;       // --at-line: border-strong at 55%
  Colour line_soft;  // --at-line-soft: border-strong at 35%
  Colour chip;       // --at-chip: surface at 85%
  Colour field;      // --at-field: bg mixed toward panel
  Colour card_top;   // top of an elevated card gradient
  Colour card_bot;   // bottom of an elevated card gradient
  Colour recess;     // sunken strip / well (tab strip, fields)
  Colour shadow;     // drop shadow colour (alpha = strength)
  Colour accent_soft;// low-alpha accent wash
  bool dark = true;
};

/** Deep-ink Atelier palette (the "motion-dark" / "dark" tokens). */
Theme theme_dark();
/** Light palette (the "light" tokens). */
Theme theme_light();

// ------------------------------------------------------------------ rect ----

struct Rect {
  float x = 0.f, y = 0.f, w = 0.f, h = 0.f;
  float right() const { return x + w; }
  float bottom() const { return y + h; }
  float cx() const { return x + w * 0.5f; }
  float cy() const { return y + h * 0.5f; }
  bool contains(float px, float py) const {
    return px >= x && px < x + w && py >= y && py < y + h;
  }
  Rect inset(float dx, float dy) const { return {x + dx, y + dy, w - 2 * dx, h - 2 * dy}; }
  Rect inset(float d) const { return inset(d, d); }
};

// ------------------------------------------------------------------ fonts ---

/** Interface fonts that live in the APK's res/font folder. */
enum class FontRole : uint8_t { Body = 0, Medium, Semibold, Bold, Mono };

/** Directory that holds inter_*.ttf and jbmono_*.ttf. */
void set_ui_font_dir(const std::string& dir);
const std::string& ui_font_dir();
std::string font_path(FontRole role);

// ------------------------------------------------------------- draw list ----

enum class Align : uint8_t { Left = 0, Center, Right };

enum class CmdType : uint8_t {
  Rect,
  RoundRect,
  RoundRectGrad,     // horizontal gradient colour -> colour2
  RoundRectGradV,    // vertical gradient colour (top) -> colour2 (bottom)
  RoundRectStroke,
  Circle,
  Ring,
  Line,
  Glow,
  Text,
  Image,
  ClipPush,
  ClipPop,
};

struct DrawCmd {
  CmdType type = CmdType::Rect;
  Rect rect{};            // fill box / text box / circle bounds
  float radius = 0.f;     // corner radius or ring radius
  float stroke = 1.f;     // stroke width or line width
  Colour colour{};
  Colour colour2{};
  float ax = 0.f, ay = 0.f, bx = 0.f, by = 0.f;  // line ends
  float rotation = 0.f;  // Image: clockwise degrees about the rect centre
  // Image source rectangle in normalised image coordinates (crop).
  float uv_x = 0.f, uv_y = 0.f, uv_w = 1.f, uv_h = 1.f;
  std::string text;
  std::string image;          // built-in image name for CmdType::Image ("logo")
  float size = 12.f;          // font pixel height (after fs() scale)
  float tracking = 0.f;       // extra px between glyphs
  float line_spacing = 1.25f; // multiple of size
  float box_width = 0.f;      // > 0 wraps text inside a box of this width
  FontRole font = FontRole::Body;
  Align align = Align::Left;
  TextAnchor anchor = TextAnchor::Top;
};

class DrawList {
 public:
  std::vector<DrawCmd> cmds;

  void clear() { cmds.clear(); }

  void rect(Rect r, Colour c);
  void round_rect(Rect r, float radius, Colour c);
  void round_rect_grad(Rect r, float radius, Colour left, Colour right);
  void round_rect_grad_v(Rect r, float radius, Colour top, Colour bottom);
  void round_rect_stroke(Rect r, float radius, Colour c, float stroke = 1.f);
  void circle(float cx, float cy, float r, Colour c);
  void ring(float cx, float cy, float r, float thickness, Colour c);
  void line(float x1, float y1, float x2, float y2, Colour c, float width = 1.f);
  void glow(float cx, float cy, float radius, Colour c);
  /** Draws built-in image `name` (see ui_image) inside `r`, rounded, faded,
   *  turned `rotation` degrees clockwise about the centre, showing the source
   *  rectangle (uv_x, uv_y, uv_w, uv_h) in normalised image coordinates. */
  void image(Rect r, const std::string& name, float radius = 0.f, float opacity = 1.f,
             float rotation = 0.f, float uv_x = 0.f, float uv_y = 0.f, float uv_w = 1.f,
             float uv_h = 1.f);
  void push_clip(Rect r);
  void pop_clip();

  /**
   * Draws text in `box`. Horizontal alignment uses the box width (align
   * Left starts at box.x). Vertical placement uses `anchor` inside the box.
   * When `box_width` > 0 the text wraps at that width.
   */
  void text(Rect box, const std::string& s, float size, Colour c,
            FontRole role = FontRole::Body, Align align = Align::Left,
            TextAnchor anchor = TextAnchor::Top, float line_spacing = 1.25f,
            float tracking = 0.f, float box_width = 0.f);

  float text_width(const std::string& s, float size, FontRole role = FontRole::Body,
                   float tracking = 0.f) const;
  /** Height of a wrapped text block. */
  float text_height(const std::string& s, float size, float box_width,
                    FontRole role = FontRole::Body, float line_spacing = 1.25f) const;
};

/** Decoded RGBA8 picture available to draw commands (the brand logo). */
struct UiImage {
  struct Mip {
    int w = 0, h = 0;
    std::vector<uint8_t> rgba;
  };
  int width = 0, height = 0;
  std::vector<uint8_t> rgba;  // level 0, RGBA8, row-major
  std::vector<Mip> mips;      // halved copies for clean downscaling
};

/**
 * Built-in image by name ("logo") or a named image the app published (the
 * engine frame is "viewer", set by the state bridge). Returns nullptr for an
 * unknown name. The GLES backend uploads `rgba` as a texture; the software
 * renderer samples `rgba` and its mips.
 */
std::shared_ptr<const UiImage> ui_image(const std::string& name);
/** Publishes (or replaces) a named image that draw commands can reference. */
void set_ui_image(const std::string& name, std::shared_ptr<const UiImage> img);

/**
 * Software rasteriser into an RGBA8 ImageBuffer. Used by the desktop preview
 * tool and the unit tests. The Android build uses the GLES backend instead.
 */
void render_software(const DrawList& list, ImageBuffer& target);

// -------------------------------------------------------------------- app ---

enum class Screen : uint8_t { Home, Editor };
enum class Sheet : uint8_t { None, NewProject, Settings, Plugins };

/** A file the platform layer must ask the user for with its file picker.
 *  The host sees the request, shows the picker and hands the result back with
 *  `App::open_path` / `open_project()` / `save_project(path)` (the shell in
 *  ms_ui_shell.hpp does this). */
enum class Pick : uint8_t { None = 0, Open, Import, Save };

/** Editor workspaces. Export is opened by the top-bar button, not a tab. */
/** Export panel job state (the host encoder runs the job). */
enum class ExportState : uint8_t { Idle = 0, Running, Done, Failed, Cancelled };

enum class Workspace : uint8_t {
  Edit,
  Animation,
  Compositing,
  Nodes,
  Stage3D,
  Color,
  Audio,
  Script,
  Export,
};

/** Keyframe interpolation modes (same names as the web editor). */
enum class Interp : uint8_t { Linear = 0, EaseIn, EaseOut, Bezier, Hold, EaseInOut };

/** Layer properties that can carry keyframes (curve editor tabs). */
enum class Prop : uint8_t { X = 0, Y, Scale, Rotation, Opacity, Count };

struct Keyframe {
  float time = 0.f;  // composition time, seconds
  float value = 0.f;
  Interp interp = Interp::Bezier;
};

/** One effect in a layer's effect stack (Compositing workspace). `p0` and `p1`
 *  hold the values of the effect's parameter definitions (see EffectDef in
 *  ui_internal.hpp); effects with one parameter use `p0` only. */
struct ClipEffect {
  std::string id;  // built-in effect id, e.g. "glow"
  bool enabled = true;
  float p0 = 0.f, p1 = 0.f;
};

/** One clip (layer) on the timeline. */
struct Layer {
  std::string name;      // layer label on the timeline
  std::string text;      // on-screen text of the layer ("" = use the name)
  float start = 0.f;     // clip start on the composition timeline, seconds
  float duration = 2.f;  // clip length, seconds
  uint32_t tag = 0x6f6cc4;  // clip colour (0xRRGGBB)
  // Media layer: 0 = text / title, 1 = image cutout (background removed),
  // 2 = audio clip. `media_path` is the cutout PNG or the audio file.
  int kind = 0;
  std::string media_path;
  // Crop of an image layer, as fractions of the source image (0 .. 0.45 each).
  float crop_l = 0.f, crop_t = 0.f, crop_r = 0.f, crop_b = 0.f;
  std::array<std::vector<Keyframe>, static_cast<size_t>(Prop::Count)> keys;
  // 3D stage properties (3D workspace).
  float z = 0.f;         // depth, px
  float rot_x = 0.f;     // degrees
  float rot_y = 0.f;     // degrees
  int geometry = 0;      // 0 plane card, 1 studio rig, 2 torus knot, 3 terrain, 4 particles, 5 imported mesh
  float roughness = 0.42f;
  float metalness = 0.25f;
  // Imported Blender mesh (3D workspace): source file, counts and bounds.
  std::string mesh_path;
  int mesh_vertices = 0, mesh_faces = 0;
  float mesh_min[3] = {0.f, 0.f, 0.f};
  float mesh_max[3] = {0.f, 0.f, 0.f};
  // Audio mixer properties (Audio workspace).
  float audio_gain = 0.f;  // dB
  float audio_pan = 0.f;   // -100 .. 100
  float fade_in = 0.f;     // seconds
  float fade_out = 0.f;    // seconds
  float eq_low = 0.f, eq_mid = 0.f, eq_high = 0.f;  // dB
  bool muted = false;
  bool solo = false;
  std::vector<ClipEffect> effects;  // effect stack, applied in order
};

/** Node categories of the node graph (same names as the web editor). */
enum class NodeCategory : uint8_t {
  Input = 0,
  Color,
  Blur,
  Keying,
  Stylize,
  Glow,
  Transform,
  Merge,
  Utility,
  Output,
  Count,
};

/** One node of the compositing graph. Parameters are shared fields; the
 *  category decides which ones the inspector shows. */
struct GraphNode {
  std::string id;
  std::string title;
  NodeCategory category = NodeCategory::Utility;
  float x = 90.f, y = 100.f;  // position on the virtual 520 x 260 graph canvas
  bool bypassed = false;
  std::vector<std::string> inputs;
  std::vector<std::string> outputs;
  float contrast = 110.f, saturation = 105.f, exposure = 0.f;  // Grade
  float radius = 8.f;                                         // Blur / Glow
  float tolerance = 0.18f, softness = 0.08f, spill = 0.55f;    // ChromaKey
  float amount = 0.5f, threshold = 0.6f;                       // Glow / Stylize
  float levels = 8.f;                                          // Stylize
  float rotation = 0.f, scale = 100.f;                         // Transform
  float mix = 1.f;                                             // Merge
  int blend = 0;  // Merge: 0 Over, 1 Screen, 2 Multiply, 3 Add
};

struct GraphEdge {
  std::string from_id;
  std::string to_id;
  int to_port = 0;
};

/** Colour grade settings (Color workspace). */
struct ColorGrade {
  float exposure = 0.f;    // EV, -2 .. 2
  float contrast = 100.f;  // %, 50 .. 150
  float saturation = 100.f;  // %, 0 .. 200
  float temperature = 0.f;   // -50 .. 50
  float tint = 0.f;          // -50 .. 50
  float highlights = 0.f;    // -50 .. 50
  float shadows = 0.f;       // -50 .. 50
  float lift = 0.f;          // -0.25 .. 0.25
  float gamma = 1.f;
  float gain = 1.f;          // 0.5 .. 1.5
  int lut = 0;               // index in look_luts()
  float lut_intensity = 100.f;  // %, 0 .. 100
};

/** One line in the Script workspace terminal. */
struct TerminalEntry {
  int kind = 0;  // 0 system, 1 command, 2 output, 3 error
  std::string text;
};

struct PresetInfo {
  const char* name;
  int width;
  int height;
};
struct TemplateInfo {
  const char* badge;
  const char* title;
  const char* desc;
  const char* id;
};

const std::vector<PresetInfo>& new_project_presets();
const std::vector<TemplateInfo>& starter_templates();

/** A tappable region registered while the frame is laid out. */
struct Hit {
  Rect rect;
  int action = 0;
  int param = 0;
};

enum Action : int {
  ActNone = 0,
  ActNodeSelect,       // param = node index
  ActNodeAddMenu,      // open / close the Add node menu
  ActNodeAddMenuClose, // tap outside the Add node menu
  ActNodeAdd,          // param = NodeCategory index
  ActNodeBypass,       // param = node index or -1 for the selected node
  ActNodeDelete,       // param = node index or -1 for the selected node
  ActNodeAutoLayout,   // arrange the nodes in columns by depth
  ActNodeOut,          // param = node index; start / stop a link from its output
  ActNodeIn,           // param = node index * 4 + input port; connect or disconnect
  ActNodeUnlink,       // param = edge index
  ActNodeBlend,        // cycle the Merge blend operation
  ActShading,          // param = 0 wireframe, 1 solid, 2 material, 3 rendered
  ActStageReset,       // reset orbit yaw, pitch and camera FOV
  ActGeomCycle,        // cycle the selected layer's 3D geometry
  ActScopeMode,        // param = 0 histogram, 1 parade, 2 waveform, 3 vectorscope
  ActGradeReset,       // reset the colour grade to its defaults
  ActLutCycle,         // cycle the look LUT preset
  ActAudioTone,        // toggle the test tone
  ActAudioSolo,        // param = layer index
  ActAudioMute,        // param = layer index
  ActAudioSplit,       // param = layer index; split an audio layer into vocals + instrumental
  ActScriptSurface,    // param = 0 script editor, 1 terminal
  ActScriptPreset,     // cycle the sample script preset
  ActScriptReset,      // restore the preset code
  ActScriptRun,        // run the script
  ActScriptFocus,      // focus the code editor for typing
  ActTerminalFocus,    // focus the terminal input for typing
  ActTerminalRun,      // run the typed terminal command
  ActTerminalClear,    // clear the terminal log
  ActOpenNewProject,
  ActCloseSheet,
  ActSheetCancel,
  ActSheetCreate,
  ActSheetName,
  ActPresetCycle,
  ActFpsCycle,
  ActDurationStep,
  ActThemeDark,
  ActThemeLight,
  ActHomeSettings,
  ActHomeOpen,
  ActHomeImport,
  ActHomeCreate,
  ActHomeSearch,
  ActTemplate,
  ActBackHome,
  ActWorkspace,   // param = Workspace index (tab strip)
  ActExport,      // top-bar Export / Close button
  ActExportStart, // start rendering the composition to a video file
  ActExportCancel, // stop the running export
  ActPlayToggle,
  ActStepFrame,   // param = -1 or +1
  ActLoopToggle,
  ActGraphProp,    // param = Prop index (curve editor property chip)
  ActGraphMode,    // param = Interp index for the selected keyframe
  ActGraphKey,     // param = keyframe index in the graph property track
  ActGraphAddKey,  // add / update a keyframe at the playhead
  ActGraphReverse, // reverse the values of the property's keyframes
  ActLayerSelect,       // param = layer index (quick layer strip pill)
  ActLayerAdd,          // add a text layer at the playhead (timeline header +)
  ActLayerDuplicate,    // param = layer index or -1 for the selected layer
  ActLayerDelete,       // param = layer index or -1 for the selected layer
  ActLayerRippleDelete, // param = layer index or -1 for the selected layer
  ActLayerSplit,        // param = layer index or -1; split at the playhead
  ActTlSnap,            // toggle magnetic snapping on the timeline
  ActBeatAdd,           // add / remove a beat marker at the playhead
  ActBeatsAuto,         // mark beats from the selected audio layer's file
  ActBeatPulse,         // add scale keys on the selected layer at every beat
  ActInspectorToggle,   // show / hide the inspector in the dock
  ActInspectorReset,    // reset the selected layer transform at the playhead
  ActPropKey,           // param = Prop index; toggle a keyframe at the playhead
  ActLayerText,         // focus the inspector text field of the selected layer
  ActFxAddMenu,         // open / close the effect picker (Compositing workspace)
  ActFxAddMenuClose,    // param = 0: tap outside the effect picker
  ActFxAdd,             // param = EffectDef index; add to the selected layer
  ActFxToggle,          // param = effect index; bypass on / off
  ActFxRemove,          // param = effect index
  ActFxMove,            // param = effect index * 2 + direction (0 up, 1 down)
  ActFxClear,           // remove every effect of the selected layer
  ActExprMenu,          // open / close the graph editor expression panel
  ActExprClose,         // param = 0: close the expression panel
  ActExprFocus,         // focus the expression field for typing
  ActExprRun,           // bake the typed expression into the shown property
  ActClipMenuClose,     // tap outside the clip long-press menu
  ActUndo,              // undo the last edit through the engine snapshot
  ActRedo,              // redo the last undone edit
  ActSave,              // save the open project to its path
  ActHomePlugins,       // open the Plugins sheet (Home top bar)
};

/** A slider row registered by a workspace layout for drag input. */
struct SliderRegion {
  int id = 0;
  Rect hit{};    // full row that accepts a touch
  Rect track{};  // slider track: x maps to [lo, hi]
  float lo = 0.f, hi = 100.f, step = 1.f;
};

/**
 * UI state and input handling. One App owns the screen stack, the open sheet
 * and the project form. The platform layer calls layout() when a frame is
 * needed and forwards touch / key events to the pointer_* and key_* calls.
 */
struct StateBridge;

class App {
 public:
  App();
  ~App();
  App(const App&) = delete;
  App& operator=(const App&) = delete;

  Screen screen = Screen::Home;
  Sheet sheet = Sheet::None;
  bool light = false;

  // New Project form.
  std::string project_name = "Untitled Project";
  int preset = 0;
  int fps = 30;
  int duration = 8;

  // Editor state (the workspace views are added step by step).
  std::string project_title = "Title Reveal";
  std::string template_id;
  Workspace workspace = Workspace::Edit;
  Workspace last_workspace = Workspace::Edit;  // Export returns here
  float current_time = 0.f;                    // playhead, seconds
  bool is_playing = false;
  bool loop = true;
  float ws_scroll = 0.f;      // workspace tab strip scroll, dp
  float ws_scroll_max = 0.f;  // filled by layout_editor()
  bool ws_show_active = false; // scroll the active tab into view on next layout
  Rect ws_bar_rect{};         // workspace strip bounds, filled by layout_editor()

  // Timeline / graph editor state.
  std::vector<Layer> layers;
  // Decoded image cutout layers for the viewer (path -> image; nullptr = failed).
  std::unordered_map<std::string, std::shared_ptr<const UiImage>> layer_images;
  int selected_layer = 0;
  int graph_prop = static_cast<int>(Prop::Y);  // property shown in the curve editor
  int selected_key = -1;  // index in layers[selected_layer].keys[graph_prop]
  // Geometry filled by layout_timeline() / layout_graph() while the dock shows.
  Rect tl_dock_rect{};
  Rect tl_ruler_rect{};   // scrub zone (ruler track part)
  Rect tl_track_rect{};   // clip zone (track rows)
  Rect tl_label_rect{};   // layer label column over the rows
  float tl_origin_x = 0.f;  // x of time 0 in the track area
  float tl_pps = 0.f;       // timeline pixels per second
  float tl_row_y = 0.f;     // top of the first track row
  float tl_row_h = 42.f;
  float tl_label_w = 0.f;
  bool tl_snap = true;          // magnetic snapping is on (clip edges, playhead, ends)
  bool tl_snap_active = false;  // a dragged edge is held by a snap target right now
  float tl_snap_time = 0.f;     // time of the snap target, for the guide line
  std::vector<float> beats;     // beat markers, composition seconds (ascending)
  Rect graph_plot_rect{};
  float graph_origin_x = 0.f;  // x of time 0 in the curve plot
  float graph_pps = 0.f;       // curve plot pixels per second
  bool expr_open = false;      // graph editor expression panel is open
  bool expr_focus = false;     // expression field takes typed text
  std::string expr_text;       // typed expression
  std::string expr_error;      // error of the last Run ("" = none)

  // Inspector, quick layer strip and clip long-press menu.
  bool text_focus = false;       // inspector text field takes typed text
  bool inspector_open = false;   // inspector replaces the dock in viewer workspaces
  Rect qs_rect{};                // quick layer strip under the viewer
  Rect qs_pills_rect{};          // scrollable layer pill area inside the strip
  float qs_scroll = 0.f;         // pill strip scroll, dp
  float qs_scroll_max = 0.f;
  Rect insp_rect{};              // inspector dock rect while it shows
  float insp_row_y = 0.f;        // top of the first transform row
  float insp_row_h = 40.f;
  int insp_row_count = 5;        // transform rows + crop rows (image layers)
  Rect insp_slider_rect{};       // x range and row block of the slider tracks
  int clip_menu_layer = -1;      // layer index while the clip menu is open
  float clip_menu_x = 0.f;       // finger position that opened the menu
  float clip_menu_y = 0.f;
  Rect clip_menu_rect{};         // popup bounds while the menu is open
  // Compositing workspace: effect stack of the selected layer.
  bool fx_add_menu = false;      // effect picker popup is open
  Rect fx_dock_rect{};           // effects dock bounds while it shows
  Rect fx_list_rect{};           // scrollable effect card area

  // Nodes workspace.
  std::vector<GraphNode> nodes;
  std::vector<GraphEdge> edges;
  int selected_node = 0;
  bool node_add_menu = false;   // Add node popup is open
  int node_link_from = -1;      // node index while linking from its output
  std::string node_notice;      // shown in the bar ("Cycle blocked ...")
  Rect node_canvas_rect{};      // graph canvas bounds while Nodes shows

  // 3D workspace.
  int shading_mode = 3;         // 0 wireframe, 1 solid, 2 material, 3 rendered
  float orbit_yaw = 28.f;       // degrees, -90 .. 90
  float orbit_pitch = 18.f;     // degrees
  int camera_fov = 45;          // degrees, 20 .. 90

  // Color workspace.
  ColorGrade grade;
  int scope_mode = 0;           // 0 histogram, 1 parade, 2 waveform, 3 vectorscope

  // Audio workspace.
  float master_gain_db = 0.f;   // -36 .. 12
  bool audio_tone = false;      // test tone plays (meter and waveform move)

  // Script workspace.
  int script_surface = 0;       // 0 script editor, 1 terminal
  int script_preset = 0;        // index in script_presets()
  std::string script_code;      // editable code of the active preset
  bool script_focus = false;    // code editor takes typed text
  std::vector<std::string> script_logs;
  std::string script_error;
  std::vector<TerminalEntry> term_entries;
  std::string term_input;
  bool term_focus = false;      // terminal input takes typed text

  // Shared workspace scrolling and slider regions (filled by layout).
  float page_scroll = 0.f, page_scroll_max = 0.f;
  Rect page_rect{};             // scrollable content area of the workspace
  std::vector<SliderRegion> ws_sliders;

  // State bridge (ui/ui_bridge.cpp): engine project, open/save, undo, viewer.
  int doc_width = 0, doc_height = 0;  // imported project size (0 = preset size)
  std::string project_path;     // .msproj path of the open / last saved project
  std::string open_path;        // .msproj path the file picker gave the host
  std::string bridge_notice;    // last open / save / undo message shown in the viewer
  bool project_dirty = false;   // edits since the last open / save
  Pick pick_request = Pick::None;  // file picker the host must show (see Pick)
  // Set by a successful save_project(path); the host takes it with
  // shell_take_save() (for example to copy the file to a picked document).
  bool save_done = false;
  std::string save_done_path;

  // Video export (Export workspace). The App renders each frame; the host
  // encoder (Android MediaCodec) writes the MP4 and reports progress back.
  int export_state = 0;  // ExportState
  int export_w = 0, export_h = 0;  // frame size in pixels
  int export_frames_total = 0;     // frames of the job
  int export_frames_done = 0;
  float export_progress = 0.f;     // 0 .. 1
  std::string export_message;      // status / result line shown in the panel
  std::string export_path;         // file written by the host when done
  bool export_request = false;     // host must start the encoder (shell takes it)
  std::atomic<bool> export_abort{false};  // cancel flag for the host frame loop

  // Frame output.
  std::vector<Hit> hits;
  bool needs_frame = true;

  /** Largest width the content column may use (phones use the full width). */
  float content_max_width = 600.f;

  void layout(DrawList& list, float w, float h);

  /** Input. Coordinates are in dp, same space as layout(). */
  bool pointer_down(float x, float y);
  bool pointer_up(float x, float y);
  bool pointer_move(float x, float y);

  /** Text input for the focused field (None when no field is active). */
  void type_text(const std::string& utf8);
  void key_backspace();
  void key_escape();

  /** Advances playback (seconds). The platform calls this once per frame. */
  void tick(float dt);
  /** True while the app still needs timer ticks: playback runs or a clip
   *  long-press is being timed. The host can sleep when this is false. */
  bool animating() const { return is_playing || tl_press_pending_; }

  /** Applies an action directly (used by tests and hardware keys). */
  void dispatch(int action, int param = 0);

  // ---- State bridge: App <-> C++ engine ----
  /** Opens a project file and shows it in the Editor. A .msproj file opens as
   *  before; a .kdenlive / .mlt file imports the Kdenlive timeline as a new
   *  project; a Blender mesh (.obj, .stl, .glb, .gltf) imports into the 3D
   *  workspace of the open project. False on a bad file. */
  bool open_project(const std::string& path);
  /** Imports a file into the open project: a Blender mesh becomes a 3D layer,
   *  a Kdenlive / MLT project replaces the timeline, a .msproj opens as a
   *  project. False when the file cannot be read. */
  bool import_file(const std::string& path);
  /** Saves the open project to `path` (document units). */
  bool save_project(const std::string& path);
  /** Saves to the last opened / saved path. */
  bool save_project();
  /** Undo / redo the last edit (engine snapshot stack). */
  bool undo();
  bool redo();
  bool can_undo() const;
  bool can_redo() const;
  /** Syncs the App and renders the playhead frame into the viewer image. */
  bool render_viewer_frame();
  /** Bridge state (internal; used by ui_bridge.cpp). */
  StateBridge* bridge() const { return bridge_.get(); }

  /** Moves the playhead to `seconds` (clamped) and stops playback. */
  void seek(float seconds);
  /** Value of a keyframed property at composition time `t` (default when unkeyed). */
  float eval_prop(int layer_index, int prop, float t) const;
  /** True while an inspector slider is being dragged. */
  bool insp_drag_active() const { return insp_drag_; }
  int insp_drag_prop() const { return insp_drag_prop_; }
  /** Crop slider (0 left, 1 top, 2 right, 3 bottom) under drag, or -1. */
  int insp_drag_crop() const { return insp_drag_crop_; }

  /** Writes a property value: updates the key at the playhead or adds one. */
  void set_prop_value(int layer_index, int prop, float value);
  /** Adds a keyframe at the playhead, or removes the one already there. Returns true when added. */
  bool toggle_prop_key(int layer_index, int prop);
  bool has_key_at_playhead(int layer_index, int prop) const;
  /** True when the playhead is strictly inside the layer (split is allowed). */
  bool can_split_layer(int layer_index) const;

  // ---- Effects (Compositing workspace) ----
  /** Adds effect definition `def_index` to the selected layer's stack. */
  bool fx_add(int def_index);
  void fx_remove(int effect_index);
  void fx_toggle(int effect_index);
  /** Moves effect `index` up (-1) or down (+1) in the selected layer's stack. */
  void fx_move(int effect_index, int direction);
  void fx_clear();

  // ---- Workspaces (Nodes, 3D, Color, Audio, Script) ----
  /** Resets the workspace state to defaults for a new project / template. */
  void seed_workspaces();
  /** Adds a node of `category` and selects it. Returns the new node index. */
  int node_add(NodeCategory category);
  void node_delete(int index);
  void node_toggle_bypass(int index);
  void node_auto_layout();
  /** Adds an edge from -> to at input `to_port`. Rejects cycles. */
  bool node_connect(int from, int to, int to_port);
  void node_remove_edge(int edge_index);
  void node_disconnect_input(int to, int to_port);
  /** Writes the value of one workspace slider (see SliderId in ui_internal.hpp). */
  void set_ws_slider(int id, float value);
  /** True while a workspace slider is being dragged; returns its id or -1. */
  int ws_dragging_slider() const;
  /** Runs the active script preset. */
  void run_script();
  /** Bakes a math expression (ms_expression grammar) into the property
   *  shown in the graph editor of the selected layer. Pushes one undo step
   *  when it succeeds; the error text goes to expr_error. */
  bool apply_graph_expression(const std::string& src);
  /** Runs one line in the Script workspace terminal. */
  void run_terminal_command(const std::string& command);

  /** Closes the clip long-press menu (no-op when it is closed). */
  void close_clip_menu();

  bool name_focused() const { return sheet == Sheet::NewProject && name_focus_; }
  bool name_error() const { return name_error_; }

 private:
  int pressed_action_ = -1;
  int pressed_param_ = -1;
  bool name_focus_ = true;
  bool name_error_ = false;
  bool text_undo_pushed_ = false;  // undo step pushed for this text edit session
  bool ws_drag_ = false;         // finger is on the workspace strip
  bool ws_drag_active_ = false;  // finger moved enough to scroll
  float ws_down_x_ = 0.f;
  float ws_down_scroll_ = 0.f;
  // Timeline gesture: finger down on the ruler (scrub) or on a clip (move / trim).
  bool tl_drag_ = false;
  int tl_drag_mode_ = 0;   // 1 scrub, 2 move clip, 3 trim start, 4 trim end
  int tl_drag_layer_ = -1;
  bool tl_drag_moved_ = false;
  float tl_down_x_ = 0.f;
  float tl_down_y_ = 0.f;
  float tl_orig_start_ = 0.f;
  float tl_orig_dur_ = 0.f;
  // Long-press on a clip opens its action menu. tick() counts the hold time.
  bool tl_press_pending_ = false;
  int tl_press_layer_ = -1;
  float tl_press_t_ = 0.f;
  float tl_press_x_ = 0.f;
  float tl_press_y_ = 0.f;
  // Quick layer strip scroll gesture.
  bool qs_drag_ = false;
  bool qs_drag_active_ = false;
  float qs_down_x_ = 0.f;
  float qs_down_scroll_ = 0.f;
  // Inspector slider gesture.
  bool insp_drag_ = false;
  int insp_drag_prop_ = -1;
  int insp_drag_crop_ = -1;
  // Workspace slider drag (index in ws_sliders) and page scroll.
  bool ws_drag_slide_ = false;
  int ws_drag_slider_ = -1;
  bool ps_drag_ = false;
  bool ps_drag_active_ = false;
  float ps_down_y_ = 0.f;
  float ps_down_scroll_ = 0.f;
  // Node card drag on the graph canvas.
  int node_drag_ = -1;
  bool node_drag_active_ = false;
  float node_down_x_ = 0.f;
  float node_down_y_ = 0.f;
  float node_orig_x_ = 0.f;
  float node_orig_y_ = 0.f;
  int node_seq_ = 0;  // id counter for added nodes

  std::unique_ptr<StateBridge> bridge_;
  friend struct BridgeAccess;  // ui_bridge.cpp helpers (node id counter)
  friend void bridge_new_app_project(App&);
  friend bool bridge_open(App&, const std::string&);
  friend bool bridge_import_kdenlive(App&, const std::string&);
  friend bool bridge_import_mesh(App&, const std::string&);
  friend bool bridge_save(App&, const std::string&);
  friend void bridge_push_undo(App&);
  friend void bridge_sync_grade(App&);
  friend bool bridge_undo(App&);
  friend bool bridge_redo(App&);
  friend bool bridge_can_undo(const App&);
  friend bool bridge_can_redo(const App&);
  friend bool bridge_render_viewer(App&);

  void open_clip_menu(int layer_index, float x, float y);
  /** Adds a text layer at the playhead (top of the layer list) with a short
   *  rise and fade-in. Returns its index (0). */
  int add_layer();
  void duplicate_layer(int index);
  void delete_layer(int index, bool ripple);
  bool split_layer(int index);
  void apply_inspector_drag(float x);
  void apply_ws_drag(float x);

  void add_hit(Rect r, int action, int param = 0);
  int hit_at(float x, float y) const;
};

}  // namespace ui
}  // namespace ms
