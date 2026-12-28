#include "ui_internal.hpp"

namespace ms {
namespace ui {

Theme theme_dark() {
  Theme t;
  t.dark = true;
  t.bg = hex(0x090c14);
  t.panel = hex(0x111725);
  t.panel_alt = hex(0x151e2e);
  t.surface = hex(0x1d2940);
  t.border = hex(0x29364c);
  t.border_strong = hex(0x40516d);
  t.text = hex(0xf0f3fb);
  t.text_muted = hex(0xa6b1c5);
  t.text_dim = hex(0x71809a);
  t.accent = hex(0xa99aff);
  t.accent_strong = hex(0x8875f2);
  t.accent_fg = hex(0x100d20);
  t.viewer_bg = hex(0x070a11);
  t.selection = hex(0x8b7cff);
  t.playhead = hex(0xffbd66);
  t.scrim = black(0.64f);
  // --at-* helpers from atelier.css.
  t.line = with_alpha(t.border_strong, 0.55f);
  t.line_soft = with_alpha(t.border_strong, 0.35f);
  t.chip = with_alpha(t.surface, 0.85f);
  t.field = mix(t.bg, t.panel, 0.18f);
  t.card_top = hex(0x1b2539);
  t.card_bot = hex(0x131a2a);
  t.recess = hex(0x0a0e17);
  t.shadow = black(0.50f);
  t.accent_soft = with_alpha(t.accent, 0.14f);
  return t;
}

Theme theme_light() {
  Theme t;
  t.dark = false;
  t.bg = hex(0xeceef1);
  t.panel = hex(0xfbfbfc);
  t.panel_alt = hex(0xf2f3f6);
  t.surface = hex(0xe3e5eb);
  t.border = hex(0xd3d6de);
  t.border_strong = hex(0xb9bec9);
  t.text = hex(0x131418);
  t.text_muted = hex(0x4e525d);
  t.text_dim = hex(0x767b87);
  t.accent = hex(0x5b46d6);
  t.accent_strong = hex(0x4a37bd);
  t.accent_fg = hex(0xffffff);
  t.viewer_bg = hex(0xdfe2e8);
  t.selection = hex(0x2563eb);
  t.playhead = hex(0xc87800);
  t.scrim = hex(0x12141a, 0.32f);
  t.line = with_alpha(t.border_strong, 0.55f);
  t.line_soft = with_alpha(t.border_strong, 0.35f);
  t.chip = with_alpha(t.surface, 0.85f);
  t.field = mix(t.bg, t.panel, 0.18f);
  t.card_top = hex(0xffffff);
  t.card_bot = hex(0xf4f6fa);
  t.recess = hex(0xe9ebf1);
  t.shadow = hex(0x141a2b, 0.14f);
  t.accent_soft = with_alpha(t.accent, 0.10f);
  return t;
}

// ---------------------------------------------------------- style kit ----

void ui_shadow(DrawList& dl, Rect r, float radius, float alpha) {
  if (alpha <= 0.f) return;
  static const float kOff[4] = {1.f, 2.5f, 4.5f, 7.f};
  static const float kGrow[4] = {0.f, 1.5f, 3.f, 5.f};
  static const float kA[4] = {0.50f, 0.30f, 0.16f, 0.07f};
  for (int i = 0; i < 4; ++i) {
    const float g = kGrow[i];
    dl.round_rect({r.x - g, r.y + kOff[i] - g * 0.25f, r.w + 2.f * g, r.h + 2.f * g},
                  radius + g, black(alpha * kA[i]));
  }
}

void ui_card(DrawList& dl, const Theme& t, Rect r, float radius, bool shadow) {
  if (r.w <= 0.f || r.h <= 0.f) return;
  if (shadow) ui_shadow(dl, r, radius, t.shadow.a);
  dl.round_rect_grad_v(r, radius, t.card_top, t.card_bot);
  if (t.dark) {
    // Top highlight hairline: the light catches the top edge only.
    dl.line(r.x + radius, r.y + 0.75f, r.right() - radius, r.y + 0.75f, white(0.09f), 1.f);
  }
  dl.round_rect_stroke(r, radius, t.line, 1.f);
}

void ui_well(DrawList& dl, const Theme& t, Rect r, float radius) {
  dl.round_rect(r, radius, t.recess);
  dl.round_rect_stroke(r, radius, t.dark ? with_alpha(white(1.f), 0.05f) : t.line_soft, 1.f);
}

void ui_glass(DrawList& dl, const Theme& t, Rect r, float radius) {
  dl.round_rect(r, radius, with_alpha(t.panel, t.dark ? 0.80f : 0.86f));
  dl.round_rect_stroke(r, radius, t.dark ? with_alpha(white(1.f), 0.09f) : t.line, 1.f);
}

float dock_badge(DrawList& dl, const Theme& t, float top, float head_h, Icon icon) {
  const Rect b{12.f, top + (head_h - 24.f) * 0.5f, 24.f, 24.f};
  dl.round_rect_grad_v(b, 8.f, mix(t.accent, white(), t.dark ? 0.18f : 0.06f), t.accent_strong);
  dl.round_rect_stroke(b, 8.f, with_alpha(white(), 0.22f), 1.f);
  draw_icon(dl, icon, b.inset(6.f), t.accent_fg, 1.8f);
  return b.right() + 8.f;
}

float ws_header(DrawList& dl, const Theme& t, float w, float top, Icon icon, const char* title,
                const char* sub) {
  const float h = kWsHeaderH;
  dl.round_rect_grad_v({0, top, w, h}, 0.f, mix(t.panel, t.card_top, 0.5f), t.panel);
  dl.line(0, top + h, w, top + h, t.line, 1.f);
  const Rect badge{12.f, top + (h - 28.f) * 0.5f, 28.f, 28.f};
  dl.round_rect_grad_v(badge, 9.f, mix(t.accent, white(), t.dark ? 0.18f : 0.06f),
                       t.accent_strong);
  dl.round_rect_stroke(badge, 9.f, with_alpha(white(), 0.22f), 1.f);
  draw_icon(dl, icon, badge.inset(7.f), t.accent_fg, 1.9f);
  const float tx = badge.right() + 9.f;
  const float ts = fs(13.f);
  const float tw = dl.text_width(title, ts, FontRole::Semibold);
  dl.text({tx, top, std::min(tw + 12.f, std::max(10.f, w - tx - 8.f)), h}, title, ts, t.text,
          FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, -0.1f);
  const float sx = tx + tw + 8.f;
  if (sub && *sub) {
    const float ss = fs(9.5f);
    const float sw = w - sx - 8.f;
    if (sw > 8.f)
      dl.text({sx, top, sw, h}, elide(dl, sub, ss, FontRole::Mono, sw), ss, t.text_dim,
              FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
  }
  return sx;
}

void ui_label(DrawList& dl, const Theme& t, Rect r, const std::string& text, Align align) {
  dl.text(r, text, fs(10.f), t.text_muted, FontRole::Semibold, align, TextAnchor::Middle,
          1.f, 0.9f);
}

}  // namespace ui
}  // namespace ms
