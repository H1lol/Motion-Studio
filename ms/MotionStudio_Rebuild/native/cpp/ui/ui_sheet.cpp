#include "ui_internal.hpp"
#include "ms_msp.hpp"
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
  ui_shadow(dl, {0, top, w, h - top}, 22.f, t.shadow.a * 1.4f);
  dl.round_rect_grad_v(body, 22.f, mix(t.panel, t.card_top, 0.65f), mix(t.panel, t.card_bot, 0.35f));
  if (t.dark)
    dl.line(22.f, top + 0.75f, w - 22.f, top + 0.75f, white(0.11f), 1.f);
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
  dl.text({dur_box.x + 12.f, dur_box.y, dur_box.w - 36.f, dur_box.h},
          std::to_string(app.duration), fs(14.f), t.text, FontRole::Medium, Align::Left,
          TextAnchor::Middle, 1.f);
  draw_icon(dl, Icon::ChevronDown,
            {dur_box.right() - 12.f - 14.f, dur_box.y + (box_h - 14.f) * 0.5f, 14.f, 14.f},
            t.text_muted, 1.8f);
  app.hits.push_back({dur_box, ActDurationStep, 0});

  const Rect bg_box{lx[2], y, col_w, box_h};
  dl.round_rect(bg_box, 11.f, t.field);
  dl.round_rect_stroke(bg_box, 11.f, t.line, 1.f);
  const Rect swatch{bg_box.x + 10.f, bg_box.y + (box_h - 24.f) * 0.5f, 24.f, 24.f};
  dl.round_rect(swatch, 8.f, hex(0x0b0e17));
  dl.round_rect_stroke(swatch, 8.f, with_alpha(t.border_strong, 0.9f), 1.f);
  y += box_h + 10.f;

  // Color & Audio section label (fixed project colour and audio defaults).
  dl.text({inner_x, y + (disc_h - label_h) * 0.5f, inner_w - 24.f, label_h}, "COLOR & AUDIO",
          label_s, t.text_muted, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 1.1f);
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
  dl.glow(create_btn.cx(), create_btn.cy() + 2.f, create_btn.w * 0.62f,
          with_alpha(t.accent, t.dark ? 0.30f : 0.18f));
  dl.round_rect_grad_v(create_btn, 12.f, mix(t.accent, white(), t.dark ? 0.24f : 0.08f), t.accent);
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
  const float info_h = 54.f;
  const float content_h = 22.f + 28.f + 12.f + (label_h + 6.f) + box_h + 16.f +
                          (label_h + 6.f) + info_h + 16.f + (1.f + 16.f + box_h + 16.f);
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
  auto seg_btn = [&](Rect r, Icon ic, const char* label, bool active, int action) {
    if (active) {
      dl.round_rect_grad(r, 9.f, t.accent, mix(t.accent, white(), t.dark ? 0.26f : 0.10f));
    }
    const Colour fg = active ? t.accent_fg : t.text_muted;
    const float isz = 15.f;
    const float ts = fs(13.5f);
    const float tw = dl.text_width(label, ts, active ? FontRole::Semibold : FontRole::Medium);
    const float start = r.x + (r.w - (isz + 6.f + tw)) * 0.5f;
    draw_icon(dl, ic, {start, r.cy() - isz * 0.5f, isz, isz}, fg, 1.7f);
    dl.text({start + isz + 6.f, r.y, tw + 6.f, r.h}, label, ts, fg,
            active ? FontRole::Semibold : FontRole::Medium, Align::Left, TextAnchor::Middle,
            1.f);
    app.hits.push_back({r, action, 0});
  };
  seg_btn(dark_half, Icon::Moon, "Dark", !app.light, ActThemeDark);
  seg_btn(light_half, Icon::Sun, "Light", app.light, ActThemeLight);
  y += box_h + 16.f;

  // ABOUT card: app name, UI note and licence.
  dl.text({inner_x, y, inner_w, label_h}, "ABOUT", label_s, t.text_muted, FontRole::Semibold,
          Align::Left, TextAnchor::Top, 1.f, 1.1f);
  y += label_h + 6.f;
  {
    const Rect card{inner_x, y, inner_w, info_h};
    dl.round_rect(card, 12.f, t.field);
    dl.round_rect_stroke(card, 12.f, t.line, 1.f);
    const float logo_sz = 28.f;
    dl.image({card.x + 12.f, card.cy() - logo_sz * 0.5f, logo_sz, logo_sz}, "logo", 7.f, 1.f);
    const float tx = card.x + 12.f + logo_sz + 10.f;
    dl.text({tx, card.y + 8.f, card.w - (tx - card.x) - 10.f, 18.f}, "Motion Studio",
            fs(12.5f), t.text, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
    dl.text({tx, card.y + 26.f, card.w - (tx - card.x) - 10.f, 18.f},
            "Native C++ UI \xC2\xB7 GPL-3.0", fs(10.f), t.text_dim, FontRole::Mono,
            Align::Left, TextAnchor::Middle, 1.f);
  }
  y += info_h + 16.f;

  dl.line(inner_x, y, w - pad, y, t.line, 1.f);
  y += 1.f + 16.f;
  const Rect done{w - pad - 84.f, y, 84.f, box_h};
  dl.round_rect_grad(done, 12.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
  dl.text(done, "Done", fs(13.5f), t.accent_fg, FontRole::Semibold, Align::Center,
          TextAnchor::Middle, 1.f);
  app.hits.push_back({done, ActCloseSheet, 0});
}

// Built-in effect modules that ship inside the engine, grouped by pack. The
// ids match the names the CPU effect dispatcher accepts (effects/cpu_effects*).
struct PluginPack {
  const char* name;
  const char* blurb;
  int count;
  Colour colour;
};

const PluginPack kBuiltinPacks[] = {
    {"Blur & Sharpen", "blur, box_blur, sharpen, unsharp_mask", 4, hex(0xa78bfa)},
    {"Color", "brightness_contrast, saturation, hue_shift, levels +4", 8, hex(0xf59e0b)},
    {"Stylize", "glow, noise, vignette, emboss, edge_detect, pixelate +2", 8, hex(0xf472b6)},
    {"Keying", "chromakey, chromakey_simple", 2, hex(0x22d3ee)},
    {"Distort", "mirror, crop, chromatic_aberration, rgb_split, kaleidoscope +2", 7,
     hex(0x818cf8)},
    {"Screen FX", "halftone, scanlines, vhs", 3, hex(0x38bdf8)},
    {"Motion & Looks", "motion_blur, fisheye, glitch, particles +3", 7, hex(0xfb923c)},
    {"Channel", "opacity", 1, hex(0x10b981)},
};

void plugins_sheet(App& app, DrawList& dl, const Theme& t, float w, float h) {
  const float pad = 18.f;
  const float inner_x = pad;
  const float inner_w = w - 2.f * pad;
  const float label_s = fs(10.f);
  const float label_h = label_s * 1.15f;
  const int npacks = static_cast<int>(sizeof(kBuiltinPacks) / sizeof(kBuiltinPacks[0]));
  int total_modules = 0;
  for (const PluginPack& p : kBuiltinPacks) total_modules += p.count;

  const std::vector<MspManifest> installed = MspRegistry::instance().list();
  const int shown_installed = std::min(2, static_cast<int>(installed.size()));
  const float irow_h = 30.f, igap = 6.f;
  const float inst_h = shown_installed > 0
                           ? irow_h * static_cast<float>(shown_installed) +
                                 igap * static_cast<float>(shown_installed - 1)
                           : irow_h;
  const float head = 22.f + 28.f + 12.f;
  const float lbl = label_h + 6.f;
  const float mid_gap = 12.f;
  const float footer = 12.f + 1.f + 16.f + 44.f + 16.f;
  const float row_h = std::clamp(
      (h - head - lbl - mid_gap - lbl - inst_h - footer) / static_cast<float>(npacks), 20.f,
      40.f);
  const float content_h =
      head + lbl + row_h * static_cast<float>(npacks) + mid_gap + lbl + inst_h + footer;
  const float top = std::max(0.f, h - content_h);

  sheet_surface(dl, t, w, h, top);
  sheet_header(app, dl, t, w, top, pad, "Plugins");

  float y = top + head;
  const std::string bl = "BUILT-IN \xC2\xB7 " + std::to_string(total_modules) + " MODULES";
  dl.text({inner_x, y, inner_w, label_h}, bl, label_s, t.text_muted, FontRole::Semibold,
          Align::Left, TextAnchor::Top, 1.f, 1.1f);
  y += lbl;
  for (int i = 0; i < npacks; ++i) {
    const PluginPack& p = kBuiltinPacks[i];
    const Rect row{inner_x, y, inner_w, row_h - 4.f};
    dl.round_rect(row, 9.f, with_alpha(t.panel_alt, 0.85f));
    dl.round_rect_stroke(row, 9.f, t.line_soft, 1.f);
    dl.round_rect({row.x + 8.f, row.cy() - 11.f, 22.f, 22.f}, 7.f, with_alpha(p.colour, 0.22f));
    dl.circle(row.x + 19.f, row.cy(), 3.8f, p.colour);
    const float cnt_s = fs(9.5f);
    const std::string cnt = std::to_string(p.count);
    const float cnt_w = dl.text_width(cnt, cnt_s, FontRole::Mono) + 14.f;
    const Rect badge{row.right() - 8.f - cnt_w, row.cy() - 10.f, cnt_w, 20.f};
    dl.round_rect(badge, 7.f, with_alpha(p.colour, 0.18f));
    dl.text(badge, cnt, cnt_s, mix(p.colour, t.text, 0.35f), FontRole::Mono, Align::Center,
            TextAnchor::Middle, 1.f);
    const float tx = row.x + 37.f;
    const float tw = std::max(20.f, badge.x - 6.f - tx);
    if (row.h >= 34.f) {
      dl.text({tx, row.y + 4.f, tw, 15.f},
              elide(dl, p.name, fs(11.5f), FontRole::Semibold, tw), fs(11.5f), t.text,
              FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
      dl.text({tx, row.y + row.h - 19.f, tw, 14.f},
              elide(dl, p.blurb, fs(8.5f), FontRole::Mono, tw), fs(8.5f), t.text_dim,
              FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
    } else {
      dl.text({tx, row.y, tw, row.h}, elide(dl, p.name, fs(11.f), FontRole::Semibold, tw),
              fs(11.f), t.text, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
    }
    y += row_h;
  }
  y += mid_gap;

  // Installed .msp plugins (MspRegistry). Empty state when none are installed.
  dl.text({inner_x, y, inner_w, label_h}, "INSTALLED PLUGINS", label_s, t.text_muted,
          FontRole::Semibold, Align::Left, TextAnchor::Top, 1.f, 1.1f);
  y += lbl;
  if (shown_installed == 0) {
    const Rect row{inner_x, y, inner_w, irow_h};
    dl.round_rect(row, 9.f, with_alpha(t.panel_alt, 0.45f));
    dl.round_rect_stroke(row, 9.f, t.line_soft, 1.f);
    dl.text({row.x + 12.f, row.y, row.w - 24.f, row.h},
            elide(dl, "No .msp plugins installed yet.", fs(9.5f), FontRole::Body, row.w - 24.f),
            fs(9.5f), t.text_dim, FontRole::Body, Align::Left, TextAnchor::Middle, 1.f);
  } else {
    for (int i = 0; i < shown_installed; ++i) {
      const MspManifest& m = installed[static_cast<size_t>(i)];
      const Rect row{inner_x, y, inner_w, irow_h};
      dl.round_rect(row, 9.f, with_alpha(t.panel_alt, 0.85f));
      dl.round_rect_stroke(row, 9.f, t.line_soft, 1.f);
      dl.circle(row.x + 14.f, row.cy(), 3.5f, hex(0x10b981));
      const std::string nm = m.name.empty() ? m.id : m.name;
      const float nw = row.w - 24.f - 64.f;
      dl.text({row.x + 24.f, row.y, nw, row.h}, elide(dl, nm, fs(10.5f), FontRole::Semibold, nw),
              fs(10.5f), t.text, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
      const std::string tag = m.version.empty() ? std::string("MSP") : "MSP " + m.version;
      dl.text({row.x, row.y, row.w - 12.f, row.h}, elide(dl, tag, fs(8.5f), FontRole::Mono, 60.f),
              fs(8.5f), t.text_dim, FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
      y += irow_h + igap;
    }
  }
  y += inst_h + 12.f - (shown_installed > 0 ? igap : 0.f);

  dl.line(inner_x, y, w - pad, y, t.line, 1.f);
  y += 1.f + 16.f;
  const Rect done{w - pad - 84.f, y, 84.f, 44.f};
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
  else if (app.sheet == Sheet::Plugins)
    plugins_sheet(app, dl, t, w, h);
}

}  // namespace ui
}  // namespace ms
