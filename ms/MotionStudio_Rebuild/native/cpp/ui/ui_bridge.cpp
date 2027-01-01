#include "ui_bridge.hpp"
#include "ms_audio_playback.hpp"
#include "ms_bg_remove.hpp"
#include "ms_clip_motion.hpp"
#include "ms_image_io.hpp"
#include "ms_interop.hpp"
#include "ms_voice_separator.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <functional>
#include <iterator>
#include <unordered_map>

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

/** Friend of App: reaches the private node id counter. */
struct BridgeAccess {
  static int node_seq(const App& app) { return app.node_seq_; }
  static void set_node_seq(App& app, int value) { app.node_seq_ = value; }
};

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

std::string base_name(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  return slash == std::string::npos ? path : path.substr(slash + 1);
}

std::string file_stem(const std::string& path) {
  std::string b = base_name(path);
  const size_t dot = b.find_last_of('.');
  return dot == std::string::npos || dot == 0 ? b : b.substr(0, dot);
}

std::string lut_path(int index) {
  if (index <= 0 || index >= kLutFilesCount) return {};
  const std::string dir = looks_dir();
  if (dir.empty()) return {};
  return dir + "/" + kLutFiles[index];
}

/** Look preset slot of a resolved .cube path (0 = none). */
int lut_index_from_path(const std::string& path) {
  if (path.empty()) return 0;
  const std::string base = base_name(path);
  for (int i = 1; i < kLutFilesCount; ++i)
    if (base == kLutFiles[i]) return i;
  return 0;
}

CurveInterp to_engine_interp(Interp i) {
  switch (i) {
    case Interp::Linear: return CurveInterp::Linear;
    case Interp::EaseIn: return CurveInterp::EaseIn;
    case Interp::EaseOut: return CurveInterp::EaseOut;
    case Interp::Bezier: return CurveInterp::Bezier;
    case Interp::Hold: return CurveInterp::Hold;
    case Interp::EaseInOut: return CurveInterp::EaseInOut;
  }
  return CurveInterp::Linear;
}

Interp from_engine_interp(CurveInterp i) {
  switch (i) {
    case CurveInterp::Linear: return Interp::Linear;
    case CurveInterp::Hold: return Interp::Hold;
    case CurveInterp::EaseIn: return Interp::EaseIn;
    case CurveInterp::EaseOut: return Interp::EaseOut;
    case CurveInterp::EaseInOut: return Interp::EaseInOut;
    case CurveInterp::Bezier: return Interp::Bezier;
  }
  return Interp::Linear;
}

/** Document size of the App project (import size, preset or template). */
void project_size(const App& app, int* w, int* h) {
  if (app.doc_width > 0 && app.doc_height > 0) {
    *w = app.doc_width;
    *h = app.doc_height;
    return;
  }
  if (app.template_id == "vertical-story" || app.template_id == "neon-glow") {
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

/** Copies the App workspace state (3D stage, audio master, node graph) into
 *  the document's ui_state block. */
void sync_ui(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return;
  UiDocState s;
  s.shading_mode = app.shading_mode;
  s.orbit_yaw = app.orbit_yaw;
  s.orbit_pitch = app.orbit_pitch;
  s.camera_fov = app.camera_fov;
  s.master_gain_db = app.master_gain_db;
  s.audio_tone = app.audio_tone;
  s.beats = app.beats;
  s.node_seq = BridgeAccess::node_seq(app);
  for (const GraphNode& n : app.nodes) {
    UiNodeState u;
    u.id = n.id;
    u.title = n.title;
    u.category = static_cast<int>(n.category);
    u.x = n.x;
    u.y = n.y;
    u.bypassed = n.bypassed;
    u.inputs = n.inputs;
    u.outputs = n.outputs;
    u.contrast = n.contrast;
    u.saturation = n.saturation;
    u.exposure = n.exposure;
    u.radius = n.radius;
    u.tolerance = n.tolerance;
    u.softness = n.softness;
    u.spill = n.spill;
    u.amount = n.amount;
    u.threshold = n.threshold;
    u.levels = n.levels;
    u.rotation = n.rotation;
    u.scale = n.scale;
    u.mix = n.mix;
    u.blend = n.blend;
    s.nodes.push_back(std::move(u));
  }
  for (const GraphEdge& e : app.edges) s.edges.push_back({e.from_id, e.to_id, e.to_port});
  eng().project().set_ui_state(s);
}

/** Mirrors the document's ui_state block back into the App workspace state. */
void pull_ui(App& app) {
  const UiDocState& s = eng().project().ui_state();
  app.shading_mode = std::clamp(s.shading_mode, 0, 3);
  app.orbit_yaw = std::clamp(s.orbit_yaw, -90.f, 90.f);
  app.orbit_pitch = std::clamp(s.orbit_pitch, -90.f, 90.f);
  app.camera_fov = std::clamp(s.camera_fov, 20, 90);
  app.master_gain_db = std::clamp(s.master_gain_db, -36.f, 12.f);
  app.audio_tone = s.audio_tone;
  app.beats.clear();
  for (float b : s.beats)
    if (std::isfinite(b) && b >= 0.f) app.beats.push_back(b);
  std::sort(app.beats.begin(), app.beats.end());
  // An old document has no ui_state nodes: keep the seeded default graph.
  if (!s.nodes.empty()) {
    std::vector<GraphNode> nodes;
    nodes.reserve(s.nodes.size());
    for (const UiNodeState& u : s.nodes) {
      GraphNode n;
      n.id = u.id;
      n.title = u.title;
      n.category = static_cast<NodeCategory>(std::clamp(u.category, 0, 9));
      n.x = u.x;
      n.y = u.y;
      n.bypassed = u.bypassed;
      n.inputs = u.inputs;
      n.outputs = u.outputs;
      n.contrast = u.contrast;
      n.saturation = u.saturation;
      n.exposure = u.exposure;
      n.radius = u.radius;
      n.tolerance = u.tolerance;
      n.softness = u.softness;
      n.spill = u.spill;
      n.amount = u.amount;
      n.threshold = u.threshold;
      n.levels = u.levels;
      n.rotation = u.rotation;
      n.scale = u.scale;
      n.mix = u.mix;
      n.blend = u.blend;
      nodes.push_back(std::move(n));
    }
    app.nodes = std::move(nodes);
    app.edges.clear();
    for (const UiEdgeState& e : s.edges) app.edges.push_back({e.from_id, e.to_id, e.to_port});
    app.selected_node = std::clamp(app.selected_node, 0, static_cast<int>(app.nodes.size()) - 1);
    BridgeAccess::set_node_seq(app, s.node_seq);
  }
  app.node_add_menu = false;
  app.node_link_from = -1;
  app.node_notice.clear();
}

/** Maps the UI node graph (Nodes workspace) onto the engine comp graph.
 *  Comp Input reads the timeline composite (empty media path); Color, Blur,
 *  Transform and Merge become engine nodes. Other categories and bypassed
 *  nodes pass their first input straight through to their outputs. */
bool build_comp_graph(const App& app, NodeGraph& graph) {
  graph.clear();
  std::unordered_map<std::string, uint64_t> node_id;
  std::unordered_map<std::string, bool> is_pass;
  bool has_effect = false;
  for (const GraphNode& n : app.nodes) {
    NodeOp op = NodeOp::Viewer;
    bool pass = n.bypassed;
    switch (n.category) {
      case NodeCategory::Input: op = NodeOp::Read; break;
      case NodeCategory::Output: op = NodeOp::Viewer; break;
      case NodeCategory::Color: op = NodeOp::Grade; break;
      case NodeCategory::Blur: op = NodeOp::Blur; break;
      case NodeCategory::Transform: op = NodeOp::Transform; break;
      case NodeCategory::Merge: op = NodeOp::Merge; break;
      default: pass = true; break;  // Keying, Stylize, Glow, Utility
    }
    if (pass) {
      is_pass[n.id] = true;
      continue;
    }
    ms::GraphNode en;
    en.name = n.title;
    en.op = op;
    en.enabled = true;
    en.x = n.x;
    en.y = n.y;
    switch (op) {
      case NodeOp::Grade:
        en.params.push_back({"exposure", n.exposure});
        en.params.push_back({"contrast", n.contrast / 100.0});
        en.params.push_back({"saturation", n.saturation / 100.0});
        has_effect = true;
        break;
      case NodeOp::Blur:
        en.params.push_back({"radius", n.radius});
        has_effect = true;
        break;
      case NodeOp::Transform:
        en.params.push_back({"rotate", n.rotation});
        en.params.push_back({"scale", n.scale / 100.0});
        has_effect = true;
        break;
      case NodeOp::Merge:
        en.params.push_back({"mix", n.mix});
        has_effect = true;
        break;
      default:
        break;
    }
    const uint64_t id = graph.add(std::move(en));
    if (id) node_id[n.id] = id;
  }
  // Real source of the wire into `node` port `port`, looking through
  // pass-through nodes (each forwards its first input).
  std::function<std::string(const std::string&, int, int)> source =
      [&](const std::string& node, int port, int depth) -> std::string {
    if (depth > 32) return {};
    for (const GraphEdge& e : app.edges) {
      if (e.to_id != node || e.to_port != port) continue;
      if (is_pass.count(e.from_id)) return source(e.from_id, 0, depth + 1);
      return node_id.count(e.from_id) ? e.from_id : std::string();
    }
    return {};
  };
  for (const GraphEdge& e : app.edges) {
    if (is_pass.count(e.to_id)) continue;
    const auto to = node_id.find(e.to_id);
    if (to == node_id.end()) continue;
    const std::string src = is_pass.count(e.from_id) ? source(e.from_id, 0, 0) : e.from_id;
    const auto from = node_id.find(src);
    if (from == node_id.end()) continue;
    graph.connect(from->second, to->second, 0, e.to_port);
  }
  return has_effect;
}

/** Copies the App layers into the engine track (preview pixels). */
void sync_clips(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return;
  Engine& e = eng();
  ProjectSession& ps = e.project();
  sync_ui(app);
  // The node graph is cooked over the timeline frame while it holds a real
  // effect node; the default Comp Input -> Media Out graph keeps the plain
  // timeline render path.
  e.set_comp_active(build_comp_graph(app, e.comp_graph()));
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
    // Every clip needs an id: the preview pick, the selection outline and the
    // document format all address clips by id (zero meant "no clip").
    c.id = static_cast<ClipId>(track->clips.size() + 1);
    c.name = l.name.empty() ? std::string("Layer") : l.name;
    c.start = std::max(0.f, l.start);
    c.duration = std::max(0.05f, l.duration);
    c.source_in = 0.0;
    c.source_out = c.duration;
    c.speed = 1.f;
    c.opacity = 1.f;
    c.is_text = true;
    // Image and audio layers ride through the engine as blank text clips (an
    // empty text renders nothing): the timeline, undo and the document keep one
    // clip per App layer, and the UI draws the cutout / runs the audio tools.
    c.text = l.kind == 0 ? (l.text.empty() ? c.name : l.text) : std::string();
    c.text_style = layer_style(l, i, b.scale);
    keys_to_curve(l, static_cast<int>(Prop::X), b.scale, 0.f, b.scale, c.motion.pos_x);
    keys_to_curve(l, static_cast<int>(Prop::Y), b.scale, 0.f, b.scale, c.motion.pos_y);
    keys_to_curve(l, static_cast<int>(Prop::Scale), 0.01f, 0.f, b.scale, c.motion.scale);
    keys_to_curve(l, static_cast<int>(Prop::Rotation), 1.f, 0.f, b.scale, c.motion.rotation);
    keys_to_curve(l, static_cast<int>(Prop::Opacity), 0.01f, 0.f, b.scale, c.motion.opacity);
    // Effect stack (Compositing workspace): the engine clip stack runs in
    // order over the clip pixels before the grade and compositing.
    for (const ClipEffect& fx : l.effects) {
      EffectOp op;
      op.id = fx.id;
      op.enabled = fx.enabled;
      const int di = effect_def_index(fx.id);
      if (di >= 0) {
        const EffectDef& d = effect_def(di);
        op.params[d.p[0].key] = static_cast<double>(fx.p0);
        if (d.params > 1) op.params[d.p[1].key] = static_cast<double>(fx.p1);
      }
      c.motion.effects.push_back(std::move(op));
    }
    // Layer 3D and audio workspace fields ride in the clip document record.
    ClipUiState& u = c.ui;
    u.z = l.z;
    u.rot_x = l.rot_x;
    u.rot_y = l.rot_y;
    u.geometry = l.geometry;
    u.roughness = l.roughness;
    u.metalness = l.metalness;
    u.mesh_path = l.mesh_path;
    u.mesh_vertices = l.mesh_vertices;
    u.mesh_faces = l.mesh_faces;
    for (int k = 0; k < 3; ++k) {
      u.mesh_min[k] = l.mesh_min[k];
      u.mesh_max[k] = l.mesh_max[k];
    }
    u.audio_gain = l.audio_gain;
    u.audio_pan = l.audio_pan;
    u.fade_in = l.fade_in;
    u.fade_out = l.fade_out;
    u.eq_low = l.eq_low;
    u.eq_mid = l.eq_mid;
    u.eq_high = l.eq_high;
    u.muted = l.muted;
    u.solo = l.solo;
    u.kind = std::clamp(l.kind, 0, 2);
    u.media_path = l.media_path;
    u.crop_l = std::clamp(l.crop_l, 0.f, 0.45f);
    u.crop_t = std::clamp(l.crop_t, 0.f, 0.45f);
    u.crop_r = std::clamp(l.crop_r, 0.f, 0.45f);
    u.crop_b = std::clamp(l.crop_b, 0.f, 0.45f);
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
  // Tint is stored in the master state even while the grade pass is inactive.
  if (std::fabs(e.grade_tint() - std::clamp(g.tint / 50.f, -1.f, 1.f)) > 1e-4f)
    e.set_grade_tint(g.tint / 50.f);
  if (defaults) {
    if (e.has_grade()) e.clear_grade();
  } else {
    e.set_grade(g.exposure, g.contrast / 100.f, g.saturation / 100.f, g.temperature / 50.f, g.lift,
                g.gamma, g.gain);
    e.set_grade_tonal(g.shadows / 50.f, g.highlights / 50.f, 0.f);
  }
  // The Look selection lives in the engine: master state holds the preset
  // slot, the resolved .cube path and the strength, so undo and open restore it.
  if (e.look_preset() != g.lut) e.set_look_preset(g.lut);
  const std::string path = lut_path(g.lut);
  if (path.empty() || g.lut_intensity <= 0.f) {
    if (e.has_look() || !e.look_path().empty()) e.clear_look();
  } else if (e.look_path() != path) {
    e.load_look(path);
  }
  const float strength = std::clamp(g.lut_intensity / 100.f, 0.f, 1.f);
  if (std::fabs(e.look_strength() - strength) > 1e-4f) e.set_look_strength(strength);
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
      l.text = c.text;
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
      curve_to_keys(c.motion.rotation, l.start, 1.f, 0.f, Prop::Rotation, l);
      curve_to_keys(c.motion.opacity, l.start, 100.f, 0.f, Prop::Opacity, l);
      for (const EffectOp& op : c.motion.effects) {
        ClipEffect fx;
        fx.id = op.id;
        fx.enabled = op.enabled;
        const int di = effect_def_index(op.id);
        if (di >= 0) {
          const EffectDef& d = effect_def(di);
          const auto p0 = op.params.find(d.p[0].key);
          fx.p0 = p0 != op.params.end() ? static_cast<float>(p0->second) : d.p[0].def;
          if (d.params > 1) {
            const auto p1 = op.params.find(d.p[1].key);
            fx.p1 = p1 != op.params.end() ? static_cast<float>(p1->second) : d.p[1].def;
          }
        }
        l.effects.push_back(std::move(fx));
      }
      const ClipUiState& u = c.ui;
      l.z = u.z;
      l.rot_x = u.rot_x;
      l.rot_y = u.rot_y;
      l.geometry = std::clamp(u.geometry, 0, 5);
      l.roughness = u.roughness;
      l.metalness = u.metalness;
      l.mesh_path = u.mesh_path;
      l.mesh_vertices = u.mesh_vertices;
      l.mesh_faces = u.mesh_faces;
      for (int k = 0; k < 3; ++k) {
        l.mesh_min[k] = u.mesh_min[k];
        l.mesh_max[k] = u.mesh_max[k];
      }
      l.audio_gain = u.audio_gain;
      l.audio_pan = u.audio_pan;
      l.fade_in = u.fade_in;
      l.fade_out = u.fade_out;
      l.eq_low = u.eq_low;
      l.eq_mid = u.eq_mid;
      l.eq_high = u.eq_high;
      l.muted = u.muted;
      l.solo = u.solo;
      l.kind = std::clamp(u.kind, 0, 2);
      l.media_path = u.media_path;
      l.crop_l = std::clamp(u.crop_l, 0.f, 0.45f);
      l.crop_t = std::clamp(u.crop_t, 0.f, 0.45f);
      l.crop_r = std::clamp(u.crop_r, 0.f, 0.45f);
      l.crop_b = std::clamp(u.crop_b, 0.f, 0.45f);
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
}

/** Mirrors the engine master grade back into the App grade. */
void pull_grade(App& app) {
  float g[10] = {0.f, 1.f, 1.f, 0.f, 0.f, 1.f, 1.f, 0.f, 0.f, 0.f};
  const bool active = eng().get_grade(g);
  ColorGrade ng;
  ng.tint = eng().grade_tint() * 50.f;
  ng.lut = eng().look_preset();
  ng.lut_intensity = std::clamp(eng().look_strength() * 100.f, 0.f, 100.f);
  // A look path that is not one of the app presets clears the slot.
  if (ng.lut != 0 && lut_index_from_path(eng().look_path()) == 0 && eng().has_look())
    ng.lut = 0;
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
  set_preview(e, b);
  app.project_path.clear();
  app.project_dirty = false;
  app.bridge_notice.clear();
  app.current_time = 0.f;
  app.beats.clear();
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
  set_preview(e, b);

  // Reset the workspace state first, then mirror the document into the App.
  app.template_id.clear();
  app.doc_width = b.project_w;
  app.doc_height = b.project_h;
  app.preset = preset_for_size(b.project_w, b.project_h);
  app.fps = std::max(1, static_cast<int>(std::lround(m.fps)));
  app.duration = std::max(1, static_cast<int>(std::lround(m.duration)));
  app.seed_workspaces();
  app.selected_layer = 0;
  pull_layers(app, 1.f);
  pull_grade(app);
  pull_ui(app);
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

bool bridge_import_kdenlive(App& app, const std::string& path) {
  ensure_text_fonts();
  const KdenProject kp = kdenlive_read(path);
  if (!kp.ok) {
    app.bridge_notice = "Could not open " + base_name(path) + ": " + kp.detail;
    app.needs_frame = true;
    return false;
  }
  // A new project sized and paced like the Kdenlive project.
  app.template_id.clear();
  app.doc_width = std::clamp(kp.width, 16, 16384);
  app.doc_height = std::clamp(kp.height, 16, 16384);
  app.preset = preset_for_size(app.doc_width, app.doc_height);
  app.fps = std::clamp(static_cast<int>(std::lround(kp.fps)), 1, 240);
  app.duration = std::max(1, static_cast<int>(std::ceil(kp.duration - 1e-6)));
  app.project_title = kp.title.empty() ? std::string("Kdenlive Import") : kp.title;
  app.project_name = app.project_title;
  // Layers: top video track first; each clip becomes a layer with its name and
  // timing. Audio-only tracks stay out of the visual layers.
  static const uint32_t kTags[] = {0x6f6cc4, 0x2dd4bf, 0xf59e0b, 0xf43f5e,
                                   0x60a5fa, 0xa78bfa};
  app.layers.clear();
  int tag_index = 0;
  for (int ti = static_cast<int>(kp.tracks.size()) - 1; ti >= 0; --ti) {
    const KdenTrack& kt = kp.tracks[static_cast<size_t>(ti)];
    const uint32_t tag = kTags[static_cast<size_t>(tag_index++) % 6];
    for (const KdenClip& kc : kt.clips) {
      Layer l;
      l.name = kc.name.empty() ? std::string("Clip") : kc.name;
      l.start = static_cast<float>(std::max(0.0, kc.start));
      l.duration = static_cast<float>(std::max(0.05, kc.duration));
      l.tag = tag;
      app.layers.push_back(std::move(l));
    }
  }
  app.selected_layer = 0;
  app.selected_key = -1;
  app.inspector_open = false;
  app.ws_scroll = 0.f;
  app.qs_scroll = 0.f;
  app.page_scroll = 0.f;
  app.workspace = app.last_workspace = Workspace::Edit;
  app.ws_show_active = true;
  app.screen = Screen::Editor;
  app.sheet = Sheet::None;
  app.seed_workspaces();
  bridge_new_app_project(app);
  app.bridge_notice = "Imported " + base_name(path) + " \xC2\xB7 " +
                      std::to_string(kp.clip_count) + " clips";
  if (kp.audio_tracks > 0)
    app.bridge_notice += " (" + std::to_string(kp.audio_tracks) +
                        (kp.audio_tracks == 1 ? " audio track skipped)" : " audio tracks skipped)");
  app.needs_frame = true;
  return true;
}

bool bridge_import_mesh(App& app, const std::string& path) {
  const MeshData md = mesh_read(path);
  if (!md.parsed) {
    app.bridge_notice = "Could not import " + base_name(path) + ": " + md.detail;
    app.needs_frame = true;
    return false;
  }
  StateBridge& b = *app.bridge();
  if (!b.ready) return false;
  // Snapshot first, so undo removes the new layer through the engine stack.
  bridge_push_undo(app);
  Layer l;
  l.name = file_stem(path);
  l.start = 0.f;
  l.duration = static_cast<float>(std::max(1, app.duration));
  l.tag = 0x38bdf8;
  l.geometry = 5;
  l.mesh_path = path;
  l.mesh_vertices = md.vertices;
  l.mesh_faces = md.faces;
  for (int k = 0; k < 3; ++k) {
    l.mesh_min[k] = md.has_bounds ? md.min[k] : 0.f;
    l.mesh_max[k] = md.has_bounds ? md.max[k] : 0.f;
  }
  app.layers.insert(app.layers.begin(), std::move(l));
  app.selected_layer = 0;
  app.selected_key = -1;
  app.inspector_open = false;
  app.page_scroll = 0.f;
  app.workspace = app.last_workspace = Workspace::Stage3D;
  app.ws_show_active = true;
  app.screen = Screen::Editor;
  app.sheet = Sheet::None;
  app.open_path.clear();
  bridge_sync(app);
  app.project_dirty = true;
  std::string info = std::to_string(md.vertices) + " verts";
  if (md.faces > 0) info += ", " + std::to_string(md.faces) + " faces";
  app.bridge_notice = "Imported " + base_name(path) + " \xC2\xB7 " + info;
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

void bridge_sync(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return;
  sync_clips(app);
  sync_grade(app);
}

void bridge_push_undo(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return;
  // Make the engine match the App first, so the snapshot is the pre-edit state.
  // sync_clips() also syncs the ui_state block, so the snapshot covers all of it.
  sync_grade(app);
  sync_clips(app);
  eng().project().push_undo();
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
  pull_ui(app);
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
  pull_ui(app);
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

namespace {

constexpr int kExportAudioRate = 48000;
constexpr int kExportAudioChannels = 2;

/** True when any non-muted audio layer is solo (mutes the other audio layers). */
bool any_audio_solo(const App& app) {
  for (const Layer& l : app.layers)
    if (l.kind == 2 && l.solo) return true;
  return false;
}

/** Decodes an audio layer's file once for the export mix (48 kHz stereo). */
void ensure_export_audio(App& app, const Layer& l) {
  StateBridge& b = *app.bridge();
  if (b.export_audio.count(l.media_path)) return;
  StateBridge::ExportAudioClip clip;
  AudioDecoderFFmpeg dec;
  if (dec.open(l.media_path, kExportAudioRate, kExportAudioChannels).ok() &&
      dec.decode_all(std::min(600.0, std::max(1.0, static_cast<double>(l.duration)))).ok()) {
    clip.rate = dec.buffer().sample_rate;
    clip.channels = dec.buffer().channels;
    clip.samples = dec.buffer().samples;
  }
  b.export_audio.emplace(l.media_path, std::move(clip));
}

}  // namespace

void bridge_export_audio_info(App& app, int* rate, int* channels, long long* frames) {
  int r = 0, c = 0;
  long long f = 0;
  const bool solo = any_audio_solo(app);
  for (const Layer& l : app.layers) {
    if (l.kind != 2 || l.media_path.empty() || l.muted) continue;
    if (solo && !l.solo) continue;
    r = kExportAudioRate;
    c = kExportAudioChannels;
    f = static_cast<long long>(std::llround(std::max(1, app.duration) * kExportAudioRate));
    if (f > 0) break;
  }
  if (rate) *rate = r;
  if (channels) *channels = c;
  if (frames) *frames = f;
}

bool bridge_export_audio(App& app, long long start, int frames, int16_t* pcm) {
  if (pcm == nullptr || frames <= 0 || start < 0) return false;
  std::memset(pcm, 0, sizeof(int16_t) * static_cast<size_t>(frames) * 2);
  const bool solo = any_audio_solo(app);
  const float master = std::pow(10.f, app.master_gain_db / 20.f);
  std::vector<float> mix(static_cast<size_t>(frames) * 2, 0.f);
  for (const Layer& l : app.layers) {
    if (l.kind != 2 || l.media_path.empty() || l.muted) continue;
    if (solo && !l.solo) continue;
    const double dur = std::max(0.05f, l.duration);
    const double t0 = static_cast<double>(start) / kExportAudioRate;
    const double t1 = static_cast<double>(start + frames) / kExportAudioRate;
    if (t1 <= l.start || t0 >= l.start + dur) continue;
    ensure_export_audio(app, l);
    const auto it = app.bridge()->export_audio.find(l.media_path);
    if (it == app.bridge()->export_audio.end()) continue;
    const StateBridge::ExportAudioClip& clip = it->second;
    if (clip.samples.empty()) continue;
    const int src_ch = clip.channels > 0 ? clip.channels : 2;
    const int src_rate = clip.rate > 0 ? clip.rate : kExportAudioRate;
    const float gain = std::pow(10.f, l.audio_gain / 20.f) * master;
    const float pan = std::clamp(l.audio_pan / 100.f, -1.f, 1.f);
    // Linear pan law, same as the timeline mixer preview.
    const float gl = gain * (1.f - std::max(0.f, pan));
    const float gr = gain * (1.f + std::min(0.f, pan));
    for (int i = 0; i < frames; ++i) {
      const double t = static_cast<double>(start + i) / kExportAudioRate;
      const double local = t - l.start;
      if (local < 0.0 || local >= dur) continue;
      float env = 1.f;
      if (l.fade_in > 0.f) env = std::min(env, static_cast<float>(local / l.fade_in));
      if (l.fade_out > 0.f) env = std::min(env, static_cast<float>((dur - local) / l.fade_out));
      env = std::clamp(env, 0.f, 1.f);
      const size_t si = static_cast<size_t>(local * src_rate);
      for (int c = 0; c < 2; ++c) {
        const size_t idx = si * static_cast<size_t>(src_ch) + static_cast<size_t>(std::min(c, src_ch - 1));
        if (idx < clip.samples.size())
          mix[static_cast<size_t>(i) * 2 + static_cast<size_t>(c)] +=
              clip.samples[idx] * (c == 0 ? gl : gr) * env;
      }
    }
  }
  for (size_t k = 0; k < mix.size(); ++k) {
    const float v = std::clamp(mix[k], -1.f, 1.f);
    pcm[k] = static_cast<int16_t>(std::lround(v * 32767.f));
  }
  return true;
}

bool bridge_export_begin(App& app) {
  StateBridge& b = *app.bridge();
  if (!b.ready) return false;
  ensure_text_fonts();
  b.export_audio.clear();
  Engine& e = eng();
  const int pw = std::max(1, b.project_w);
  int ew = 1920, eh = 1080;
  export_dims(app, &ew, &eh);
  b.export_active = true;
  b.export_prev_w = b.preview_w;
  b.export_prev_h = b.preview_h;
  b.export_prev_scale = b.scale;
  // Render the delivery frames at the export size: the clip styles and
  // motion keys are in engine pixels, so the clips are synced again.
  e.set_preview_scale(static_cast<float>(ew) / static_cast<float>(pw));
  int fw = 0, fh = 0;
  e.preview_frame_size(&fw, &fh);
  b.preview_w = fw;
  b.preview_h = fh;
  b.scale = fw > 0 ? static_cast<float>(fw) / static_cast<float>(pw) : 1.f;
  app.export_w = fw;
  app.export_h = fh;
  sync_clips(app);
  sync_grade(app);
  return fw > 0 && fh > 0;
}

bool bridge_export_frame(App& app, int frame, void* rgba, size_t bytes) {
  StateBridge& b = *app.bridge();
  if (!b.ready || !b.export_active || rgba == nullptr) return false;
  const int w = app.export_w, h = app.export_h;
  if (w <= 0 || h <= 0) return false;
  const size_t need = static_cast<size_t>(w) * static_cast<size_t>(h) * 4;
  if (bytes < need) return false;
  const int fps = std::max(1, app.fps);
  const double t = static_cast<double>(frame) / static_cast<double>(fps);
  Engine& e = eng();
  e.seek(t);
  if (!e.render_frame()) return false;
  if (e.last_frame_bytes() != need) return false;
  if (!e.copy_last_frame(rgba, need)) return false;
  // Cutout image layers are drawn by the UI over the engine frame: paint them
  // on a transparent layer at the export size and composite it on top.
  DrawList cut;
  draw_export_image_layers(app, cut, static_cast<float>(t), w, h);
  if (!cut.cmds.empty()) {
    ImageBuffer layer;
    if (layer.allocate(w, h, PixelFormat::RGBA8)) {
      layer.clear(0.f, 0.f, 0.f, 0.f);
      render_software(cut, layer);
      uint8_t* dst = static_cast<uint8_t*>(rgba);
      const uint8_t* src = layer.data();
      const size_t stride = layer.stride();
      for (int y = 0; y < h; ++y) {
        const uint8_t* srow = src + static_cast<size_t>(y) * stride;
        uint8_t* drow = dst + static_cast<size_t>(y) * static_cast<size_t>(w) * 4;
        for (int x = 0; x < w; ++x) {
          const uint8_t a8 = srow[static_cast<size_t>(x) * 4 + 3];
          if (a8 == 0) continue;
          const float a = static_cast<float>(a8) / 255.f;
          const float inv = 1.f - a;
          for (int k = 0; k < 3; ++k) {
            const size_t i = static_cast<size_t>(x) * 4 + static_cast<size_t>(k);
            const float v = srow[i] * a + drow[i] * inv;
            drow[i] = static_cast<uint8_t>(std::lround(std::clamp(v, 0.f, 255.f)));
          }
          drow[static_cast<size_t>(x) * 4 + 3] = 255;
        }
      }
    }
  }
  return true;
}

void bridge_export_end(App& app) {
  StateBridge& b = *app.bridge();
  b.export_audio.clear();
  if (!b.export_active) return;
  b.export_active = false;
  if (!b.ready) return;
  Engine& e = eng();
  set_preview(e, b);
  sync_clips(app);
  sync_grade(app);
  e.invalidate_frames();
  e.seek(app.current_time);
  app.needs_frame = true;
}

bool bridge_import_image(App& app, const std::string& path) {
  ImageBuffer src, cut;
  Error e = load_image_file(path, src);
  if (!e.ok()) {
    app.bridge_notice = "Could not read image " + base_name(path);
    app.needs_frame = true;
    return false;
  }
  e = remove_background(src, cut);
  if (!e.ok()) {
    app.bridge_notice = "Background removal failed: " + base_name(path);
    app.needs_frame = true;
    return false;
  }
  // The cutout stays next to the picked source (app storage on Android).
  const std::string dir =
      path.find_last_of("/\\") == std::string::npos ? std::string() : path.substr(0, path.find_last_of("/\\"));
  const std::string cut_path =
      (dir.empty() ? std::string() : dir + "/") + file_stem(path) + "_cutout.png";
  e = save_png_file(cut_path, cut);
  if (!e.ok()) {
    app.bridge_notice = "Could not save the cutout PNG";
    app.needs_frame = true;
    return false;
  }
  if (!app.bridge()->ready) bridge_new_app_project(app);
  // Snapshot first, so undo removes the new layer through the engine stack.
  bridge_push_undo(app);
  Layer l;
  l.name = file_stem(path);
  l.kind = 1;
  l.media_path = cut_path;
  l.start = 0.f;
  l.duration = static_cast<float>(std::max(1, app.duration));
  l.tag = 0x22c55e;
  app.layers.insert(app.layers.begin(), std::move(l));
  app.selected_layer = 0;
  app.selected_key = -1;
  app.inspector_open = false;
  app.page_scroll = 0.f;
  app.workspace = app.last_workspace = Workspace::Edit;
  app.ws_show_active = true;
  app.screen = Screen::Editor;
  app.sheet = Sheet::None;
  app.open_path.clear();
  bridge_sync(app);
  app.project_dirty = true;
  app.bridge_notice = "Cutout saved: " + base_name(cut_path);
  app.needs_frame = true;
  return true;
}

bool bridge_import_audio(App& app, const std::string& path) {
  if (!app.bridge()->ready) bridge_new_app_project(app);
  // No audio path reaches the engine, so import_media() is not called; the
  // file lives in the layer record and the Audio workspace reads it.
  float seconds = 0.f;
  {
    StemAudio probe;
    if (read_wav_file(path, probe).ok() && probe.sample_rate > 0 && probe.channels > 0) {
      const size_t frames = probe.samples.size() / static_cast<size_t>(probe.channels);
      seconds = static_cast<float>(frames) / static_cast<float>(probe.sample_rate);
    }
  }
  if (seconds <= 0.f) {
    // MP3 / M4A / AAC / FLAC / OGG: ask the decoder for the duration (cheap).
    AudioDecoderFFmpeg dec;
    if (dec.open(path, 48000, 2).ok() && dec.info().duration > 0.0)
      seconds = static_cast<float>(dec.info().duration);
  }
  bridge_push_undo(app);
  Layer l;
  l.name = file_stem(path);
  l.kind = 2;
  l.media_path = path;
  l.start = 0.f;
  l.duration = seconds > 0.05f ? std::min(seconds, 600.f)
                               : static_cast<float>(std::max(1, app.duration));
  l.tag = 0x38bdf8;
  app.layers.insert(app.layers.begin(), std::move(l));
  app.selected_layer = 0;
  app.selected_key = -1;
  app.inspector_open = false;
  app.page_scroll = 0.f;
  app.workspace = app.last_workspace = Workspace::Audio;
  app.ws_show_active = true;
  app.screen = Screen::Editor;
  app.sheet = Sheet::None;
  app.open_path.clear();
  bridge_sync(app);
  app.project_dirty = true;
  app.bridge_notice = "Imported audio \xC2\xB7 tap Split Vocals or Auto beats";
  app.needs_frame = true;
  return true;
}

bool bridge_split_vocals(App& app, int layer_index) {
  if (layer_index < 0 || layer_index >= static_cast<int>(app.layers.size())) return false;
  if (app.layers[static_cast<size_t>(layer_index)].kind != 2) return false;
  const Layer base = app.layers[static_cast<size_t>(layer_index)];
  if (base.media_path.empty()) {
    app.bridge_notice = "This audio layer has no file.";
    app.needs_frame = true;
    return false;
  }
  StemSeparationResult res;
  Error e = separate_voice_file(base.media_path, "", &res);
  if (!e.ok()) {
    const std::string why = !e.detail.empty() ? e.detail : e.message;
    app.bridge_notice = "Split failed: " + (why.empty() ? base_name(base.media_path) : why);
    app.needs_frame = true;
    return false;
  }
  bridge_push_undo(app);
  Layer voc = base;
  voc.name = base.name + " \xC2\xB7 Vocals";
  voc.media_path = res.vocals_path;
  voc.tag = 0xa78bfa;
  Layer inst = base;
  inst.uid = 0;
  inst.name = base.name + " \xC2\xB7 Instrumental";
  inst.media_path = res.instrumental_path;
  inst.tag = 0x2dd4bf;
  app.layers[static_cast<size_t>(layer_index)] = std::move(voc);
  app.layers.insert(app.layers.begin() + layer_index + 1, std::move(inst));
  app.selected_layer = layer_index;
  app.selected_key = -1;
  bridge_sync(app);
  app.project_dirty = true;
  app.bridge_notice = "Saved " + base_name(res.vocals_path) + " + " + base_name(res.instrumental_path);
  app.needs_frame = true;
  return true;
}

// ------------------------------------------------------ Kotlin timeline bridge ---

namespace {

uint64_t g_timeline_uid = 1;

std::string tl_escape(const std::string& in) {
  std::string out;
  out.reserve(in.size());
  for (char c : in) {
    if (c == '%') out += "%25";
    else if (c == '|') out += "%7C";
    else if (c == '\n' || c == '\r') continue;
    else out += c;
  }
  return out;
}

std::string tl_unescape(const std::string& in) {
  std::string out;
  out.reserve(in.size());
  for (size_t i = 0; i < in.size(); ++i) {
    if (in[i] == '%' && i + 2 < in.size()) {
      const std::string h = in.substr(i + 1, 2);
      if (h == "25") { out += '%'; i += 2; continue; }
      if (h == "7C") { out += '|'; i += 2; continue; }
    }
    out += in[i];
  }
  return out;
}

std::vector<std::string> tl_split(const std::string& line) {
  std::vector<std::string> out;
  size_t start = 0;
  while (true) {
    const size_t p = line.find('|', start);
    if (p == std::string::npos) {
      out.push_back(line.substr(start));
      break;
    }
    out.push_back(line.substr(start, p - start));
    start = p + 1;
  }
  return out;
}

int tl_atoi(const std::string& s) {
  return static_cast<int>(std::strtol(s.c_str(), nullptr, 10));
}

}  // namespace

void bridge_timeline_ensure_uids(App& app) {
  for (Layer& l : app.layers)
    if (l.uid == 0) l.uid = g_timeline_uid++;
}

std::string bridge_timeline_layer_line(const Layer& l) {
  const int start_ms = static_cast<int>(std::lround(std::max(0.f, l.start) * 1000.f));
  int end_ms = static_cast<int>(std::lround((l.start + l.duration) * 1000.f));
  if (end_ms <= start_ms) end_ms = start_ms + 100;
  // Keyframe times relative to the clip start (ms), unique and sorted.
  std::vector<int> keys;
  for (const auto& track : l.keys) {
    for (const Keyframe& k : track) {
      const int km = static_cast<int>(std::lround(k.time * 1000.f));
      if (km < start_ms - 1 || km > end_ms + 1) continue;
      keys.push_back(std::clamp(km - start_ms, 0, end_ms - start_ms));
    }
  }
  std::sort(keys.begin(), keys.end());
  keys.erase(std::unique(keys.begin(), keys.end()), keys.end());
  std::string ks;
  for (size_t i = 0; i < keys.size(); ++i) {
    if (i) ks += ',';
    ks += std::to_string(keys[i]);
  }
  char tf[16];
  std::snprintf(tf, sizeof(tf), "%06x", static_cast<unsigned>(l.tag & 0xFFFFFFu));
  const char* kind = l.kind == 1 ? "shape" : l.kind == 2 ? "audio" : "text";
  return std::to_string(l.uid) + "|" + kind + "|" + tl_escape(l.name) + "|" +
         std::to_string(start_ms) + "|" + std::to_string(end_ms) + "|" + ks + "|" + tf;
}

void bridge_timeline_edit(App& app, const std::string& payload) {
  bridge_timeline_ensure_uids(app);
  const int total_ms =
      std::max(100, static_cast<int>(std::lround(std::max(1, app.duration) * 1000.f)));
  std::vector<Layer> next;
  size_t start = 0;
  while (start < payload.size()) {
    size_t end = payload.find('\n', start);
    if (end == std::string::npos) end = payload.size();
    const std::string line = payload.substr(start, end - start);
    start = end + 1;
    if (line.empty()) continue;
    const std::vector<std::string> f = tl_split(line);
    if (f.size() < 4) continue;
    const uint64_t uid = std::strtoull(f[0].c_str(), nullptr, 10);
    if (uid == 0) continue;
    int old = -1;
    for (int i = 0; i < static_cast<int>(app.layers.size()); ++i) {
      if (app.layers[static_cast<size_t>(i)].uid == uid) {
        old = i;
        break;
      }
    }
    if (old < 0) continue;
    Layer l = app.layers[static_cast<size_t>(old)];
    const std::string name = tl_unescape(f[1]);
    if (!name.empty()) l.name = name;
    const int s_ms = std::clamp(tl_atoi(f[2]), 0, total_ms - 50);
    const int e_ms = std::clamp(tl_atoi(f[3]), s_ms + 50, total_ms);
    const float ns = static_cast<float>(s_ms) / 1000.f;
    const float nd = static_cast<float>(e_ms - s_ms) / 1000.f;
    if (std::fabs(ns - l.start) > 1e-4f || std::fabs(nd - l.duration) > 1e-4f) {
      const float old_end = l.start + l.duration;
      const float new_end = ns + nd;
      // A move shifts both ends by the same amount, so the keys travel with the
      // clip. A trim keeps the keys where they are on the timeline and only
      // clamps the ones that fall outside the new clip.
      const float move = ns - l.start;
      const bool moved = std::fabs((new_end - old_end) - move) < 1e-4f;
      for (auto& track : l.keys)
        for (Keyframe& k : track) {
          if (moved) k.time += move;
          k.time = std::clamp(k.time, ns, new_end);
        }
      l.start = ns;
      l.duration = nd;
    }
    next.push_back(std::move(l));
  }
  bool changed = next.size() != app.layers.size();
  if (!changed) {
    for (size_t i = 0; i < next.size(); ++i) {
      const Layer& a = app.layers[i];
      const Layer& b = next[i];
      if (a.uid != b.uid || a.name != b.name ||
          std::fabs(a.start - b.start) > 1e-4f ||
          std::fabs(a.duration - b.duration) > 1e-4f) {
        changed = true;
        break;
      }
    }
  }
  if (!changed) return;
  bridge_push_undo(app);
  app.layers = std::move(next);
  if (app.selected_layer >= static_cast<int>(app.layers.size()))
    app.selected_layer =
        app.layers.empty() ? 0 : static_cast<int>(app.layers.size()) - 1;
  app.selected_key = -1;
  bridge_sync(app);
  app.needs_frame = true;
}

void bridge_timeline_op(App& app, const std::string& op, long long uid) {
  bridge_timeline_ensure_uids(app);
  int idx = -1;
  for (int i = 0; i < static_cast<int>(app.layers.size()); ++i) {
    if (app.layers[static_cast<size_t>(i)].uid == static_cast<uint64_t>(uid)) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return;
  if (op == "duplicate") {
    app.dispatch(ActLayerDuplicate, idx);
  } else if (op == "split") {
    if (app.can_split_layer(idx)) app.dispatch(ActLayerSplit, idx);
  }
  app.needs_frame = true;
}

}  // namespace ui
}  // namespace ms
