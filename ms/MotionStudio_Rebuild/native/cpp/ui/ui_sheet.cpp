#include "ui_internal.hpp"
#include <algorithm>

namespace ms {
namespace ui {

// Bottom sheets: New Project and the small Studio settings sheet. On phones a
// sheet docks to the bottom edge with a drag handle, like the web UI's phone
// dialogs. The sheet rect extends 26 dp past the screen so its bottom corners
// stay square while the top corners are rounded.

namespace {

void sheet_surface(DrawList& dl, const Theme& t, float w, float h, float top) {
  const Rect body{0, top, w, h - top + 26.f};
  dl.round_rect(body, 22.f, t.panel);
  dl.round_rect_stroke(body, 22.f, t.line, 1.f);
  dl.round_rect({w * 0.5f - 18.f, top + 9.f, 36.f, 4.f}, 2.f,
                with_alpha(t.border_strong, 0.9f));
}

void sheet_header(App& app, DrawList& dl, const Theme& t, float w, float top, float pad,
                  const char* title) {
  const Rect close_btn{w - pad - 32.f, top + 19.f, 32.f, 32.f};
  dl.text({pad, top + 22.f, w - 2.f * pad - 44.f, 28.f}, title, fs(16.5f), t.text,
          FontRole::Bold, Align::Left, TextAnchor::Middle, 1.f, -0.2f);
  dl.round_rect(close_btn, 10.f, t.chip);
  dl.round_rect_stroke(close_btn, 10.f, t.line, 1.f);
  draw_icon(dl, Icon::Close, close_btn.inset(8.f), t.text_muted, 1.8f);
  app.hits.push_back({close_btn, ActCloseSheet, 0});
}

void new_project_sheet(App& app, DrawList& dl, const Theme& t, float w, float h) {
  const float pad = 18.f;
  const float inner_x = pad;
  const float inner_w = w - 2.f * pad;
  const float label_s = fs(10.5f);
  const float label_h = label_s * 1.15f;
  const float box_h = 44.f;
  const float f_gap = 6.f, row_gap = 12.f, disc_h = 38.f;

  const float content_h = 22.f + 28.f + 12.f +
                          (label_h + f_gap + box_h + row_gap) +
                          (label_h + f_gap + box_h + row_gap) +
                          (label_h + f_gap + box_h + 10.f + disc_h + 14.f) +
                          (1.f + 16.f + box_h + 16.f);
  const float top = h - content_h;

  sheet_surface(dl, t, w, h, top);
  sheet_header(app, dl, t, w, top, pad, "New Project");

  float y = top + 22.f + 28.f + 12.f;

  // NAME
  dl.text({inner_x, y, inner_w, label_h}, "NAME", label_s, t.text_muted, FontRole::Semibold,
          Align::Left, TextAnchor::Top, 1.f, 1.1f);
  if (app.name_error()) {
    dl.text({inner_x, y, inner_w, label_h}, "Enter a project name.", fs(11.f), hex(0xff7b7b),
            FontRole::Medium, Align::Right, TextAnchor::Top, 1.f);
  }
  y += label_h + f_gap;
  const Rect name_box{inner_x, y, inner_w, box_h};
  dl.round_rect(name_box, 11.f, t.field);
  dl.round_rect_stroke(name_box, 11.f, app.name_error() ? hex(0xff7b7b) : t.line, 1.f);
  const bool empty = app.project_name.empty();
  dl.text({name_box.x + 14.f, name_box.y, name_box.w - 28.f, name_box.h},
          empty ? "Untitled Project" : app.project_name, fs(14.f),
          empty ? t.text_dim : t.text, FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  app.hits.push_back({name_box, ActSheetName, 0});
  y += box_h + row_gap;

  // PRESET
  dl.text({inner_x, y, inner_w, label_h}, "PRESET", label_s, t.text_muted, FontRole::Semibold,
          Align::Left, TextAnchor::Top, 1.f, 1.1f);
  y += label_h + f_gap;
  const Rect sel{inner_x, y, inner_w, box_h};
  dl.round_rect(sel, 11.f, t.field);
  dl.round_rect_stroke(sel, 11.f, t.line, 1.f);
  const auto& presets = new_project_presets();
  const int pi = std::max(0, std::min(app.preset, static_cast<int>(presets.size()) - 1));
  dl.text({sel.x + 14.f, sel.y, sel.w - 50.f, sel.h}, presets[pi].name, fs(14.f), t.text,
          FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  draw_icon(dl, Icon::ChevronDown, {sel.right() - 14.f - 16.f, sel.y + (sel.h - 16.f) * 0.5f, 16.f, 16.f},
            t.text_muted, 1.8f);
  app.hits.push_back({sel, ActPresetCycle, 0});
  y += box_h + row_gap;

  // FPS / DURATION / BG
  const float col_gap = 10.f;
  const float col_w = (inner_w - 2.f * col_gap) / 3.f;
  const float lx[3] = {inner_x, inner_x + col_w + col_gap, inner_x + 2.f * (col_w + col_gap)};
  const char* labels[3] = {"FPS", "DURATION", "BG"};
  for (int i = 0; i < 3; ++i) {
    dl.text({lx[i], y, col_w, label_h}, labels[i], label_s, t.text_muted, FontRole::Semibold,
            Align::Left, TextAnchor::Top, 1.f, 1.1f);
  }
  y += label_h + f_gap;

  const Rect fps_box{lx[0], y, col_w, box_h};
  dl.round_rect(fps_box, 11.f, t.field);
  dl.round_rect_stroke(fps_box, 11.f, t.line, 1.f);
  dl.text({fps_box.x + 12.f, fps_box.y, fps_box.w - 36.f, fps_box.h}, std::to_string(app.fps),
          fs(14.f), t.text, FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  draw_icon(dl, Icon::ChevronDown,
            {fps_box.right() - 12.f - 14.f, fps_box.y + (box_h - 14.f) * 0.5f, 14.f, 14.f},
            t.text_muted, 1.8f);
  app.hits.push_back({fps_box, ActFpsCycle, 0});

  const Rect dur_box{lx[1], y, col_w, box_h};
  dl.round_rect(dur_box, 11.f, t.field);
  dl.round_rect_stroke(dur_box, 11.f, t.line, 1.f);
  dl.text({dur_box.x + 12.f, dur_box.y, dur_box.w - 24.f, dur_box.h},
          std::to_string(app.duration), fs(14.f), t.text, FontRole::Medium, Align::Left,
          TextAnchor::Middle, 1.f);
  app.hits.push_back({dur_box, ActDurationStep, 0});

  const Rect bg_box{lx[2], y, col_w, box_h};
  dl.round_rect(bg_box, 11.f, t.field);
  dl.round_rect_stroke(bg_box, 11.f, t.line, 1.f);
  const Rect swatch{bg_box.x + 10.f, bg_box.y + (box_h - 24.f) * 0.5f, 24.f, 24.f};
  dl.round_rect(swatch, 8.f, hex(0x0b0e17));
  dl.round_rect_stroke(swatch, 8.f, with_alpha(t.border_strong, 0.9f), 1.f);
  y += box_h + 10.f;

  // Color & Audio disclosure.
  const Rect disc{inner_x - 6.f, y, inner_w + 12.f, disc_h};
  draw_icon(dl, Icon::ChevronRight, {inner_x, y + (disc_h - 14.f) * 0.5f, 14.f, 14.f},
            t.text_muted, 1.8f);
  dl.text({inner_x + 20.f, y, inner_w - 24.f, disc_h}, "Color & Audio", fs(12.5f), t.text_muted,
          FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  (void)disc;
  y += disc_h + 14.f;

  dl.line(inner_x, y, w - pad, y, t.line, 1.f);
  y += 1.f + 16.f;

  // Footer: Cancel | Create.
  const float create_w = 80.f, cancel_w = 84.f;
  const Rect create_btn{w - pad - create_w, y, create_w, box_h};
  const Rect cancel_btn{create_btn.x - 8.f - cancel_w, y, cancel_w, box_h};
  dl.round_rect(cancel_btn, 12.f, t.chip);
  dl.round_rect_stroke(cancel_btn, 12.f, t.line, 1.f);
  dl.text(cancel_btn, "Cancel", fs(13.5f), t.text, FontRole::Medium, Align::Center,
          TextAnchor::Middle, 1.f);
  app.hits.push_back({cancel_btn, ActSheetCancel, 0});
  dl.round_rect_grad(create_btn, 12.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
  dl.text(create_btn, "Create", fs(13.5f), t.accent_fg, FontRole::Semibold, Align::Center,
          TextAnchor::Middle, 1.f);
  app.hits.push_back({create_btn, ActSheetCreate, 0});
}

void settings_sheet(App& app, DrawList& dl, const Theme& t, float w, float h) {
  const float pad = 18.f;
  const float inner_x = pad;
  const float inner_w = w - 2.f * pad;
  const float label_s = fs(10.5f);
  const float label_h = label_s * 1.15f;
  const float box_h = 44.f;
  const float content_h =
      22.f + 28.f + 12.f + (label_h + 6.f) + box_h + 16.f + (1.f + 16.f + box_h + 16.f);
  const float top = h - content_h;

  sheet_surface(dl, t, w, h, top);
  sheet_header(app, dl, t, w, top, pad, "Studio settings");

  float y = top + 22.f + 28.f + 12.f;
  dl.text({inner_x, y, inner_w, label_h}, "THEME", label_s, t.text_muted, FontRole::Semibold,
          Align::Left, TextAnchor::Top, 1.f, 1.1f);
  y += label_h + 6.f;

  const Rect seg{inner_x, y, inner_w, box_h};
  dl.round_rect(seg, 12.f, t.field);
  dl.round_rect_stroke(seg, 12.f, t.line, 1.f);
  const float half = (inner_w - 6.f) * 0.5f;
  const Rect dark_half{seg.x + 3.f, seg.y + 3.f, half, box_h - 6.f};
  const Rect light_half{dark_half.right() + 0.f, seg.y + 3.f, half, box_h - 6.f};
  auto seg_btn = [&](Rect r, const char* label, bool active, int action) {
    if (active) {
      dl.round_rect(r, 9.f, with_alpha(t.accent, t.dark ? 0.22f : 0.16f));
      dl.round_rect_stroke(r, 9.f, with_alpha(t.accent, 0.55f), 1.f);
    }
    dl.text(r, label, fs(13.5f), active ? t.text : t.text_muted,
            active ? FontRole::Semibold : FontRole::Medium, Align::Center, TextAnchor::Middle,
            1.f);
    app.hits.push_back({r, action, 0});
  };
  seg_btn(dark_half, "Dark", !app.light, ActThemeDark);
  seg_btn(light_half, "Light", app.light, ActThemeLight);
  y += box_h + 16.f;

  dl.line(inner_x, y, w - pad, y, t.line, 1.f);
  y += 1.f + 16.f;
  const Rect done{w - pad - 84.f, y, 84.f, box_h};
  dl.round_rect_grad(done, 12.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
  dl.text(done, "Done", fs(13.5f), t.accent_fg, FontRole::Semibold, Align::Center,
          TextAnchor::Middle, 1.f);
  app.hits.push_back({done, ActCloseSheet, 0});
}

}  // namespace

void layout_sheet(App& app, DrawList& dl, float w, float h) {
  if (app.sheet == Sheet::None) return;
  const Theme t = app.light ? theme_light() : theme_dark();
  dl.rect({0, 0, w, h}, t.scrim);
  // Tapping the dimmed area behind the sheet closes it. Later hits (sheet
  // content) are added above this one, so they win.
  app.hits.push_back({{0, 0, w, h}, ActCloseSheet, 0});
  if (app.sheet == Sheet::NewProject)
    new_project_sheet(app, dl, t, w, h);
  else if (app.sheet == Sheet::Settings)
    settings_sheet(app, dl, t, w, h);
}

}  // namespace ui
}  // namespace ms
