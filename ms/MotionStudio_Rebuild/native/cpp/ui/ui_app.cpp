#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>

namespace ms {
namespace ui {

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
  };
  return v;
}

App::App() { project_title = "Title Reveal"; seed_layers(*this); }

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
  if (!insp_drag_ || insp_drag_prop_ < 0 || insp_drag_prop_ >= static_cast<int>(Prop::Count)) return;
  if (insp_slider_rect.w <= 0.f) return;
  if (selected_layer < 0 || selected_layer >= static_cast<int>(layers.size())) return;
  const float frac = std::clamp((x - insp_slider_rect.x) / insp_slider_rect.w, 0.f, 1.f);
  float lo = 0.f, hi = 100.f;
  prop_range(insp_drag_prop_, lo, hi);
  const float v = std::round(lo + frac * (hi - lo));
  set_prop_value(selected_layer, insp_drag_prop_, v);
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
      y < insp_slider_rect.y + 5.f * insp_row_h && x >= insp_slider_rect.x - 10.f &&
      x <= insp_slider_rect.right() + 10.f && selected_layer >= 0 &&
      selected_layer < static_cast<int>(layers.size())) {
    const int row = static_cast<int>((y - insp_slider_rect.y) / std::max(1.f, insp_row_h));
    if (row >= 0 && row < static_cast<int>(Prop::Count)) {
      insp_drag_ = true;
      insp_drag_prop_ = row;
      pressed_action_ = pressed_param_ = -1;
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
  if (insp_drag_) {
    insp_drag_ = false;
    insp_drag_prop_ = -1;
    needs_frame = true;
    return true;
  }
  if (tl_drag_) {
    tl_drag_ = false;
    tl_drag_mode_ = 0;
    tl_drag_layer_ = -1;
    tl_drag_moved_ = false;
    tl_press_pending_ = false;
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
    }
    if (!tl_drag_moved_) return true;
    const float fps_f = static_cast<float>(std::max(1, fps));
    const float dur = static_cast<float>(std::max(1, duration));
    const float min_len = std::max(0.1f, 2.f / fps_f);
    if (tl_drag_mode_ == 1) {
      seek(std::clamp((x - tl_origin_x) / std::max(1e-3f, tl_pps), 0.f, dur));
    } else if (tl_drag_mode_ >= 2 && tl_drag_layer_ >= 0 &&
               tl_drag_layer_ < static_cast<int>(layers.size()) && tl_pps > 0.f) {
      Layer& layer = layers[static_cast<size_t>(tl_drag_layer_)];
      const float dt = dx / tl_pps;
      const float end = tl_orig_start_ + tl_orig_dur_;
      auto snap = [&](float t) { return std::round(t * fps_f) / fps_f; };
      if (tl_drag_mode_ == 2) {
        const float max_start = std::max(0.f, dur - tl_orig_dur_);
        layer.start = std::clamp(snap(tl_orig_start_ + dt), 0.f, max_start);
        layer.duration = tl_orig_dur_;
      } else if (tl_drag_mode_ == 3) {
        const float ns = std::clamp(snap(tl_orig_start_ + dt), 0.f,
                                    std::max(0.f, end - min_len));
        layer.start = ns;
        layer.duration = std::max(min_len, end - ns);
      } else if (tl_drag_mode_ == 4) {
        const float ne = std::clamp(snap(end + dt), tl_orig_start_ + min_len, dur);
        layer.start = tl_orig_start_;
        layer.duration = std::max(min_len, ne - tl_orig_start_);
      }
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
  if (sheet != Sheet::NewProject) return;
  for (unsigned char ch : utf8)
    if (ch >= 0x20 && ch != 0x7F && project_name.size() < 64) project_name.push_back(static_cast<char>(ch));
  name_error_ = false;
  needs_frame = true;
}

void App::key_backspace() {
  if (sheet != Sheet::NewProject || project_name.empty()) return;
  size_t i = project_name.size() - 1;
  while (i > 0 && (static_cast<unsigned char>(project_name[i]) & 0xC0) == 0x80) --i;
  project_name.erase(i);
  needs_frame = true;
}

void App::key_escape() {
  if (sheet != Sheet::None) {
    sheet = Sheet::None;
    needs_frame = true;
  } else if (screen == Screen::Editor && clip_menu_layer >= 0) {
    close_clip_menu();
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
    case ActTemplate: {
      const auto& tpls = starter_templates();
      if (param >= 0 && param < static_cast<int>(tpls.size())) {
        template_id = tpls[param].id;
        project_title = tpls[param].title;
        if (template_id == "vertical-story")
          duration = 10;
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
          selected_key >= 0 && param >= 0 && param < 5) {
        auto& track = layers[static_cast<size_t>(selected_layer)]
                          .keys[static_cast<size_t>(graph_prop)];
        if (selected_key < static_cast<int>(track.size()))
          track[static_cast<size_t>(selected_key)].interp = static_cast<Interp>(param);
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
      }
      break;
    case ActLayerDuplicate:
      duplicate_layer(param >= 0 ? param : selected_layer);
      break;
    case ActLayerDelete:
      delete_layer(param >= 0 ? param : selected_layer, false);
      break;
    case ActLayerRippleDelete:
      delete_layer(param >= 0 ? param : selected_layer, true);
      break;
    case ActLayerSplit:
      split_layer(param >= 0 ? param : selected_layer);
      break;
    case ActInspectorToggle:
      inspector_open = !inspector_open;
      insp_drag_ = false;
      break;
    case ActInspectorReset:
      for (int p = 0; p < static_cast<int>(Prop::Count); ++p)
        set_prop_value(selected_layer, p, default_prop_value(p));
      break;
    case ActPropKey:
      toggle_prop_key(selected_layer, param);
      break;
    case ActClipMenuClose:
      close_clip_menu();
      break;
    case ActBackHome:
      screen = Screen::Home;
      sheet = Sheet::None;
      is_playing = false;
      break;
    case ActHomeOpen:
    case ActHomeImport:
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
