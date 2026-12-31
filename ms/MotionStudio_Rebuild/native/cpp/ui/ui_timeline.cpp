#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace ms {
namespace ui {

// Timeline dock and graph editor dock for the phone editor.
//
// Timeline (Edit and Compositing workspaces): layer label column, time ruler
// with a draggable playhead bubble, one row per layer with a clip block, and
// keyframe dots on the clips. The ruler scrubs the playhead; a clip can be
// dragged to move it or trimmed at either end. The Curves chip opens the
// graph editor. Gesture handling lives in ui_app.cpp and reads the geometry
// stored on App by layout_timeline().
//
// Graph editor (Animation workspace): property chips with key counts,
// interpolation chips for the selected keyframe, a curve plot with the
// playhead, keyframe points and value labels, plus + Key, Reverse and
// Timeline chips in the header.

// ---------------------------------------------------------------- helpers ---

std::string format_timecode(float seconds, int fps) {
  const int safe_fps = std::max(1, fps);
  const float clamped = std::max(0.f, seconds);
  const int total_frames = static_cast<int>(std::floor(clamped * safe_fps + 1e-5f));
  const int frames = total_frames % safe_fps;
  const int total_seconds = total_frames / safe_fps;
  const int secs = total_seconds % 60;
  const int mins = (total_seconds / 60) % 60;
  const int hours = (total_seconds / 3600) % 100;
  char buf[40];
  std::snprintf(buf, sizeof(buf), "%02d:%02d:%02d:%02d", hours, mins, secs, frames);
  return buf;
}

namespace {

const float kTickSteps[] = {0.05f, 0.1f, 0.2f, 0.25f, 0.5f, 1.f,   2.f,   5.f,
                            10.f,  15.f, 30.f, 60.f, 120.f, 300.f};

float choose_tick_step(float pps, float min_px) {
  for (float s : kTickSteps)
    if (s * pps >= min_px) return s;
  return kTickSteps[13];
}

std::string ruler_label(float seconds, float step) {
  const float safe = std::max(0.f, seconds);
  char buf[32];
  if (step < 1.f) {
    std::snprintf(buf, sizeof(buf), step < 0.25f ? "%.2fs" : "%.1fs", safe);
    return buf;
  }
  const int total = static_cast<int>(std::lround(safe));
  const int mins = total / 60;
  const int secs = total % 60;
  if (mins > 0) std::snprintf(buf, sizeof(buf), "%d:%02d", mins, secs);
  else std::snprintf(buf, sizeof(buf), "%ds", secs);
  return buf;
}

// Normalised ease curve inside one keyframe segment.
float ease_t(Interp mode, float u) {
  switch (mode) {
    case Interp::Linear:
      return u;
    case Interp::EaseIn:
      return u * u;
    case Interp::EaseOut:
      return 1.f - (1.f - u) * (1.f - u);
    case Interp::Bezier:
      return u * u * (3.f - 2.f * u);
    case Interp::EaseInOut:
      return u < 0.5f ? 2.f * u * u : 1.f - 2.f * (1.f - u) * (1.f - u);
    case Interp::Hold:
      return 0.f;
  }
  return u;
}

float eval_segment(const Keyframe& a, const Keyframe& b, float t) {
  if (a.interp == Interp::Hold) return a.value;
  const float span = std::max(1e-4f, b.time - a.time);
  const float u = std::clamp((t - a.time) / span, 0.f, 1.f);
  return a.value + (b.value - a.value) * ease_t(a.interp, u);
}

void add_key(Layer& layer, Prop prop, float time, float value, Interp interp) {
  auto& track = layer.keys[static_cast<size_t>(prop)];
  Keyframe k;
  k.time = time;
  k.value = value;
  k.interp = interp;
  track.push_back(k);
  std::sort(track.begin(), track.end(),
            [](const Keyframe& a, const Keyframe& b) { return a.time < b.time; });
}

Layer make_layer(const char* name, float start, float length, uint32_t tag) {
  Layer l;
  l.name = name;
  l.start = std::max(0.f, start);
  l.duration = std::max(0.2f, length);
  l.tag = tag;
  return l;
}

bool layer_has_keys(const Layer& layer) {
  for (const auto& track : layer.keys)
    if (!track.empty()) return true;
  return false;
}

}  // namespace

float eval_track(const std::vector<Keyframe>& track, float t, float fallback) {
  if (track.empty()) return fallback;
  if (t <= track.front().time) return track.front().value;
  if (t >= track.back().time) return track.back().value;
  for (size_t i = 0; i + 1 < track.size(); ++i) {
    const Keyframe& a = track[i];
    const Keyframe& b = track[i + 1];
    if (t < b.time || i + 2 == track.size()) {
      if (t <= a.time) return a.value;
      return eval_segment(a, b, t);
    }
  }
  return track.back().value;
}

// ------------------------------------------------------------------- seed ---

void seed_layers(App& app) {
  app.layers.clear();
  app.selected_layer = 0;
  app.selected_key = -1;
  app.graph_prop = static_cast<int>(Prop::Y);

  const float dur = static_cast<float>(std::max(1, app.duration));
  const std::string& id = app.template_id;

  if (id == "title-reveal") {
    Layer title = make_layer("Title", dur * 0.04f, std::min(4.6f, dur * 0.96f), 0x6f6cc4);
    const float s = title.start, e = s + title.duration;
    add_key(title, Prop::Y, s, 60.f, Interp::EaseOut);
    add_key(title, Prop::Y, s + 0.9f, 0.f, Interp::Bezier);
    add_key(title, Prop::Y, e, 0.f, Interp::Hold);
    add_key(title, Prop::Opacity, s, 0.f, Interp::Linear);
    add_key(title, Prop::Opacity, s + 0.5f, 100.f, Interp::Bezier);
    add_key(title, Prop::Opacity, e - 0.5f, 100.f, Interp::EaseIn);
    add_key(title, Prop::Opacity, e, 0.f, Interp::Hold);
    add_key(title, Prop::Scale, s, 92.f, Interp::EaseOut);
    add_key(title, Prop::Scale, s + 0.8f, 100.f, Interp::Bezier);

    Layer line = make_layer("Accent Line", 0.4f, std::min(2.4f, std::max(0.6f, dur - 0.8f)),
                            0x2f7d90);
    add_key(line, Prop::Scale, line.start, 8.f, Interp::EaseOut);
    add_key(line, Prop::Scale, line.start + std::min(0.9f, line.duration * 0.8f), 100.f,
            Interp::Bezier);

    Layer bg = make_layer("Background", 0.f, dur, 0x2f7d5a);
    app.layers = {title, line, bg};
  } else if (id == "lower-third") {
    Layer name = make_layer("Name", 0.4f, std::min(4.2f, std::max(0.8f, dur - 0.8f)), 0x6f6cc4);
    const float s = name.start, e = s + name.duration;
    add_key(name, Prop::X, s, 42.f, Interp::EaseOut);
    add_key(name, Prop::X, s + 0.55f, 0.f, Interp::Bezier);
    add_key(name, Prop::Y, s, 24.f, Interp::EaseOut);
    add_key(name, Prop::Y, s + 0.55f, 0.f, Interp::Bezier);
    add_key(name, Prop::Opacity, s, 0.f, Interp::Linear);
    add_key(name, Prop::Opacity, s + 0.4f, 100.f, Interp::Bezier);
    add_key(name, Prop::Opacity, e - 0.4f, 100.f, Interp::EaseIn);
    add_key(name, Prop::Opacity, e, 0.f, Interp::Hold);

    Layer role = make_layer("Role", 0.7f, std::min(3.6f, std::max(0.8f, dur - 1.0f)), 0x9c5a78);
    add_key(role, Prop::X, role.start, 42.f, Interp::EaseOut);
    add_key(role, Prop::X, role.start + 0.6f, 0.f, Interp::Bezier);
    add_key(role, Prop::Opacity, role.start, 0.f, Interp::Linear);
    add_key(role, Prop::Opacity, role.start + 0.5f, 100.f, Interp::Bezier);
    add_key(role, Prop::Opacity, role.start + role.duration, 0.f, Interp::Hold);

    Layer bg = make_layer("Background", 0.f, dur, 0x5566a8);
    app.layers = {name, role, bg};
  } else if (id == "end-card") {
    Layer ring = make_layer("Ring", 0.3f, std::min(3.9f, std::max(0.8f, dur - 0.5f)), 0x6f6cc4);
    const float s = ring.start, e = s + ring.duration;
    add_key(ring, Prop::Scale, s, 70.f, Interp::EaseOut);
    add_key(ring, Prop::Scale, s + 0.7f, 100.f, Interp::Bezier);
    add_key(ring, Prop::Opacity, s, 0.f, Interp::Linear);
    add_key(ring, Prop::Opacity, s + 0.4f, 100.f, Interp::Bezier);
    add_key(ring, Prop::Opacity, e - 0.4f, 100.f, Interp::EaseIn);
    add_key(ring, Prop::Opacity, e, 0.f, Interp::Hold);

    Layer handle = make_layer("Handle", 0.8f, std::min(3.f, std::max(0.6f, dur - 1.0f)), 0x2f7d90);
    add_key(handle, Prop::Y, handle.start, 26.f, Interp::EaseOut);
    add_key(handle, Prop::Y, handle.start + 0.5f, 0.f, Interp::Bezier);

    Layer bg = make_layer("Background", 0.f, dur, 0x5566a8);
    app.layers = {ring, handle, bg};
  } else if (id == "vertical-story") {
    Layer hook = make_layer("Hook Text", 0.3f, std::min(4.2f, std::max(0.8f, dur - 0.5f)),
                            0x6f6cc4);
    const float s = hook.start, e = s + hook.duration;
    add_key(hook, Prop::Y, s, 48.f, Interp::EaseOut);
    add_key(hook, Prop::Y, s + 0.8f, 0.f, Interp::Bezier);
    add_key(hook, Prop::Y, e, 0.f, Interp::Hold);
    add_key(hook, Prop::Opacity, s, 0.f, Interp::Linear);
    add_key(hook, Prop::Opacity, s + 0.45f, 100.f, Interp::Bezier);
    add_key(hook, Prop::Opacity, e - 0.45f, 100.f, Interp::EaseIn);
    add_key(hook, Prop::Opacity, e, 0.f, Interp::Hold);
    add_key(hook, Prop::Scale, s, 94.f, Interp::EaseOut);
    add_key(hook, Prop::Scale, s + 0.7f, 100.f, Interp::Bezier);

    Layer cta = make_layer("CTA Button", std::min(6.f, dur * 0.6f), 3.2f, 0xa2653a);
    add_key(cta, Prop::Scale, cta.start, 88.f, Interp::EaseOut);
    add_key(cta, Prop::Scale, cta.start + 0.5f, 100.f, Interp::Bezier);
    add_key(cta, Prop::Opacity, cta.start, 0.f, Interp::Linear);
    add_key(cta, Prop::Opacity, cta.start + 0.4f, 100.f, Interp::EaseOut);

    Layer bg = make_layer("Background", 0.f, dur, 0x2f7d5a);
    app.layers = {hook, cta, bg};
  } else if (id == "beat-drop") {
    Layer title = make_layer("Drop Title", 0.25f, std::min(5.2f, dur * 0.9f), 0x8b7cff);
    const float s = title.start, e = s + title.duration;
    add_key(title, Prop::Opacity, s, 0.f, Interp::Linear);
    add_key(title, Prop::Opacity, s + 0.3f, 100.f, Interp::Bezier);
    add_key(title, Prop::Opacity, e - 0.4f, 100.f, Interp::EaseIn);
    add_key(title, Prop::Opacity, e, 0.f, Interp::Hold);
    add_key(title, Prop::Y, s, 40.f, Interp::EaseOut);
    add_key(title, Prop::Y, s + 0.6f, 0.f, Interp::EaseInOut);
    add_key(title, Prop::Scale, s, 100.f, Interp::Linear);
    for (float b = 0.5f; b < static_cast<float>(std::max(1, app.duration)); b += 0.5f) {
      if (b < s - 1e-3f || b > e - 1e-3f) continue;
      add_key(title, Prop::Scale, b, 100.f, Interp::EaseOut);
      add_key(title, Prop::Scale, b + 0.10f, 118.f, Interp::EaseIn);
      add_key(title, Prop::Scale, b + 0.30f, 100.f, Interp::Linear);
    }
    add_key(title, Prop::Scale, e, 100.f, Interp::Linear);

    Layer bar = make_layer("Beat Bar", 0.5f, std::min(4.5f, std::max(0.8f, dur - 1.f)), 0x2fa8e0);
    const float bs = bar.start, be = bs + bar.duration;
    add_key(bar, Prop::Scale, bs, 20.f, Interp::EaseOut);
    add_key(bar, Prop::Scale, bs + 0.4f, 100.f, Interp::EaseInOut);
    add_key(bar, Prop::Opacity, bs, 0.f, Interp::Linear);
    add_key(bar, Prop::Opacity, bs + 0.25f, 100.f, Interp::EaseInOut);
    add_key(bar, Prop::Opacity, be - 0.3f, 100.f, Interp::EaseIn);
    add_key(bar, Prop::Opacity, be, 0.f, Interp::Hold);

    Layer bg = make_layer("Background", 0.f, dur, 0x241f4a);
    app.layers = {title, bar, bg};
  } else if (id == "neon-glow") {
    Layer title = make_layer("Neon Title", 0.4f, std::min(6.2f, std::max(1.f, dur - 0.6f)), 0xff5ecb);
    const float s = title.start, e = s + title.duration;
    add_key(title, Prop::Y, s, 36.f, Interp::EaseOut);
    add_key(title, Prop::Y, s + 0.7f, 0.f, Interp::EaseInOut);
    add_key(title, Prop::Scale, s, 96.f, Interp::EaseOut);
    add_key(title, Prop::Scale, s + 0.8f, 100.f, Interp::EaseInOut);
    add_key(title, Prop::Opacity, s, 0.f, Interp::Linear);
    add_key(title, Prop::Opacity, s + 0.5f, 100.f, Interp::EaseInOut);
    add_key(title, Prop::Opacity, e - 0.5f, 100.f, Interp::EaseIn);
    add_key(title, Prop::Opacity, e, 0.f, Interp::Hold);

    Layer bar = make_layer("Glow Bar", 0.8f, std::min(5.f, std::max(0.8f, dur - 1.2f)), 0x38e8ff);
    const float bs = bar.start, be = bs + bar.duration;
    add_key(bar, Prop::Scale, bs, 10.f, Interp::EaseOut);
    add_key(bar, Prop::Scale, bs + 0.5f, 100.f, Interp::EaseInOut);
    add_key(bar, Prop::Opacity, bs, 0.f, Interp::Linear);
    add_key(bar, Prop::Opacity, bs + 0.4f, 100.f, Interp::EaseInOut);
    add_key(bar, Prop::Opacity, be - 0.4f, 100.f, Interp::EaseIn);
    add_key(bar, Prop::Opacity, be, 0.f, Interp::Hold);

    Layer bg = make_layer("Background", 0.f, dur, 0x120c2c);
    app.layers = {title, bar, bg};
  } else {
    Layer text = make_layer("Text", 0.f, std::min(5.f, dur), 0x6f6cc4);
    const float e = text.start + text.duration;
    add_key(text, Prop::Y, 0.f, 48.f, Interp::EaseOut);
    add_key(text, Prop::Y, std::min(0.7f, e), 0.f, Interp::Bezier);
    add_key(text, Prop::Y, e, 0.f, Interp::Hold);
    add_key(text, Prop::Opacity, 0.f, 0.f, Interp::Linear);
    add_key(text, Prop::Opacity, std::min(0.45f, e), 100.f, Interp::Bezier);
    add_key(text, Prop::Opacity, std::max(0.f, e - 0.5f), 100.f, Interp::EaseIn);
    add_key(text, Prop::Opacity, e, 0.f, Interp::Hold);
    add_key(text, Prop::Scale, 0.f, 92.f, Interp::EaseOut);
    add_key(text, Prop::Scale, std::min(0.8f, e), 100.f, Interp::Bezier);

    Layer shape = make_layer("Shape", std::min(1.f, dur * 0.15f), std::min(3.f, dur * 0.5f),
                             0x2f7d90);
    add_key(shape, Prop::Rotation, shape.start, -45.f, Interp::Linear);
    add_key(shape, Prop::Rotation, shape.start + shape.duration, 0.f, Interp::EaseOut);

    Layer bg = make_layer("Background", 0.f, dur, 0x5566a8);
    app.layers = {text, shape, bg};
  }

  // Every seeded layer shows its name as its text until the user edits it.
  for (Layer& l : app.layers) l.text = l.name;

  // Keep every keyframe inside its clip after a duration change.
  for (Layer& l : app.layers) {
    const float end = l.start + l.duration;
    for (auto& track : l.keys) {
      for (Keyframe& k : track) k.time = std::clamp(k.time, l.start, end);
      std::sort(track.begin(), track.end(),
                [](const Keyframe& a, const Keyframe& b) { return a.time < b.time; });
    }
  }
}

// --------------------------------------------------------------- timeline ---

void layout_timeline(App& app, DrawList& dl, const Theme& t, float w, float h, float top,
                     float dock_h) {
  (void)h;
  const float bottom = top + dock_h;
  const Rect dock{0, top, w, dock_h};
  app.tl_dock_rect = dock;
  dl.round_rect_grad_v({0, top, w, dock_h}, 0.f, mix(t.panel, t.card_top, 0.35f), t.panel);
  dl.line(0, top, w, top, t.line, 1.f);

  const int nlayers = static_cast<int>(app.layers.size());

  // ---------------------------------------------------------------- header ---
  const float head_h = 38.f;
  dl.round_rect_grad_v({0, top, w, head_h}, 0.f, mix(t.panel, t.card_top, 0.65f), t.panel);
  const float tl_title_x = dock_badge(dl, t, top, head_h, Icon::Film);
  dl.text({tl_title_x, top, 120.f, head_h}, "Timeline", fs(12.5f), t.text, FontRole::Semibold,
          Align::Left, TextAnchor::Middle, 1.f, -0.1f);
  const float title_w = dl.text_width("Timeline", fs(12.5f), FontRole::Semibold);
  // Header chip with the curve icon: opens the graph editor dock.
  const char* curves_label = "Curves";
  const float curve_s = fs(10.f);
  const float curve_tw = dl.text_width(curves_label, curve_s, FontRole::Semibold);
  const float curve_iw = 13.f;
  const float curve_w = 9.f + curve_iw + 5.f + curve_tw + 11.f;
  const float curve_x = w - 10.f - curve_w;
  const Rect curves_chip{curve_x, top + (head_h - 28.f) * 0.5f, curve_w, 28.f};

  // Add layer: a plus button left of the Curves chip.
  const float plus_d = 28.f;
  const float plus_x = curve_x - 6.f - plus_d;
  {
    const Rect plus_r{plus_x, top + (head_h - plus_d) * 0.5f, plus_d, plus_d};
    ui_shadow(dl, plus_r, 9.f, t.shadow.a * 0.8f);
    dl.round_rect_grad_v(plus_r, 9.f, mix(t.accent, white(), t.dark ? 0.26f : 0.10f),
                         t.accent_strong);
    draw_icon(dl, Icon::Plus, {plus_r.cx() - 7.f, plus_r.cy() - 7.f, 14.f, 14.f}, t.accent_fg,
              2.3f);
    app.hits.push_back({{plus_r.x - 6.f, top, plus_d + 12.f, head_h}, ActLayerAdd, 0});
  }
  dl.round_rect(curves_chip, 9.f, t.chip);
  dl.round_rect_stroke(curves_chip, 9.f, t.line, 1.f);
  draw_icon(dl, Icon::Activity,
            {curves_chip.x + 9.f, curves_chip.cy() - curve_iw * 0.5f, curve_iw, curve_iw}, t.accent,
            1.9f);
  dl.text({curves_chip.x + 9.f + curve_iw + 5.f, curves_chip.y, curve_tw + 6.f, curves_chip.h},
          curves_label, curve_s, t.text_muted, FontRole::Semibold, Align::Left,
          TextAnchor::Middle, 1.f);
  app.hits.push_back({{curves_chip.x - 4.f, top, curves_chip.w + 8.f, head_h}, ActWorkspace,
                      static_cast<int>(Workspace::Animation)});

  // Beat chips, left of the + button: "Auto" marks beats from the selected
  // audio layer's file and shows only when an audio layer is selected;
  // "+Beat" adds or removes a beat at the playhead (lit when a beat sits on
  // the playhead frame).
  const bool sel_audio = app.selected_layer >= 0 &&
                         app.selected_layer < static_cast<int>(app.layers.size()) &&
                         app.layers[static_cast<size_t>(app.selected_layer)].kind == 2 &&
                         !app.layers[static_cast<size_t>(app.selected_layer)].media_path.empty();
  const float bcs = fs(9.5f);
  const float auto_tw = dl.text_width("Auto", bcs, FontRole::Semibold);
  const float add_tw = dl.text_width("+Beat", bcs, FontRole::Semibold);
  const float pulse_tw = dl.text_width("Pulse", bcs, FontRole::Semibold);
  const float auto_w = auto_tw + 16.f, add_w = add_tw + 16.f, pulse_w = pulse_tw + 16.f;
  const Rect add_chip{plus_x - 6.f - add_w, top + (head_h - 26.f) * 0.5f, add_w, 26.f};
  const Rect auto_chip{add_chip.x - 4.f - auto_w, add_chip.y, auto_w, 26.f};
  // "Pulse" puts scale keys on the selected layer at every beat mark. It shows
  // only when there is a layer to animate and at least one beat mark.
  const bool show_pulse = app.selected_layer >= 0 &&
                          app.selected_layer < static_cast<int>(app.layers.size()) &&
                          !app.beats.empty();
  const Rect pulse_chip{(sel_audio ? auto_chip.x : add_chip.x) - 4.f - pulse_w, add_chip.y,
                        pulse_w, 26.f};
  const float chips_left =
      sel_audio ? auto_chip.x : (show_pulse ? pulse_chip.x : add_chip.x);
  bool beat_here = false;
  {
    const float tol = 0.5f / static_cast<float>(std::max(1, app.fps));
    for (float b : app.beats)
      if (std::fabs(b - app.current_time) <= tol) beat_here = true;
  }
  auto draw_beat_chip = [&](const Rect& r, const char* label, float tw, bool lit) {
    if (lit) {
      dl.round_rect(r, 9.f, t.accent_soft);
      dl.round_rect_stroke(r, 9.f, with_alpha(t.accent, t.dark ? 0.70f : 0.60f), 1.f);
    } else {
      dl.round_rect(r, 9.f, t.chip);
      dl.round_rect_stroke(r, 9.f, t.line, 1.f);
    }
    dl.text({r.x, r.y, r.w - 8.f, r.h}, label, bcs, lit ? t.accent : t.text_muted,
            FontRole::Semibold, Align::Center, TextAnchor::Middle, 1.f);
  };
  if (sel_audio) {
    draw_beat_chip(auto_chip, "Auto", auto_tw, !app.beats.empty());
    app.hits.push_back({{auto_chip.x - 3.f, top, auto_chip.w + 6.f, head_h}, ActBeatsAuto, 0});
  }
  draw_beat_chip(add_chip, "+Beat", add_tw, beat_here);
  app.hits.push_back({{add_chip.x - 3.f, top, add_chip.w + 6.f, head_h}, ActBeatAdd, 0});
  if (show_pulse) {
    draw_beat_chip(pulse_chip, "Pulse", pulse_tw, false);
    app.hits.push_back({{pulse_chip.x - 3.f, top, pulse_chip.w + 6.f, head_h}, ActBeatPulse, 0});
  }

  // Layer count, cut short before the beat chips when the dock is narrow.
  {
    const float sub_x = tl_title_x + title_w + 8.f;
    const float sub_w = chips_left - 8.f - sub_x;
    if (sub_w > 24.f) {
      const std::string sub =
          "\xC2\xB7 " + std::to_string(nlayers) + (nlayers == 1 ? " layer" : " layers");
      dl.text({sub_x, top, sub_w, head_h},
              elide(dl, sub, fs(10.f), FontRole::Medium, sub_w), fs(10.f), t.text_dim,
              FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
    }
  }

  // Playhead timecode readout, right-aligned before the Auto beat chip.
  {
    const std::string tc = format_timecode(app.current_time, app.fps);
    const float ts = fs(10.f);
    const float tcw = dl.text_width(tc, ts, FontRole::Mono);
    if (chips_left - 8.f - tcw > tl_title_x + title_w + 56.f) {
      dl.text({chips_left - 8.f - tcw, top, tcw, head_h}, tc, ts, t.text,
              FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
    }
  }
  dl.line(0, top + head_h - 0.5f, w, top + head_h - 0.5f, t.line, 1.f);

  // ----------------------------------------------------------------- ruler ---
  const float ruler_y = top + head_h;
  const float ruler_h = 32.f;
  const float label_w = std::min(96.f, std::max(64.f, w * 0.24f));
  app.tl_label_w = label_w;

  // Left cell: the magnetic snap toggle (magnet + "Snap"), lit when on.
  dl.rect({0, ruler_y, label_w, ruler_h}, t.panel);
  const Rect snap_r{6.f, ruler_y + (ruler_h - 24.f) * 0.5f,
                   std::max(44.f, label_w - 12.f), 24.f};
  if (app.tl_snap) {
    dl.round_rect(snap_r, 8.f, t.accent_soft);
    dl.round_rect_stroke(snap_r, 8.f, with_alpha(t.accent, t.dark ? 0.70f : 0.60f), 1.f);
  } else {
    dl.round_rect(snap_r, 8.f, t.chip);
    dl.round_rect_stroke(snap_r, 8.f, t.line_soft, 1.f);
  }
  {
    const Colour snap_fg = app.tl_snap ? t.accent : t.text_dim;
    const float mag = 13.f;
    draw_icon(dl, Icon::Magnet,
              {snap_r.x + 7.f, snap_r.cy() - mag * 0.5f, mag, mag}, snap_fg, 1.9f);
    dl.text({snap_r.x + 7.f + mag + 5.f, snap_r.y, snap_r.w - 12.f - mag - 5.f, snap_r.h},
            "Snap", fs(9.5f), snap_fg, FontRole::Semibold, Align::Left, TextAnchor::Middle,
            1.f);
  }
  app.hits.push_back({{0.f, ruler_y, label_w, ruler_h}, ActTlSnap, 0});

  dl.rect({label_w, ruler_y, w - label_w, ruler_h}, t.recess);
  dl.line(label_w - 0.5f, ruler_y, label_w - 0.5f, ruler_y + ruler_h, t.line, 1.f);
  dl.line(0, ruler_y + ruler_h - 0.5f, w, ruler_y + ruler_h - 0.5f, t.line, 1.f);

  const float dur = static_cast<float>(std::max(1, app.duration));
  const float track_w = std::max(24.f, w - label_w - 8.f);
  const float pps = track_w / dur;
  app.tl_origin_x = label_w;
  app.tl_pps = pps;
  const float step = choose_tick_step(pps, 42.f);
  const Colour major_tick = t.dark ? white(0.46f) : with_alpha(t.text_dim, 0.9f);
  const Colour minor_tick = t.dark ? white(0.16f) : with_alpha(t.text_dim, 0.45f);
  const float tick_s = fs(9.f);

  dl.push_clip({label_w, ruler_y, w - label_w, ruler_h});
  const float rb = ruler_y + ruler_h - 1.f;
  for (int j = 0; static_cast<float>(j) * step <= dur + 1e-3f; ++j) {
    const float tt = static_cast<float>(j) * step;
    const float x = label_w + tt * pps;
    if (x > w + 1.f) break;
    dl.line(x, rb - 9.f, x, rb, major_tick, 1.f);
    if (x + 34.f < w) {
      dl.text({x + 4.f, ruler_y + 2.f, 44.f, 15.f}, ruler_label(tt, step), tick_s,
              t.text_muted, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
    }
    for (int k = 1; k < 5; ++k) {
      const float tm = tt + step * static_cast<float>(k) / 5.f;
      if (tm > dur + 1e-3f) break;
      const float xm = label_w + tm * pps;
      if (xm > w) break;
      dl.line(xm, rb - 4.f, xm, rb, minor_tick, 1.f);
    }
  }
  // Beat markers: an accent tick at each beat time.
  for (float bt : app.beats) {
    if (!(bt >= 0.f) || bt > dur + 1e-3f) continue;
    const float x = label_w + bt * pps;
    if (x > w + 1.f) continue;
    dl.line(x, rb - 15.f, x, rb - 2.f, with_alpha(t.accent, 0.95f), 2.f);
    dl.circle(x, rb - 15.f, 2.2f, t.accent);
  }
  dl.pop_clip();
  app.tl_ruler_rect = {label_w, ruler_y, w - label_w, ruler_h};

  // ------------------------------------------------------------------ rows ---
  const float row_h = 42.f;
  const float rows_y = ruler_y + ruler_h;
  const float rows_h = std::max(0.f, bottom - rows_y);
  app.tl_row_y = rows_y;
  app.tl_row_h = row_h;
  app.tl_label_w = label_w;
  app.tl_track_rect = {label_w, rows_y, std::max(0.f, w - label_w), rows_h};
  app.tl_label_rect = {0, rows_y, label_w, rows_h};

  // Sunken lane under the clips, like a cutting room, with a clean label column.
  const Colour lane_bg = t.recess;
  dl.rect({label_w, rows_y, w - label_w, rows_h}, lane_bg);
  dl.rect({0, rows_y, label_w, rows_h}, t.panel_alt);
  const Colour band_c = t.dark ? white(0.022f) : with_alpha(t.panel, 0.55f);
  const int nbands = static_cast<int>(rows_h / row_h) + 1;
  for (int i = 1; i < nbands; i += 2) {
    const float by = rows_y + static_cast<float>(i) * row_h;
    dl.rect({label_w, by, w - label_w, std::min(row_h, bottom - by)}, band_c);
  }
  const Colour grid_c = t.dark ? white(0.055f) : with_alpha(t.border, 0.7f);
  for (int j = 0; static_cast<float>(j) * step <= dur + 1e-3f; ++j) {
    const float x = label_w + static_cast<float>(j) * step * pps;
    if (x > w) break;
    dl.line(x, rows_y, x, bottom, grid_c, 1.f);
  }
  dl.line(label_w - 0.5f, rows_y, label_w - 0.5f, bottom, t.line, 1.f);

  dl.push_clip({0, rows_y, w, rows_h});
  if (app.layers.empty()) {
    dl.text({12.f, rows_y, label_w - 16.f, row_h}, "No layers", fs(10.5f), t.text_dim,
            FontRole::Body, Align::Left, TextAnchor::Middle, 1.f);
  }

  const float name_s = fs(10.5f);
  const float clip_s = fs(10.f);
  const Colour row_sep = with_alpha(t.border, t.dark ? 0.55f : 0.9f);
  const Colour sel_line = t.dark ? white(0.92f) : t.text;
  for (int i = 0; i < nlayers; ++i) {
    const float ry = rows_y + static_cast<float>(i) * row_h;
    if (ry >= bottom) break;
    const Layer& layer = app.layers[i];
    const bool selected = i == app.selected_layer;

    // Label cell: colour tag pill, name, and a small keyframe diamond.
    dl.rect({0, ry, label_w, row_h}, selected ? t.surface : t.panel_alt);
    if (selected) {
      dl.rect({label_w, ry, w - label_w, row_h}, with_alpha(t.accent, t.dark ? 0.07f : 0.05f));
      dl.round_rect({0.f, ry + 4.f, 3.f, row_h - 8.f}, 1.5f, t.accent);
    }
    dl.round_rect({8.f, ry + 10.f, 4.f, row_h - 20.f}, 2.f, hex(layer.tag));
    const bool has_keys = layer_has_keys(layer);
    const float name_x = 18.f;
    const float name_w = label_w - name_x - (has_keys ? 15.f : 7.f);
    dl.text({name_x, ry, name_w, row_h},
            elide(dl, layer.name, name_s, selected ? FontRole::Semibold : FontRole::Medium, name_w),
            name_s, selected ? t.text : t.text_muted,
            selected ? FontRole::Semibold : FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
    if (has_keys) {
      const float kx = label_w - 11.f, ky = ry + row_h * 0.5f;
      const Colour kc = selected ? t.accent : t.text_dim;
      for (int d = -2; d <= 2; ++d) {
        const float hw = 2.6f * (1.f - std::fabs(static_cast<float>(d)) / 2.8f);
        dl.line(kx - hw, ky + static_cast<float>(d), kx + hw, ky + static_cast<float>(d), kc, 1.f);
      }
    }

    // Track cell with the clip block.
    const float c0 = label_w + layer.start * pps;
    const float cw = std::max(8.f, layer.duration * pps);
    const Rect clip{c0, ry + 6.f, cw, row_h - 12.f};
    if (clip.right() > label_w) {
      const Colour tag = hex(layer.tag);
      const Colour fill = mix(lane_bg, tag,
                              selected ? (t.dark ? 0.80f : 0.86f) : (t.dark ? 0.62f : 0.72f));
      const Colour fill_top = mix(fill, white(), t.dark ? 0.16f : 0.22f);
      const Colour fill_bot = mix(fill, black(), t.dark ? 0.26f : 0.12f);
      const Colour strip = mix(tag, white(), 0.40f);
      const Colour ink = t.dark ? white(0.97f) : t.text;
      const float cr = 7.f;
      dl.push_clip({label_w, ry, w - label_w, row_h});
      // Soft colour halo under the selected clip.
      if (selected)
        dl.glow(clip.cx(), clip.cy() + 2.f, std::min(clip.w * 0.55f, 90.f),
                with_alpha(tag, t.dark ? 0.34f : 0.20f));
      // Clip body: vertical gradient, lighter tag stripe, top sheen, border.
      dl.round_rect_grad_v(clip, cr, fill_top, fill_bot);
      dl.round_rect({clip.x + 2.f, clip.y + 2.5f, 4.f, clip.h - 5.f}, 2.f, strip);
      dl.line(clip.x + cr, clip.y + 1.4f, clip.right() - cr, clip.y + 1.4f,
              with_alpha(white(), t.dark ? 0.28f : 0.50f), 1.f);
      dl.round_rect_stroke(clip, cr,
                           selected ? sel_line : with_alpha(tag, t.dark ? 0.75f : 0.9f),
                           selected ? 1.8f : 1.f);
      if (cw >= 36.f) {
        const float tx0 = std::max(clip.x + 13.f, label_w + 6.f);
        const float tw = clip.right() - 8.f - tx0;
        if (tw > 12.f) {
          const std::string dur_txt = fmt_value(layer.duration, 1, "s");
          const float dur_w =
              cw >= 116.f ? dl.text_width(dur_txt, fs(8.5f), FontRole::Mono) + 6.f : 0.f;
          dl.text({tx0, clip.y, std::max(8.f, tw - dur_w), clip.h},
                  elide(dl, layer.name, clip_s, FontRole::Medium, std::max(8.f, tw - dur_w)),
                  clip_s, ink, FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
          if (dur_w > 0.f)
            dl.text({clip.x, clip.y, clip.w - (selected ? 16.f : 9.f), clip.h}, dur_txt, fs(8.5f),
                    with_alpha(ink, 0.72f), FontRole::Mono, Align::Right, TextAnchor::Middle,
                    1.f);
        }
      }
      if (cw >= 52.f) {
        // Keyframe rail with diamonds along the bottom of the clip.
        const float rail_y = clip.bottom() - 7.f;
        dl.line(clip.x + 11.f, rail_y, clip.right() - 10.f, rail_y,
                with_alpha(ink, 0.22f), 1.f);
        for (const auto& track : layer.keys) {
          for (const Keyframe& kf : track) {
            if (kf.time < layer.start - 1e-4f || kf.time > layer.start + layer.duration + 1e-4f)
              continue;
            const float kx = label_w + kf.time * pps;
            if (kx < clip.x + 6.f || kx > clip.right() - 6.f) continue;
            const Colour kc = with_alpha(ink, 0.95f);
            for (int d = -3; d <= 3; ++d) {
              const float hw = 3.3f * (1.f - std::fabs(static_cast<float>(d)) / 3.6f);
              dl.line(kx - hw, rail_y + static_cast<float>(d), kx + hw, rail_y + static_cast<float>(d),
                      kc, 1.1f);
            }
          }
        }
      }
      if (selected && cw >= 22.f) {
        // Rounded trim grips at both ends of the selected clip.
        dl.round_rect({clip.x + 7.f, clip.cy() - 9.f, 4.f, 18.f}, 2.f,
                      with_alpha(ink, 0.65f));
        dl.round_rect({clip.right() - 11.f, clip.cy() - 9.f, 4.f, 18.f}, 2.f,
                      with_alpha(ink, 0.65f));
      }
      dl.pop_clip();
    }
    dl.line(0, ry + row_h - 0.5f, w, ry + row_h - 0.5f, row_sep, 1.f);
  }
  dl.pop_clip();

  // Playhead (thin line, pointed head, time bubble) and the magnetic snap guide.
  if (app.tl_pps > 0.f) {
    dl.push_clip({label_w, ruler_y, w - label_w, bottom - ruler_y});
    if (app.tl_snap_active) {
      const float gx = label_w + std::clamp(app.tl_snap_time, 0.f, dur) * pps;
      dl.glow(gx, rows_y + rows_h * 0.5f, std::min(46.f, rows_h * 0.5f + 10.f),
              with_alpha(t.accent, t.dark ? 0.30f : 0.18f));
      dl.line(gx, ruler_y + 2.f, gx, bottom, t.accent, 1.5f);
      const float dy = rows_y;
      for (int d = -5; d <= 5; ++d) {
        const float hw = 5.5f * (1.f - std::fabs(static_cast<float>(d)) / 6.f);
        dl.line(gx - hw, dy + static_cast<float>(d), gx + hw, dy + static_cast<float>(d),
                t.accent, 1.3f);
      }
    }
    const float phx = label_w + std::clamp(app.current_time, 0.f, dur) * pps;
    dl.glow(phx, ruler_y + 6.f, 22.f, with_alpha(t.playhead, t.dark ? 0.28f : 0.16f));
    dl.line(phx, ruler_y + 3.f, phx, bottom, t.playhead, 1.2f);
    const float hy = rows_y - 0.5f;
    for (int j = 0; j < 7; ++j) {
      const float hw = 5.f * (1.f - static_cast<float>(j) / 7.f);
      dl.line(phx - hw, hy + static_cast<float>(j), phx + hw, hy + static_cast<float>(j),
              t.playhead, 1.f);
    }
    const std::string tc = format_timecode(app.current_time, app.fps);
    const float bs = fs(8.5f);
    const float bw = dl.text_width(tc, bs, FontRole::Mono) + 12.f;
    const float bh = 16.f;
    const float bx =
        std::clamp(phx - bw * 0.5f, label_w + 2.f, std::max(label_w + 2.f, w - bw - 2.f));
    const Rect bubble{bx, ruler_y + 3.f, bw, bh};
    dl.round_rect({bubble.x, bubble.y + 1.f, bubble.w, bubble.h}, 5.f, black(0.30f));
    dl.round_rect(bubble, 5.f, t.playhead);
    dl.line(bubble.x + 4.f, bubble.y + 1.f, bubble.right() - 4.f, bubble.y + 1.f,
            with_alpha(white(), 0.40f), 1.f);
    dl.text(bubble, tc, bs, hex(0x140d02), FontRole::Mono, Align::Center, TextAnchor::Middle,
            1.f);
    dl.pop_clip();
  }
  dl.line(0, bottom - 0.5f, w, bottom - 0.5f, t.line, 1.f);
}

// ----------------------------------------------------------- graph editor ---

namespace {

const char* kPropLabels[] = {"X", "Y", "Scale", "Rotation", "Opacity"};
const char* kInterpLabels[] = {"Linear", "Ease In", "Ease Out", "Bezier", "Hold", "Smooth"};

void measure_chips(const DrawList& dl, const char* const* labels, const int* counts, int n,
                   float text_size, float avail, float pad0, float gap0, float* widths,
                   float& pad, float& gap) {
  pad = pad0;
  gap = gap0;
  float total = 0.f;
  for (int pass = 0; pass < 3; ++pass) {
    total = gap * static_cast<float>(n - 1);
    for (int i = 0; i < n; ++i) {
      widths[i] = pad * 2.f + dl.text_width(labels[i], text_size, FontRole::Semibold);
      if (counts) widths[i] += 5.f + dl.text_width(std::to_string(counts[i]), fs(9.f), FontRole::Mono);
      total += widths[i];
    }
    if (total <= avail) return;
    pad = std::max(4.f, pad - 3.f);
    gap = std::max(2.f, gap - 1.f);
  }
  if (total > avail && total > 0.f) {
    const float k = avail / total;
    for (int i = 0; i < n; ++i) widths[i] *= k;
    gap *= k;
  }
}

}  // namespace

void layout_graph(App& app, DrawList& dl, const Theme& t, float w, float h, float top,
                  float dock_h) {
  (void)h;
  const float bottom = top + dock_h;
  dl.rect({0, top, w, dock_h}, t.panel);
  dl.line(0, top, w, top, t.line, 1.f);

  const Layer* layer =
      (app.selected_layer >= 0 && app.selected_layer < static_cast<int>(app.layers.size()))
          ? &app.layers[app.selected_layer]
          : nullptr;
  const int prop = std::clamp(app.graph_prop, 0, static_cast<int>(Prop::Count) - 1);
  app.graph_prop = prop;

  // ---------------------------------------------------------------- header ---
  const float head_h = 44.f;
  const char* gtitle = "Graph Editor";
  dl.text({14.f, top, 130.f, head_h}, gtitle, fs(12.5f), t.text, FontRole::Semibold,
          Align::Left, TextAnchor::Middle, 1.f, -0.1f);
  struct HeadChip {
    const char* label;
    int action;
    int param;
  };
  const HeadChip head_chips[] = {{"Expr", ActExprMenu, 0},
                                 {"+ Key", ActGraphAddKey, 0},
                                 {"Reverse", ActGraphReverse, 0},
                                 {"Timeline", ActWorkspace, static_cast<int>(Workspace::Edit)}};
  constexpr int kHeadChips = 4;
  const float ct = fs(10.5f);
  const char* hlabels[kHeadChips];
  for (int i = 0; i < kHeadChips; ++i) hlabels[i] = head_chips[i].label;
  const float chip_left = 14.f + dl.text_width(gtitle, fs(12.5f), FontRole::Semibold) + 10.f;
  float hw[kHeadChips] = {0.f, 0.f, 0.f, 0.f};
  float hpad = 9.f, hgap = 6.f;
  measure_chips(dl, hlabels, nullptr, kHeadChips, ct, std::max(40.f, w - 10.f - chip_left), 9.f,
                6.f, hw, hpad, hgap);
  float total_h = hgap * static_cast<float>(kHeadChips - 1);
  for (float hwi : hw) total_h += hwi;
  float hx = w - 10.f - total_h;
  for (int i = 0; i < kHeadChips; ++i) {
    const Rect r{hx, top + (head_h - 30.f) * 0.5f, hw[i], 30.f};
    const bool accent = i == 1 || (i == 0 && app.expr_open);
    if (accent) {
      dl.round_rect(r, 9.f, with_alpha(t.accent, t.dark ? 0.20f : 0.14f));
      dl.round_rect_stroke(r, 9.f, with_alpha(t.accent, 0.55f), 1.f);
      dl.text(r, head_chips[i].label, ct, t.accent, FontRole::Semibold, Align::Center,
              TextAnchor::Middle, 1.f);
    } else {
      dl.round_rect(r, 9.f, t.chip);
      dl.round_rect_stroke(r, 9.f, t.line, 1.f);
      dl.text(r, head_chips[i].label, ct, t.text_muted, FontRole::Semibold, Align::Center,
              TextAnchor::Middle, 1.f);
    }
    app.hits.push_back(
        {{r.x - 2.f, top, r.w + 4.f, head_h}, head_chips[i].action, head_chips[i].param});
    hx += hw[i] + hgap;
  }
  dl.line(0, top + head_h, w, top + head_h, t.line_soft, 1.f);


  // ------------------------------------------------------- property chips ---
  const float prow_y = top + head_h;
  const float prow_h = 44.f;
  dl.rect({0, prow_y, w, prow_h}, t.panel_alt);
  dl.line(0, prow_y + prow_h, w, prow_y + prow_h, t.line_soft, 1.f);
  const float prop_s = fs(10.5f);
  const float count_s = fs(9.f);
  int counts[5] = {0, 0, 0, 0, 0};
  if (layer) {
    for (int i = 0; i < 5; ++i)
      counts[i] = static_cast<int>(layer->keys[static_cast<size_t>(i)].size());
  }
  float pwidths[5] = {0, 0, 0, 0, 0};
  float ppad = 9.f, pgap = 4.f;
  measure_chips(dl, kPropLabels, counts, 5, prop_s, w - 24.f, 9.f, 4.f, pwidths, ppad, pgap);
  float px = 12.f;
  for (int i = 0; i < 5; ++i) {
    const Rect r{px, prow_y + 5.f, pwidths[i], 34.f};
    const bool active = i == prop;
    if (active) {
      dl.round_rect(r, 10.f, with_alpha(t.accent, t.dark ? 0.22f : 0.14f));
      dl.round_rect_stroke(r, 10.f, with_alpha(t.accent, 0.55f), 1.f);
    } else {
      dl.round_rect(r, 10.f, t.chip);
      dl.round_rect_stroke(r, 10.f, t.line_soft, 1.f);
    }
    const std::string cnt = std::to_string(counts[i]);
    const float cnt_w = dl.text_width(cnt, count_s, FontRole::Mono);
    const float lw = std::max(8.f, r.w - 2.f * ppad - cnt_w - 4.f);
    dl.text({r.x + ppad, r.y, lw, r.h},
            elide(dl, kPropLabels[i], prop_s, FontRole::Semibold, lw + 0.5f), prop_s,
            active ? t.text : t.text_muted, FontRole::Semibold, Align::Left, TextAnchor::Middle,
            1.f);
    dl.text({r.x, r.y, r.w - ppad, r.h}, cnt, count_s, active ? t.accent : t.text_dim,
            FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
    if (active) dl.round_rect({r.x + 8.f, r.bottom() - 3.f, r.w - 16.f, 2.f}, 1.f, t.accent);
    app.hits.push_back({{r.x - 2.f, prow_y, r.w + 4.f, prow_h}, ActGraphProp, i});
    px += pwidths[i] + pgap;
  }

  // ------------------------------------------------ interpolation chips ------
  const float mrow_y = prow_y + prow_h;
  const float mrow_h = 44.f;
  std::vector<Keyframe> empty_track;
  const std::vector<Keyframe>& track = layer ? layer->keys[static_cast<size_t>(prop)] : empty_track;
  const bool has_key = app.selected_key >= 0 && app.selected_key < static_cast<int>(track.size());
  const Interp cur_interp = has_key ? track[static_cast<size_t>(app.selected_key)].interp
                                    : Interp::Linear;
  const float mode_s = fs(10.f);
  const int kModes = 6;
  float mwidths[6] = {0, 0, 0, 0, 0, 0};
  float mpad = 9.f, mgap = 4.f;
  measure_chips(dl, kInterpLabels, nullptr, kModes, mode_s, w - 24.f, 9.f, 4.f, mwidths, mpad, mgap);
  float total_m = mgap * static_cast<float>(kModes - 1);
  for (int i = 0; i < kModes; ++i) total_m += mwidths[i];
  float mx = std::max(12.f, (w - total_m) * 0.5f);
  for (int i = 0; i < kModes; ++i) {
    const Rect r{mx, mrow_y + (mrow_h - 32.f) * 0.5f, mwidths[i], 32.f};
    const bool active = has_key && static_cast<int>(cur_interp) == i;
    if (active) {
      dl.round_rect(r, 9.f, with_alpha(t.accent, t.dark ? 0.22f : 0.14f));
      dl.round_rect_stroke(r, 9.f, with_alpha(t.accent, 0.6f), 1.f);
    } else {
      dl.round_rect(r, 9.f, t.chip);
      dl.round_rect_stroke(r, 9.f, t.line_soft, 1.f);
    }
    // A small tolerance keeps float rounding from eliding a label that fits.
    const float lw = std::max(8.f, r.w - 2.f * mpad + 0.5f);
    dl.text({r.x + mpad, r.y, lw, r.h},
            elide(dl, kInterpLabels[i], mode_s, FontRole::Semibold, lw), mode_s,
            active ? t.accent : (has_key ? t.text_muted : t.text_dim), FontRole::Semibold,
            Align::Left, TextAnchor::Middle, 1.f);
    app.hits.push_back({{r.x - 2.f, mrow_y, r.w + 4.f, mrow_h}, ActGraphMode, i});
    mx += mwidths[i] + mgap;
  }
  dl.line(0, mrow_y, w, mrow_y, t.line_soft, 1.f);

  // ------------------------------------------------------------------ plot ---
  const float plot_y = mrow_y + mrow_h;
  const float plot_h = std::max(0.f, bottom - plot_y - 10.f);
  if (plot_h < 20.f) return;
  const Rect plot{12.f, plot_y, w - 24.f, plot_h};
  app.graph_plot_rect = plot;
  dl.round_rect(plot, 10.f, t.viewer_bg);
  dl.round_rect_stroke(plot, 10.f, t.line_soft, 1.f);

  const float dur = static_cast<float>(std::max(1, app.duration));
  const float padx = 18.f, pady = 16.f;
  const float gx0 = plot.x + padx;
  const float gw = std::max(10.f, plot.w - 2.f * padx);
  app.graph_origin_x = gx0;
  app.graph_pps = gw / dur;
  const float vspan_h = std::max(10.f, plot.h - 2.f * pady);

  dl.push_clip(plot.inset(1.f));
  for (int k = 1; k <= 3; ++k) {
    const float gy = plot.y + plot.h * static_cast<float>(k) / 4.f;
    dl.line(gx0, gy, gx0 + gw, gy, t.line_soft, 1.f);
  }
  const float vstep = choose_tick_step(app.graph_pps, 40.f);
  for (int j = 0; static_cast<float>(j) * vstep <= dur + 1e-3f; ++j) {
    const float tt = static_cast<float>(j) * vstep;
    const float gx = gx0 + tt * app.graph_pps;
    if (gx > gx0 + gw + 1.f) break;
    const Colour vc = t.dark ? white(0.06f) : with_alpha(t.border, 0.35f);
    dl.line(gx, plot.y + 6.f, gx, plot.bottom() - 6.f, vc, 1.f);
  }
  const float phx = gx0 + std::clamp(app.current_time, 0.f, dur) * app.graph_pps;
  dl.line(phx, plot.y + 5.f, phx, plot.bottom() - 5.f, t.playhead, 1.2f);
  dl.circle(phx, plot.y + 5.f, 2.6f, t.playhead);

  if (!layer) {
    dl.text({plot.x + 16.f, plot.y, plot.w - 32.f, plot.h}, "No layer selected", fs(11.f),
            t.text_muted, FontRole::Medium, Align::Center, TextAnchor::Middle, 1.f);
  } else if (track.size() < 2) {
    const std::string msg = std::string("Add at least 2 keyframes on ") + kPropLabels[prop] +
                            " to see its curve.";
    const float msg_s = fs(10.5f);
    const float msg_w = plot.w - 40.f;
    const float msg_h = dl.text_height(msg, msg_s, msg_w, FontRole::Body, 1.4f);
    const float msg_y = plot.y + std::max(8.f, (plot.h - msg_h - 52.f) * 0.5f);
    dl.text({plot.x + 20.f, msg_y, msg_w, msg_h}, msg, msg_s, t.text_muted, FontRole::Body,
            Align::Center, TextAnchor::Top, 1.4f, 0.f, msg_w);
    const std::string add = std::string("Add ") + kPropLabels[prop] + " keyframe at " +
                            format_timecode(app.current_time, app.fps);
    const float add_s = fs(10.5f);
    const float add_tw = dl.text_width(add, add_s, FontRole::Semibold);
    const float bw = std::min(plot.w - 24.f, add_tw + 28.f);
    const float bh = 38.f;
    const float by = std::min(msg_y + msg_h + 10.f, plot.bottom() - bh - 10.f);
    const Rect btn{plot.cx() - bw * 0.5f, by, bw, bh};
    dl.glow(btn.cx(), btn.cy() + 2.f, bw * 0.62f, with_alpha(t.accent, t.dark ? 0.28f : 0.16f));
    dl.round_rect_grad_v(btn, 11.f, mix(t.accent, white(), t.dark ? 0.24f : 0.08f), t.accent);
    dl.text(btn, elide(dl, add, add_s, FontRole::Semibold, bw - 16.f), add_s, t.accent_fg,
            FontRole::Semibold, Align::Center, TextAnchor::Middle, 1.f);
    app.hits.push_back(
        {{btn.x, std::max(plot.y, btn.y - 3.f), btn.w, std::min(44.f, plot.bottom() - std::max(plot.y, btn.y - 3.f))},
         ActGraphAddKey, 0});
  } else {
    float vmin = track.front().value, vmax = track.front().value;
    for (const Keyframe& k : track) {
      vmin = std::min(vmin, k.value);
      vmax = std::max(vmax, k.value);
    }
    float span = vmax - vmin;
    if (span < 1.f) {
      vmin -= 0.5f;
      span = 1.f;
      vmax = vmin + span;
    }
    const float lo = vmin - span * 0.12f;
    const float hi = vmax + span * 0.12f;
    const float span_v = std::max(1e-3f, hi - lo);
    auto y_of = [&](float v) {
      return plot.bottom() - pady - ((v - lo) / span_v) * vspan_h;
    };
    auto x_of = [&](float tm) { return gx0 + tm * app.graph_pps; };

    // Curve: sample each segment with the key's interpolation.
    std::vector<std::pair<float, float>> pts;
    pts.reserve(track.size() * 14);
    for (size_t i = 0; i + 1 < track.size(); ++i) {
      const Keyframe& a = track[i];
      const Keyframe& b = track[i + 1];
      if (i == 0) pts.emplace_back(x_of(a.time), y_of(a.value));
      const int N = 14;
      for (int s = 1; s <= N; ++s) {
        const float tm = a.time + (b.time - a.time) * static_cast<float>(s) / static_cast<float>(N);
        pts.emplace_back(x_of(tm), y_of(eval_segment(a, b, tm)));
      }
    }
    for (size_t i = 0; i + 1 < pts.size(); ++i)
      dl.line(pts[i].first, pts[i].second, pts[i + 1].first, pts[i + 1].second, t.accent, 2.2f);

    // Keyframe points, value labels and touch hits.
    for (int i = 0; i < static_cast<int>(track.size()); ++i) {
      const Keyframe& k = track[static_cast<size_t>(i)];
      const float kx = x_of(k.time);
      const float ky = y_of(k.value);
      const bool sel = i == app.selected_key;
      // Dense curves (baked expressions hold 90+ keys) use small points and
      // drop the value labels that would overlap their neighbours.
      const bool dense = track.size() > 24;
      const float r = sel ? (dense ? 4.6f : 6.f) : (dense ? 2.6f : 4.5f);
      dl.circle(kx, ky, r, sel ? t.playhead : (t.dark ? white(0.96f) : t.panel));
      dl.ring(kx, ky, r, 2.f, t.accent);
      const float vs = fs(8.5f);
      bool room = !dense || sel;
      if (!room) {
        const float gap_l = i > 0 ? kx - x_of(track[static_cast<size_t>(i - 1)].time) : 1e9f;
        const float gap_r = i + 1 < static_cast<int>(track.size())
                                ? x_of(track[static_cast<size_t>(i + 1)].time) - kx
                                : 1e9f;
        room = gap_l >= 46.f && gap_r >= 46.f;
      }
      if (room) {
        char vbuf[24];
        if (std::fabs(k.value - std::round(k.value)) < 0.05f)
          std::snprintf(vbuf, sizeof(vbuf), "%.0f", k.value);
        else
          std::snprintf(vbuf, sizeof(vbuf), "%.1f", k.value);
        if (kx + 44.f < plot.right()) {
          dl.text({kx + 8.f, ky - 17.f, 44.f, 12.f}, vbuf, vs, sel ? t.playhead : t.text_muted,
                  FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
        } else {
          dl.text({kx - 52.f, ky - 17.f, 44.f, 12.f}, vbuf, vs, sel ? t.playhead : t.text_muted,
                  FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
        }
      }
      if (plot.h >= 24.f) {
        const float hx0 = std::clamp(kx - 18.f, plot.x, std::max(plot.x, plot.right() - 36.f));
        const float hy0 = std::clamp(ky - 18.f, plot.y, std::max(plot.y, plot.bottom() - 36.f));
        app.hits.push_back({{hx0, hy0, 36.f, 36.f}, ActGraphKey, i});
      }
    }
  }
  dl.pop_clip();

  // Expression panel: bakes a math expression into the property shown in the
  // curve editor (ms_expression grammar, sampled eight times a second).
  if (app.expr_open) {
    const std::string pname = kPropLabels[prop];
    const bool has_err = !app.expr_error.empty();
    const float ph = 88.f + (has_err ? 16.f : 0.f);
    const Rect panel{12.f, top + head_h + 4.f, w - 24.f, ph};
    // Scrim first, so the field and Run hits added later win.
    app.hits.push_back({{0, 0, w, h}, ActExprClose, 0});
    ui_card(dl, t, panel, 16.f);
    dl.round_rect_stroke(panel, 16.f, with_alpha(t.accent, app.expr_focus ? 0.65f : 0.30f),
                         1.f);
    std::string head = "EXPRESSION \xC2\xB7 " + pname;
    if (layer) head += " \xC2\xB7 " + layer->name;
    dl.text({panel.x + 14.f, panel.y + 8.f, panel.w - 28.f, 14.f},
            elide(dl, head, fs(8.5f), FontRole::Semibold, panel.w - 28.f), fs(8.5f),
            t.text_muted, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 0.9f);
    const float run_w = 62.f;
    const float field_y = panel.y + 26.f, field_h = 34.f;
    const Rect run_r{panel.right() - 12.f - run_w, field_y, run_w, field_h};
    const Rect field{panel.x + 12.f, field_y,
                     std::max(40.f, run_r.x - 8.f - (panel.x + 12.f)), field_h};
    dl.round_rect(field, 10.f, t.field);
    dl.round_rect_stroke(field, 10.f, app.expr_focus ? with_alpha(t.accent, 0.70f) : t.line, 1.f);
    std::string shown = app.expr_text;
    if (app.expr_focus && shown.size() < 110) shown += "\xE2\x96\x8C";
    dl.text({field.x + 10.f, field.y, field.w - 20.f, field.h},
            elide(dl, shown.empty() ? std::string("sin(time * 3) * 10") : shown, fs(11.f),
                  FontRole::Mono, field.w - 20.f),
            fs(11.f), shown.empty() ? t.text_dim : t.text, FontRole::Mono, Align::Left,
            TextAnchor::Middle, 1.f);
    dl.round_rect_grad(run_r, 10.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
    dl.text(run_r, "Run", fs(11.f), t.accent_fg, FontRole::Semibold, Align::Center,
            TextAnchor::Middle, 1.f);
    app.hits.push_back({field, ActExprFocus, 0});
    app.hits.push_back({{run_r.x - 2.f, run_r.y - 2.f, run_r.w + 4.f, run_r.h + 4.f}, ActExprRun, 0});
    const float hint_y = field_y + field_h + 5.f;
    const char* hint = "time, value, frame, fps, seed; sin, cos, clamp, lerp, wiggle";
    if (has_err) {
      dl.text({panel.x + 14.f, hint_y, panel.w - 28.f, 14.f},
              elide(dl, app.expr_error, fs(9.f), FontRole::Medium, panel.w - 28.f), fs(9.f),
              hex(0xfb7185), FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
      dl.text({panel.x + 14.f, hint_y + 16.f, panel.w - 28.f, 12.f},
              elide(dl, hint, fs(8.f), FontRole::Mono, panel.w - 28.f), fs(8.f), t.text_dim,
              FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
    } else {
      dl.text({panel.x + 14.f, hint_y, panel.w - 28.f, 12.f},
              elide(dl, hint, fs(8.f), FontRole::Mono, panel.w - 28.f), fs(8.f), t.text_dim,
              FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
    }
  }
}

// ------------------------------------------------------- clip long press ---

void layout_clip_menu(App& app, DrawList& dl, const Theme& t, float w, float h) {
  const int li = app.clip_menu_layer;
  if (li < 0 || li >= static_cast<int>(app.layers.size())) {
    app.clip_menu_layer = -1;
    app.clip_menu_rect = {};
    return;
  }
  const Layer& layer = app.layers[static_cast<size_t>(li)];
  const float mw = std::min(w - 16.f, 216.f);
  const float hdr = 28.f, row_h = 44.f, pad = 6.f;
  const float mh = pad + hdr + 4.f * row_h + pad;
  const float x = std::clamp(app.clip_menu_x - 14.f, 8.f, std::max(8.f, w - mw - 8.f));
  float y = app.clip_menu_y + 12.f;
  if (y + mh > h - 8.f) y = app.clip_menu_y - mh - 12.f;
  y = std::clamp(y, 8.f, std::max(8.f, h - mh - 8.f));
  const Rect box{x, y, mw, mh};
  app.clip_menu_rect = box;

  // Tapping outside the popup closes it. The scrim hit is added before the
  // item hits so hit_at() (last match wins) prefers the menu items.
  app.hits.push_back({{0, 0, w, h}, ActClipMenuClose, 0});

  ui_card(dl, t, box, 16.f);

  // Header: clip colour tag and layer name.
  const float hy = box.y + pad;
  dl.round_rect({box.x + 12.f, hy + 7.f, 3.f, 14.f}, 1.5f, hex(layer.tag));
  const float title_w = box.w - 12.f - 9.f - 12.f;
  dl.text({box.x + 21.f, hy, title_w, hdr},
          elide(dl, layer.name, fs(10.5f), FontRole::Semibold, title_w), fs(10.5f),
          t.text_muted, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  dl.line(box.x + pad, hy + hdr, box.right() - pad, hy + hdr, t.line_soft, 1.f);

  struct Item {
    const char* label;
    Icon icon;
    int action;
    bool enabled;
    bool danger;
  };
  const bool can_split = app.can_split_layer(li);
  const Item items[4] = {
      {"Duplicate", Icon::Copy, ActLayerDuplicate, true, false},
      {"Split at Playhead", Icon::Scissors, ActLayerSplit, can_split, false},
      {"Ripple Delete", Icon::Trash, ActLayerRippleDelete, true, false},
      {"Delete", Icon::Trash, ActLayerDelete, true, true},
  };
  const Colour danger_c = t.dark ? hex(0xfb7185) : hex(0xbe123c);
  float ry = hy + hdr;
  for (int i = 0; i < 4; ++i) {
    const Rect r{box.x + pad, ry + 2.f, box.w - 2.f * pad, row_h - 4.f};
    const Colour fg = !items[i].enabled ? t.text_dim : items[i].danger ? danger_c : t.text;
    const Colour ic = !items[i].enabled ? t.text_dim : items[i].danger ? danger_c : t.text_muted;
    const float ix = r.x + 10.f;
    const float iy = r.cy() - 8.f;
    draw_icon(dl, items[i].icon, {ix, iy, 16.f, 16.f}, ic, 1.6f);
    dl.text({r.x + 34.f, r.y, r.w - 44.f, r.h}, items[i].label, fs(11.5f), fg,
            FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
    if (items[i].enabled) app.hits.push_back({r, items[i].action, li});
    ry += row_h;
  }
}

}  // namespace ui
}  // namespace ms
