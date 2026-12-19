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
#include <cstdint>
#include <string>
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
  void round_rect_stroke(Rect r, float radius, Colour c, float stroke = 1.f);
  void circle(float cx, float cy, float r, Colour c);
  void ring(float cx, float cy, float r, float thickness, Colour c);
  void line(float x1, float y1, float x2, float y2, Colour c, float width = 1.f);
  void glow(float cx, float cy, float radius, Colour c);
  /** Draws built-in image `name` (see ui_image) inside `r`, rounded and faded. */
  void image(Rect r, const std::string& name, float radius = 0.f, float opacity = 1.f);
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
 * Built-in image by name ("logo"). Decoded once and cached. Returns nullptr
 * for an unknown name. The GLES backend uploads `rgba` as a texture; the
 * software renderer samples `rgba` and its mips.
 */
std::shared_ptr<const UiImage> ui_image(const std::string& name);

/**
 * Software rasteriser into an RGBA8 ImageBuffer. Used by the desktop preview
 * tool and the unit tests. The Android build uses the GLES backend instead.
 */
void render_software(const DrawList& list, ImageBuffer& target);

// -------------------------------------------------------------------- app ---

enum class Screen : uint8_t { Home, Editor };
enum class Sheet : uint8_t { None, NewProject, Settings };

/** Editor workspaces. Export is opened by the top-bar button, not a tab. */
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
enum class Interp : uint8_t { Linear = 0, EaseIn, EaseOut, Bezier, Hold };

/** Layer properties that can carry keyframes (curve editor tabs). */
enum class Prop : uint8_t { X = 0, Y, Scale, Rotation, Opacity, Count };

struct Keyframe {
  float time = 0.f;  // composition time, seconds
  float value = 0.f;
  Interp interp = Interp::Bezier;
};

/** One clip (layer) on the timeline. */
struct Layer {
  std::string name;
  float start = 0.f;     // clip start on the composition timeline, seconds
  float duration = 2.f;  // clip length, seconds
  uint32_t tag = 0x6f6cc4;  // clip colour (0xRRGGBB)
  std::array<std::vector<Keyframe>, static_cast<size_t>(Prop::Count)> keys;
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
  ActPlayToggle,
  ActStepFrame,   // param = -1 or +1
  ActLoopToggle,
  ActGraphProp,    // param = Prop index (curve editor property chip)
  ActGraphMode,    // param = Interp index for the selected keyframe
  ActGraphKey,     // param = keyframe index in the graph property track
  ActGraphAddKey,  // add / update a keyframe at the playhead
  ActGraphReverse, // reverse the values of the property's keyframes
  ActLayerSelect,       // param = layer index (quick layer strip pill)
  ActLayerDuplicate,    // param = layer index or -1 for the selected layer
  ActLayerDelete,       // param = layer index or -1 for the selected layer
  ActLayerRippleDelete, // param = layer index or -1 for the selected layer
  ActLayerSplit,        // param = layer index or -1; split at the playhead
  ActInspectorToggle,   // show / hide the inspector in the dock
  ActInspectorReset,    // reset the selected layer transform at the playhead
  ActPropKey,           // param = Prop index; toggle a keyframe at the playhead
  ActClipMenuClose,     // tap outside the clip long-press menu
};

/**
 * UI state and input handling. One App owns the screen stack, the open sheet
 * and the project form. The platform layer calls layout() when a frame is
 * needed and forwards touch / key events to the pointer_* and key_* calls.
 */
class App {
 public:
  App();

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
  Rect graph_plot_rect{};
  float graph_origin_x = 0.f;  // x of time 0 in the curve plot
  float graph_pps = 0.f;       // curve plot pixels per second

  // Inspector, quick layer strip and clip long-press menu.
  bool inspector_open = false;   // inspector replaces the dock in viewer workspaces
  Rect qs_rect{};                // quick layer strip under the viewer
  Rect qs_pills_rect{};          // scrollable layer pill area inside the strip
  float qs_scroll = 0.f;         // pill strip scroll, dp
  float qs_scroll_max = 0.f;
  Rect insp_rect{};              // inspector dock rect while it shows
  float insp_row_y = 0.f;        // top of the first transform row
  float insp_row_h = 40.f;
  Rect insp_slider_rect{};       // x range and row block of the slider tracks
  int clip_menu_layer = -1;      // layer index while the clip menu is open
  float clip_menu_x = 0.f;       // finger position that opened the menu
  float clip_menu_y = 0.f;
  Rect clip_menu_rect{};         // popup bounds while the menu is open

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

  /** Applies an action directly (used by tests and hardware keys). */
  void dispatch(int action, int param = 0);

  /** Moves the playhead to `seconds` (clamped) and stops playback. */
  void seek(float seconds);
  /** Value of a keyframed property at composition time `t` (default when unkeyed). */
  float eval_prop(int layer_index, int prop, float t) const;
  /** True while an inspector slider is being dragged. */
  bool insp_drag_active() const { return insp_drag_; }
  int insp_drag_prop() const { return insp_drag_prop_; }

  /** Writes a property value: updates the key at the playhead or adds one. */
  void set_prop_value(int layer_index, int prop, float value);
  /** Adds a keyframe at the playhead, or removes the one already there. Returns true when added. */
  bool toggle_prop_key(int layer_index, int prop);
  bool has_key_at_playhead(int layer_index, int prop) const;
  /** True when the playhead is strictly inside the layer (split is allowed). */
  bool can_split_layer(int layer_index) const;

  bool name_focused() const { return sheet == Sheet::NewProject && name_focus_; }
  bool name_error() const { return name_error_; }

 private:
  int pressed_action_ = -1;
  int pressed_param_ = -1;
  bool name_focus_ = true;
  bool name_error_ = false;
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

  void open_clip_menu(int layer_index, float x, float y);
  void close_clip_menu();
  void duplicate_layer(int index);
  void delete_layer(int index, bool ripple);
  bool split_layer(int index);
  void apply_inspector_drag(float x);

  void add_hit(Rect r, int action, int param = 0);
  int hit_at(float x, float y) const;
};

}  // namespace ui
}  // namespace ms
