#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>
#include <utility>

namespace ms {
namespace ui {

// Compositing workspace: effect stack dock.
//
// Shows the effect stack of the selected layer. Each card has the effect
// name, Up / Down (stack order), bypass (eye) and remove (trash) buttons, and
// one slider per effect parameter. "+ Add" opens a picker with the built-in
// CPU effects; the list of cards scrolls when it is taller than the dock.
// Gestures: App::pointer_down() sends slider drags through set_ws_slider()
// (SliderId SlFxBase + effect * 2 + param) and page drags through
// page_scroll. Effects are stored on Layer::effects and synced to the
// engine's clip effect stack by ui_bridge.cpp (sync_clips / pull_layers).

namespace {

const EffectDef kEffects[] = {
    {"glow", "Glow", "Soft bloom",
     2,
     {{"amount", "Amount", 0.f, 1.f, 0.05f, 0.5f, 2, ""},
      {"radius", "Radius", 1.f, 40.f, 1.f, 8.f, 0, " px"}}},
    {"blur", "Blur", "Gaussian blur",
     1,
     {{"radius", "Radius", 0.f, 24.f, 0.5f, 4.f, 1, " px"}, {}}},
    {"brightness_contrast", "Bright / Contrast", "Tone control",
     2,
     {{"brightness", "Brightness", -1.f, 1.f, 0.05f, 0.15f, 2, ""},
      {"contrast", "Contrast", 0.5f, 2.f, 0.05f, 1.15f, 2, ""}}},
    {"saturation", "Saturation", "Colour intensity",
     1,
     {{"amount", "Amount", 0.f, 2.f, 0.05f, 1.4f, 2, ""}, {}}},
    {"hue_shift", "Hue Shift", "Turn the colour wheel",
     1,
     {{"degrees", "Degrees", -180.f, 180.f, 5.f, 30.f, 0, "\xC2\xB0"}, {}}},
    {"vignette", "Vignette", "Dark corners",
     2,
     {{"strength", "Strength", 0.f, 1.f, 0.05f, 0.6f, 2, ""},
      {"radius", "Radius", 0.2f, 2.f, 0.05f, 0.9f, 2, ""}}},
    {"noise", "Film Grain", "Grain over the layer",
     2,
     {{"amount", "Amount", 0.f, 1.f, 0.02f, 0.2f, 2, ""},
      {"seed", "Seed", 1.f, 99.f, 1.f, 3.f, 0, ""}}},
    {"pixelate", "Pixelate", "Blocks of colour",
     1,
     {{"size", "Size", 2.f, 64.f, 1.f, 12.f, 0, " px"}, {}}},
};
constexpr int kFxCount = static_cast<int>(sizeof(kEffects) / sizeof(kEffects[0]));

bool has_selected_layer(const App& app) {
  return app.selected_layer >= 0 && app.selected_layer < static_cast<int>(app.layers.size());
}

}  // namespace

int effect_def_count() { return kFxCount; }

const EffectDef& effect_def(int index) {
  return kEffects[std::clamp(index, 0, kFxCount - 1)];
}

int effect_def_index(const std::string& id) {
  for (int i = 0; i < kFxCount; ++i)
    if (id == kEffects[i].id) return i;
  return -1;
}

// ------------------------------------------------------------- stack ops ----

bool App::fx_add(int def_index) {
  if (def_index < 0 || def_index >= kFxCount || !has_selected_layer(*this)) return false;
  const EffectDef& d = kEffects[def_index];
  ClipEffect fx;
  fx.id = d.id;
  fx.enabled = true;
  fx.p0 = d.p[0].def;
  fx.p1 = d.params > 1 ? d.p[1].def : 0.f;
  layers[static_cast<size_t>(selected_layer)].effects.push_back(std::move(fx));
  selected_key = -1;
  needs_frame = true;
  return true;
}

void App::fx_remove(int effect_index) {
  if (!has_selected_layer(*this)) return;
  auto& fx = layers[static_cast<size_t>(selected_layer)].effects;
  if (effect_index < 0 || effect_index >= static_cast<int>(fx.size())) return;
  fx.erase(fx.begin() + effect_index);
  needs_frame = true;
}

void App::fx_toggle(int effect_index) {
  if (!has_selected_layer(*this)) return;
  auto& fx = layers[static_cast<size_t>(selected_layer)].effects;
  if (effect_index < 0 || effect_index >= static_cast<int>(fx.size())) return;
  fx[static_cast<size_t>(effect_index)].enabled = !fx[static_cast<size_t>(effect_index)].enabled;
  needs_frame = true;
}

void App::fx_move(int effect_index, int direction) {
  if (!has_selected_layer(*this) || direction == 0) return;
  auto& fx = layers[static_cast<size_t>(selected_layer)].effects;
  const int to = effect_index + (direction < 0 ? -1 : 1);
  if (effect_index < 0 || effect_index >= static_cast<int>(fx.size()) || to < 0 ||
      to >= static_cast<int>(fx.size()))
    return;
  std::swap(fx[static_cast<size_t>(effect_index)], fx[static_cast<size_t>(to)]);
  needs_frame = true;
}

void App::fx_clear() {
  if (!has_selected_layer(*this)) return;
  auto& fx = layers[static_cast<size_t>(selected_layer)].effects;
  if (fx.empty()) return;
  fx.clear();
  needs_frame = true;
}

// ----------------------------------------------------------------- layout ---

void layout_effects(App& app, DrawList& dl, const Theme& t, float w, float h, float top,
                    float dock_h) {
  const float bottom = top + dock_h;
  const Rect dock{0, top, w, dock_h};
  app.fx_dock_rect = dock;
  dl.rect(dock, t.panel);
  dl.line(0, top, w, top, t.line, 1.f);

  const bool has_layer = has_selected_layer(app);
  const Layer* layer = has_layer ? &app.layers[app.selected_layer] : nullptr;
  const int nfx = layer ? static_cast<int>(layer->effects.size()) : 0;

  // --------------------------------------------------------------- header ---
  const float head_h = 44.f;
  const char* title = "Effects";
  const float title_x = dock_badge(dl, t, top, head_h, Icon::Layers);
  dl.text({title_x, top, 90.f, head_h}, title, fs(12.5f), t.text, FontRole::Semibold, Align::Left,
          TextAnchor::Middle, 1.f, -0.1f);
  const float title_w = dl.text_width(title, fs(12.5f), FontRole::Semibold);

  const float chip_s = fs(10.5f), chip_h = 30.f;
  const float add_tw = dl.text_width("Add", chip_s, FontRole::Semibold);
  const float add_w = 10.f + 13.f + 5.f + add_tw + 10.f;
  const Rect add_r{w - 10.f - add_w, top + (head_h - chip_h) * 0.5f, add_w, chip_h};
  dl.round_rect_grad(add_r, 10.f, t.accent, mix(t.accent, white(), t.dark ? 0.26f : 0.10f));
  if (app.fx_add_menu)
    dl.round_rect_stroke({add_r.x - 2.f, add_r.y - 2.f, add_r.w + 4.f, add_r.h + 4.f}, 12.f,
                         with_alpha(t.accent, 0.45f), 1.f);
  draw_icon(dl, Icon::Plus, {add_r.x + 10.f, add_r.cy() - 6.5f, 13.f, 13.f}, t.accent_fg, 2.2f);
  dl.text({add_r.x + 10.f + 13.f + 5.f, add_r.y, add_tw + 6.f, add_r.h}, "Add", chip_s,
          t.accent_fg, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  app.hits.push_back({{add_r.x - 3.f, top, add_r.w + 6.f, head_h}, ActFxAddMenu, 0});

  float sub_right = add_r.x - 6.f;
  if (nfx > 0) {
    const float clr_tw = dl.text_width("Clear", chip_s, FontRole::Semibold);
    const float clr_w = clr_tw + 18.f;
    const Rect clr_r{sub_right - clr_w, top + (head_h - chip_h) * 0.5f, clr_w, chip_h};
    dl.round_rect(clr_r, 9.f, t.chip);
    dl.round_rect_stroke(clr_r, 9.f, t.line, 1.f);
    dl.text(clr_r, "Clear", chip_s, t.text_muted, FontRole::Semibold, Align::Center,
            TextAnchor::Middle, 1.f);
    app.hits.push_back({{clr_r.x - 3.f, top, clr_r.w + 6.f, head_h}, ActFxClear, 0});
    sub_right = clr_r.x - 6.f;
  }
  if (has_layer) {
    const float sub_x = title_x + title_w + 8.f;
    const float sub_w = std::max(8.f, sub_right - sub_x);
    dl.text({sub_x, top, sub_w, head_h},
            elide(dl, "\xC2\xB7 " + layer->name, fs(10.5f), FontRole::Medium, sub_w - 4.f),
            fs(10.5f), t.text_muted, FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  }
  dl.line(0, top + head_h, w, top + head_h, t.line_soft, 1.f);

  // ------------------------------------------------------------ card list ---
  const float list_y = top + head_h;
  const float list_h = std::max(0.f, bottom - list_y);
  const Rect list{0, list_y, w, list_h};
  app.fx_list_rect = list;
  app.page_rect = list;

  const float card_w = w - 20.f;
  const float gap = 8.f;
  float content_h = 16.f;
  for (int i = 0; i < nfx; ++i) {
    const int di = effect_def_index(layer->effects[static_cast<size_t>(i)].id);
    const int npar = di >= 0 ? kEffects[di].params : 0;
    content_h += 44.f + static_cast<float>(npar) * 38.f + 8.f + gap;
  }
  app.page_scroll_max = std::max(0.f, content_h - list_h);
  app.page_scroll = std::clamp(app.page_scroll, 0.f, app.page_scroll_max);

  if (!has_layer) {
    dl.text({16.f, list_y, w - 32.f, list_h}, "Select a layer to add effects.",
            fs(10.5f), t.text_muted, FontRole::Body, Align::Center, TextAnchor::Middle, 1.45f,
            0.f, w - 32.f);
  } else if (nfx == 0) {
    const std::string line1 = "No effects on " + layer->name;
    const float br = 24.f;
    const float gy = list_y + std::max(10.f, (list_h - (2.f * br + 86.f)) * 0.5f);
    // Empty state: soft accent halo with an icon badge, title and hint.
    dl.glow(w * 0.5f, gy + br, 84.f, with_alpha(t.accent, t.dark ? 0.20f : 0.10f));
    dl.circle(w * 0.5f, gy + br, br, with_alpha(t.accent, t.dark ? 0.14f : 0.09f));
    dl.ring(w * 0.5f, gy + br, br, 1.2f, with_alpha(t.accent, 0.45f));
    draw_icon(dl, Icon::Sliders, {w * 0.5f - 11.f, gy + br - 11.f, 22.f, 22.f},
              mix(t.accent, t.text, 0.25f), 1.8f);
    dl.text({16.f, gy + 2.f * br + 12.f, w - 32.f, 20.f},
            elide(dl, line1, fs(12.5f), FontRole::Semibold, w - 32.f), fs(12.5f), t.text,
            FontRole::Semibold, Align::Center, TextAnchor::Middle, 1.f);
    dl.text({16.f, gy + 2.f * br + 34.f, w - 32.f, 34.f},
            "Tap + Add to apply an effect to this layer.", fs(10.5f), t.text_muted,
            FontRole::Body, Align::Center, TextAnchor::Top, 1.4f, 0.f, w - 32.f);
  } else {
    dl.push_clip(list);
    float y = list_y + 8.f - app.page_scroll;
    const float btn_w = 30.f, btn_g = 2.f, btn_h = 30.f;
    for (int i = 0; i < nfx; ++i) {
      const ClipEffect& fx = layer->effects[static_cast<size_t>(i)];
      const int di = effect_def_index(fx.id);
      const EffectDef* d = di >= 0 ? &kEffects[di] : nullptr;
      const int npar = d ? d->params : 0;
      const float card_h = 44.f + static_cast<float>(npar) * 38.f + 8.f;
      const Rect card{10.f, y, card_w, card_h};
      if (card.bottom() < list_y - 4.f || card.y > list.bottom() + 4.f) {
        y += card_h + gap;
        continue;
      }
      ui_card(dl, t, card, 14.f, false);
      if (!fx.enabled) dl.round_rect(card, 14.f, with_alpha(t.panel, 0.55f));

      // Header: status dot, effect name and the four icon buttons.
      dl.circle(card.x + 16.f, card.y + 22.f, 3.5f, fx.enabled ? t.accent : t.text_dim);
      const float btns_w = 4.f * btn_w + 3.f * btn_g;
      const float name_x = card.x + 26.f;
      const float name_w = std::max(20.f, card.right() - 6.f - btns_w - 6.f - name_x);
      dl.text({name_x, card.y + 6.f, name_w, 32.f},
              elide(dl, d ? d->name : fx.id, fs(11.5f), FontRole::Semibold, name_w), fs(11.5f),
              fx.enabled ? t.text : t.text_dim, FontRole::Semibold, Align::Left,
              TextAnchor::Middle, 1.f);

      float bx = card.right() - 6.f - btns_w;
      auto btn_box = [&](bool active) {
        const Rect r{bx, card.y + 7.f, btn_w, btn_h};
        dl.round_rect(r, 9.f, active ? with_alpha(t.accent, t.dark ? 0.20f : 0.14f) : t.chip);
        dl.round_rect_stroke(r, 9.f, active ? with_alpha(t.accent, 0.55f) : t.line_soft, 1.f);
        return r;
      };
      // Up and Down: drawn chevrons (no arrow icons in the icon set).
      for (int dir = 0; dir < 2; ++dir) {
        const bool up = dir == 0;
        const int to = i + (up ? -1 : 1);
        const bool can = to >= 0 && to < nfx;
        const Rect r = btn_box(false);
        const Colour c = can ? t.text_muted : t.text_dim;
        const float cx = r.cx(), cy = r.cy(), s = 4.5f;
        dl.line(cx - s, cy + (up ? s : -s), cx, cy + (up ? -s : s), c, 1.8f);
        dl.line(cx, cy + (up ? -s : s), cx + s, cy + (up ? s : -s), c, 1.8f);
        if (can)
          app.hits.push_back({{r.x - 2.f, card.y + 3.f, r.w + 4.f, 38.f}, ActFxMove, i * 2 + dir});
        bx += btn_w + btn_g;
      }
      {
        const Rect r = btn_box(!fx.enabled);
        draw_icon(dl, fx.enabled ? Icon::Eye : Icon::EyeOff, r.inset(8.f),
                  fx.enabled ? t.text_muted : t.accent, 1.6f);
        app.hits.push_back({{r.x - 2.f, card.y + 3.f, r.w + 4.f, 38.f}, ActFxToggle, i});
        bx += btn_w + btn_g;
      }
      {
        const Rect r = btn_box(false);
        const Colour danger = t.dark ? hex(0xfb7185) : hex(0xbe123c);
        draw_icon(dl, Icon::Trash, r.inset(8.f), danger, 1.6f);
        app.hits.push_back({{r.x - 2.f, card.y + 3.f, r.w + 4.f, 38.f}, ActFxRemove, i});
        bx += btn_w + btn_g;
      }
      dl.line(card.x + 10.f, card.y + 42.f, card.right() - 10.f, card.y + 42.f, t.line_soft, 1.f);

      // Parameter sliders.
      float py = card.y + 44.f;
      if (!d) {
        dl.text({card.x + 14.f, py, card.w - 28.f, 34.f},
                "Set by another tool; not editable here.", fs(9.5f), t.text_dim, FontRole::Body,
                Align::Left, TextAnchor::Middle, 1.f);
      } else {
        for (int p = 0; p < npar; ++p) {
          const EffectParamDef& pd = d->p[p];
          const float v = p == 0 ? fx.p0 : fx.p1;
          slider_row(app, dl, t, {card.x + 10.f, py, card.w - 20.f, 38.f}, SlFxBase + i * 2 + p,
                     pd.label, pd.lo, pd.hi, pd.step, v, fmt_value(v, pd.decimals, pd.unit));
          py += 38.f;
        }
      }
      y += card_h + gap;
    }
    dl.pop_clip();
  }

  // ------------------------------------------------------------ add picker ---
  if (app.fx_add_menu) {
    const float mw = std::min(w - 16.f, 220.f);
    const float mpad = 6.f, mrow = 40.f, mhdr = 24.f;
    const float mh = mpad * 2.f + mhdr + static_cast<float>(kFxCount) * mrow;
    const float mx = std::clamp(add_r.right() - mw, 8.f, std::max(8.f, w - mw - 8.f));
    const float my = std::clamp(top + head_h + 2.f, 8.f, std::max(8.f, h - mh - 8.f));
    const Rect box{mx, my, mw, mh};
    // The scrim hit goes in first, so the item hits (added later) win.
    app.hits.push_back({{0, 0, w, h}, ActFxAddMenuClose, 0});
    ui_card(dl, t, box, 16.f);
    const float hy = box.y + mpad;
    dl.text({box.x + 12.f, hy, box.w - 24.f, mhdr}, "Add effect", fs(9.5f), t.text_muted,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 0.8f);
    dl.line(box.x + mpad, hy + mhdr, box.right() - mpad, hy + mhdr, t.line_soft, 1.f);
    float ry = hy + mhdr;
    for (int i = 0; i < kFxCount; ++i) {
      const Rect r{box.x + mpad, ry + 2.f, box.w - 2.f * mpad, mrow - 4.f};
      dl.round_rect(r, 10.f, with_alpha(t.surface, t.dark ? 0.42f : 0.55f));
      dl.circle(r.x + 14.f, r.cy(), 7.f, with_alpha(t.accent, t.dark ? 0.22f : 0.16f));
      dl.circle(r.x + 14.f, r.cy(), 3.4f, t.accent);
      const float tx = r.x + 28.f;
      const float tw = r.right() - 8.f - tx;
      dl.text({tx, r.y, tw, r.h},
              elide(dl, kEffects[i].name, fs(11.f), FontRole::Medium, tw), fs(11.f), t.text,
              FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
      dl.text({tx, r.y, tw, r.h},
              elide(dl, kEffects[i].blurb, fs(8.5f), FontRole::Mono, tw), fs(8.5f), t.text_dim,
              FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
      app.hits.push_back({r, ActFxAdd, i});
      ry += mrow;
    }
  }
}

}  // namespace ui
}  // namespace ms
