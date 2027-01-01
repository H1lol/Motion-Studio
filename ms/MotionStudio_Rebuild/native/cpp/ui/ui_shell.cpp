#include "ms_ui_shell.hpp"
#include "ui_bridge.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace ms {
namespace ui {

void shell_set_asset_dirs(const std::string& ui_fonts, const std::string& text_fonts,
                          const std::string& looks) {
  set_ui_font_dir(ui_fonts);
  set_ui_engine_dirs(text_fonts, looks);
}

void shell_resize(Shell& s, int w_px, int h_px, float density) {
  if (w_px <= 0 || h_px <= 0) return;
  if (!(density > 0.1f) || !std::isfinite(density)) density = 1.f;
  s.view_w = w_px;
  s.view_h = h_px;
  s.density = density;
  s.dp_w = static_cast<float>(w_px) / density;
  s.dp_h = static_cast<float>(h_px) / density;
  // The frame is rasterised at the device density while that stays inside the
  // pixel budget; a denser screen gets a smaller frame that GL scales up.
  const float dp_area = std::max(1.f, s.dp_w * s.dp_h);
  const float cap = std::sqrt(static_cast<float>(kShellMaxPixels) / dp_area);
  s.render_scale = std::max(1.f, std::min(density, cap));
  s.app.needs_frame = true;
  s.app.ws_show_active = true;
  s.timeline_sent.clear();
}

bool shell_pointer_down(Shell& s, float x_px, float y_px) {
  return s.app.pointer_down(x_px / s.density, y_px / s.density);
}

bool shell_pointer_move(Shell& s, float x_px, float y_px) {
  return s.app.pointer_move(x_px / s.density, y_px / s.density);
}

bool shell_pointer_up(Shell& s, float x_px, float y_px) {
  return s.app.pointer_up(x_px / s.density, y_px / s.density);
}

void shell_text(Shell& s, const std::string& utf8) { s.app.type_text(utf8); }

bool shell_key(Shell& s, int key) {
  if (key == 0) {
    s.app.key_backspace();
    return true;
  }
  if (key == 1) {
    s.app.type_text("\n");
    return true;
  }
  if (key == 2) {
    // Escape / back is handled unless the app is already on Home with no sheet.
    const bool was_home = s.app.screen == Screen::Home && s.app.sheet == Sheet::None;
    s.app.key_escape();
    return !was_home;
  }
  return false;
}

bool shell_animating(const Shell& s) {
  return s.app.animating() || s.app.export_state == static_cast<int>(ExportState::Running);
}

bool shell_tick(Shell& s, double dt_seconds) {
  const float dt = static_cast<float>(std::clamp(dt_seconds, 0.0, 0.25));
  if (dt > 0.f) s.app.tick(dt);
  return shell_animating(s);
}

bool shell_render(Shell& s) {
  if (s.dp_w <= 0.f || s.dp_h <= 0.f) return false;
  if (!s.app.needs_frame && s.rendered && s.frame.valid()) return false;
  s.list.clear();
  s.app.layout(s.list, s.dp_w, s.dp_h);
  const int fw = std::max(1, static_cast<int>(std::lround(s.dp_w * s.render_scale)));
  const int fh = std::max(1, static_cast<int>(std::lround(s.dp_h * s.render_scale)));
  if (!s.frame.allocate(fw, fh, PixelFormat::RGBA8)) return false;
  s.frame.clear(0.f, 0.f, 0.f, 1.f);
  DrawList scaled;
  scale_draw_list(s.list, s.render_scale, scaled);
  render_software(scaled, s.frame);
  s.frame_w = fw;
  s.frame_h = fh;
  s.rendered = true;
  return true;
}

bool shell_save_file(Shell& s, const std::string& path) {
  s.app.pick_request = Pick::None;
  if (path.empty()) {
    s.app.bridge_notice = "No file picked.";
    s.app.needs_frame = true;
    return false;
  }
  return s.app.save_project(path);
}

bool shell_pick_result(Shell& s, const std::string& path) {
  App& a = s.app;
  const Pick req = a.pick_request;
  a.pick_request = Pick::None;
  if (path.empty()) {
    a.bridge_notice = "No file picked.";
    a.needs_frame = true;
    return false;
  }
  if (req == Pick::Save) return shell_save_file(s, path);
  bool ok = false;
  a.open_path = path;
  if (req == Pick::Import) {
    if (a.screen == Screen::Home) {
      a.dispatch(ActHomeImport);
      ok = a.open_path.empty();
    } else {
      ok = a.import_file(path);
    }
  } else {
    if (a.screen == Screen::Home) {
      a.dispatch(ActHomeOpen);
      ok = a.open_path.empty();
    } else {
      ok = a.open_project(path);
    }
  }
  // A failed open keeps the path out of the next tap, like a successful one.
  a.open_path.clear();
  return ok;
}

int shell_pick_request(const Shell& s) { return static_cast<int>(s.app.pick_request); }

bool shell_take_save(Shell& s, std::string* path) {
  if (!s.app.save_done) return false;
  if (path) *path = s.app.save_done_path;
  s.app.save_done = false;
  s.app.save_done_path.clear();
  return true;
}

bool shell_wants_keyboard(const Shell& s) {
  const App& a = s.app;
  if (a.sheet == Sheet::NewProject) return a.name_focused();
  return a.screen == Screen::Editor && a.sheet == Sheet::None &&
         a.workspace == Workspace::Script && (a.script_focus || a.term_focus);
}

bool shell_take_export_request(Shell& s, ExportRequest* req) {
  App& a = s.app;
  if (!a.export_request) return false;
  a.export_request = false;
  if (req) {
    req->name = a.project_title;
    req->width = a.export_w;
    req->height = a.export_h;
    req->fps = std::max(1, a.fps);
    req->frames = std::max(1, a.export_frames_total);
    bridge_export_audio_info(a, &req->audio_rate, &req->audio_channels, &req->audio_frames);
  }
  return true;
}

int shell_export_frame(Shell& s, int frame, void* rgba, size_t bytes) {
  App& a = s.app;
  if (a.export_state != static_cast<int>(ExportState::Running)) return 1;
  if (a.export_abort.load()) return 2;
  if (!bridge_export_frame(a, frame, rgba, bytes)) return 1;
  return a.export_abort.load() ? 2 : 0;
}

int shell_export_audio(Shell& s, long long start, int frames, void* pcm, size_t bytes) {
  App& a = s.app;
  if (a.export_state != static_cast<int>(ExportState::Running)) return 1;
  if (a.export_abort.load()) return 2;
  if (frames <= 0 || pcm == nullptr || bytes < static_cast<size_t>(frames) * 4) return 1;
  if (!bridge_export_audio(a, start, frames, static_cast<int16_t*>(pcm))) return 1;
  return a.export_abort.load() ? 2 : 0;
}

void shell_export_status(Shell& s, int done_frames, bool finished, int result,
                         const std::string& path, const std::string& message) {
  App& a = s.app;
  if (a.export_state != static_cast<int>(ExportState::Running)) return;
  const int total = std::max(1, a.export_frames_total);
  a.export_frames_done = std::clamp(done_frames, 0, total);
  a.export_progress = static_cast<float>(a.export_frames_done) / static_cast<float>(total);
  if (!finished) {
    a.needs_frame = true;
    return;
  }
  if (result == 0) {
    a.export_state = static_cast<int>(ExportState::Done);
    a.export_progress = 1.f;
    a.export_frames_done = total;
    a.export_path = path;
    a.export_message = message.empty() ? std::string("Export complete.") : message;
  } else if (result == 2) {
    a.export_state = static_cast<int>(ExportState::Cancelled);
    a.export_message = message.empty() ? std::string("Export cancelled.") : message;
  } else {
    a.export_state = static_cast<int>(ExportState::Failed);
    a.export_message = message.empty() ? std::string("Export failed.") : message;
  }
  a.export_abort.store(false);
  bridge_export_end(a);
  a.needs_frame = true;
}


bool shell_timeline_state(Shell& s, std::string* out) {
  App& a = s.app;
  bridge_timeline_ensure_uids(a);
  const bool visible = a.screen == Screen::Editor && a.sheet == Sheet::None &&
                       a.workspace == Workspace::Edit && !a.inspector_open &&
                       a.compose_dock_rect.h > 0.f;
  auto px = [&](float v) {
    return std::to_string(static_cast<int>(std::lround(v * s.density)));
  };
  const Rect& d = a.compose_dock_rect;
  const int fps = std::max(1, a.fps);
  std::string st;
  st.reserve(320 + a.layers.size() * 64);
  st += "visible=" + std::to_string(visible ? 1 : 0) + "\n";
  st += "dock=" + px(d.x) + ";" + px(d.y) + ";" + px(d.w) + ";" + px(d.h) + "\n";
  st += "fps=" + std::to_string(fps) + "\n";
  st += "total=" +
        std::to_string(static_cast<int>(std::lround(static_cast<float>(std::max(0, a.duration)) * 1000.f))) + "\n";
  st += "frame=" +
        std::to_string(static_cast<int>(std::lround(std::max(0.f, a.current_time) *
                                                     static_cast<float>(fps)))) + "\n";
  st += "playing=" + std::to_string(a.is_playing ? 1 : 0) + "\n";
  uint64_t sel = 0;
  if (a.selected_layer >= 0 && a.selected_layer < static_cast<int>(a.layers.size()))
    sel = a.layers[static_cast<size_t>(a.selected_layer)].uid;
  st += "selected=" + std::to_string(sel) + "\n";
  for (const Layer& l : a.layers)
    st += "layer=" + bridge_timeline_layer_line(l) + "\n";
  if (st == s.timeline_sent) return false;
  s.timeline_sent = st;
  if (out) *out = st;
  return true;
}

void shell_timeline_seek(Shell& s, int frame) {
  App& a = s.app;
  a.seek(static_cast<float>(frame) / static_cast<float>(std::max(1, a.fps)));
}

void shell_timeline_select(Shell& s, long long uid) {
  App& a = s.app;
  if (uid == 0) {
    // The Compose timeline cleared the selection.
    if (a.selected_layer != -1 || a.selected_key != -1) {
      a.selected_layer = -1;
      a.selected_key = -1;
      a.needs_frame = true;
    }
    return;
  }
  bridge_timeline_ensure_uids(a);
  for (int i = 0; i < static_cast<int>(a.layers.size()); ++i) {
    if (a.layers[static_cast<size_t>(i)].uid == static_cast<uint64_t>(uid)) {
      a.selected_layer = i;
      a.selected_key = -1;
      a.needs_frame = true;
      return;
    }
  }
}

void shell_timeline_play(Shell& s, bool playing) {
  App& a = s.app;
  a.is_playing = playing;
  if (playing && a.current_time >= static_cast<float>(std::max(1, a.duration)))
    a.current_time = 0.f;
  a.needs_frame = true;
}

void shell_timeline_edit(Shell& s, const std::string& payload) {
  bridge_timeline_edit(s.app, payload);
}

void shell_timeline_op(Shell& s, const std::string& op, long long uid) {
  bridge_timeline_op(s.app, op, uid);
}

void scale_draw_list(const DrawList& in, float s, DrawList& out) {
  out.clear();
  if (s == 1.f) {
    out.cmds = in.cmds;
    return;
  }
  out.cmds.reserve(in.cmds.size());
  for (const DrawCmd& c : in.cmds) {
    DrawCmd d = c;
    d.rect = {c.rect.x * s, c.rect.y * s, c.rect.w * s, c.rect.h * s};
    d.radius = c.radius * s;
    d.stroke = c.stroke * s;
    d.ax = c.ax * s;
    d.ay = c.ay * s;
    d.bx = c.bx * s;
    d.by = c.by * s;
    d.size = c.size * s;
    d.tracking = c.tracking * s;
    d.box_width = c.box_width * s;
    out.cmds.push_back(std::move(d));
  }
}

}  // namespace ui
}  // namespace ms
