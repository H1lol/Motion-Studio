#include "ui_internal.hpp"
#include "ui_bridge.hpp"
#include "ms_expression.hpp"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdarg>
#include <cstdio>

namespace ms {
namespace ui {

// Shared state and widgets for the Nodes, 3D, Color, Audio and Script
// workspaces. Each layout lives in its own file (ui_nodes.cpp, ui_stage3d.cpp,
// ui_color.cpp, ui_audio.cpp, ui_script.cpp). This file holds the workspace
// state reset, the slider drag target, the node graph operations, the script
// presets, and the Script workspace console.

// ---------------------------------------------------------------- helpers ---

std::string fmt_value(float v, int decimals, const char* unit) {
  char buf[48];
  if (decimals <= 0)
    std::snprintf(buf, sizeof(buf), "%.0f%s", static_cast<double>(v), unit);
  else if (decimals == 1)
    std::snprintf(buf, sizeof(buf), "%.1f%s", static_cast<double>(v), unit);
  else
    std::snprintf(buf, sizeof(buf), "%.2f%s", static_cast<double>(v), unit);
  return buf;
}

void slider_row(App& app, DrawList& dl, const Theme& t, Rect row, int id, const char* label,
                float lo, float hi, float step, float value, const std::string& value_text) {
  const float label_w = std::min(96.f, row.w * 0.30f);
  const float value_w = 64.f;
  const float track_x = row.x + label_w;
  const float track_w = std::max(20.f, row.w - label_w - value_w - 8.f);
  const float cy = row.y + row.h * 0.5f;
  const bool active = app.ws_dragging_slider() == id;
  if (active) dl.round_rect(row, 8.f, with_alpha(t.accent, 0.07f));
  dl.text({row.x, row.y, std::max(10.f, label_w - 4.f), row.h}, label, fs(10.5f), t.text_muted,
          FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  const Colour track_bg = t.dark ? with_alpha(black(), 0.40f) : with_alpha(t.border_strong, 0.38f);
  dl.round_rect({track_x, cy - 3.f, track_w, 6.f}, 3.f, track_bg);
  const float frac = hi > lo ? std::clamp((value - lo) / (hi - lo), 0.f, 1.f) : 0.f;
  if (frac > 0.004f)
    dl.round_rect_grad({track_x, cy - 3.f, std::max(6.f, frac * track_w), 6.f}, 3.f,
                       t.accent_strong, mix(t.accent, white(), 0.20f));
  const float knob_x = track_x + frac * track_w;
  dl.glow(knob_x, cy, 13.f, with_alpha(t.accent, active ? 0.50f : 0.24f));
  dl.circle(knob_x, cy + 0.5f, 7.2f, black(t.dark ? 0.35f : 0.18f));
  dl.circle(knob_x, cy, 7.f, white());
  dl.circle(knob_x, cy, 3.6f, t.accent_strong);
  dl.text({row.x + row.w - value_w, row.y, value_w, row.h}, value_text, fs(10.f),
          active ? t.accent : t.text, FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
  SliderRegion sr;
  sr.id = id;
  sr.hit = row;
  sr.track = {track_x, cy - 14.f, track_w, 28.f};
  sr.lo = lo;
  sr.hi = hi;
  sr.step = step;
  app.ws_sliders.push_back(sr);
}

void mini_slider(App& app, DrawList& dl, const Theme& t, Rect cell, int id, const char* label,
                 const std::string& value_text, float lo, float hi, float step, float value) {
  const float lab_h = 13.f;
  const bool active = app.ws_dragging_slider() == id;
  dl.text({cell.x, cell.y, cell.w * 0.55f, lab_h}, label, fs(8.5f), t.text_muted,
          FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  dl.text({cell.x, cell.y, cell.w, lab_h}, value_text, fs(8.5f), active ? t.accent : t.text,
          FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
  const float cy = cell.y + lab_h + (cell.h - lab_h) * 0.5f;
  const float tx = cell.x + 2.f;
  const float tw = std::max(12.f, cell.w - 4.f);
  const Colour track_bg = t.dark ? with_alpha(black(), 0.40f) : with_alpha(t.border_strong, 0.38f);
  dl.round_rect({tx, cy - 2.f, tw, 4.f}, 2.f, track_bg);
  const float frac = hi > lo ? std::clamp((value - lo) / (hi - lo), 0.f, 1.f) : 0.f;
  if (frac > 0.004f)
    dl.round_rect({tx, cy - 2.f, std::max(4.f, frac * tw), 4.f}, 2.f, mix(t.accent, white(), 0.10f));
  const float kx = tx + frac * tw;
  if (active) dl.glow(kx, cy, 11.f, with_alpha(t.accent, 0.45f));
  dl.circle(kx, cy, 5.4f, white());
  dl.circle(kx, cy, 2.8f, t.accent_strong);
  SliderRegion sr;
  sr.id = id;
  sr.hit = cell;
  sr.track = {tx, cy - 12.f, tw, 24.f};
  sr.lo = lo;
  sr.hi = hi;
  sr.step = step;
  app.ws_sliders.push_back(sr);
}

void draw_meter(DrawList& dl, const Theme& t, Rect bar, float level, bool muted) {
  const float r = bar.h * 0.5f;
  dl.round_rect(bar, r, t.dark ? hex(0x090c14) : with_alpha(t.border, 0.45f));
  const float pct = std::clamp(level, 0.f, 1.f) * 100.f;
  const Colour fill = muted        ? hex(0x6c6c7d)
                      : pct >= 95.f ? hex(0xf43f5e)
                      : pct >= 80.f ? hex(0xf59e0b)
                                    : hex(0x10b981);
  if (level > 0.005f)
    dl.round_rect({bar.x, bar.y, std::max(bar.h, bar.w * std::clamp(level, 0.f, 1.f)), bar.h}, r,
                  fill);
}

void chip_button(DrawList& dl, Rect r, const char* label, float size, const Theme& t, bool primary,
                 bool active, int icon) {
  if (active) {
    dl.round_rect(r, 10.f, with_alpha(t.accent, t.dark ? 0.20f : 0.14f));
    dl.round_rect_stroke(r, 10.f, with_alpha(t.accent, 0.55f), 1.f);
  } else {
    dl.round_rect(r, 10.f, t.chip);
    dl.round_rect_stroke(r, 10.f, t.line, 1.f);
  }
  const Colour fg = active ? t.accent : (primary ? t.text : t.text_muted);
  const float tw = dl.text_width(label, size, FontRole::Semibold);
  float tx = r.x + (r.w - tw) * 0.5f;
  if (icon >= 0) {
    const float iw = 13.f;
    const float total = iw + 5.f + tw;
    const float ix = r.x + (r.w - total) * 0.5f;
    draw_icon(dl, static_cast<Icon>(icon), {ix, r.cy() - iw * 0.5f, iw, iw}, fg, 1.7f);
    tx = ix + iw + 5.f;
  }
  dl.text({tx, r.y, tw + 8.f, r.h}, label, size, fg, FontRole::Semibold, Align::Left,
          TextAnchor::Middle, 1.f);
}

// --------------------------------------------------------------- tables -----

namespace {

const char* const kLutNames[] = {
    "None (Linear)", "Teal & Orange", "Warm Film 2383", "Cool Noir",
    "Bleach Bypass", "Fade Matte",    "Vivid Punch",
};
constexpr int kLutCount = static_cast<int>(sizeof(kLutNames) / sizeof(kLutNames[0]));

struct ScriptPreset {
  const char* id;
  const char* title;
  const char* code;
};

const ScriptPreset kScriptPresets[] = {
    {"kinetic-pulse", "Oscillating Pulse Expression",
     R"PY(// Adds an animated expression & directional glow to the top layer
const layers = ms.listLayers();
ms.log("Layers in comp:", layers.length);
if (layers[0]) {
  ms.setExpression(layers[0].id, "scale", "100 + sin(time * 3) * 10");
  ms.addEffect(layers[0].id, "org.motionstudio.glow");
  ms.log("Applied pulse expression to", layers[0].name);
})PY"},
    {"radial-grid", "Procedural Ring Array",
     R"PY(// Generates 4 staggered procedural orbit shapes
for (let i = 0; i < 4; i++) {
  const id = ms.addLayer("shape", { name: "Proc Ring " + (i + 1), shapeKind: "ring", width: 220 + i * 90, height: 220 + i * 90 });
  ms.setTransform(id, { rotation: i * 18, opacity: 70 - i * 10 });
  ms.setExpression(id, "rotation", "time * " + (18 + i * 12));
}
ms.log("Created 4 procedural animated rings");)PY"},
    {"cinema-grade", "Cinema Teal & Orange Look",
     R"PY(// Applies filmic contrast, LUT, and subtitle cue
ms.setGrade({ contrast: 114, saturation: 112, lutId: "teal_orange", lutIntensity: 75 });
ms.addCaption(0.5, 3.2, "MOTION STUDIO · PROCEDURAL PIPELINE");
ms.log("Applied Teal & Orange LUT + caption cue");)PY"},
    {"light-leak-stack", "Light Leak + Grain Stack",
     R"PY(// Stylize the top layer with a warm leak and film grain
const layers = ms.listLayers();
if (layers[0]) {
  ms.addEffect(layers[0].id, "org.motionstudio.light_leak");
  ms.addEffect(layers[0].id, "org.motionstudio.noise");
  ms.log("Light leak + grain on", layers[0].name);
} else {
  const id = ms.addLayer("shape", { name: "Leak Plate", shapeKind: "rounded", width: 960, height: 540, fillColor: "#1a1430" });
  ms.addEffect(id, "org.motionstudio.light_leak");
  ms.addEffect(id, "org.motionstudio.noise");
})PY"},
    {"title-cascade", "Staggered Title Cascade",
     R"PY(// Three title lines with staggered opacity expressions
const lines = ["MOTION", "STUDIO", "2026"];
for (let i = 0; i < lines.length; i++) {
  const id = ms.addLayer("text", { name: "Line " + (i + 1), text: lines[i], fillColor: "#f4f4ff" });
  ms.setTransform(id, { y: -48 + i * 56, scale: 110 - i * 8 });
  ms.setExpression(id, "opacity", "clamp((time - " + (0.2 * i) + ") * 120, 0, 100)");
}
ms.log("Cascade titles with staggered fade/float");)PY"},
};
constexpr int kScriptPresetCount =
    static_cast<int>(sizeof(kScriptPresets) / sizeof(kScriptPresets[0]));

std::string lower_ascii(const std::string& s) {
  std::string out = s;
  for (char& c : out) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return out;
}

}  // namespace

int look_lut_count() { return kLutCount; }
const char* look_lut_name(int index) {
  return kLutNames[std::clamp(index, 0, kLutCount - 1)];
}

int script_preset_count() { return kScriptPresetCount; }
const char* script_preset_title(int index) {
  return kScriptPresets[std::clamp(index, 0, kScriptPresetCount - 1)].title;
}
const char* script_preset_code(int index) {
  return kScriptPresets[std::clamp(index, 0, kScriptPresetCount - 1)].code;
}

// ---------------------------------------------------------- state reset -----

void App::seed_workspaces() {
  // Node graph: Comp Input -> Media Out.
  nodes.clear();
  edges.clear();
  node_seq_ = 0;
  GraphNode in;
  in.id = "node_in";
  in.title = "Comp Input";
  in.category = NodeCategory::Input;
  in.x = 90.f;
  in.y = 140.f;
  in.outputs = {"rgba"};
  GraphNode out;
  out.id = "node_out";
  out.title = "Media Out";
  out.category = NodeCategory::Output;
  out.x = 460.f;
  out.y = 140.f;
  out.inputs = {"rgba"};
  nodes = {in, out};
  edges.push_back({"node_in", "node_out", 0});
  selected_node = 0;
  node_add_menu = false;
  fx_add_menu = false;
  node_link_from = -1;
  node_notice.clear();
  node_canvas_rect = {};

  // 3D stage and colour grade defaults.
  shading_mode = 3;
  orbit_yaw = 28.f;
  orbit_pitch = 18.f;
  camera_fov = 45;
  grade = ColorGrade();
  scope_mode = 0;

  // Audio mixer defaults.
  master_gain_db = 0.f;
  audio_tone = false;

  // Script workspace.
  script_surface = 0;
  script_preset = 0;
  script_code = script_preset_code(0);
  script_focus = false;
  term_focus = false;
  expr_open = false;
  expr_focus = false;
  expr_text.clear();
  expr_error.clear();
  script_logs = {
      "ms runtime ready \xE2\x80\x94 ms.addLayer / setExpression / setGrade / addCaption / addEffect"};
  script_error.clear();
  term_entries = {{0, "Motion Studio editor console"},
                  {0, "This console edits the open project. It is not an Android or Linux shell."},
                  {0, "Type 'help' to see available commands."}};
  term_input.clear();

  // Per-layer 3D stage and audio mixer properties.
  for (Layer& l : layers) {
    l.z = 0.f;
    l.rot_x = 0.f;
    l.rot_y = 0.f;
    l.geometry = 0;
    l.roughness = 0.42f;
    l.metalness = 0.25f;
    l.audio_gain = 0.f;
    l.audio_pan = 0.f;
    l.fade_in = 0.f;
    l.fade_out = 0.f;
    l.eq_low = 0.f;
    l.eq_mid = 0.f;
    l.eq_high = 0.f;
    l.muted = false;
    l.solo = false;
    l.mesh_path.clear();
    l.mesh_vertices = 0;
    l.mesh_faces = 0;
    for (int k = 0; k < 3; ++k) {
      l.mesh_min[k] = 0.f;
      l.mesh_max[k] = 0.f;
    }
  }

  // Workspace gestures and scroll state.
  page_scroll = 0.f;
  page_scroll_max = 0.f;
  page_rect = {};
  ws_sliders.clear();
  ws_drag_slide_ = false;
  ws_drag_slider_ = -1;
  ps_drag_ = false;
  ps_drag_active_ = false;
  node_drag_ = -1;
  node_drag_active_ = false;
  needs_frame = true;
}

// -------------------------------------------------------------- sliders -----

int App::ws_dragging_slider() const {
  if (!ws_drag_slide_ || ws_drag_slider_ < 0 ||
      ws_drag_slider_ >= static_cast<int>(ws_sliders.size()))
    return -1;
  return ws_sliders[static_cast<size_t>(ws_drag_slider_)].id;
}

void App::set_ws_slider(int id, float value) {
  if (id >= SlFxBase && id < SlFxBase + 64) {
    // Effect parameter of the selected layer's stack (Compositing workspace).
    if (selected_layer < 0 || selected_layer >= static_cast<int>(layers.size())) return;
    const int k = id - SlFxBase;
    const int fi = k / 2, which = k % 2;
    Layer& layer = layers[static_cast<size_t>(selected_layer)];
    if (fi < 0 || fi >= static_cast<int>(layer.effects.size())) return;
    ClipEffect& fx = layer.effects[static_cast<size_t>(fi)];
    const int di = effect_def_index(fx.id);
    if (di < 0) return;
    const EffectDef& d = effect_def(di);
    if (which >= d.params) return;
    const float v = std::clamp(value, d.p[which].lo, d.p[which].hi);
    (which == 0 ? fx.p0 : fx.p1) = v;
    needs_frame = true;
    return;
  }
  if (id >= SlNodeBase && id < SlNodeBase + NpfCount) {
    if (selected_node < 0 || selected_node >= static_cast<int>(nodes.size())) return;
    float* field = node_param_ptr(nodes[static_cast<size_t>(selected_node)], id - SlNodeBase);
    if (field) *field = value;
    needs_frame = true;
    return;
  }
  const bool has_layer =
      selected_layer >= 0 && selected_layer < static_cast<int>(layers.size());
  Layer* layer = has_layer ? &layers[static_cast<size_t>(selected_layer)] : nullptr;
  switch (id) {
    case SlStageZ:
      if (layer) layer->z = std::clamp(value, -400.f, 400.f);
      break;
    case SlStageRotX:
      if (layer) layer->rot_x = std::clamp(value, -90.f, 90.f);
      break;
    case SlStageRotY:
      if (layer) layer->rot_y = std::clamp(value, -90.f, 90.f);
      break;
    case SlStageRough:
      if (layer) layer->roughness = std::clamp(value, 0.f, 1.f);
      break;
    case SlStageMetal:
      if (layer) layer->metalness = std::clamp(value, 0.f, 1.f);
      break;
    case SlStageFov:
      camera_fov = static_cast<int>(std::clamp(std::lround(value), 20L, 90L));
      break;
    case SlStageOrbit:
      orbit_yaw = std::clamp(value, -90.f, 90.f);
      break;
    case SlGradeExposure:
      grade.exposure = std::clamp(value, -2.f, 2.f);
      break;
    case SlGradeContrast:
      grade.contrast = std::clamp(value, 50.f, 150.f);
      break;
    case SlGradeSaturation:
      grade.saturation = std::clamp(value, 0.f, 200.f);
      break;
    case SlGradeTemperature:
      grade.temperature = std::clamp(value, -50.f, 50.f);
      break;
    case SlGradeTint:
      grade.tint = std::clamp(value, -50.f, 50.f);
      break;
    case SlGradeHighlights:
      grade.highlights = std::clamp(value, -50.f, 50.f);
      break;
    case SlGradeShadows:
      grade.shadows = std::clamp(value, -50.f, 50.f);
      break;
    case SlGradeLift:
      grade.lift = std::clamp(value, -0.25f, 0.25f);
      break;
    case SlGradeGain:
      grade.gain = std::clamp(value, 0.5f, 1.5f);
      break;
    case SlGradeLut:
      grade.lut_intensity = std::clamp(value, 0.f, 100.f);
      break;
    case SlMasterGain:
      master_gain_db = std::clamp(value, -36.f, 12.f);
      break;
    default:
      break;
  }
  // Grade sliders reach the engine at once so the next render uses them.
  if (id >= SlGradeExposure && id <= SlGradeLut) bridge_sync_grade(*this);
  if (id >= SlTrackBase) {
    const int k = id - SlTrackBase;
    const int li = k / 10;
    const int field = k % 10;
    if (li < 0 || li >= static_cast<int>(layers.size())) return;
    Layer& l = layers[static_cast<size_t>(li)];
    switch (field) {
      case 0:
        l.audio_gain = std::clamp(value, -36.f, 12.f);
        break;
      case 1:
        l.audio_pan = std::clamp(value, -100.f, 100.f);
        break;
      case 2:
        l.fade_in = std::clamp(value, 0.f, 3.f);
        break;
      case 3:
        l.fade_out = std::clamp(value, 0.f, 3.f);
        break;
      case 4:
        l.eq_low = std::clamp(value, -12.f, 12.f);
        break;
      case 5:
        l.eq_mid = std::clamp(value, -12.f, 12.f);
        break;
      case 6:
        l.eq_high = std::clamp(value, -12.f, 12.f);
        break;
      default:
        break;
    }
  }
  needs_frame = true;
}

// ----------------------------------------------------------- script run -----

namespace {

/** Samples `src` eight times a second over the layer's clip and writes the
 *  keys (composition time) into `out`. False with an `error` when the
 *  expression does not parse or gives no finite number. */
bool bake_expression(const Layer& l, const std::string& src, int fps,
                     std::vector<Keyframe>* out, std::string* error) {
  out->clear();
  const Expression e = Expression::parse(src);
  if (!e.valid()) {
    *error = "Expression error: " + e.error();
    return false;
  }
  ExprVars vars;
  vars.fps = static_cast<double>(std::max(1, fps));
  const int steps = std::max(2, static_cast<int>(std::ceil(l.duration * 8.f)));
  for (int i = 0; i <= steps; ++i) {
    const float lt = l.duration * static_cast<float>(i) / static_cast<float>(steps);
    vars.time = lt;
    vars.frame = lt * static_cast<float>(vars.fps);
    const double value = e.eval(vars);
    if (!std::isfinite(value)) {
      *error = "The expression gave no finite number.";
      out->clear();
      return false;
    }
    Keyframe k;
    k.time = l.start + lt;
    k.value = static_cast<float>(value);
    k.interp = Interp::Linear;
    out->push_back(k);
  }
  return true;
}

}  // namespace

void App::run_script() {
  script_error.clear();
  script_logs.clear();
  const std::string count = std::to_string(layers.size());
  const std::string top_name =
      layers.empty() ? std::string("layer")
                     : layers[static_cast<size_t>(std::clamp(
                           selected_layer, 0, static_cast<int>(layers.size()) - 1))]
                           .name;
  switch (script_preset) {
    case 2:
      // The cinema look runs natively: it only changes the colour grade.
      grade.contrast = 114.f;
      grade.saturation = 112.f;
      grade.lut = 1;  // Teal & Orange
      grade.lut_intensity = 75.f;
      script_logs.push_back("Applied Teal & Orange LUT + caption cue");
      break;
    case 0: {
      // Native expression engine: bake "100 + sin(time * 3) * 10" into scale
      // keys on the selected layer, eight samples a second.
      script_logs.push_back("Layers in comp: " + count);
      if (layers.empty()) {
        script_error = "Add a layer before running the pulse expression.";
        break;
      }
      const int idx = std::clamp(selected_layer, 0, static_cast<int>(layers.size()) - 1);
      Layer& l = layers[static_cast<size_t>(idx)];
      std::vector<Keyframe> keys;
      if (!bake_expression(l, "100 + sin(time * 3) * 10", fps, &keys, &script_error)) break;
      bridge_push_undo(*this);
      l.keys[static_cast<size_t>(Prop::Scale)] = std::move(keys);
      selected_key = -1;
      script_logs.push_back("Applied pulse expression to " + l.name);
      break;
    }
    case 1:
      script_logs.push_back("Layers in comp: " + count);
      script_error =
          "Python runtime is not connected yet. The CPython step runs this procedural array.";
      break;
    case 3:
      script_logs.push_back("Top layer: " + top_name);
      script_error =
          "Python runtime is not connected yet. The CPython step adds this effect stack.";
      break;
    default:
      script_logs.push_back("Layers in comp: " + count);
      script_error =
          "Python runtime is not connected yet. The CPython step runs title expressions.";
      break;
  }
  needs_frame = true;
}

bool App::apply_graph_expression(const std::string& src) {
  expr_error.clear();
  needs_frame = true;
  if (src.empty()) {
    expr_error = "Type an expression first.";
    return false;
  }
  if (selected_layer < 0 || selected_layer >= static_cast<int>(layers.size()) ||
      graph_prop < 0 || graph_prop >= static_cast<int>(Prop::Count)) {
    expr_error = "Select a layer and a property first.";
    return false;
  }
  const Layer& layer = layers[static_cast<size_t>(selected_layer)];
  std::vector<Keyframe> keys;
  if (!bake_expression(layer, src, fps, &keys, &expr_error)) return false;
  bridge_push_undo(*this);
  layers[static_cast<size_t>(selected_layer)].keys[static_cast<size_t>(graph_prop)] =
      std::move(keys);
  selected_key = -1;
  return true;
}

// -------------------------------------------------------------- terminal ----

void App::run_terminal_command(const std::string& command) {
  const size_t a = command.find_first_not_of(" \t\r\n");
  if (a == std::string::npos) return;
  const size_t b = command.find_last_not_of(" \t\r\n");
  const std::string line = command.substr(a, b - a + 1);
  term_entries.push_back({1, line});
  const std::string cmd = lower_ascii(line);
  const size_t sep = line.find_first_of(" \t");
  const std::string word = sep == std::string::npos ? cmd : lower_ascii(line.substr(0, sep));
  std::string arg;
  if (sep != std::string::npos) {
    const size_t aa = line.find_first_not_of(" \t", sep + 1);
    const size_t bb = line.find_last_not_of(" \t");
    if (aa != std::string::npos) arg = line.substr(aa, bb - aa + 1);
  }
  if (cmd == "clear") {
    term_entries.clear();
    needs_frame = true;
    return;
  }
  if (cmd == "help") {
    term_entries.push_back({2, "help \xE2\x80\x94 list these commands"});
    term_entries.push_back({2, "clear \xE2\x80\x94 clear the console"});
    term_entries.push_back({2, "layers \xE2\x80\x94 list the timeline clips"});
    term_entries.push_back({2, "project \xE2\x80\x94 show the project summary"});
    term_entries.push_back({2, "grade \xE2\x80\x94 show the colour grade"});
    term_entries.push_back({2, "expr <math> \xE2\x80\x94 evaluate at the playhead"});
    term_entries.push_back({2, "bake <prop> <math> \xE2\x80\x94 write expression keys"});
  } else if (word == "expr") {
    if (arg.empty()) {
      term_entries.push_back({3, "Usage: expr <expression>  e.g. expr 100 + sin(time * 3) * 10"});
    } else {
      const Expression e = Expression::parse(arg);
      if (!e.valid()) {
        term_entries.push_back({3, "Expression error: " + e.error()});
      } else {
        ExprVars v;
        v.fps = static_cast<double>(std::max(1, fps));
        float lt = current_time;
        if (!layers.empty()) {
          const Layer& l = layers[static_cast<size_t>(
              std::clamp(selected_layer, 0, static_cast<int>(layers.size()) - 1))];
          lt = std::clamp(current_time, l.start, l.start + l.duration) - l.start;
        }
        v.time = lt;
        v.frame = lt * static_cast<float>(v.fps);
        const double r = e.eval(v);
        char buf[160];
        if (std::isfinite(r)) {
          std::snprintf(buf, sizeof(buf), "= %.6g  (time %.2f s)", r, static_cast<double>(lt));
          term_entries.push_back({2, buf});
        } else {
          term_entries.push_back({3, "The expression gave no finite number."});
        }
      }
    }
  } else if (word == "bake") {
    // bake <prop> <expression>: prop is x, y, scale, rotation or opacity.
    const size_t psep = arg.find_first_of(" \t");
    const std::string prop_name =
        psep == std::string::npos ? lower_ascii(arg) : lower_ascii(arg.substr(0, psep));
    std::string src;
    if (psep != std::string::npos) {
      const size_t aa = arg.find_first_not_of(" \t", psep + 1);
      if (aa != std::string::npos) src = arg.substr(aa);
    }
    int prop = -1;
    if (prop_name == "x") {
      prop = static_cast<int>(Prop::X);
    } else if (prop_name == "y") {
      prop = static_cast<int>(Prop::Y);
    } else if (prop_name == "scale") {
      prop = static_cast<int>(Prop::Scale);
    } else if (prop_name == "rotation" || prop_name == "rot") {
      prop = static_cast<int>(Prop::Rotation);
    } else if (prop_name == "opacity" || prop_name == "op") {
      prop = static_cast<int>(Prop::Opacity);
    }
    if (prop < 0 || src.empty()) {
      term_entries.push_back({3, "Usage: bake <x|y|scale|rotation|opacity> <expression>"});
    } else if (layers.empty()) {
      term_entries.push_back({3, "No layers to bake into."});
    } else {
      const int idx = std::clamp(selected_layer, 0, static_cast<int>(layers.size()) - 1);
      Layer& l = layers[static_cast<size_t>(idx)];
      std::vector<Keyframe> keys;
      std::string err;
      if (!bake_expression(l, src, fps, &keys, &err)) {
        term_entries.push_back({3, err});
      } else {
        const size_t n = keys.size();
        bridge_push_undo(*this);
        l.keys[static_cast<size_t>(prop)] = std::move(keys);
        if (prop == graph_prop) selected_key = -1;
        term_entries.push_back({2, "Baked " + std::to_string(n) + " " + prop_name + " keys on " +
                                        l.name});
      }
    }
  } else if (cmd == "layers") {
    if (layers.empty()) term_entries.push_back({2, "No layers."});
    for (size_t i = 0; i < layers.size(); ++i) {
      const Layer& l = layers[i];
      char buf[128];
      std::snprintf(buf, sizeof(buf), "%zu  %s  %.2fs \xE2\x80\x93 %.2fs", i, l.name.c_str(),
                    static_cast<double>(l.start),
                    static_cast<double>(l.start + l.duration));
      term_entries.push_back({2, buf});
    }
  } else if (cmd == "project") {
    char buf[192];
    std::snprintf(buf, sizeof(buf), "%s \xC2\xB7 %d s \xC2\xB7 %d fps \xC2\xB7 %zu layers",
                  project_title.c_str(), duration, fps, layers.size());
    term_entries.push_back({2, buf});
  } else if (cmd == "grade") {
    char buf[192];
    std::snprintf(buf, sizeof(buf),
                  "Exposure %.2f \xC2\xB7 Contrast %.0f%% \xC2\xB7 Saturation %.0f%% \xC2\xB7 LUT %s "
                  "%.0f%%",
                  static_cast<double>(grade.exposure), static_cast<double>(grade.contrast),
                  static_cast<double>(grade.saturation), look_lut_name(grade.lut),
                  static_cast<double>(grade.lut_intensity));
    term_entries.push_back({2, buf});
  } else {
    term_entries.push_back({3, "Unknown command: " + line + " \xE2\x80\x94 type help."});
  }
  // Keep the log short so the console stays light on a phone.
  if (term_entries.size() > 300)
    term_entries.erase(term_entries.begin(), term_entries.begin() + 50);
  needs_frame = true;
}

}  // namespace ui
}  // namespace ms
