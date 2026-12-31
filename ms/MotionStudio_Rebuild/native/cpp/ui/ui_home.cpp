#include "ui_internal.hpp"
#include <algorithm>

namespace ms {
namespace ui {

// Home screen. Mirrors the Atelier web home (StarterHome.tsx): top bar, hero
// card with the New Project / Open / Import actions, the starter composition
// grid, and the recent projects section with its empty state.

void layout_home(App& app, DrawList& dl, float w, float h) {
  const Theme t = app.light ? theme_light() : theme_dark();

  // Page backdrop: calm ink with two soft glows.
  dl.rect({0, 0, w, h}, t.bg);
  dl.glow(-w * 0.15f, -30.f, w * 0.95f, with_alpha(t.accent, t.dark ? 0.16f : 0.10f));
  dl.glow(w * 1.05f, h * 0.14f, w * 0.75f, with_alpha(hex(0x38bdf8), t.dark ? 0.07f : 0.05f));

  // Home scrolls when the content is taller than the screen (short phones).
  // The offset uses the scroll limit of the last frame; the limit is set again
  // at the end, when the content height is known.
  const float scroll = std::clamp(app.page_scroll, 0.f, std::max(0.f, app.page_scroll_max));
  app.page_scroll = scroll;
  app.page_scroll_max = 0.f;
  app.page_rect = {0, 0, w, h};
  const float oy = -scroll;
  const float bar_h = 58.f;

  // ------------------------------------------------------------ content ---
  // The content scrolls under the top bar, which is drawn last.
  dl.push_clip({0, bar_h, w, std::max(0.f, h - bar_h)});

  // -------------------------------------------------------------- column ---
  const float side = 12.f;
  const float cw = std::min(w - 2.f * side, app.content_max_width);
  const float cx = (w - cw) * 0.5f;

  // ---------------------------------------------------------------- hero ---
  const float hero_y = bar_h + 10.f + oy;
  const float pad = 16.f;
  const float content_x = cx + pad;
  const float content_w = cw - 2.f * pad;

  const std::string h1 = "Frame-accurate\nmotion graphics";
  const float h1_size = fs(26.f), h1_ls = 1.05f;
  const float h1_h = dl.text_height(h1, h1_size, 0.f, FontRole::Bold, h1_ls);

  const std::string para =
      "Multi-layer keyframes, node compositing, color scopes, 3D stage, scripting, and "
      "hardware-accelerated export \xE2\x80\x94 one workspace.";
  const float p_size = fs(12.5f), p_ls = 1.5f;
  const float p_h = dl.text_height(para, p_size, content_w, FontRole::Body, p_ls);

  const float btn_h = 44.f;
  const float label_s = fs(10.5f);
  const float label_h = label_s * 1.15f;
  const float gap = 8.f;
  const float cell_w = (content_w - gap) * 0.5f;
  const float cell_h = 68.f;

  float h1_y = hero_y + 16.f;
  float p_y = h1_y + h1_h + 8.f;
  float np_y = p_y + p_h + 14.f;
  float row_y = np_y + btn_h + 6.f;
  float label_y = row_y + btn_h + 14.f;
  float grid_y = label_y + label_h + 8.f;
  const int tpl_rows = 3;  // six starter tiles in two columns
  float hero_bottom = grid_y + cell_h * static_cast<float>(tpl_rows) + gap * static_cast<float>(tpl_rows - 1) + 16.f;

  const Rect hero{cx, hero_y, cw, hero_bottom - hero_y};
  ui_shadow(dl, hero, 20.f, t.shadow.a);
  Colour hero_l = t.dark ? mix(t.card_top, t.accent, 0.10f) : mix(t.panel, t.accent, 0.05f);
  Colour hero_r = t.dark ? mix(t.bg, t.panel, 0.55f) : mix(t.panel, t.bg, 0.20f);
  dl.round_rect_grad(hero, 20.f, hero_l, hero_r);
  // Accent tint that sits toward the right, like the web hero's corner glow.
  dl.round_rect_grad(hero, 20.f, with_alpha(t.accent, 0.f),
                     with_alpha(t.accent, t.dark ? 0.16f : 0.08f));
  if (t.dark)
    dl.line(hero.x + 20.f, hero.y + 0.75f, hero.right() - 20.f, hero.y + 0.75f, white(0.10f), 1.f);
  dl.round_rect_stroke(hero, 20.f, with_alpha(t.accent, t.dark ? 0.32f : 0.30f), 1.f);

  dl.text({content_x, h1_y, content_w, h1_h}, h1, h1_size, t.text, FontRole::Bold, Align::Left,
          TextAnchor::Top, h1_ls, -(h1_size * 0.035f));
  dl.text({content_x, p_y, content_w, p_h}, para, p_size, t.text_muted, FontRole::Body,
          Align::Left, TextAnchor::Top, p_ls, 0.f, content_w);

  // Primary action: New Project (spans the card width), with a plus icon.
  const Rect new_btn{content_x, np_y, content_w, btn_h};
  dl.glow(new_btn.cx(), new_btn.bottom() + 2.f, new_btn.w * 0.52f, with_alpha(t.accent, t.dark ? 0.32f : 0.20f));
  ui_shadow(dl, new_btn, 13.f, t.shadow.a * 0.8f);
  dl.round_rect_grad_v(new_btn, 13.f, mix(t.accent, white(), t.dark ? 0.26f : 0.08f), t.accent);
  dl.round_rect_stroke({new_btn.x + 0.5f, new_btn.y + 0.5f, new_btn.w - 1.f, new_btn.h - 1.f}, 12.5f,
                       white(t.dark ? 0.24f : 0.18f), 1.f);
  {
    const float nl_s = fs(14.f);
    const float nl_tw = dl.text_width("New Project", nl_s, FontRole::Semibold);
    const float ni = 16.f;
    const float nstart = new_btn.x + (new_btn.w - (ni + 7.f + nl_tw)) * 0.5f;
    draw_icon(dl, Icon::Plus, {nstart, new_btn.y + (btn_h - ni) * 0.5f, ni, ni}, t.accent_fg,
              2.3f);
    dl.text({nstart + ni + 7.f, new_btn.y, nl_tw + 8.f, btn_h}, "New Project", nl_s, t.accent_fg,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  }
  app.hits.push_back({new_btn, ActOpenNewProject, 0});

  // Secondary row: Open | Import Media.
  const float col_w = (content_w - gap) * 0.5f;
  const Rect open_btn{content_x, row_y, col_w, btn_h};
  const Rect import_btn{content_x + col_w + gap, row_y, col_w, btn_h};
  auto secondary = [&](Rect r, Icon ic, const char* label) {
    dl.round_rect_grad_v(r, 13.f, mix(t.surface, white(), t.dark ? 0.05f : 0.6f), mix(t.surface, black(), t.dark ? 0.12f : 0.f));
    dl.round_rect_stroke(r, 13.f, t.line, 1.f);
    const float isz = 17.f;
    const float tw = dl.text_width(label, fs(13.5f), FontRole::Medium);
    const float start = r.x + (r.w - (isz + 7.f + tw)) * 0.5f;
    draw_icon(dl, ic, {start, r.y + (r.h - isz) * 0.5f, isz, isz}, t.text, 1.6f);
    dl.text({start + isz + 7.f, r.y, tw + 6.f, r.h}, label, fs(13.5f), t.text, FontRole::Medium,
            Align::Left, TextAnchor::Middle, 1.f);
  };
  secondary(open_btn, Icon::Folder, "Open");
  secondary(import_btn, Icon::Upload, "Import Media");
  app.hits.push_back({open_btn, ActHomeOpen, 0});
  app.hits.push_back({import_btn, ActHomeImport, 0});

  // Starter compositions.
  dl.text({content_x, label_y, content_w, label_h}, "STARTER COMPOSITIONS", label_s,
          t.text_muted, FontRole::Semibold, Align::Left, TextAnchor::Top, 1.f, 1.1f);
  const auto& tpls = starter_templates();
  // Poster tint per starter: violet, sky, rose, amber, indigo, magenta.
  const Colour tints[6] = {hex(0x8b7cff), hex(0x2fa8e0), hex(0xe0568f),
                           hex(0xe7913a), hex(0x5865f2), hex(0xc04bd8)};
  for (int i = 0; i < 6 && i < static_cast<int>(tpls.size()); ++i) {
    const int col = i % 2, row = i / 2;
    const Rect c{content_x + col * (cell_w + gap), grid_y + row * (cell_h + gap), cell_w,
                 cell_h};
    ui_card(dl, t, c, 14.f, true);
    // Mini poster: tinted tile with a play mark, bars and the aspect badge.
    const float tn = cell_w < 150.f ? 34.f : 46.f;
    const Rect thumb{c.x + 8.f, c.y + (cell_h - tn) * 0.5f, tn, tn};
    const float k = tn / 46.f;
    const Colour tint = tints[i];
    dl.round_rect_grad_v(thumb, 11.f, mix(tint, white(), 0.24f), mix(tint, black(), 0.10f));
    dl.round_rect_stroke(thumb, 11.f, with_alpha(white(), 0.22f), 1.f);
    dl.round_rect({thumb.x + 9.f * k, thumb.y + 25.f * k, 28.f * k, 4.f}, 2.f, with_alpha(white(), 0.88f));
    dl.round_rect({thumb.x + 9.f * k, thumb.y + 32.f * k, 17.f * k, 4.f}, 2.f, with_alpha(white(), 0.55f));
    dl.text({thumb.x, thumb.y + 5.f * k, thumb.w - 5.f, 10.f}, tpls[i].badge, fs(7.5f),
            with_alpha(white(), 0.92f), FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
    const float tx = thumb.right() + (cell_w < 150.f ? 7.f : 9.f);
    const float tw = c.right() - (cell_w < 150.f ? 7.f : 9.f) - tx;
    dl.text({tx, c.y + 16.f, tw, 16.f},
            elide(dl, tpls[i].title, fs(12.5f), FontRole::Semibold, tw), fs(12.5f), t.text,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
    dl.text({tx, c.y + 34.f, tw, 14.f},
            elide(dl, tpls[i].desc, fs(10.5f), FontRole::Body, tw), fs(10.5f), t.text_muted,
            FontRole::Body, Align::Left, TextAnchor::Middle, 1.f);
    app.hits.push_back({c, ActTemplate, i});
  }

  // ------------------------------------------------------ recent projects ---
  float ry = hero_bottom + 12.f;
  const float head_size = fs(17.f);
  const std::string htext = "Recent Projects";
  const float hw = dl.text_width(htext, head_size, FontRole::Bold);
  const float head_h = head_size * 1.15f;
  dl.text({cx, ry, hw + 6.f, head_h}, htext, head_size, t.text, FontRole::Bold, Align::Left,
          TextAnchor::Top, 1.f, -0.3f);
  const float count_w = std::max(18.f, dl.text_width("0", fs(11.f), FontRole::Mono) + 10.f);
  const Rect count_badge{cx + hw + 8.f, ry + (head_h - 18.f) * 0.5f, count_w, 18.f};
  dl.round_rect(count_badge, 6.f, with_alpha(t.surface, 0.6f));
  dl.text(count_badge, "0", fs(11.f), t.text_muted, FontRole::Mono, Align::Center,
          TextAnchor::Middle, 1.f);

  const float sy = ry + head_h + 8.f;
  const Rect search{cx, sy, cw, 40.f};
  ui_well(dl, t, search, 12.f);
  draw_icon(dl, Icon::Search, {search.x + 13.f, search.y + (search.h - 16.f) * 0.5f, 16.f, 16.f},
            t.text_dim, 1.6f);
  dl.text({search.x + 35.f, search.y, search.w - 45.f, search.h}, "Search projects...", fs(13.f),
          t.text_dim, FontRole::Body, Align::Left, TextAnchor::Middle, 1.f);
  app.hits.push_back({search, ActHomeSearch, 0});

  // Empty state card. It centres its content and stays inside the screen when
  // there is room; on very short screens it simply reaches the bottom edge.
  const float cy0 = search.bottom() + 8.f;
  const float avail = h - cy0 - 12.f;
  const std::string desc =
      "Create a blank composition, pick a starter template, or import media to begin.";
  const float d_size = fs(12.f), d_ls = 1.45f;
  const float d_w = std::min(260.f, cw - 48.f);
  const float d_h = dl.text_height(desc, d_size, d_w, FontRole::Body, d_ls);
  const float title_s = fs(14.5f);
  const float icon_box = 42.f;
  const float inner_need = 16.f + icon_box + 10.f + title_s * 1.2f + 4.f + d_h + 12.f + btn_h +
                           16.f;
  const float card_h = std::max(std::min(avail, 340.f), inner_need);

  const Rect card{cx, cy0, cw, card_h};
  ui_card(dl, t, card, 18.f, true);

  float yy = card.y + std::max(16.f, (card_h - inner_need) * 0.5f);
  const Rect ib{card.cx() - icon_box * 0.5f, yy, icon_box, icon_box};
  dl.round_rect_grad_v(ib, 14.f, mix(t.surface, t.accent, 0.18f), mix(t.surface, black(), 0.10f));
  dl.round_rect_stroke(ib, 14.f, with_alpha(t.accent, 0.35f), 1.f);
  draw_icon(dl, Icon::Film, ib.inset(10.f), mix(t.accent, t.text, 0.25f), 1.8f);
  yy += icon_box + 10.f;
  dl.text({card.x + 12.f, yy, card.w - 24.f, title_s * 1.2f}, "No projects yet", title_s, t.text,
          FontRole::Semibold, Align::Center, TextAnchor::Top, 1.f, -0.2f);
  yy += title_s * 1.2f + 4.f;
  dl.text({card.cx() - d_w * 0.5f, yy, d_w, d_h}, desc, d_size, t.text_muted, FontRole::Body,
          Align::Center, TextAnchor::Top, d_ls, 0.f, d_w);
  yy += d_h + 12.f;

  const char* l1 = "Create Project";
  const char* l2 = "Import Media";
  const float l1_tw = dl.text_width(l1, fs(13.f), FontRole::Semibold);
  const float w1 = 14.f + 6.f + l1_tw + 30.f;
  const float w2 = dl.text_width(l2, fs(13.f), FontRole::Medium) + 34.f;
  float bx = card.cx() - (w1 + 8.f + w2) * 0.5f;
  const Rect create_btn{bx, yy, w1, btn_h};
  dl.glow(create_btn.cx(), create_btn.bottom() + 1.f, w1 * 0.6f, with_alpha(t.accent, t.dark ? 0.28f : 0.18f));
  dl.round_rect_grad_v(create_btn, 12.f, mix(t.accent, white(), t.dark ? 0.24f : 0.08f), t.accent);
  {
    const float gx = create_btn.x + (w1 - (14.f + 6.f + l1_tw)) * 0.5f;
    draw_icon(dl, Icon::Plus, {gx, create_btn.y + (btn_h - 14.f) * 0.5f, 14.f, 14.f},
              t.accent_fg, 2.1f);
    dl.text({gx + 20.f, create_btn.y, l1_tw + 6.f, btn_h}, l1, fs(13.f), t.accent_fg,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  }
  app.hits.push_back({create_btn, ActHomeCreate, 0});
  bx += w1 + 8.f;
  const Rect imp_btn{bx, yy, w2, btn_h};
  dl.round_rect(imp_btn, 12.f, t.chip);
  dl.round_rect_stroke(imp_btn, 12.f, t.line, 1.f);
  dl.text(imp_btn, l2, fs(13.f), t.text, FontRole::Medium, Align::Center, TextAnchor::Middle,
          1.f);
  app.hits.push_back({imp_btn, ActHomeImport, 0});
  dl.pop_clip();

  // Scroll range: the end of the empty-state card plus a small bottom margin.
  app.page_scroll_max = std::max(0.f, cy0 + card_h + 12.f - h);
  app.page_scroll = std::clamp(app.page_scroll, 0.f, app.page_scroll_max);

  // ------------------------------------------------------------- top bar ---
  dl.round_rect_grad_v({0, 0, w, bar_h}, 0.f, mix(t.panel, t.card_top, 0.55f), t.panel);
  dl.line(0, bar_h, w, bar_h, t.line, 1.f);
  if (t.dark) dl.line(0, 0.5f, w, 0.5f, white(0.06f), 1.f);

  // Brand mark: the supplied Motion Studio logo image (ring + MS tile), drawn
  // from the baked pixels. Not a drawn text badge.
  const float logo_sz = 32.f;
  Rect logo{12.f, (bar_h - logo_sz) * 0.5f, logo_sz, logo_sz};
  dl.image(logo, "logo", 8.f, 1.f);
  dl.text({logo.right() + 8.f, 0, 200.f, bar_h}, "MotionStudio", fs(13.5f), t.text,
          FontRole::Bold, Align::Left, TextAnchor::Middle, 1.f, -0.1f);

  const float top_btn = 36.f;
  const Rect gear{w - 12.f - top_btn, (bar_h - top_btn) * 0.5f, top_btn, top_btn};
  dl.round_rect(gear, 12.f, t.chip);
  dl.round_rect_stroke(gear, 12.f, t.line, 1.f);
  draw_icon(dl, Icon::Gear, gear.inset(9.f), t.text, 1.5f);
  app.hits.push_back({gear, ActHomeSettings, 0});

  // Plugins button: opens the Plugins sheet (built-in modules + .msp plugins).
  const Rect plug{gear.x - 6.f - top_btn, gear.y, top_btn, top_btn};
  dl.round_rect(plug, 12.f, t.chip);
  dl.round_rect_stroke(plug, 12.f, t.line, 1.f);
  draw_icon(dl, Icon::Plug, plug.inset(9.f), t.text, 1.5f);
  app.hits.push_back({plug, ActHomePlugins, 0});
}

}  // namespace ui
}  // namespace ms
