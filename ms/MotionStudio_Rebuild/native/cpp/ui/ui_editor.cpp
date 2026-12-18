#include "ui_internal.hpp"
#include <algorithm>

namespace ms {
namespace ui {

// Editor shell placeholder. This file is replaced screen by screen as the
// workspaces move from the web UI to C++: viewer + transport first, then
// timeline / graph editor, inspector, nodes, 3D, color, audio, script, export.
// For now it proves the navigation (Home -> project -> Editor -> Back).

void layout_editor(App& app, DrawList& dl, float w, float h) {
  const Theme t = app.light ? theme_light() : theme_dark();
  dl.rect({0, 0, w, h}, t.bg);
  dl.glow(-w * 0.1f, -30.f, w * 0.9f, with_alpha(t.accent, t.dark ? 0.12f : 0.08f));

  const float bar_h = 58.f;
  dl.rect({0, 0, w, bar_h}, with_alpha(t.panel, 0.94f));
  dl.line(0, bar_h, w, bar_h, t.line, 1.f);

  const Rect back{12.f, (bar_h - 36.f) * 0.5f, 36.f, 36.f};
  dl.round_rect(back, 11.f, t.chip);
  dl.round_rect_stroke(back, 11.f, t.line, 1.f);
  draw_icon(dl, Icon::ArrowLeft, back.inset(8.f), t.text, 1.8f);
  app.hits.push_back({back, ActBackHome, 0});

  const float title_x = back.right() + 10.f;
  const float title_w = w - title_x - 14.f;
  dl.text({title_x, 0, title_w, bar_h},
          elide(dl, app.project_title, fs(14.f), FontRole::Bold, title_w), fs(14.f), t.text,
          FontRole::Bold, Align::Left, TextAnchor::Middle, 1.f, -0.1f);

  // Placeholder card.
  const float cw = std::min(w - 24.f, 420.f);
  const float card_x = (w - cw) * 0.5f;
  const std::string para =
      "This is the new C++ shell. The full editor — viewer, timeline, inspector, keyframes, "
      "nodes, 3D, color, audio, script and export — is being ported next.";
  const float p_size = fs(13.f), p_ls = 1.5f;
  const float p_w = cw - 48.f;
  const float p_h = dl.text_height(para, p_size, p_w, FontRole::Body, p_ls);
  const float card_h = 20.f + 26.f + 8.f + p_h + 18.f;
  const Rect card{card_x, bar_h + 16.f, cw, card_h};
  dl.round_rect(card, 16.f, with_alpha(t.panel, 0.85f));
  dl.round_rect_stroke(card, 16.f, t.line_soft, 1.f);
  dl.text({card.x + 16.f, card.y + 20.f, card.w - 32.f, 26.f}, "Native C++ UI", fs(18.f), t.text,
          FontRole::Bold, Align::Center, TextAnchor::Middle, 1.f, -0.2f);
  dl.text({card.x + 24.f, card.y + 54.f, p_w, p_h}, para, p_size, t.text_muted, FontRole::Body,
          Align::Center, TextAnchor::Top, p_ls, 0.f, p_w);

  // Back to projects.
  const char* label = "Back to projects";
  const float bw = dl.text_width(label, fs(13.f), FontRole::Medium) + 36.f;
  const Rect btn{(w - bw) * 0.5f, card.bottom() + 14.f, bw, 44.f};
  dl.round_rect(btn, 12.f, t.chip);
  dl.round_rect_stroke(btn, 12.f, t.line, 1.f);
  dl.text(btn, label, fs(13.f), t.text, FontRole::Medium, Align::Center, TextAnchor::Middle, 1.f);
  app.hits.push_back({btn, ActBackHome, 0});
}

}  // namespace ui
}  // namespace ms
