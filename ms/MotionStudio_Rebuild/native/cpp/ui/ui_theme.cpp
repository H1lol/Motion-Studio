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
  return t;
}

}  // namespace ui
}  // namespace ms
