#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace ms {
namespace ui {

// Quick layer strip and inspector dock for the phone editor.
//
// Quick strip: a 42 dp row directly under the viewer. Layer pills scroll
// sideways and select a layer; three buttons on the right open the inspector
// (Adjust), duplicate the selected layer, or delete it.
//
// Inspector: replaces the timeline / graph dock when open. Five transform
// rows (X, Y, Scale, Rotation, Opacity) each have a keyframe diamond that
// adds or removes a key at the playhead, a label, a slider, and the live
// evaluated value. Dragging a slider writes the value at the playhead.
// Gestures live in ui_app.cpp and read the geometry stored on App.

float default_prop_value(int prop) {
  switch (static_cast<Prop>(prop)) {
    case Prop::Scale:
    case Prop::Opacity:
      return 100.f;
    case Prop::X:
    case Prop::Y:
    case Prop::Rotation:
    case Prop::Count:
      break;
  }
  return 0.f;
}

void prop_range(int prop, float& lo, float& hi) {
  switch (static_cast<Prop>(prop)) {
    case Prop::X:
      lo = -960.f;
      hi = 960.f;
      return;
    case Prop::Y:
      lo = -540.f;
      hi = 540.f;
      return;
    case Prop::Scale:
      lo = 10.f;
      hi = 300.f;
      return;
    case Prop::Rotation:
      lo = -180.f;
      hi = 180.f;
      return;
    case Prop::Opacity:
    case Prop::Count:
      break;
  }
  lo = 0.f;
  hi = 100.f;
}

namespace {

const char* kInspLabels[] = {"X", "Y", "Scale", "Rotation", "Opacity"};
const char* kInspUnits[] = {" px", " px", "%", "\xC2\xB0", "%"};
const char* kPillElideFallback = "Layer";

}  // namespace

// ----------------------------------------------------------- quick strip ---

void layout_quick_strip(App& app, DrawList& dl, const Theme& t, float w, float top) {
  const float h = 42.f;
  const Rect strip{0, top, w, h};
  app.qs_rect = strip;
  dl.rect(strip, t.panel);
  dl.line(0, top + h, w, top + h, t.line, 1.f);

  const int nlayers = static_cast<int>(app.layers.size());
  const bool has_layer =
      app.selected_layer >= 0 && app.selected_layer < static_cast<int>(app.layers.size());

  // ------------------------------------------------------------- buttons ---
  const float btn = 34.f, bgap = 2.f, pad = 6.f;
  const float btn_y = top + (h - 32.f) * 0.5f;
  const float del_x = w - pad - btn;
  const float copy_x = del_x - btn - bgap;
  const float adj_x = copy_x - btn - bgap;
  const Colour danger = t.dark ? hex(0xfb7185) : hex(0xbe123c);

  struct StripBtn {
    float x;
    Icon icon;
    int action;
    const char* label;
    bool active;
    Colour fg;
  };
  const StripBtn buttons[3] = {
      {adj_x, Icon::Sliders, ActInspectorToggle, "Adjust inspector",
       app.inspector_open, app.inspector_open ? t.accent_fg : t.text_muted},
      {copy_x, Icon::Copy, ActLayerDuplicate, "Duplicate layer", false,
       has_layer ? t.text_muted : t.text_dim},
      {del_x, Icon::Trash, ActLayerDelete, "Delete layer", false,
       has_layer ? danger : t.text_dim},
  };
  for (const StripBtn& b : buttons) {
    const Rect r{b.x, btn_y, btn, 32.f};
    if (b.active) {
      dl.round_rect_grad_v(r, 11.f, mix(t.accent, white(), t.dark ? 0.10f : 0.05f), t.accent);
      dl.round_rect_stroke(r, 11.f, with_alpha(white(), 0.18f), 1.f);
    } else {
      dl.round_rect_grad_v(r, 11.f, mix(t.surface, white(), t.dark ? 0.06f : 0.5f), t.surface);
      dl.round_rect_stroke(r, 11.f, t.line, 1.f);
    }
    draw_icon(dl, b.icon, r.inset(9.f), b.fg, 1.6f);
    app.hits.push_back({{b.x - 3.f, top, btn + 6.f, h}, b.action, -1});
  }

  // --------------------------------------------------------------- pills ---
  const Rect pills{8.f, top, std::max(0.f, adj_x - 6.f - 8.f), h};
  app.qs_pills_rect = pills;
  dl.push_clip(pills);

  if (nlayers == 0) {
    dl.text({10.f, top, pills.w - 4.f, h}, "No layers", fs(10.5f), t.text_dim, FontRole::Body,
            Align::Left, TextAnchor::Middle, 1.f);
    app.qs_scroll = 0.f;
    app.qs_scroll_max = 0.f;
    dl.pop_clip();
    return;
  }

  const float pill_h = 30.f;
  const float pill_y = top + (h - pill_h) * 0.5f;
  const float dot = 6.f, p_pad = 9.f, p_gap = 6.f;
  const float name_s = fs(10.5f);
  const float max_name = 84.f;
  const int max_pills = 24;
  float widths[24];
  bool truncated = false;
  float total = 0.f;
  for (int i = 0; i < nlayers; ++i) {
    if (i >= max_pills) {
      truncated = true;
      break;
    }
    const float tw = std::min(max_name, dl.text_width(app.layers[i].name, name_s, FontRole::Semibold));
    widths[i] = p_pad + dot + 5.f + tw + p_pad;
    total += widths[i] + p_gap;
  }
  const float scroll_max = std::max(0.f, total - pills.w - 2.f);
  app.qs_scroll_max = scroll_max;
  app.qs_scroll = std::clamp(app.qs_scroll, 0.f, scroll_max);
  const float scroll = app.qs_scroll;

  float px = pills.x - scroll;
  const int draw_n = truncated ? max_pills : nlayers;
  for (int i = 0; i < draw_n; ++i) {
    const float pw = widths[i];
    if (px + pw < pills.x - 4.f) {
      px += pw + p_gap;
      continue;
    }
    if (px > pills.right() + 4.f) break;
    const Layer& layer = app.layers[i];
    const bool selected = i == app.selected_layer;
    const Rect r{px, pill_y, pw, pill_h};
    if (selected) {
      dl.round_rect(r, 9.f, with_alpha(t.accent, t.dark ? 0.20f : 0.14f));
      dl.round_rect_stroke(r, 9.f, with_alpha(t.accent, 0.6f), 1.f);
    } else {
      dl.round_rect(r, 9.f, t.chip);
      dl.round_rect_stroke(r, 9.f, t.line_soft, 1.f);
    }
    dl.circle(r.x + p_pad + dot * 0.5f, r.cy(), 3.f, hex(layer.tag));
    const float name_x = r.x + p_pad + dot + 5.f;
    const float name_w = std::max(8.f, r.w - (name_x - r.x) - p_pad + 0.5f);
    dl.text({name_x, r.y, name_w, r.h},
            elide(dl, layer.name.empty() ? kPillElideFallback : layer.name, name_s,
                  FontRole::Semibold, name_w),
            name_s, selected ? t.text : t.text_muted, FontRole::Semibold, Align::Left,
            TextAnchor::Middle, 1.f);
    const float hx0 = std::max(pills.x, r.x);
    const float hx1 = std::min(pills.right(), r.right());
    if (hx1 - hx0 > 14.f)
      app.hits.push_back({{hx0, top + 1.f, hx1 - hx0, h - 2.f}, ActLayerSelect, i});
    px += pw + p_gap;
  }
  dl.pop_clip();
}

// -------------------------------------------------------------- inspector ---

void layout_inspector(App& app, DrawList& dl, const Theme& t, float w, float h, float top,
                      float dock_h) {
  (void)h;
  const float bottom = top + dock_h;
  const Rect dock{0, top, w, dock_h};
  app.insp_rect = dock;
  dl.rect(dock, t.panel);
  dl.line(0, top, w, top, t.line, 1.f);

  const bool has_layer =
      app.selected_layer >= 0 && app.selected_layer < static_cast<int>(app.layers.size());

  // ---------------------------------------------------------------- header ---
  const float head_h = 44.f;
  const char* title = "Inspector";
  const float title_x = dock_badge(dl, t, top, head_h, Icon::Sliders);
  dl.text({title_x, top, 100.f, head_h}, title, fs(12.5f), t.text, FontRole::Semibold, Align::Left,
          TextAnchor::Middle, 1.f, -0.1f);
  const float title_w = dl.text_width(title, fs(12.5f), FontRole::Semibold);

  const char* close_label = app.workspace == Workspace::Animation ? "Curves" : "Timeline";
  const float chip_s = fs(10.5f);
  const float close_tw = dl.text_width(close_label, chip_s, FontRole::Semibold);
  const float close_w = close_tw + 18.f;
  const Rect close_r{w - 10.f - close_w, top + (head_h - 30.f) * 0.5f, close_w, 30.f};
  dl.round_rect(close_r, 9.f, t.chip);
  dl.round_rect_stroke(close_r, 9.f, t.line, 1.f);
  dl.text(close_r, close_label, chip_s, t.text_muted, FontRole::Semibold, Align::Center,
          TextAnchor::Middle, 1.f);
  app.hits.push_back({{close_r.x - 4.f, top, close_r.w + 8.f, head_h}, ActInspectorToggle, 0});

  const char* reset_label = "Reset";
  const float reset_tw = dl.text_width(reset_label, chip_s, FontRole::Semibold);
  const float reset_w = reset_tw + 18.f;
  const Rect reset_r{close_r.x - 6.f - reset_w, top + (head_h - 30.f) * 0.5f, reset_w, 30.f};
  dl.round_rect(reset_r, 9.f, t.chip);
  dl.round_rect_stroke(reset_r, 9.f, t.line, 1.f);
  dl.text(reset_r, reset_label, chip_s, has_layer ? t.text_muted : t.text_dim,
          FontRole::Semibold, Align::Center, TextAnchor::Middle, 1.f);
  if (has_layer)
    app.hits.push_back({{reset_r.x - 2.f, top, reset_r.w + 4.f, head_h}, ActInspectorReset, 0});

  if (has_layer) {
    const float sub_x = title_x + title_w + 8.f;
    const float sub_w = std::max(8.f, reset_r.x - 8.f - sub_x);
    const Layer& layer = app.layers[app.selected_layer];
    dl.text({sub_x, top, sub_w, head_h},
            elide(dl, "\xC2\xB7 " + layer.name, fs(10.5f), FontRole::Medium, sub_w - 4.f),
            fs(10.5f), t.text_muted, FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  }
  dl.line(0, top + head_h, w, top + head_h, t.line_soft, 1.f);

  // ------------------------------------------------------------- text row ---
  // On-screen text of the selected layer. Tap it to type: App::type_text()
  // and App::key_backspace() edit Layer::text while text_focus is set.
  float rows_top = top + head_h;
  if (has_layer) {
    const float field_h = 38.f;
    const Rect trow{14.f, rows_top + 4.f, std::max(40.f, w - 28.f), 30.f};
    dl.round_rect(trow, 9.f, t.field);
    dl.round_rect_stroke(trow, 9.f, app.text_focus ? with_alpha(t.accent, 0.70f) : t.line, 1.f);
    dl.text({trow.x + 10.f, trow.y, 34.f, trow.h}, "TEXT", fs(8.5f), t.text_dim,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 0.8f);
    const Layer& tl = app.layers[app.selected_layer];
    const std::string raw = tl.text.empty() ? tl.name : tl.text;
    const float vx = trow.x + 46.f;
    const float vw = std::max(10.f, trow.right() - 10.f - vx);
    std::string shown = raw.empty() && !app.text_focus ? std::string("No text") : raw;
    if (app.text_focus && shown.size() < 60) shown += "\xE2\x96\x8C";
    dl.text({vx, trow.y, vw, trow.h},
            elide(dl, shown, fs(11.5f), FontRole::Medium, vw), fs(11.5f),
            raw.empty() && !app.text_focus ? t.text_dim : t.text, FontRole::Medium, Align::Left,
            TextAnchor::Middle, 1.f);
    app.hits.push_back({trow, ActLayerText, 0});
    rows_top += field_h;
  }

  // ----------------------------------------------------------------- rows ---
  // Image layers get four extra crop rows under the five transform rows.
  const bool image_layer = has_layer && app.layers[app.selected_layer].kind == 1;
  const int crop_rows = image_layer ? 4 : 0;
  const int row_count = 5 + crop_rows;
  const float row_h = std::clamp((bottom - rows_top) / static_cast<float>(row_count), 20.f, 42.f);
  app.insp_row_y = rows_top;
  app.insp_row_h = row_h;
  app.insp_row_count = row_count;

  if (!has_layer) {
    app.insp_slider_rect = {};
    dl.text({16.f, rows_top, w - 32.f, std::max(0.f, bottom - rows_top)}, "Select a layer to edit its transform.",
            fs(10.5f), t.text_muted, FontRole::Body, Align::Center, TextAnchor::Middle, 1.45f, 0.f,
            w - 32.f);
    return;
  }

  const float label_x = 46.f;
  const float label_w = 64.f;
  const float value_w = 50.f;
  const float right_pad = 10.f;
  const float track_x = label_x + label_w;
  const float track_w = std::max(24.f, w - right_pad - value_w - 8.f - track_x);
  app.insp_slider_rect = {track_x, rows_top, track_w, static_cast<float>(row_count) * row_h};

  const Colour amber = hex(0xf59e0b);
  const Colour track_bg = t.dark ? white(0.10f) : with_alpha(t.border_strong, 0.45f);

  for (int p = 0; p < static_cast<int>(Prop::Count); ++p) {
    const float ry = rows_top + static_cast<float>(p) * row_h;
    const float cy = ry + row_h * 0.5f;
    const auto& track = app.layers[app.selected_layer].keys[static_cast<size_t>(p)];
    const bool keyed = app.has_key_at_playhead(app.selected_layer, p);
    const bool any = !track.empty();
    const Colour kc = keyed ? amber : any ? t.accent : t.text_dim;
    const bool dragging = app.insp_drag_active() && app.insp_drag_prop() == p;
    if (dragging) dl.round_rect({0, ry, w, row_h}, 0.f, with_alpha(t.accent, 0.07f));

    // Keyframe toggle (amber when a key sits at the playhead, accent when
    // the property is keyed elsewhere, dim when it has no keys).
    draw_icon(dl, Icon::Diamond, {16.f, cy - 7.f, 14.f, 14.f}, kc, keyed ? 2.1f : 1.5f);
    if (keyed) dl.circle(23.f, cy, 2.2f, kc);
    app.hits.push_back({{2.f, ry, 42.f, row_h}, ActPropKey, p});

    dl.text({label_x, ry, label_w, row_h}, kInspLabels[p], fs(10.5f), t.text_muted,
            FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);

    float lo = 0.f, hi = 100.f;
    prop_range(p, lo, hi);
    float v = app.eval_prop(app.selected_layer, p, app.current_time);
    v = std::clamp(v, lo, hi);
    const float frac = (v - lo) / std::max(1e-3f, hi - lo);
    const float fx = track_x + frac * track_w;
    dl.round_rect({track_x, cy - 2.f, track_w, 4.f}, 2.f, track_bg);
    if (frac > 0.004f)
      dl.round_rect({track_x, cy - 2.f, std::max(4.f, frac * track_w), 4.f}, 2.f, t.accent);
    dl.circle(fx, cy, 6.f, t.accent);
    dl.circle(fx, cy, 2.4f, t.panel);

    char buf[32];
    std::snprintf(buf, sizeof(buf), "%d%s", static_cast<int>(std::lround(v)), kInspUnits[p]);
    dl.text({w - right_pad - value_w, ry, value_w, row_h}, buf, fs(10.5f),
            keyed || dragging ? t.accent : t.text, FontRole::Mono, Align::Right,
            TextAnchor::Middle, 1.f);

    if (p + 1 < static_cast<int>(Prop::Count) || crop_rows > 0)
      dl.line(label_x, ry + row_h - 0.5f, w - 8.f, ry + row_h - 0.5f, t.line_soft, 1.f);
  }

  // Crop rows (image layers only): left, top, right, bottom inset in percent.
  if (image_layer) {
    static const char* const kCropLabels[4] = {"Crop L", "Crop T", "Crop R", "Crop B"};
    const Layer& sl = app.layers[app.selected_layer];
    const float crop_vals[4] = {sl.crop_l, sl.crop_t, sl.crop_r, sl.crop_b};
    for (int c = 0; c < 4; ++c) {
      const float ry = rows_top + static_cast<float>(static_cast<int>(Prop::Count) + c) * row_h;
      const float cy = ry + row_h * 0.5f;
      const bool dragging = app.insp_drag_active() && app.insp_drag_crop() == c;
      if (dragging) dl.round_rect({0, ry, w, row_h}, 0.f, with_alpha(t.accent, 0.07f));
      dl.text({label_x, ry, label_w, row_h}, kCropLabels[c], fs(10.f), t.text_muted,
              FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
      const float frac = std::clamp(crop_vals[c] / 0.45f, 0.f, 1.f);
      const float fx = track_x + frac * track_w;
      dl.round_rect({track_x, cy - 2.f, track_w, 4.f}, 2.f, track_bg);
      if (frac > 0.004f)
        dl.round_rect({track_x, cy - 2.f, std::max(4.f, frac * track_w), 4.f}, 2.f, t.accent);
      dl.circle(fx, cy, 6.f, t.accent);
      dl.circle(fx, cy, 2.4f, t.panel);
      char buf[24];
      std::snprintf(buf, sizeof(buf), "%d%%", static_cast<int>(std::lround(frac * 45.f)));
      dl.text({w - right_pad - value_w, ry, value_w, row_h}, buf, fs(10.f),
              dragging ? t.accent : t.text, FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
      if (c + 1 < 4)
        dl.line(label_x, ry + row_h - 0.5f, w - 8.f, ry + row_h - 0.5f, t.line_soft, 1.f);
    }
  }
}

}  // namespace ui
}  // namespace ms
