#include "ui_bridge.hpp"
#include "ms_clip_motion.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <iterator>

// Fallback asset folders (desktop tests / preview). The Android shell calls
// set_ui_engine_dirs() with the paths it unpacked from the APK.
#ifndef MS_UI_TEXT_FONT_DIR
#define MS_UI_TEXT_FONT_DIR ""
#endif
#ifndef MS_UI_LOOKS_DIR
#define MS_UI_LOOKS_DIR ""
#endif

namespace ms {
namespace ui {

namespace {

std::string g_text_dir;
std::string g_looks_dir;

Engine& eng() { return Engine::instance(); }

std::string looks_dir() {
  return !g_looks_dir.empty() ? g_looks_dir : std::string(MS_UI_LOOKS_DIR);
}

void ensure_text_fonts() {
  if (!text_font_dir().empty()) return;
  const std::string d = !g_text_dir.empty() ? g_text_dir : std::string(MS_UI_TEXT_FONT_DIR);
  if (!d.empty()) set_text_font_dir(d);
}

// look_luts() order in ui_workspaces.cpp: None, Teal & Orange, Warm Film 2383,
// Cool Noir, Bleach Bypass, Fade Matte, Vivid Punch.
const char* const kLutFiles[] = {"", "teal_orange.cube", "warm_film.cube", "cool_noir.cube",
                                 "bleach_bypass.cube", "fade_matte.cube", "vivid_punch.cube"};
constexpr int kLutFilesCount = static_cast<int>(sizeof(kLutFiles) / sizeof(kLutFiles[0]));

std::string lut_path(int index) {
  if (index <= 0 || index >= kLutFilesCount) return {};
  const std::string dir = looks_dir();
  if (dir.empty()) return {};
  return dir + "/" + kLutFiles[index];
}

CurveInterp to_engine_interp(Interp i) {
  switch (i) {
    case Interp::Linear: return CurveInterp::Linear;
    case Interp::EaseIn: return CurveInterp::EaseIn;
    case Interp::EaseOut: return CurveInterp::EaseOut;
    case Interp::Bezier: return CurveInterp::Bezier;
    case Interp::Hold: return CurveInterp::Hold;
  }
  return CurveInterp::Linear;
}

Interp from_engine_interp(CurveInterp i) {
  switch (i) {
    case CurveInterp::Linear: return Interp::Linear;
    case CurveInterp::Hold: return Interp::Hold;
    case CurveInterp::EaseIn: return Interp::EaseIn;
    case CurveInterp::EaseOut: return Interp::EaseOut;
    case CurveInterp::EaseInOut: return Interp::Bezier;
    case CurveInterp::Bezier: return Interp::Bezier;
  }
  return Interp::Linear;
}

/** Document size of the App project (preset or template). */
void project_size(const App& app, int* w, int* h) {
  if (app.template_id == "vertical-story") {
    *w = 1080;
    *h = 1920;
    return;
  }
  const auto& presets = new_project_presets();
  const int i = std::clamp(app.preset, 0, static_cast<int>(presets.size()) - 1);
  int pw = presets[static_cast<size_t>(i)].width;
  int ph = presets[static_cast<size_t>(i)].height;
  if (pw <= 0 || ph <= 0) {
    pw = 1920;
    ph = 1080;
  }
  *w = pw;
  *h = ph;
}

int preset_for_size(int w, int h) {
  const auto& presets = new_project_presets();
  for (int i = 0; i < static_cast<int>(presets.size()); ++i)
    if (presets[static_cast<size_t>(i)].width == w && presets[static_cast<size_t>(i)].height == h)
      return i;
  return 0;
}

/** Sets the engine preview scale from the document size and records it. */
void set_preview(Engine& e, StateBridge& b) {
  const float want = b.project_w > 0 ? static_cast<float>(kBridgePreviewW) / static_cast<float>(b.project_w) : 1.f;
  e.set_preview_scale(std::clamp(want, 0.25f, 1.f));
  int fw = 0, fh = 0;
  e.preview_frame_size(&fw, &fh);
  b.preview_w = fw;
  b.preview_h = fh;
  b.scale = (fw > 0 && b.project_w > 0) ? static_cast<float>(fw) / static_cast<float>(b.project_w) : 1.f;
  if (b.scale <= 0.f) b.scale = 1.f;
}

TrackInfo* video_track(ProjectSession& ps) {
  TrackId id = 0;
  for (const auto& t : ps.tracks()) {
    if (t.type != static_cast<int>(TrackType::Audio)) {
      id = t.id;
      break;
    }
  }
  return id ? ps.find_track(id) : nullptr;
}

/** Text style of one App layer, in preview pixels. Colour = the layer tag. */
TextStyle layer_style(const Layer& l, int index, float scale) {
  TextStyle ts;
  ts.font = "archivo";
  const bool top = index == 0;
  ts.size = (top ? 128.f : (index == 1 ? 46.f : 30.f)) * scale;
  ts.rise = (top ? 78.f : (index == 1 ? -74.f : -158.f)) * scale;
  ts.uppercase = top;
  ts.line_spacing = 1.05f;
  ts.tracking = (top ? 2.f : 0.4f) * scale;
  ts.r = static_cast<float>((l.tag >> 16) & 0xff) / 255.f;
  ts.g = static_cast<float>((l.tag >> 8) & 0xff) / 255.f;
  ts.b = static_cast<float>(l.tag & 0xff) / 255.f;
  ts.a = 1.f;
  return ts;
}

/** App keys (composition seconds) -> engine curve (clip-local seconds). */
void keys_to_curve(const Layer& l, int prop, float mul, float add, float scale, AnimCurve& dst) {
  const auto& src = l.keys[static_cast<size_t>(prop)];
  for (const Keyframe& k : src) {
    const float lt = k.time - l.start;
    if (lt < -0.0005f || lt > l.duration + 0.0005f) continue;
    dst.add(std::clamp(lt, 0.f, l.duration), static_cast<double>(k.value * mul + add),
            to_engine_interp(k.interp));
  }
  (void)scale;
}

/** Engine curve -> App keys (composition seconds, App units). */
void curve_to_keys(const AnimCurve& src, float start, float mul, float add, Prop prop,
                   Layer& l) {
  if (src.seeded() || src.empty()) return;
  auto& dst = l.keys[static_cast<size_t>(prop)];
  for (const AnimKeyframe& k : src.keys()) {
    Keyframe kf;
    kf.time = start + static_cast<float>(k.time);
    kf.value = static_cast<float>(k.value) * mul + add;
    kf.interp = from_engine_interp(k.interp);
    dst.push_back(kf);
  }
}

/** Copies the App layers into the engine track (preview pixels). */
void sync_clips(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return;
  Engine& e = eng();
  ProjectSession& ps = e.project();
  ProjectMeta& meta = ps.meta();
  meta.name = app.project_title.empty() ? "Untitled" : app.project_title;
  meta.width = b.project_w;
  meta.height = b.project_h;
  meta.fps = static_cast<float>(std::max(1, app.fps));
  meta.duration = static_cast<double>(std::max(1, app.duration));
  TrackInfo* track = video_track(ps);
  if (!track) return;
  track->clips.clear();
  // App index 0 is the top layer; the engine draws later clips on top.
  for (int i = static_cast<int>(app.layers.size()) - 1; i >= 0; --i) {
    const Layer& l = app.layers[static_cast<size_t>(i)];
    ClipInfo c;
    c.name = l.name.empty() ? std::string("Layer") : l.name;
    c.start = std::max(0.f, l.start);
    c.duration = std::max(0.05f, l.duration);
    c.source_in = 0.0;
    c.source_out = c.duration;
    c.speed = 1.f;
    c.opacity = 1.f;
    c.is_text = true;
    c.text = c.name;
    c.text_style = layer_style(l, i, b.scale);
    keys_to_curve(l, static_cast<int>(Prop::X), b.scale, 0.f, b.scale, c.motion.pos_x);
    keys_to_curve(l, static_cast<int>(Prop::Y), b.scale, 0.f, b.scale, c.motion.pos_y);
    keys_to_curve(l, static_cast<int>(Prop::Scale), 0.01f, 0.f, b.scale, c.motion.scale);
    keys_to_curve(l, static_cast<int>(Prop::Opacity), 0.01f, 0.f, b.scale, c.motion.opacity);
    track->clips.push_back(std::move(c));
  }
  ps.mark_dirty();
  e.invalidate_frames();
  e.seek(app.current_time);
}

/** Copies the App colour grade and Look LUT into the engine. */
void sync_grade(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return;
  Engine& e = eng();
  const ColorGrade& g = app.grade;
  const bool defaults = std::fabs(g.exposure) < 1e-4f && std::fabs(g.contrast - 100.f) < 1e-3f &&
                        std::fabs(g.saturation - 100.f) < 1e-3f && std::fabs(g.temperature) < 1e-3f &&
                        std::fabs(g.highlights) < 1e-3f && std::fabs(g.shadows) < 1e-3f &&
                        std::fabs(g.lift) < 1e-4f && std::fabs(g.gamma - 1.f) < 1e-3f &&
                        std::fabs(g.gain - 1.f) < 1e-3f;
  if (defaults) {
    e.clear_grade();
  } else {
    e.set_grade(g.exposure, g.contrast / 100.f, g.saturation / 100.f, g.temperature / 50.f, g.lift,
                g.gamma, g.gain);
    e.set_grade_tonal(g.shadows / 50.f, g.highlights / 50.f, 0.f);
  }
  const std::string path = lut_path(g.lut);
  if (path.empty() || g.lut_intensity <= 0.f) {
    e.clear_look();
    b.look_loaded.clear();
  } else {
    if (b.look_loaded != path) {
      if (e.load_look(path)) b.look_loaded = path;
      else b.look_loaded.clear();
    }
    e.set_look_strength(std::clamp(g.lut_intensity / 100.f, 0.f, 1.f));
  }
}

/** Mirrors the engine clips back into App layers (App units, top layer first).
 *  `inv` converts engine pixels to App pixels: 1 after a document load (the
 *  file is in project pixels), 1 / scale after an undo snapshot (preview). */
void pull_layers(App& app, float inv) {
  StateBridge& b = *app.bridge();
  ProjectSession& ps = eng().project();
  std::vector<Layer> out;
  if (inv <= 0.f) inv = b.scale > 0.f ? 1.f / b.scale : 1.f;
  for (const auto& t : ps.tracks()) {
    if (t.type == static_cast<int>(TrackType::Audio)) continue;
    for (const auto& c : t.clips) {
      if (!c.is_text) continue;
      Layer l;
      l.name = c.name.empty() ? std::string("Layer") : c.name;
      l.start = std::max(0.f, static_cast<float>(c.start));
      l.duration = std::max(0.05f, static_cast<float>(c.duration));
      const TextStyle& ts = c.text_style;
      const uint32_t r = static_cast<uint32_t>(std::lround(std::clamp(ts.r, 0.f, 1.f) * 255.f));
      const uint32_t g = static_cast<uint32_t>(std::lround(std::clamp(ts.g, 0.f, 1.f) * 255.f));
      const uint32_t bl = static_cast<uint32_t>(std::lround(std::clamp(ts.b, 0.f, 1.f) * 255.f));
      l.tag = (r << 16) | (g << 8) | bl;
      curve_to_keys(c.motion.pos_x, l.start, inv, 0.f, Prop::X, l);
      curve_to_keys(c.motion.pos_y, l.start, inv, 0.f, Prop::Y, l);
      curve_to_keys(c.motion.scale, l.start, 100.f, 0.f, Prop::Scale, l);
      curve_to_keys(c.motion.opacity, l.start, 100.f, 0.f, Prop::Opacity, l);
      out.push_back(std::move(l));
    }
  }
  // Engine clips were bottom-first; App layers are top-first.
  std::reverse(out.begin(), out.end());
  app.layers = std::move(out);
  app.selected_layer =
      app.layers.empty() ? 0
                         : std::clamp(app.selected_layer, 0, static_cast<int>(app.layers.size()) - 1);
  app.selected_key = -1;
  app.close_clip_menu();
}

/** Mirrors the engine master grade back into the App grade. */
void pull_grade(App& app) {
  float g[10] = {0.f, 1.f, 1.f, 0.f, 0.f, 1.f, 1.f, 0.f, 0.f, 0.f};
  const bool active = eng().get_grade(g);
  ColorGrade ng;
  // Look index, intensity and tint are not in the engine document yet.
  ng.lut = app.grade.lut;
  ng.lut_intensity = app.grade.lut_intensity;
  ng.tint = app.grade.tint;
  if (active) {
    ng.exposure = g[0];
    ng.contrast = g[1] * 100.f;
    ng.saturation = g[2] * 100.f;
    ng.temperature = g[3] * 50.f;
    ng.lift = g[4];
    ng.gamma = g[5];
    ng.gain = g[6];
    ng.shadows = g[7] * 50.f;
    ng.highlights = g[8] * 50.f;
  }
  app.grade = ng;
}

/** Rescales one curve's key values (seeded placeholders are left alone). */
void rescale_curve(AnimCurve& curve, float f) {
  if (curve.seeded() || curve.empty() || f == 1.f) return;
  const std::vector<AnimKeyframe> ks = curve.keys();
  curve.clear();
  for (const AnimKeyframe& k : ks) curve.add(k.time, k.value * static_cast<double>(f), k.interp);
}

/** Scales the pixel-valued parts of a text clip (text size, rise, X/Y keys). */
void rescale_clip(ClipInfo& c, float f) {
  c.text_style.size *= f;
  c.text_style.rise *= f;
  c.text_style.tracking *= f;
  rescale_curve(c.motion.pos_x, f);
  rescale_curve(c.motion.pos_y, f);
}

std::string base_name(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  return slash == std::string::npos ? path : path.substr(slash + 1);
}

}  // namespace

void set_ui_engine_dirs(const std::string& text_fonts_dir, const std::string& looks_dir_in) {
  g_text_dir = text_fonts_dir;
  g_looks_dir = looks_dir_in;
  if (!g_text_dir.empty()) set_text_font_dir(g_text_dir);
}

void bridge_sync_grade(App& app) { sync_grade(app); }

void bridge_new_app_project(App& app) {
  StateBridge& b = *app.bridge();
  ensure_text_fonts();
  int w = 1920, h = 1080;
  project_size(app, &w, &h);
  Engine& e = eng();
  e.new_project(app.project_title.empty() ? "Untitled" : app.project_title, w, h,
                static_cast<float>(std::max(1, app.fps)));
  b.ready = true;
  b.project_w = w;
  b.project_h = h;
  b.look_loaded.clear();
  set_preview(e, b);
  app.project_path.clear();
  app.project_dirty = false;
  app.bridge_notice.clear();
  app.current_time = 0.f;
  b.aux_undo.clear();
  b.aux_redo.clear();
  sync_clips(app);
  sync_grade(app);
  app.needs_frame = true;
}

bool bridge_open(App& app, const std::string& path) {
  StateBridge& b = *app.bridge();
  ensure_text_fonts();
  std::ifstream f(path, std::ios::binary);
  if (!f) {
    app.bridge_notice = "Could not open " + base_name(path);
    return false;
  }
  const std::string json((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
  Engine& e = eng();
  // Start clean so the undo stack of a previous project cannot leak into the
  // opened one; load_project_json() keeps the (now empty) stacks.
  e.new_project("Open", 1920, 1080, 30.f);
  if (json.empty() || !e.load_project_json(json)) {
    e.new_project(app.project_title, 1920, 1080, 30.f);
    b.ready = true;
    b.project_w = 1920;
    b.project_h = 1080;
    set_preview(e, b);
    app.bridge_notice = "Could not open " + base_name(path) + ": not a Motion Studio project";
    return false;
  }
  const ProjectMeta& m = e.project().meta();
  b.ready = true;
  b.project_w = m.width > 0 ? m.width : 1920;
  b.project_h = m.height > 0 ? m.height : 1080;
  b.look_loaded.clear();
  b.aux_undo.clear();
  b.aux_redo.clear();
  set_preview(e, b);

  // Reset the workspace state first, then mirror the document into the App.
  app.template_id.clear();
  app.preset = preset_for_size(b.project_w, b.project_h);
  app.fps = std::max(1, static_cast<int>(std::lround(m.fps)));
  app.duration = std::max(1, static_cast<int>(std::lround(m.duration)));
  app.seed_workspaces();
  app.selected_layer = 0;
  pull_layers(app, 1.f);
  pull_grade(app);
  app.current_time = 0.f;
  app.is_playing = false;
  app.screen = Screen::Editor;
  app.sheet = Sheet::None;
  app.workspace = app.last_workspace = Workspace::Edit;
  app.ws_show_active = true;
  app.ws_scroll = 0.f;
  app.qs_scroll = 0.f;
  app.page_scroll = 0.f;
  app.inspector_open = false;
  app.project_title = m.name.empty() ? std::string("Untitled") : m.name;
  app.project_name = app.project_title;
  app.project_path = path;
  app.project_dirty = false;
  app.bridge_notice = "Opened " + base_name(path);
  app.needs_frame = true;
  return true;
}

bool bridge_save(App& app, const std::string& path) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return false;
  if (path.empty()) {
    app.bridge_notice = "Save needs a file path.";
    return false;
  }
  Engine& e = eng();
  sync_clips(app);
  sync_grade(app);
  TrackInfo* track = video_track(e.project());
  const float inv = b.scale > 0.f ? 1.f / b.scale : 1.f;
  if (track)
    for (ClipInfo& c : track->clips) rescale_clip(c, inv);
  const Error err = e.save_project(path);
  if (track)
    for (ClipInfo& c : track->clips) rescale_clip(c, b.scale);
  e.invalidate_frames();
  e.seek(app.current_time);
  if (!err.ok()) {
    app.bridge_notice = "Save failed: " + base_name(path);
    return false;
  }
  app.project_path = path;
  app.project_dirty = false;
  app.bridge_notice = "Saved " + base_name(path);
  app.needs_frame = true;
  return true;
}

void bridge_push_undo(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return;
  // Make the engine match the App first, so the snapshot is the pre-edit state.
  sync_grade(app);
  sync_clips(app);
  eng().project().push_undo();
  // Parallel stack for the Look selection, which has no engine document slot.
  b.aux_undo.push_back({app.grade.lut, app.grade.lut_intensity});
  if (b.aux_undo.size() > 50) b.aux_undo.erase(b.aux_undo.begin());
  b.aux_redo.clear();
  app.project_dirty = true;
}

bool bridge_can_undo(const App& app) {
  return app.bridge() && app.bridge()->ready && eng().project().can_undo();
}

bool bridge_can_redo(const App& app) {
  return app.bridge() && app.bridge()->ready && eng().project().can_redo();
}

bool bridge_undo(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return false;
  Engine& e = eng();
  if (!e.undo()) {
    app.bridge_notice = "Nothing to undo.";
    return false;
  }
  pull_layers(app, 0.f);
  pull_grade(app);
  if (!b.aux_undo.empty()) {
    b.aux_redo.push_back({app.grade.lut, app.grade.lut_intensity});
    const StateBridge::LookAux a = b.aux_undo.back();
    b.aux_undo.pop_back();
    app.grade.lut = a.lut;
    app.grade.lut_intensity = a.lut_intensity;
  }
  app.project_dirty = true;
  app.bridge_notice = "Undo";
  app.needs_frame = true;
  return true;
}

bool bridge_redo(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return false;
  Engine& e = eng();
  if (!e.redo()) {
    app.bridge_notice = "Nothing to redo.";
    return false;
  }
  pull_layers(app, 0.f);
  pull_grade(app);
  if (!b.aux_redo.empty()) {
    b.aux_undo.push_back({app.grade.lut, app.grade.lut_intensity});
    const StateBridge::LookAux a = b.aux_redo.back();
    b.aux_redo.pop_back();
    app.grade.lut = a.lut;
    app.grade.lut_intensity = a.lut_intensity;
  }
  app.project_dirty = true;
  app.bridge_notice = "Redo";
  app.needs_frame = true;
  return true;
}

bool bridge_render_viewer(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return false;
  ensure_text_fonts();
  Engine& e = eng();
  sync_clips(app);
  sync_grade(app);
  e.seek(app.current_time);
  if (!e.render_frame()) return false;
  const size_t bytes = e.last_frame_bytes();
  if (bytes == 0) return false;
  auto img = std::make_shared<UiImage>();
  img->width = b.preview_w;
  img->height = b.preview_h;
  img->rgba.resize(bytes);
  if (!e.copy_last_frame(img->rgba.data(), bytes)) return false;
  set_ui_image("viewer", std::move(img));
  return true;
}

}  // namespace ui
}  // namespace ms
