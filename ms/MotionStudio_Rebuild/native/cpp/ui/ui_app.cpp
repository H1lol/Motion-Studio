#include "ui_internal.hpp"
#include "ui_bridge.hpp"
#include "ms_beat.hpp"
#include "ms_interop.hpp"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>

namespace ms {
namespace ui {

namespace {

/** Keeps a layer's keyframes with the clip after a timeline move or trim.
 *  Move (mode 2) shifts every key by the same time. Trim (modes 3 and 4)
 *  drops the keys outside the new clip and adds a boundary key that holds
 *  the value of the curve at the new edge. */
void fit_keys(Layer& layer, float old_start, int mode) {
  const float ns = layer.start, ne = layer.start + layer.duration;
  const float tol = 1e-4f;
  for (auto& track : layer.keys) {
    if (track.empty()) continue;
    if (mode == 2) {
      const float d = ns - old_start;
      for (Keyframe& k : track) k.time = std::max(0.f, k.time + d);
      continue;
    }
    bool cut = false;
    for (const Keyframe& k : track)
      if (k.time < ns - tol || k.time > ne + tol) cut = true;
    if (!cut) continue;
    const float edge = mode == 3 ? ns : ne;
    const float edge_v = eval_track(track, edge, track.front().value);
    Interp edge_i = Interp::Linear;
    for (const Keyframe& k : track)
      if (k.time <= edge + tol) edge_i = k.interp;
    std::vector<Keyframe> kept;
    kept.reserve(track.size() + 1);
    bool has_edge = false;
    for (const Keyframe& k : track) {
      if (k.time < ns - tol || k.time > ne + tol) continue;
      if (std::fabs(k.time - edge) <= tol) has_edge = true;
      kept.push_back(k);
    }
    if (!has_edge) {
      Keyframe ek;
      ek.time = edge;
      ek.value = edge_v;
      ek.interp = edge_i;
      kept.push_back(ek);
      std::sort(kept.begin(), kept.end(),
                [](const Keyframe& a, const Keyframe& b) { return a.time < b.time; });
    }
    track = std::move(kept);
  }
}

}  // namespace

const std::vector<PresetInfo>& new_project_presets() {
  static const std::vector<PresetInfo> v = {
      {"1080p Landscape (1920×1080)", 1920, 1080},
      {"Vertical Reel (1080×1920)", 1080, 1920},
      {"Square Social (1080×1080)", 1080, 1080},
      {"4K UHD (3840×2160)", 3840, 2160},
      {"4K Vertical (2160×3840)", 2160, 3840},
      {"Custom", 0, 0},
  };
  return v;
}

const std::vector<TemplateInfo>& starter_templates() {
  static const std::vector<TemplateInfo> v = {
      {"16:9", "Title Reveal", "Animated title with an accent line, 6 s", "title-reveal"},
      {"16:9", "Lower Third", "Name and role sliding in over footage, 6 s", "lower-third"},
      {"16:9", "End Card", "Closing card with a ring and handle, 5 s", "end-card"},
      {"9:16", "Vertical Story", "9:16 hook and call to action, 10 s", "vertical-story"},
      {"16:9", "Beat Drop", "Title pulsing on a 120 BPM beat grid, 6 s", "beat-drop"},
      {"9:16", "Neon Glow", "Glowing title on a dark vertical card, 8 s", "neon-glow"},
  };
  return v;
}

App::App() {
  bridge_ = std::make_unique<StateBridge>();
  project_title = "Title Reveal";
  seed_layers(*this);
  seed_workspaces();
  bridge_new_app_project(*this);
}

App::~App() = default;

bool App::open_project(const std::string& path) {
  bool ok = false;
  if (is_kdenlive_file(path))
    ok = bridge_import_kdenlive(*this, path);
  else if (is_mesh_file(path))
    ok = bridge_import_mesh(*this, path);
  else
    ok = bridge_open(*this, path);
  if (ok) open_path.clear();
  needs_frame = true;
  return ok;
}

bool App::import_file(const std::string& path) {
  if (is_kdenlive_file(path) || is_mesh_file(path)) {
    const bool ok = open_project(path);
    return ok;
  }
  const size_t dot = path.find_last_of('.');
  std::string ext = dot == std::string::npos ? std::string() : path.substr(dot);
  for (char& c : ext) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  if (ext == ".msproj") return open_project(path);
  // Still images go straight through background removal and arrive as a cutout
  // layer; audio files arrive as an Audio workspace layer with a Split button.
  if (ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".bmp" || ext == ".tga" ||
      ext == ".webp") {
    return bridge_import_image(*this, path);
  }
  if (ext == ".wav" || ext == ".mp3" || ext == ".m4a" || ext == ".aac" || ext == ".flac" ||
      ext == ".ogg") {
    return bridge_import_audio(*this, path);
  }
  bridge_notice = "Unsupported file: " + path;
  needs_frame = true;
  return false;
}

bool App::save_project(const std::string& path) {
  const bool ok = bridge_save(*this, path);
  if (ok) {
    save_done = true;
    save_done_path = path;
  }
  needs_frame = true;
  return ok;
}

bool App::save_project() {
  if (project_path.empty()) {
    pick_request = Pick::Save;
    bridge_notice = "Save needs a file path from the file picker.";
    needs_frame = true;
    return false;
  }
  return save_project(project_path);
}

bool App::undo() {
  const bool ok = bridge_undo(*this);
  needs_frame = true;
  return ok;
}

bool App::redo() {
  const bool ok = bridge_redo(*this);
  needs_frame = true;
  return ok;
}

bool App::can_undo() const { return bridge_can_undo(*this); }
bool App::can_redo() const { return bridge_can_redo(*this); }

bool App::render_viewer_frame() {
  const bool ok = bridge_render_viewer(*this);
  needs_frame = false;
  return ok;
}

void App::seek(float seconds) {
  const float dur = static_cast<float>(std::max(1, duration));
  current_time = std::clamp(seconds, 0.f, dur);
  is_playing = false;
  needs_frame = true;
}

float App::eval_prop(int layer_index, int prop, float t) const {
  if (layer_index < 0 || layer_index >= static_cast<int>(layers.size())) return 0.f;
  if (prop < 0 || prop >= static_cast<int>(Prop::Count)) return 0.f;
  return eval_track(layers[static_cast<size_t>(layer_index)].keys[static_cast<size_t>(prop)], t,
                    default_prop_value(prop));
}

void App::set_prop_value(int layer_index, int prop, float value) {
  if (layer_index < 0 || layer_index >= static_cast<int>(layers.size())) return;
  if (prop < 0 || prop >= static_cast<int>(Prop::Count)) return;
  Layer& layer = layers[static_cast<size_t>(layer_index)];
  auto& track = layer.keys[static_cast<size_t>(prop)];
  const float t = std::clamp(current_time, layer.start, layer.start + layer.duration);
  const float tol = 0.5f / static_cast<float>(std::max(1, fps));
  for (Keyframe& k : track) {
    if (std::fabs(k.time - t) <= tol) {
      k.value = value;
      needs_frame = true;
      return;
    }
  }
  Keyframe k;
  k.time = t;
  k.value = value;
  k.interp = Interp::Bezier;
  auto it = track.begin();
  while (it != track.end() && it->time < t) ++it;
  track.insert(it, k);
  needs_frame = true;
}

bool App::has_key_at_playhead(int layer_index, int prop) const {
  if (layer_index < 0 || layer_index >= static_cast<int>(layers.size())) return false;
  if (prop < 0 || prop >= static_cast<int>(Prop::Count)) return false;
  const Layer& layer = layers[static_cast<size_t>(layer_index)];
  const float t = std::clamp(current_time, layer.start, layer.start + layer.duration);
  const float tol = 0.5f / static_cast<float>(std::max(1, fps));
  for (const Keyframe& k : layer.keys[static_cast<size_t>(prop)])
    if (std::fabs(k.time - t) <= tol) return true;
  return false;
}

bool App::toggle_prop_key(int layer_index, int prop) {
  if (layer_index < 0 || layer_index >= static_cast<int>(layers.size())) return false;
  if (prop < 0 || prop >= static_cast<int>(Prop::Count)) return false;
  Layer& layer = layers[static_cast<size_t>(layer_index)];
  auto& track = layer.keys[static_cast<size_t>(prop)];
  const float t = std::clamp(current_time, layer.start, layer.start + layer.duration);
  const float tol = 0.5f / static_cast<float>(std::max(1, fps));
  for (size_t i = 0; i < track.size(); ++i) {
    if (std::fabs(track[i].time - t) <= tol) {
      track.erase(track.begin() + static_cast<long>(i));
      if (prop == graph_prop) selected_key = -1;
      needs_frame = true;
      return false;
    }
  }
  const float v = eval_track(track, t, default_prop_value(prop));
  Keyframe k;
  k.time = t;
  k.value = v;
  k.interp = Interp::Bezier;
  auto it = track.begin();
  while (it != track.end() && it->time < t) ++it;
  track.insert(it, k);
  needs_frame = true;
  return true;
}

bool App::can_split_layer(int layer_index) const {
  if (layer_index < 0 || layer_index >= static_cast<int>(layers.size())) return false;
  const Layer& l = layers[static_cast<size_t>(layer_index)];
  const float fps_f = static_cast<float>(std::max(1, fps));
  const float cut = std::round(current_time * fps_f) / fps_f;
  const float min_len = 1.f / fps_f;
  return cut > l.start + min_len && cut < l.start + l.duration - min_len;
}

bool App::split_layer(int layer_index) {
  if (!can_split_layer(layer_index)) return false;
  const float fps_f = static_cast<float>(std::max(1, fps));
  const float cut = std::round(current_time * fps_f) / fps_f;
  const Layer src = layers[static_cast<size_t>(layer_index)];
  const float end = src.start + src.duration;
  Layer left = src;
  Layer right = src;
  left.duration = cut - src.start;
  right.name = src.name + " (2)";
  right.start = cut;
  right.duration = end - cut;
  const float tol = 0.5f / fps_f;
  for (int p = 0; p < static_cast<int>(Prop::Count); ++p) {
    const auto& orig = src.keys[static_cast<size_t>(p)];
    if (orig.empty()) continue;
    const float vcut = eval_track(orig, cut, default_prop_value(p));
    Keyframe kc;
    kc.time = cut;
    kc.value = vcut;
    kc.interp = orig.front().interp;
    for (const Keyframe& k : orig) {
      if (k.time <= cut + tol) kc.interp = k.interp;
      if (std::fabs(k.time - cut) <= tol) kc = k;
    }
    std::vector<Keyframe> lt, rt;
    for (const Keyframe& k : orig)
      if (k.time < cut - tol) lt.push_back(k);
    lt.push_back(kc);
    rt.push_back(kc);
    for (const Keyframe& k : orig)
      if (k.time > cut + tol) rt.push_back(k);
    left.keys[static_cast<size_t>(p)] = std::move(lt);
    right.keys[static_cast<size_t>(p)] = std::move(rt);
  }
  layers[static_cast<size_t>(layer_index)] = std::move(left);
  layers.insert(layers.begin() + layer_index + 1, std::move(right));
  selected_layer = layer_index;
  selected_key = -1;
  close_clip_menu();
  needs_frame = true;
  return true;
}

int App::add_layer() {
  const float dur = static_cast<float>(std::max(1, duration));
  Layer l;
  int n = 1;
  for (const Layer& o : layers) {
    if (o.name.rfind("Title", 0) == 0) ++n;
  }
  l.name = n == 1 ? std::string("Title") : "Title " + std::to_string(n);
  l.text = l.name;
  l.tag = 0x8b7cf6;
  l.duration = std::min(3.f, dur);
  const float fps_f = static_cast<float>(std::max(1, fps));
  const float start = std::clamp(std::round(current_time * fps_f) / fps_f, 0.f,
                                 std::max(0.f, dur - l.duration));
  l.start = start;
  // Short rise and fade-in so the new layer already moves like a title.
  const float rise = std::min(0.5f, l.duration * 0.4f);
  const float fade = std::min(0.35f, l.duration * 0.3f);
  l.keys[static_cast<size_t>(Prop::Y)] = {{start, 36.f, Interp::EaseOut},
                                         {start + rise, 0.f, Interp::Bezier},
                                         {start + l.duration, 0.f, Interp::Hold}};
  l.keys[static_cast<size_t>(Prop::Opacity)] = {
      {start, 0.f, Interp::Linear},
      {start + fade, 100.f, Interp::Bezier},
      {start + l.duration, 100.f, Interp::Hold}};
  layers.insert(layers.begin(), std::move(l));
  selected_layer = 0;
  selected_key = -1;
  close_clip_menu();
  needs_frame = true;
  return 0;
}

void App::duplicate_layer(int index) {
  if (index < 0 || index >= static_cast<int>(layers.size())) return;
  Layer copy = layers[static_cast<size_t>(index)];
  copy.name += " Copy";
  layers.insert(layers.begin() + index, std::move(copy));
  selected_layer = index;
  selected_key = -1;
  close_clip_menu();
  needs_frame = true;
}

void App::delete_layer(int index, bool ripple) {
  if (index < 0 || index >= static_cast<int>(layers.size())) return;
  const float removed_end =
      layers[static_cast<size_t>(index)].start + layers[static_cast<size_t>(index)].duration;
  const float gap = layers[static_cast<size_t>(index)].duration;
  layers.erase(layers.begin() + index);
  if (ripple) {
    for (Layer& l : layers) {
      if (l.start >= removed_end - 0.001f)
        l.start = std::max(0.f, std::round((l.start - gap) * 1000.f) / 1000.f);
    }
  }
  selected_layer = layers.empty() ? 0 : std::min(index, static_cast<int>(layers.size()) - 1);
  selected_key = -1;
  close_clip_menu();
  needs_frame = true;
}

void App::open_clip_menu(int layer_index, float x, float y) {
  if (layer_index < 0 || layer_index >= static_cast<int>(layers.size())) return;
  clip_menu_layer = layer_index;
  clip_menu_x = x;
  clip_menu_y = y;
  clip_menu_rect = {};
  selected_layer = layer_index;
  selected_key = -1;
  tl_drag_ = false;
  tl_drag_mode_ = 0;
  tl_drag_layer_ = -1;
  tl_drag_moved_ = false;
  tl_snap_active = false;
  pressed_action_ = pressed_param_ = -1;
  needs_frame = true;
}

void App::close_clip_menu() {
  if (clip_menu_layer < 0) return;
  clip_menu_layer = -1;
  clip_menu_rect = {};
  needs_frame = true;
}

void App::apply_inspector_drag(float x) {
  if (!insp_drag_ || insp_slider_rect.w <= 0.f) return;
  if (selected_layer < 0 || selected_layer >= static_cast<int>(layers.size())) return;
  const float frac = std::clamp((x - insp_slider_rect.x) / insp_slider_rect.w, 0.f, 1.f);
  if (insp_drag_crop_ >= 0) {
    // Crop rows: 0..45 % inset of the source image on one side. The pair on
    // an axis keeps at least 10 % of the picture visible.
    Layer& l = layers[static_cast<size_t>(selected_layer)];
    const float v = std::round(frac * 45.f) / 100.f;
    switch (insp_drag_crop_) {
      case 0: l.crop_l = std::min(v, 0.9f - l.crop_r); break;
      case 1: l.crop_t = std::min(v, 0.9f - l.crop_b); break;
      case 2: l.crop_r = std::min(v, 0.9f - l.crop_l); break;
      default: l.crop_b = std::min(v, 0.9f - l.crop_t); break;
    }
    needs_frame = true;
    return;
  }
  if (insp_drag_prop_ < 0 || insp_drag_prop_ >= static_cast<int>(Prop::Count)) return;
  float lo = 0.f, hi = 100.f;
  prop_range(insp_drag_prop_, lo, hi);
  const float v = std::round(lo + frac * (hi - lo));
  set_prop_value(selected_layer, insp_drag_prop_, v);
}

void App::apply_ws_drag(float x) {
  if (ws_drag_slider_ < 0 || ws_drag_slider_ >= static_cast<int>(ws_sliders.size())) return;
  const SliderRegion& r = ws_sliders[static_cast<size_t>(ws_drag_slider_)];
  if (r.track.w <= 0.f) return;
  const float frac = std::clamp((x - r.track.x) / r.track.w, 0.f, 1.f);
  float v = r.lo + frac * (r.hi - r.lo);
  if (r.step > 0.f) v = std::round(v / r.step) * r.step;
  v = std::clamp(v, std::min(r.lo, r.hi), std::max(r.lo, r.hi));
  set_ws_slider(r.id, v);
}

int App::hit_at(float x, float y) const {
  for (int i = static_cast<int>(hits.size()) - 1; i >= 0; --i)
    if (hits[i].rect.contains(x, y)) return i;
  return -1;
}

void App::layout(DrawList& list, float w, float h) {
  list.clear();
  hits.clear();
  ws_bar_rect = {};
  tl_dock_rect = {};
  tl_ruler_rect = {};
  tl_track_rect = {};
  tl_label_rect = {};
  tl_origin_x = 0.f;
  tl_pps = 0.f;
  tl_row_y = 0.f;
  tl_label_w = 0.f;
  graph_plot_rect = {};
  graph_origin_x = 0.f;
  graph_pps = 0.f;
  qs_rect = {};
  qs_pills_rect = {};
  insp_rect = {};
  insp_row_y = 0.f;
  insp_slider_rect = {};
  clip_menu_rect = {};
  node_canvas_rect = {};
  page_rect = {};
  ws_sliders.clear();
  if (screen == Screen::Home)
    layout_home(*this, list, w, h);
  else
    layout_editor(*this, list, w, h);
  if (screen == Screen::Editor && sheet == Sheet::None && clip_menu_layer >= 0 &&
      clip_menu_layer < static_cast<int>(layers.size()))
    layout_clip_menu(*this, list, light ? theme_light() : theme_dark(), w, h);
  else if (clip_menu_layer >= 0 && (screen != Screen::Editor || sheet != Sheet::None))
    clip_menu_layer = -1;
  if (sheet != Sheet::None) layout_sheet(*this, list, w, h);
  needs_frame = false;
}

bool App::pointer_down(float x, float y) {
  const bool menu_open = clip_menu_layer >= 0;
  // Home page: drag up and down to scroll when the content is taller than
  // the screen. A tap still reaches the hit under the finger.
  if (screen == Screen::Home && sheet == Sheet::None && page_scroll_max > 0.f &&
      page_rect.contains(x, y)) {
    const int hi = hit_at(x, y);
    pressed_action_ = hi >= 0 ? hits[hi].action : -1;
    pressed_param_ = hi >= 0 ? hits[hi].param : -1;
    ps_drag_ = true;
    ps_drag_active_ = false;
    ps_down_y_ = y;
    ps_down_scroll_ = page_scroll;
    return true;
  }
  // A tap outside the inspector text field drops the keyboard focus there.
  if (screen == Screen::Editor && text_focus) {
    const int hi = hit_at(x, y);
    if (hi < 0 || hits[hi].action != ActLayerText) {
      text_focus = false;
      text_undo_pushed_ = false;
    }
  }
  // Workspace widgets take priority over the generic hit path.
  if (!menu_open && screen == Screen::Editor && sheet == Sheet::None) {
    // While the Add node menu is open it covers the canvas and the sliders:
    // a touch there closes the menu (hit path) and must not edit behind it.
    const bool node_menu = workspace == Workspace::Nodes && node_add_menu;
    // The effect picker (Compositing) covers the cards and the transport for
    // the same reason: a touch there only closes the picker.
    const bool fx_menu = workspace == Workspace::Compositing && fx_add_menu;
    // Slider rows registered by the Nodes / 3D / Color / Audio / effects layouts.
    for (int i = static_cast<int>(ws_sliders.size()) - 1; i >= 0 && !node_menu && !fx_menu;
         --i) {
      if (ws_sliders[static_cast<size_t>(i)].hit.contains(x, y)) {
        ws_drag_slide_ = true;
        ws_drag_slider_ = i;
        pressed_action_ = pressed_param_ = -1;
        // Workspace sliders edit the document (grade, Look, 3D, audio, node
        // parameters): snapshot the pre-drag state on the engine undo stack.
        bridge_push_undo(*this);
        apply_ws_drag(x);
        return true;
      }
    }
    // Script workspace: a tap outside the focused field drops keyboard focus.
    if (workspace == Workspace::Script) {
      script_focus = false;
      term_focus = false;
    }
    // Node cards can be dragged on the graph canvas (not under the Add menu).
    if (workspace == Workspace::Nodes && !node_menu && node_canvas_rect.contains(x, y)) {
      for (int i = static_cast<int>(nodes.size()) - 1; i >= 0; --i) {
        if (node_screen_rect(*this, nodes[static_cast<size_t>(i)]).contains(x, y)) {
          node_drag_ = i;
          node_drag_active_ = false;
          node_down_x_ = x;
          node_down_y_ = y;
          node_orig_x_ = nodes[static_cast<size_t>(i)].x;
          node_orig_y_ = nodes[static_cast<size_t>(i)].y;
          selected_node = i;
          needs_frame = true;
          break;
        }
      }
    }
    // Scrollable workspace pages drag up and down (not under an open popup).
    if (!node_menu && !fx_menu && page_scroll_max > 0.f && page_rect.contains(x, y)) {
      const int i = hit_at(x, y);
      pressed_action_ = i >= 0 ? hits[i].action : -1;
      pressed_param_ = i >= 0 ? hits[i].param : -1;
      ps_drag_ = true;
      ps_drag_active_ = false;
      ps_down_y_ = y;
      ps_down_scroll_ = page_scroll;
      return true;
    }
  }
  // Quick layer strip: pills scroll sideways or select a layer on tap. The
  // three action buttons on the right use the normal hit path.
  if (!menu_open && screen == Screen::Editor && qs_rect.contains(x, y) &&
      qs_pills_rect.contains(x, y)) {
    qs_drag_ = true;
    qs_drag_active_ = false;
    qs_down_x_ = x;
    qs_down_scroll_ = qs_scroll;
    pressed_action_ = pressed_param_ = -1;
    return true;
  }
  // Inspector sliders: touch down sets the value and starts a drag.
  if (!menu_open && screen == Screen::Editor && insp_rect.contains(x, y) &&
      insp_slider_rect.w > 0.f && y >= insp_slider_rect.y &&
      y < insp_slider_rect.y + insp_slider_rect.h && x >= insp_slider_rect.x - 10.f &&
      x <= insp_slider_rect.right() + 10.f && selected_layer >= 0 &&
      selected_layer < static_cast<int>(layers.size())) {
    const int row = static_cast<int>((y - insp_slider_rect.y) / std::max(1.f, insp_row_h));
    const int props = static_cast<int>(Prop::Count);
    const bool crop_row = row >= props && row < props + 4 &&
                          layers[static_cast<size_t>(selected_layer)].kind == 1;
    if ((row >= 0 && row < props) || crop_row) {
      insp_drag_ = true;
      insp_drag_prop_ = crop_row ? -1 : row;
      insp_drag_crop_ = crop_row ? row - props : -1;
      pressed_action_ = pressed_param_ = -1;
      bridge_push_undo(*this);
      apply_inspector_drag(x);
      return true;
    }
  }
  // Any finger on the workspace strip can scroll it or tap a tab.
  if (!menu_open && screen == Screen::Editor && ws_bar_rect.contains(x, y)) {
    ws_drag_ = true;
    ws_drag_active_ = false;
    ws_down_x_ = x;
    ws_down_scroll_ = ws_scroll;
    pressed_action_ = pressed_param_ = -1;
    return true;
  }
  if (!menu_open && screen == Screen::Editor) {
    const float dur = static_cast<float>(std::max(1, duration));
    // Timeline ruler: scrub the playhead.
    if (tl_snap_active) {
      tl_snap_active = false;
      needs_frame = true;
    }
    if (tl_ruler_rect.w > 0.f && tl_ruler_rect.contains(x, y) && tl_pps > 0.f) {
      tl_drag_ = true;
      tl_drag_mode_ = 1;
      tl_drag_layer_ = -1;
      tl_drag_moved_ = false;
      tl_down_x_ = x;
      tl_down_y_ = y;
      pressed_action_ = pressed_param_ = -1;
      seek(std::clamp((x - tl_origin_x) / tl_pps, 0.f, dur));
      return true;
    }
    // Timeline track rows: select a layer, drag its clip or trim an end.
    if (tl_track_rect.w > 0.f && tl_track_rect.contains(x, y) && tl_pps > 0.f) {
      pressed_action_ = pressed_param_ = -1;
      const float row_h = std::max(1.f, tl_row_h);
      const int li = static_cast<int>((y - tl_row_y) / row_h);
      const float row_top = tl_row_y + static_cast<float>(li) * row_h;
      if (row_top + row_h * 0.5f > tl_dock_rect.bottom()) return true;
      if (li >= 0 && li < static_cast<int>(layers.size())) {
        selected_layer = li;
        selected_key = -1;
        Layer& layer = layers[static_cast<size_t>(li)];
        const float lx0 = tl_origin_x + layer.start * tl_pps;
        const float lx1 = tl_origin_x + (layer.start + layer.duration) * tl_pps;
        if (x >= lx0 - 6.f && x <= lx1 + 6.f) {
          const float d_left = std::fabs(x - lx0);
          const float d_right = std::fabs(x - lx1);
          int mode = 2;
          if (d_left <= 16.f || d_right <= 16.f) mode = d_left <= d_right ? 3 : 4;
          tl_drag_ = true;
          tl_drag_mode_ = mode;
          tl_drag_layer_ = li;
          tl_drag_moved_ = false;
          tl_down_x_ = x;
          tl_down_y_ = y;
          tl_orig_start_ = layer.start;
          tl_orig_dur_ = layer.duration;
          tl_press_pending_ = true;
          tl_press_layer_ = li;
          tl_press_t_ = 0.f;
          tl_press_x_ = x;
          tl_press_y_ = y;
        }
        needs_frame = true;
      }
      return true;
    }
    // Layer label column: tap selects the layer.
    if (tl_label_rect.w > 0.f && tl_label_rect.contains(x, y)) {
      pressed_action_ = pressed_param_ = -1;
      const int li = static_cast<int>((y - tl_row_y) / std::max(1.f, tl_row_h));
      if (li >= 0 && li < static_cast<int>(layers.size())) {
        selected_layer = li;
        selected_key = -1;
        needs_frame = true;
      }
      return true;
    }
    // Graph plot: a tap that is not on a keyframe moves the playhead.
    if (graph_plot_rect.w > 0.f && graph_plot_rect.contains(x, y) && graph_pps > 0.f &&
        hit_at(x, y) < 0) {
      pressed_action_ = pressed_param_ = -1;
      seek(std::clamp((x - graph_origin_x) / graph_pps, 0.f, dur));
      return true;
    }
  }
  const int i = hit_at(x, y);
  pressed_action_ = i >= 0 ? hits[i].action : -1;
  pressed_param_ = i >= 0 ? hits[i].param : -1;
  // Pressing outside a focused field drops keyboard focus for the sheet form.
  if (sheet == Sheet::NewProject && i >= 0 && hits[i].action != ActSheetName) name_focus_ = false;
  return i >= 0;
}

bool App::pointer_up(float x, float y) {
  if (ws_drag_slide_) {
    ws_drag_slide_ = false;
    ws_drag_slider_ = -1;
    needs_frame = true;
    return true;
  }
  if (node_drag_ >= 0) {
    const bool moved = node_drag_active_;
    node_drag_ = -1;
    node_drag_active_ = false;
    if (moved) {
      pressed_action_ = pressed_param_ = -1;
      needs_frame = true;
      return true;
    }
  }
  if (ps_drag_) {
    const bool active = ps_drag_active_;
    ps_drag_ = false;
    ps_drag_active_ = false;
    if (active) {
      pressed_action_ = pressed_param_ = -1;
      return true;
    }
  }
  if (insp_drag_) {
    insp_drag_ = false;
    insp_drag_prop_ = -1;
    insp_drag_crop_ = -1;
    needs_frame = true;
    return true;
  }
  if (tl_drag_) {
    tl_drag_ = false;
    tl_drag_mode_ = 0;
    tl_drag_layer_ = -1;
    tl_drag_moved_ = false;
    tl_press_pending_ = false;
    tl_snap_active = false;
    (void)x;
    (void)y;
    needs_frame = true;
    return true;
  }
  if (qs_drag_) {
    const bool tap = !qs_drag_active_;
    qs_drag_ = qs_drag_active_ = false;
    if (tap) {
      const int i = hit_at(x, y);
      if (i >= 0 && hits[i].action == ActLayerSelect) {
        dispatch(hits[i].action, hits[i].param);
        return true;
      }
    }
    return true;
  }
  if (ws_drag_) {
    const bool tap = !ws_drag_active_;
    ws_drag_ = ws_drag_active_ = false;
    if (tap) {
      const int i = hit_at(x, y);
      if (i >= 0 && hits[i].action == ActWorkspace) {
        dispatch(hits[i].action, hits[i].param);
        return true;
      }
    }
    return false;
  }
  const int i = hit_at(x, y);
  const int a = pressed_action_, p = pressed_param_;
  pressed_action_ = pressed_param_ = -1;
  if (i >= 0 && a >= 0 && hits[i].action == a && hits[i].param == p) {
    dispatch(a, p);
    return true;
  }
  return false;
}

bool App::pointer_move(float x, float y) {
  if (ws_drag_slide_) {
    apply_ws_drag(x);
    return true;
  }
  if (node_drag_ >= 0) {
    const float dx = x - node_down_x_, dy = y - node_down_y_;
    if (!node_drag_active_ && (std::fabs(dx) > 3.f || std::fabs(dy) > 3.f)) {
      node_drag_active_ = true;
      pressed_action_ = pressed_param_ = -1;
      // Moving a node card is a document edit: snapshot before the move.
      bridge_push_undo(*this);
    }
    if (node_drag_active_ && node_drag_ >= 0 && node_drag_ < static_cast<int>(nodes.size()) &&
        node_canvas_rect.w > 0.f) {
      const float sx = std::max(0.01f, (node_canvas_rect.w - 24.f - kNodeCardW) / kNodeVirtualW);
      const float sy = std::max(0.01f, (node_canvas_rect.h - 28.f - kNodeCardH) / kNodeVirtualH);
      GraphNode& node = nodes[static_cast<size_t>(node_drag_)];
      node.x = std::clamp(node_orig_x_ + dx / sx, 0.f, kNodeVirtualW);
      node.y = std::clamp(node_orig_y_ + dy / sy, 0.f, kNodeVirtualH);
      needs_frame = true;
    }
    return true;
  }
  if (ps_drag_) {
    if (!ps_drag_active_ && std::fabs(y - ps_down_y_) > 6.f) {
      ps_drag_active_ = true;
      pressed_action_ = pressed_param_ = -1;
    }
    if (ps_drag_active_) {
      page_scroll = std::clamp(ps_down_scroll_ - (y - ps_down_y_), 0.f, page_scroll_max);
      needs_frame = true;
      return true;
    }
    return false;
  }
  if (insp_drag_) {
    apply_inspector_drag(x);
    return true;
  }
  if (qs_drag_) {
    if (!qs_drag_active_ && std::fabs(x - qs_down_x_) > 6.f) qs_drag_active_ = true;
    if (qs_drag_active_) {
      qs_scroll = std::max(0.f, std::min(qs_down_scroll_ - (x - qs_down_x_), qs_scroll_max));
      needs_frame = true;
      return true;
    }
    return false;
  }
  if (tl_drag_) {
    const float dx = x - tl_down_x_;
    if (!tl_drag_moved_ && std::fabs(dx) > 3.f) {
      tl_drag_moved_ = true;
      tl_press_pending_ = false;
      // Moving or trimming a clip is an undoable engine edit.
      if (tl_drag_mode_ >= 2) bridge_push_undo(*this);
    }
    if (!tl_drag_moved_) return true;
    const float fps_f = static_cast<float>(std::max(1, fps));
    const float dur = static_cast<float>(std::max(1, duration));
    const float min_len = std::max(0.1f, 2.f / fps_f);
    // Magnetic snapping: clip edges, the playhead and the two composition
    // ends pull a dragged edge when it is within 10 dp of one of them.
    auto snap_target = [&](float t, int skip_layer, bool with_playhead, float* out) {
      if (!tl_snap || tl_pps <= 0.f) return false;
      const float tol = 10.f / tl_pps;
      float best = tol;
      bool hit = false;
      auto try_t = [&](float v) {
        const float d = std::fabs(v - t);
        if (d <= best) {
          best = d;
          *out = v;
          hit = true;
        }
      };
      try_t(0.f);
      try_t(dur);
      if (with_playhead) try_t(current_time);
      for (int i = 0; i < static_cast<int>(layers.size()); ++i) {
        if (i == skip_layer) continue;
        try_t(layers[static_cast<size_t>(i)].start);
        try_t(layers[static_cast<size_t>(i)].start + layers[static_cast<size_t>(i)].duration);
      }
      // Beat markers are snap targets too.
      for (float b : beats) try_t(b);
      return hit;
    };
    tl_snap_active = false;
    if (tl_drag_mode_ == 1) {
      float t = std::clamp((x - tl_origin_x) / std::max(1e-3f, tl_pps), 0.f, dur);
      float st = 0.f;
      if (snap_target(t, -1, false, &st)) {
        t = st;
        tl_snap_active = true;
        tl_snap_time = st;
      }
      seek(t);
    } else if (tl_drag_mode_ >= 2 && tl_drag_layer_ >= 0 &&
               tl_drag_layer_ < static_cast<int>(layers.size()) && tl_pps > 0.f) {
      Layer& layer = layers[static_cast<size_t>(tl_drag_layer_)];
      const float old_start = layer.start;
      const float dt = dx / tl_pps;
      const float end = tl_orig_start_ + tl_orig_dur_;
      auto frame_snap = [&](float t) { return std::round(t * fps_f) / fps_f; };
      if (tl_drag_mode_ == 2) {
        const float max_start = std::max(0.f, dur - tl_orig_dur_);
        const float raw = frame_snap(tl_orig_start_ + dt);
        float ns = raw;
        float s_hit = 0.f, e_hit = 0.f;
        bool snapped = false;
        const bool sh = snap_target(raw, tl_drag_layer_, true, &s_hit);
        const bool eh = snap_target(raw + tl_orig_dur_, tl_drag_layer_, true, &e_hit);
        if (sh && (!eh || std::fabs(s_hit - raw) <= std::fabs(e_hit - (raw + tl_orig_dur_)))) {
          ns = s_hit;
          snapped = true;
          tl_snap_time = s_hit;
        } else if (eh) {
          ns = e_hit - tl_orig_dur_;
          snapped = true;
          tl_snap_time = e_hit;
        }
        const float want = ns;
        ns = std::clamp(ns, 0.f, max_start);
        layer.start = ns;
        layer.duration = tl_orig_dur_;
        // The guide only shows when the snapped edge was not clamped away.
        tl_snap_active = snapped && std::fabs(ns - want) < 1e-4f;
      } else if (tl_drag_mode_ == 3) {
        const float raw = frame_snap(tl_orig_start_ + dt);
        float ns = raw;
        float hit = 0.f;
        const bool snapped = snap_target(raw, tl_drag_layer_, true, &hit);
        if (snapped) ns = hit;
        ns = std::clamp(ns, 0.f, std::max(0.f, end - min_len));
        layer.start = ns;
        layer.duration = std::max(min_len, end - ns);
        tl_snap_active = snapped && std::fabs(ns - hit) < 1e-4f;
        if (tl_snap_active) tl_snap_time = hit;
      } else if (tl_drag_mode_ == 4) {
        const float raw = frame_snap(end + dt);
        float ne = raw;
        float hit = 0.f;
        const bool snapped = snap_target(raw, tl_drag_layer_, true, &hit);
        if (snapped) ne = hit;
        ne = std::clamp(ne, tl_orig_start_ + min_len, dur);
        layer.start = tl_orig_start_;
        layer.duration = std::max(min_len, ne - tl_orig_start_);
        tl_snap_active = snapped && std::fabs(ne - hit) < 1e-4f;
        if (tl_snap_active) tl_snap_time = hit;
      }
      fit_keys(layer, old_start, tl_drag_mode_);
    }
    (void)y;
    needs_frame = true;
    return true;
  }
  if (ws_drag_) {
    if (!ws_drag_active_ && std::fabs(x - ws_down_x_) > 6.f) ws_drag_active_ = true;
    if (ws_drag_active_) {
      ws_scroll = std::max(0.f, std::min(ws_down_scroll_ - (x - ws_down_x_), ws_scroll_max));
      needs_frame = true;
      return true;
    }
    return false;
  }
  (void)x;
  (void)y;
  return false;
}

void App::type_text(const std::string& utf8) {
  if (sheet == Sheet::NewProject) {
    for (unsigned char ch : utf8)
      if (ch >= 0x20 && ch != 0x7F && project_name.size() < 64)
        project_name.push_back(static_cast<char>(ch));
    name_error_ = false;
    needs_frame = true;
    return;
  }
  if (screen == Screen::Editor && sheet == Sheet::None && expr_focus) {
    // Graph editor expression field. Enter runs it like the Run button.
    bool edited = false;
    for (unsigned char ch : utf8) {
      if (ch == '\n' || ch == '\r') {
        if (apply_graph_expression(expr_text)) {
          expr_open = false;
          expr_focus = false;
        }
      } else if (ch >= 0x20 && ch != 0x7F && expr_text.size() < 120) {
        expr_text.push_back(static_cast<char>(ch));
        edited = true;
      }
    }
    if (edited) expr_error.clear();
    needs_frame = true;
    return;
  }
  if (screen == Screen::Editor && sheet == Sheet::None && text_focus) {
    // Inspector text field: appends to the selected layer's on-screen text.
    if (selected_layer < 0 || selected_layer >= static_cast<int>(layers.size())) return;
    std::string next = layers[static_cast<size_t>(selected_layer)].text;
    if (next.empty()) next = layers[static_cast<size_t>(selected_layer)].name;
    bool changed = false;
    for (unsigned char ch : utf8) {
      if (ch >= 0x20 && ch != 0x7F && next.size() < 64) {
        next.push_back(static_cast<char>(ch));
        changed = true;
      }
    }
    if (!changed) return;
    // One undo step per editing session, taken before the first change.
    if (!text_undo_pushed_) {
      bridge_push_undo(*this);
      text_undo_pushed_ = true;
    }
    layers[static_cast<size_t>(selected_layer)].text = next;
    needs_frame = true;
    return;
  }
  if (screen != Screen::Editor || sheet != Sheet::None || workspace != Workspace::Script)
    return;
  if (script_surface == 0 && script_focus) {
    for (unsigned char ch : utf8)
      if ((ch >= 0x20 || ch == '\n') && ch != 0x7F && script_code.size() < 6000)
        script_code.push_back(static_cast<char>(ch));
    script_error.clear();
    needs_frame = true;
  } else if (script_surface == 1 && term_focus) {
    for (unsigned char ch : utf8) {
      if (ch == '\n' || ch == '\r') {
        run_terminal_command(term_input);
        term_input.clear();
      } else if (ch >= 0x20 && ch != 0x7F && term_input.size() < 200) {
        term_input.push_back(static_cast<char>(ch));
      }
    }
    needs_frame = true;
  }
}

void App::key_backspace() {
  auto drop_last = [](std::string& s) {
    if (s.empty()) return;
    size_t i = s.size() - 1;
    while (i > 0 && (static_cast<unsigned char>(s[i]) & 0xC0) == 0x80) --i;
    s.erase(i);
  };
  if (sheet == Sheet::NewProject) {
    drop_last(project_name);
  } else if (screen == Screen::Editor && sheet == Sheet::None && expr_focus) {
    drop_last(expr_text);
    expr_error.clear();
  } else if (screen == Screen::Editor && sheet == Sheet::None && text_focus) {
    if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size())) {
      Layer& layer = layers[static_cast<size_t>(selected_layer)];
      std::string next = layer.text.empty() ? layer.name : layer.text;
      if (!next.empty()) {
        if (!text_undo_pushed_) {
          bridge_push_undo(*this);
          text_undo_pushed_ = true;
        }
        drop_last(next);
        layer.text = next;
      }
    }
  } else if (screen == Screen::Editor && sheet == Sheet::None &&
             workspace == Workspace::Script) {
    if (script_surface == 0 && script_focus)
      drop_last(script_code);
    else if (script_surface == 1 && term_focus)
      drop_last(term_input);
  }
  needs_frame = true;
}

void App::key_escape() {
  if (export_state == static_cast<int>(ExportState::Running)) {
    // Back while the host renders frames cancels the job, nothing else.
    export_abort.store(true);
    export_message = "Cancelling...";
    needs_frame = true;
    return;
  }
  if (sheet != Sheet::None) {
    sheet = Sheet::None;
    needs_frame = true;
  } else if (screen == Screen::Editor && clip_menu_layer >= 0) {
    close_clip_menu();
  } else if (screen == Screen::Editor && workspace == Workspace::Nodes && node_add_menu) {
    node_add_menu = false;
    needs_frame = true;
  } else if (screen == Screen::Editor && workspace == Workspace::Nodes && node_link_from >= 0) {
    node_link_from = -1;
    node_notice.clear();
    needs_frame = true;
  } else if (screen == Screen::Editor && expr_open) {
    expr_open = false;
    expr_focus = false;
    expr_error.clear();
    needs_frame = true;
  } else if (screen == Screen::Editor && text_focus) {
    text_focus = false;
    text_undo_pushed_ = false;
    needs_frame = true;
  } else if (screen == Screen::Editor && workspace == Workspace::Compositing && fx_add_menu) {
    fx_add_menu = false;
    needs_frame = true;
  } else if (screen == Screen::Editor && workspace == Workspace::Script &&
             (script_focus || term_focus)) {
    script_focus = false;
    term_focus = false;
    needs_frame = true;
  } else if (screen == Screen::Editor && inspector_open &&
             (workspace == Workspace::Edit || workspace == Workspace::Animation ||
              workspace == Workspace::Compositing)) {
    inspector_open = false;
    needs_frame = true;
  } else if (screen == Screen::Editor) {
    is_playing = false;
    if (workspace == Workspace::Export) {
      workspace = last_workspace;
      ws_show_active = true;
    } else {
      screen = Screen::Home;
    }
    needs_frame = true;
  }
}

void App::tick(float dt) {
  if (dt <= 0.f) return;
  // Holding a finger on a clip for half a second opens its action menu.
  if (screen == Screen::Editor && tl_press_pending_ && clip_menu_layer < 0) {
    tl_press_t_ += dt;
    if (tl_press_t_ >= 0.48f) {
      tl_press_pending_ = false;
      const int li = tl_press_layer_;
      if (!tl_drag_moved_ && li >= 0 && li < static_cast<int>(layers.size()))
        open_clip_menu(li, tl_press_x_, tl_press_y_);
    }
  }
  if (screen != Screen::Editor || !is_playing) return;
  const float dur = static_cast<float>(std::max(1, duration));
  current_time += dt;
  if (current_time >= dur) {
    if (loop)
      current_time = std::fmod(current_time, dur);
    else {
      current_time = dur;
      is_playing = false;
    }
  }
  needs_frame = true;
}

void App::dispatch(int action, int param) {
  // While the host renders export frames only Cancel is accepted: the export
  // thread reads the composition, so no edit or workspace switch may run.
  if (export_state == static_cast<int>(ExportState::Running) && action != ActExportCancel)
    return;
  switch (action) {
    case ActOpenNewProject:
    case ActHomeCreate:
      sheet = Sheet::NewProject;
      project_name = "Untitled Project";
      preset = 0;
      fps = 30;
      duration = 8;
      name_error_ = false;
      name_focus_ = true;
      break;
    case ActCloseSheet:
    case ActSheetCancel:
      sheet = Sheet::None;
      break;
    case ActSheetName:
      name_focus_ = true;
      name_error_ = false;
      break;
    case ActSheetCreate: {
      const size_t a = project_name.find_first_not_of(" \t\r\n");
      if (a == std::string::npos) {
        name_error_ = true;
        name_focus_ = true;
        break;
      }
      const size_t b = project_name.find_last_not_of(" \t\r\n");
      project_title = project_name.substr(a, b - a + 1);
      project_name = project_title;
      template_id.clear();
      doc_width = doc_height = 0;
      sheet = Sheet::None;
      screen = Screen::Editor;
      workspace = last_workspace = Workspace::Edit;
      current_time = 0.f;
      is_playing = false;
      loop = true;
      ws_scroll = 0.f;
      ws_show_active = false;
      qs_scroll = 0.f;
      tl_drag_ = false;
      tl_drag_mode_ = 0;
      tl_press_pending_ = false;
      qs_drag_ = qs_drag_active_ = false;
      insp_drag_ = false;
      inspector_open = false;
      clip_menu_layer = -1;
      clip_menu_rect = {};
      seed_layers(*this);
      seed_workspaces();
      bridge_new_app_project(*this);
      break;
    }
    case ActPresetCycle: {
      const int n = static_cast<int>(new_project_presets().size());
      preset = (preset + 1) % n;
      break;
    }
    case ActFpsCycle: {
      static const int kFps[] = {24, 25, 30, 50, 60};
      int i = 0;
      for (; i < 5; ++i)
        if (kFps[i] == fps) break;
      fps = kFps[(i + 1) % 5];
      break;
    }
    case ActDurationStep: {
      static const int kDur[] = {4, 6, 8, 10, 12, 15, 30};
      int i = 0;
      for (; i < 7; ++i)
        if (kDur[i] == duration) break;
      duration = kDur[(i + 1) % 7];
      break;
    }
    case ActThemeDark:
      light = false;
      break;
    case ActThemeLight:
      light = true;
      break;
    case ActHomeSettings:
      sheet = Sheet::Settings;
      break;
    case ActHomePlugins:
      sheet = Sheet::Plugins;
      break;
    case ActTemplate: {
      const auto& tpls = starter_templates();
      if (param >= 0 && param < static_cast<int>(tpls.size())) {
        template_id = tpls[param].id;
        project_title = tpls[param].title;
        doc_width = doc_height = 0;
        if (template_id == "vertical-story")
          duration = 10;
        else if (template_id == "neon-glow")
          duration = 8;
        else if (template_id == "end-card")
          duration = 5;
        else
          duration = 6;
        fps = 30;
        sheet = Sheet::None;
        screen = Screen::Editor;
        workspace = last_workspace = Workspace::Edit;
        current_time = 0.f;
        is_playing = false;
        loop = true;
        ws_scroll = 0.f;
        ws_show_active = false;
        qs_scroll = 0.f;
        tl_drag_ = false;
        tl_drag_mode_ = 0;
        tl_press_pending_ = false;
        qs_drag_ = qs_drag_active_ = false;
        insp_drag_ = false;
        inspector_open = false;
        clip_menu_layer = -1;
        clip_menu_rect = {};
        seed_layers(*this);
        seed_workspaces();
        bridge_new_app_project(*this);
        // Beat Drop opens with a 120 BPM beat grid so the Pulse chip works at once.
        if (template_id == "beat-drop") {
          beats.clear();
          for (float b = 0.5f; b < static_cast<float>(duration) - 1e-3f; b += 0.5f) beats.push_back(b);
          bridge_sync(*this);
        }
      }
      break;
    }
    case ActWorkspace:
      if (param >= 0 && param < static_cast<int>(Workspace::Export)) {
        workspace = static_cast<Workspace>(param);
        last_workspace = workspace;
        is_playing = false;
        ws_show_active = true;
        selected_key = -1;
        tl_drag_ = false;
        tl_drag_mode_ = 0;
        tl_press_pending_ = false;
        qs_drag_ = qs_drag_active_ = false;
        insp_drag_ = false;
        inspector_open = false;
        clip_menu_layer = -1;
        clip_menu_rect = {};
        node_add_menu = false;
        fx_add_menu = false;
        node_link_from = -1;
        node_notice.clear();
        node_drag_ = -1;
        node_drag_active_ = false;
        ps_drag_ = ps_drag_active_ = false;
        ws_drag_slide_ = false;
        ws_drag_slider_ = -1;
        page_scroll = 0.f;
        script_focus = false;
        term_focus = false;
        text_focus = false;
        text_undo_pushed_ = false;
        expr_open = false;
        expr_focus = false;
        expr_error.clear();
      }
      break;
    case ActExport:
      if (workspace == Workspace::Export) {
        workspace = last_workspace;
        ws_show_active = true;
      } else {
        last_workspace = workspace;
        workspace = Workspace::Export;
      }
      is_playing = false;
      break;
    case ActExportStart: {
      int ew = 1920, eh = 1080;
      export_dims(*this, &ew, &eh);
      export_w = ew;
      export_h = eh;
      export_frames_total = std::max(
          1, static_cast<int>(std::ceil(static_cast<float>(std::max(1, duration)) *
                                       static_cast<float>(std::max(1, fps)))));
      export_frames_done = 0;
      export_progress = 0.f;
      export_path.clear();
      export_abort.store(false);
      is_playing = false;
      if (!bridge()->ready || !bridge_export_begin(*this)) {
        export_state = static_cast<int>(ExportState::Failed);
        export_message = "Open a project before exporting.";
        break;
      }
      export_state = static_cast<int>(ExportState::Running);
      export_message = "Starting export...";
      export_request = true;
      break;
    }
    case ActExportCancel:
      if (export_state == static_cast<int>(ExportState::Running)) {
        export_abort.store(true);
        export_message = "Cancelling...";
      }
      break;
    case ActPlayToggle:
      if (is_playing)
        is_playing = false;
      else {
        if (current_time >= static_cast<float>(std::max(1, duration)) - 1e-4f) current_time = 0.f;
        is_playing = true;
      }
      break;
    case ActStepFrame: {
      is_playing = false;
      const float f = static_cast<float>(std::max(1, fps));
      const float dur = static_cast<float>(std::max(1, duration));
      current_time = std::max(0.f, std::min(dur, current_time + static_cast<float>(param) / f));
      break;
    }
    case ActLoopToggle:
      loop = !loop;
      break;
    case ActGraphProp:
      if (param >= 0 && param < static_cast<int>(Prop::Count)) {
        graph_prop = param;
        selected_key = -1;
      }
      break;
    case ActGraphMode:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          selected_key >= 0 && param >= 0 && param < 6) {
        auto& track = layers[static_cast<size_t>(selected_layer)]
                          .keys[static_cast<size_t>(graph_prop)];
        if (selected_key < static_cast<int>(track.size())) {
          bridge_push_undo(*this);
          track[static_cast<size_t>(selected_key)].interp = static_cast<Interp>(param);
        }
      }
      break;
    case ActGraphKey:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          graph_prop >= 0 && graph_prop < static_cast<int>(Prop::Count)) {
        const auto& track = layers[static_cast<size_t>(selected_layer)]
                                .keys[static_cast<size_t>(graph_prop)];
        if (param >= 0 && param < static_cast<int>(track.size())) {
          selected_key = param;
          seek(track[static_cast<size_t>(param)].time);
        }
      }
      break;
    case ActGraphAddKey:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          graph_prop >= 0 && graph_prop < static_cast<int>(Prop::Count)) {
        Layer& layer = layers[static_cast<size_t>(selected_layer)];
        auto& track = layer.keys[static_cast<size_t>(graph_prop)];
        const float t = std::clamp(current_time, layer.start, layer.start + layer.duration);
        bridge_push_undo(*this);
        const float v = eval_track(track, t, default_prop_value(graph_prop));
        const float tol = 0.5f / static_cast<float>(std::max(1, fps));
        int same = -1;
        for (int i = 0; i < static_cast<int>(track.size()); ++i)
          if (std::fabs(track[static_cast<size_t>(i)].time - t) <= tol) same = i;
        if (same >= 0) {
          track[static_cast<size_t>(same)].value = v;
          selected_key = same;
        } else {
          Keyframe k;
          k.time = t;
          k.value = v;
          k.interp = Interp::Bezier;
          auto it = track.begin();
          while (it != track.end() && it->time < t) ++it;
          selected_key = static_cast<int>(it - track.begin());
          track.insert(it, k);
        }
      }
      break;
    case ActGraphReverse:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          graph_prop >= 0 && graph_prop < static_cast<int>(Prop::Count)) {
        auto& track = layers[static_cast<size_t>(selected_layer)]
                          .keys[static_cast<size_t>(graph_prop)];
        bridge_push_undo(*this);
        std::vector<float> values;
        values.reserve(track.size());
        for (const Keyframe& k : track) values.push_back(k.value);
        std::reverse(values.begin(), values.end());
        for (size_t i = 0; i < track.size(); ++i) track[i].value = values[i];
      }
      break;
    case ActLayerSelect:
      if (param >= 0 && param < static_cast<int>(layers.size())) {
        selected_layer = param;
        selected_key = -1;
        text_focus = false;
        text_undo_pushed_ = false;
      }
      break;
    case ActLayerAdd:
      bridge_push_undo(*this);
      add_layer();
      break;
    case ActLayerDuplicate: {
      const int li = param >= 0 ? param : selected_layer;
      if (li >= 0 && li < static_cast<int>(layers.size())) bridge_push_undo(*this);
      duplicate_layer(li);
      break;
    }
    case ActLayerDelete: {
      const int li = param >= 0 ? param : selected_layer;
      if (li >= 0 && li < static_cast<int>(layers.size())) bridge_push_undo(*this);
      delete_layer(li, false);
      break;
    }
    case ActLayerRippleDelete: {
      const int li = param >= 0 ? param : selected_layer;
      if (li >= 0 && li < static_cast<int>(layers.size())) bridge_push_undo(*this);
      delete_layer(li, true);
      break;
    }
    case ActLayerSplit: {
      const int li = param >= 0 ? param : selected_layer;
      if (can_split_layer(li)) bridge_push_undo(*this);
      split_layer(li);
      break;
    }
    case ActTlSnap:
      tl_snap = !tl_snap;
      if (!tl_snap) tl_snap_active = false;
      break;
    case ActBeatAdd: {
      // Manual beat mark: tap the chip at the playhead to add a beat, tap it
      // again on the same frame to remove it.
      const float dur = static_cast<float>(std::max(1, duration));
      const float t = std::clamp(current_time, 0.f, dur);
      const float tol = 0.5f / static_cast<float>(std::max(1, fps));
      bridge_push_undo(*this);
      bool removed = false;
      for (size_t i = 0; i < beats.size(); ++i) {
        if (std::fabs(beats[i] - t) <= tol) {
          beats.erase(beats.begin() + static_cast<long>(i));
          removed = true;
          break;
        }
      }
      if (!removed) {
        beats.push_back(t);
        std::sort(beats.begin(), beats.end());
      }
      bridge_sync(*this);
      char bbuf[64];
      std::snprintf(bbuf, sizeof(bbuf), removed ? "Beat removed" : "Beat at %.2f s", t);
      bridge_notice = bbuf;
      break;
    }
    case ActBeatsAuto: {
      // Auto beat marks: analyse the selected audio layer only.
      const int ai = selected_layer;
      if (ai < 0 || ai >= static_cast<int>(layers.size()) ||
          layers[static_cast<size_t>(ai)].kind != 2 ||
          layers[static_cast<size_t>(ai)].media_path.empty()) {
        bridge_notice = "Select an audio layer to detect beats.";
        break;
      }
      BeatDetectResult res;
      const Error e = detect_beats_file(layers[static_cast<size_t>(ai)].media_path, &res);
      if (!e.ok() || res.beats.empty()) {
        bridge_notice = "No clear beat found in " + layers[static_cast<size_t>(ai)].name;
        break;
      }
      bridge_push_undo(*this);
      const float dur = static_cast<float>(std::max(1, duration));
      beats.clear();
      for (double b : res.beats) {
        const float bt = static_cast<float>(b);
        if (bt < -1e-3f || bt > dur + 1e-3f) continue;
        beats.push_back(std::clamp(bt, 0.f, dur));
      }
      std::sort(beats.begin(), beats.end());
      bridge_sync(*this);
      char abuf[96];
      std::snprintf(abuf, sizeof(abuf), "Marked %d beats at %.0f BPM", static_cast<int>(beats.size()),
                    res.bpm);
      bridge_notice = abuf;
      break;
    }
    case ActBeatPulse: {
      // Beat pulse: give the selected layer a scale pop on every beat mark
      // inside its clip. Replaces the Scale track so a second tap does not
      // stack keys on top of the first.
      if (selected_layer < 0 || selected_layer >= static_cast<int>(layers.size())) break;
      if (beats.empty()) break;
      Layer& l = layers[static_cast<size_t>(selected_layer)];
      const float s0 = l.start, s1 = l.start + l.duration;
      std::vector<Keyframe> track;
      auto add = [&](float tm, float v, Interp i) {
        tm = std::clamp(tm, s0, s1);
        for (Keyframe& k : track)
          if (std::fabs(k.time - tm) <= 1e-3f) { k.value = v; k.interp = i; return; }
        Keyframe k;
        k.time = tm;
        k.value = v;
        k.interp = i;
        track.push_back(k);
      };
      add(s0, 100.f, Interp::Linear);
      int n = 0;
      for (float b : beats) {
        if (b < s0 - 1e-3f || b > s1 - 1e-3f) continue;
        add(b, 100.f, Interp::EaseOut);
        add(b + 0.10f, 116.f, Interp::EaseIn);
        add(b + 0.30f, 100.f, Interp::Linear);
        ++n;
      }
      if (n == 0) {
        bridge_notice = "No beat marks inside this layer.";
        break;
      }
      add(s1, 100.f, Interp::Linear);
      std::sort(track.begin(), track.end(),
                [](const Keyframe& a, const Keyframe& b) { return a.time < b.time; });
      bridge_push_undo(*this);
      l.keys[static_cast<size_t>(Prop::Scale)] = std::move(track);
      selected_key = -1;
      graph_prop = static_cast<int>(Prop::Scale);
      bridge_sync(*this);
      char pbuf[96];
      std::snprintf(pbuf, sizeof(pbuf), "Pulse on %d beat%s", n, n == 1 ? "" : "s");
      bridge_notice = pbuf;
      break;
    }
    case ActExprMenu:
      expr_open = !expr_open;
      expr_focus = expr_open;
      expr_error.clear();
      if (expr_open && expr_text.empty()) expr_text = "100 + sin(time * 3) * 10";
      break;
    case ActExprClose:
      expr_open = false;
      expr_focus = false;
      expr_error.clear();
      break;
    case ActExprFocus:
      expr_focus = true;
      break;
    case ActExprRun:
      if (apply_graph_expression(expr_text)) {
        expr_open = false;
        expr_focus = false;
      }
      break;
    case ActLayerText:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size())) {
        if (!text_focus) text_undo_pushed_ = false;
        text_focus = true;
      }
      break;
    case ActInspectorToggle:
      inspector_open = !inspector_open;
      insp_drag_ = false;
      text_focus = false;
      text_undo_pushed_ = false;
      break;
    case ActInspectorReset:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size())) {
        bridge_push_undo(*this);
        Layer& rl = layers[static_cast<size_t>(selected_layer)];
        rl.crop_l = rl.crop_t = rl.crop_r = rl.crop_b = 0.f;
      }
      for (int p = 0; p < static_cast<int>(Prop::Count); ++p)
        set_prop_value(selected_layer, p, default_prop_value(p));
      break;
    case ActPropKey:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          param >= 0 && param < static_cast<int>(Prop::Count))
        bridge_push_undo(*this);
      toggle_prop_key(selected_layer, param);
      break;
    case ActFxAddMenu:
      fx_add_menu = !fx_add_menu;
      break;
    case ActFxAddMenuClose:
      fx_add_menu = false;
      break;
    case ActFxAdd:
      if (param >= 0 && param < effect_def_count()) {
        bridge_push_undo(*this);
        fx_add(param);
        fx_add_menu = false;
      }
      break;
    case ActFxToggle:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          param >= 0 && param < static_cast<int>(layers[selected_layer].effects.size()))
        bridge_push_undo(*this);
      fx_toggle(param);
      break;
    case ActFxRemove:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          param >= 0 && param < static_cast<int>(layers[selected_layer].effects.size()))
        bridge_push_undo(*this);
      fx_remove(param);
      break;
    case ActFxMove:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          param >= 0 && (param / 2) < static_cast<int>(layers[selected_layer].effects.size()))
        bridge_push_undo(*this);
      fx_move(param / 2, (param % 2) == 0 ? -1 : 1);
      break;
    case ActFxClear:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size()) &&
          !layers[selected_layer].effects.empty())
        bridge_push_undo(*this);
      fx_clear();
      break;
    case ActClipMenuClose:
      close_clip_menu();
      break;
    case ActNodeSelect:
      if (param >= 0 && param < static_cast<int>(nodes.size())) {
        selected_node = param;
        node_notice.clear();
      }
      break;
    case ActNodeAddMenu:
      node_add_menu = !node_add_menu;
      break;
    case ActNodeAddMenuClose:
      node_add_menu = false;
      break;
    case ActNodeAdd:
      if (param >= 0 && param < static_cast<int>(NodeCategory::Count)) {
        bridge_push_undo(*this);
        node_add(static_cast<NodeCategory>(param));
        node_add_menu = false;
      }
      break;
    case ActNodeBypass:
      bridge_push_undo(*this);
      node_toggle_bypass(param >= 0 ? param : selected_node);
      break;
    case ActNodeDelete:
      bridge_push_undo(*this);
      node_delete(param >= 0 ? param : selected_node);
      break;
    case ActNodeAutoLayout:
      bridge_push_undo(*this);
      node_auto_layout();
      break;
    case ActNodeOut:
      node_notice.clear();
      node_link_from = (node_link_from == param) ? -1 : param;
      break;
    case ActNodeIn:
      bridge_push_undo(*this);
      if (node_link_from >= 0)
        node_connect(node_link_from, param / 4, param % 4);
      else
        node_disconnect_input(param / 4, param % 4);
      break;
    case ActNodeUnlink:
      bridge_push_undo(*this);
      node_remove_edge(param);
      break;
    case ActNodeBlend:
      if (selected_node >= 0 && selected_node < static_cast<int>(nodes.size())) {
        bridge_push_undo(*this);
        GraphNode& n = nodes[static_cast<size_t>(selected_node)];
        n.blend = (n.blend + 1) % 4;
      }
      break;
    case ActShading:
      if (shading_mode != std::clamp(param, 0, 3)) bridge_push_undo(*this);
      shading_mode = std::clamp(param, 0, 3);
      break;
    case ActStageReset:
      if (orbit_yaw != 28.f || orbit_pitch != 18.f || camera_fov != 45)
        bridge_push_undo(*this);
      orbit_yaw = 28.f;
      orbit_pitch = 18.f;
      camera_fov = 45;
      break;
    case ActGeomCycle:
      if (selected_layer >= 0 && selected_layer < static_cast<int>(layers.size())) {
        bridge_push_undo(*this);
        Layer& l = layers[static_cast<size_t>(selected_layer)];
        // Imported mesh layers also cycle back to the mesh after the five
        // built-in shapes.
        l.geometry = (l.geometry + 1) % (l.mesh_path.empty() ? 5 : 6);
      }
      break;
    case ActScopeMode:
      scope_mode = std::clamp(param, 0, 3);
      break;
    case ActGradeReset:
      bridge_push_undo(*this);
      grade = ColorGrade();
      bridge_sync_grade(*this);
      break;
    case ActLutCycle:
      bridge_push_undo(*this);
      grade.lut = (grade.lut + 1) % look_lut_count();
      bridge_sync_grade(*this);
      break;
    case ActAudioTone:
      bridge_push_undo(*this);
      audio_tone = !audio_tone;
      break;
    case ActAudioSolo:
      if (param >= 0 && param < static_cast<int>(layers.size())) {
        bridge_push_undo(*this);
        layers[static_cast<size_t>(param)].solo = !layers[static_cast<size_t>(param)].solo;
      }
      break;
    case ActAudioMute:
      if (param >= 0 && param < static_cast<int>(layers.size())) {
        bridge_push_undo(*this);
        layers[static_cast<size_t>(param)].muted = !layers[static_cast<size_t>(param)].muted;
      }
      break;
    case ActAudioSplit:
      bridge_split_vocals(*this, param);
      break;
    case ActScriptSurface:
      script_surface = std::clamp(param, 0, 1);
      script_focus = false;
      term_focus = false;
      break;
    case ActScriptPreset:
      script_preset = (script_preset + 1) % script_preset_count();
      script_code = script_preset_code(script_preset);
      script_error.clear();
      break;
    case ActScriptReset:
      script_code = script_preset_code(script_preset);
      script_error.clear();
      break;
    case ActScriptRun:
      // The cinema preset edits the grade, so it is an undoable project edit.
      if (script_preset == 2) {
        bridge_push_undo(*this);
        run_script();
        bridge_sync_grade(*this);
      } else {
        run_script();
      }
      break;
    case ActScriptFocus:
      script_focus = true;
      term_focus = false;
      break;
    case ActTerminalFocus:
      term_focus = true;
      script_focus = false;
      break;
    case ActTerminalRun:
      run_terminal_command(term_input);
      term_input.clear();
      break;
    case ActTerminalClear:
      term_entries.clear();
      break;
    case ActBackHome:
      screen = Screen::Home;
      sheet = Sheet::None;
      is_playing = false;
      page_scroll = 0.f;
      fx_add_menu = false;
      text_focus = false;
      text_undo_pushed_ = false;
      expr_open = false;
      expr_focus = false;
      break;
    case ActUndo:
      undo();
      break;
    case ActRedo:
      redo();
      break;
    case ActSave:
      save_project();
      break;
    case ActHomeOpen:
      if (!open_path.empty()) {
        const std::string path = open_path;
        open_project(path);
      } else {
        pick_request = Pick::Open;
        bridge_notice = "Open needs a project path from the file picker.";
      }
      break;
    case ActHomeImport:
      if (!open_path.empty()) {
        const std::string path = open_path;
        import_file(path);
      } else {
        pick_request = Pick::Import;
        bridge_notice = "Import needs a file path from the file picker.";
        needs_frame = true;
      }
      break;
    case ActHomeSearch:
    case ActNone:
    default:
      // Platform hooks (file picker, media import, search) arrive with the
      // Android shell; nothing to do in the portable core yet.
      break;
  }
  needs_frame = true;
}

}  // namespace ui
}  // namespace ms
