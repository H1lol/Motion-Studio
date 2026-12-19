#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace ms {
namespace ui {

// Editor shell. Mirrors the phone layout of the Atelier web editor
// (EditorShell.tsx): top bar with Back, logo, project title and the Export
// button; a scrollable workspace tab strip; then the workspace body. Edit,
// Animation and Compositing show the viewer and transport; the other
// workspaces show a placeholder card until they are ported. Export opens from
// the top-bar button and returns to the workspace the user came from.

namespace {

struct WsTab {
  Workspace ws;
  Icon icon;
  const char* label;
};

const WsTab kTabs[] = {
    {Workspace::Edit, Icon::Cursor, "Edit"},
    {Workspace::Animation, Icon::Activity, "Animation"},
    {Workspace::Compositing, Icon::Layers, "Compositing"},
    {Workspace::Nodes, Icon::Branch, "Nodes"},
    {Workspace::Stage3D, Icon::Cube, "3D"},
    {Workspace::Color, Icon::Palette, "Color"},
    {Workspace::Audio, Icon::Activity, "Audio"},
    {Workspace::Script, Icon::Code, "Script"},
};
constexpr int kTabCount = static_cast<int>(sizeof(kTabs) / sizeof(kTabs[0]));

bool is_viewer_workspace(Workspace ws) {
  return ws == Workspace::Edit || ws == Workspace::Animation ||
         ws == Workspace::Compositing;
}

const char* placeholder_title(Workspace ws) {
  switch (ws) {
    case Workspace::Nodes:
      return "Nodes";
    case Workspace::Stage3D:
      return "3D Stage";
    case Workspace::Color:
      return "Color";
    case Workspace::Audio:
      return "Audio";
    case Workspace::Script:
      return "Script";
    default:
      return "Workspace";
  }
}

const char* placeholder_desc(Workspace ws) {
  switch (ws) {
    case Workspace::Nodes:
      return "Node compositing graph with layers, effects and merge nodes.";
    case Workspace::Stage3D:
      return "3D stage, camera, lights and objects.";
    case Workspace::Color:
      return "Scopes and colour finishing for the composition.";
    case Workspace::Audio:
      return "Mixer, loudness and audio effects.";
    case Workspace::Script:
      return "Python scripting and the studio terminal.";
    default:
      return "";
  }
}

float canvas_aspect(const App& app) {
  if (app.template_id == "vertical-story") return 9.f / 16.f;
  const auto& presets = new_project_presets();
  const int pi = std::max(0, std::min(app.preset, static_cast<int>(presets.size()) - 1));
  if (presets[pi].width > 0 && presets[pi].height > 0)
    return static_cast<float>(presets[pi].width) / static_cast<float>(presets[pi].height);
  return 16.f / 9.f;
}

void layout_viewer(App& app, DrawList& dl, const Theme& t, float w, float h, float top,
                   float body_bottom) {
  const float transport_h = 58.f;
  const float trans_y = h - transport_h;

  // ------------------------------------------------------------- viewer ---
  const Rect area{0, top, w, std::max(0.f, body_bottom - top)};
  dl.rect(area, t.viewer_bg);
  dl.glow(w * 0.5f, area.y + area.h * 0.32f, w * 0.72f,
          with_alpha(t.accent, t.dark ? 0.10f : 0.07f));

  const float margin = 12.f;
  const float avail_w = std::max(40.f, w - 2.f * margin);
  const float avail_h = std::max(40.f, area.h - 2.f * margin);
  const float aspect = canvas_aspect(app);
  float cw = std::min(avail_w, avail_h * aspect);
  float ch = cw / aspect;
  if (ch > avail_h) {
    ch = avail_h;
    cw = ch * aspect;
  }
  const Rect canvas{area.cx() - cw * 0.5f, area.cy() - ch * 0.5f, cw, ch};

  // Composition placeholder frame. The real frame comes from the C++ renderer
  // in the state-bridge step; the layout and controls stay the same.
  dl.round_rect(canvas, 10.f, hex(0x0c0c12));
  dl.push_clip(canvas);
  dl.glow(canvas.cx(), canvas.y + ch * 0.24f, std::max(cw, ch) * 0.55f,
          with_alpha(t.accent, 0.22f));

  const float intro_raw = std::max(0.f, std::min(1.f, (app.current_time + 0.12f) / 0.7f));
  const float intro = 1.f - (1.f - intro_raw) * (1.f - intro_raw);
  const float title_size = std::max(fs(15.f), std::min(cw * 0.075f, ch * 0.13f));
  const std::string title =
      elide(dl, app.project_title, title_size, FontRole::Bold, std::max(20.f, cw - 28.f));
  const float slide = (1.f - intro) * ch * 0.04f;
  const float ty = canvas.cy() - title_size * 0.95f + slide;
  // The composition frame is always dark, so its text uses the dark-theme ink
  // in both app themes.
  dl.text({canvas.x + 12.f, ty, cw - 24.f, title_size * 1.5f}, title, title_size,
          with_alpha(hex(0xf0f3fb), 0.30f + 0.70f * intro), FontRole::Bold, Align::Center,
          TextAnchor::Middle, 1.f, -(title_size * 0.02f));
  const float line_w = std::min(cw * 0.34f, 150.f) * (0.15f + 0.85f * intro);
  const float ly = ty + title_size * 1.22f;
  if (line_w > 1.f)
    dl.round_rect({canvas.cx() - line_w * 0.5f, ly, line_w, 3.f}, 1.5f, with_alpha(t.accent, 0.9f));
  dl.pop_clip();
  dl.round_rect_stroke(canvas, 10.f, with_alpha(t.border_strong, 0.7f), 1.f);

  // Small resolution chip at the top-left of the viewer.
  const auto& presets = new_project_presets();
  const int pi = std::max(0, std::min(app.preset, static_cast<int>(presets.size()) - 1));
  int rw = presets[pi].width, rh = presets[pi].height;
  if (app.template_id == "vertical-story") {
    rw = 1080;
    rh = 1920;
  } else if (rw <= 0 || rh <= 0) {
    rw = 1920;
    rh = 1080;
  }
  const std::string chip = std::to_string(rw) + " \xC3\x97 " + std::to_string(rh);
  const float chip_s = fs(10.f);
  const float chip_tw = dl.text_width(chip, chip_s, FontRole::Mono);
  const Rect chip_r{12.f, area.y + 10.f, chip_tw + 18.f, 24.f};
  dl.round_rect(chip_r, 8.f, with_alpha(t.panel, 0.78f));
  dl.round_rect_stroke(chip_r, 8.f, t.line_soft, 1.f);
  dl.text(chip_r, chip, chip_s, t.text_muted, FontRole::Mono, Align::Center,
          TextAnchor::Middle, 1.f);

  // ---------------------------------------------------------- transport ---
  const Rect tb{0, trans_y, w, transport_h};
  dl.rect(tb, t.panel);
  dl.line(0, trans_y, w, trans_y, t.line, 1.f);

  const float mono = fs(10.5f);
  const float tc_h = 20.f;
  const float tc_y = trans_y + (transport_h - tc_h) * 0.5f;
  const std::string tc = format_timecode(app.current_time, app.fps);
  const float tc_w = dl.text_width(tc, mono, FontRole::Mono);
  float lx = 14.f;
  dl.text({lx, tc_y, tc_w + 4.f, tc_h}, tc, mono, t.accent, FontRole::Mono, Align::Left,
          TextAnchor::Middle, 1.f);
  lx += tc_w + 6.f;
  if (w >= 380.f) {
    const float slash_w = dl.text_width("/", mono, FontRole::Mono);
    dl.text({lx, tc_y, slash_w + 4.f, tc_h}, "/", mono, t.text_dim, FontRole::Mono,
            Align::Left, TextAnchor::Middle, 1.f);
    lx += slash_w + 6.f;
    const std::string total = format_timecode(static_cast<float>(app.duration), app.fps);
    const float total_w = dl.text_width(total, mono, FontRole::Mono);
    dl.text({lx, tc_y, total_w + 4.f, tc_h}, total, mono, t.text_muted, FontRole::Mono,
            Align::Left, TextAnchor::Middle, 1.f);
  }

  const float btn = 40.f, gap = 4.f;
  const float btn_y = trans_y + (transport_h - btn) * 0.5f;
  const float hit_y = trans_y + (transport_h - 44.f) * 0.5f;
  float rx = w - 10.f;

  // Loop toggle.
  const Rect loop_r{rx - btn, btn_y, btn, btn};
  rx -= btn + gap;
  if (app.loop) {
    dl.round_rect(loop_r, 11.f, with_alpha(t.accent, t.dark ? 0.18f : 0.14f));
    dl.round_rect_stroke(loop_r, 11.f, with_alpha(t.accent, 0.55f), 1.f);
  } else {
    dl.round_rect(loop_r, 11.f, t.chip);
    dl.round_rect_stroke(loop_r, 11.f, t.line, 1.f);
  }
  draw_icon(dl, Icon::Loop, loop_r.inset(10.f), app.loop ? t.accent : t.text_muted, 1.7f);
  app.hits.push_back({{loop_r.x - 2.f, hit_y, btn + 4.f, 44.f}, ActLoopToggle, 0});

  // Next frame.
  const Rect next_r{rx - btn, btn_y, btn, btn};
  rx -= btn + gap;
  dl.round_rect(next_r, 11.f, t.chip);
  dl.round_rect_stroke(next_r, 11.f, t.line, 1.f);
  draw_icon(dl, Icon::StepForward, next_r.inset(10.f), t.text, 1.8f);
  app.hits.push_back({{next_r.x - 2.f, hit_y, btn + 4.f, 44.f}, ActStepFrame, 1});

  // Play / Pause.
  const char* plabel = app.is_playing ? "Pause" : "Play";
  const float pl_tw = dl.text_width(plabel, fs(12.5f), FontRole::Semibold);
  const float play_w = 13.f + 14.f + 6.f + pl_tw + 13.f;
  const Rect play_r{rx - play_w, trans_y + (transport_h - 38.f) * 0.5f, play_w, 38.f};
  rx -= play_w + gap;
  dl.round_rect_grad(play_r, 12.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
  const float px0 = play_r.x + 13.f;
  draw_icon(dl, app.is_playing ? Icon::Pause : Icon::Play,
            {px0, play_r.y + (38.f - 14.f) * 0.5f, 14.f, 14.f}, t.accent_fg,
            app.is_playing ? 2.2f : 1.9f);
  dl.text({px0 + 14.f + 6.f, play_r.y, pl_tw + 6.f, 38.f}, plabel, fs(12.5f), t.accent_fg,
          FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  app.hits.push_back({{play_r.x, hit_y, play_w, 44.f}, ActPlayToggle, 0});

  // Previous frame.
  const Rect prev_r{rx - btn, btn_y, btn, btn};
  dl.round_rect(prev_r, 11.f, t.chip);
  dl.round_rect_stroke(prev_r, 11.f, t.line, 1.f);
  draw_icon(dl, Icon::StepBack, prev_r.inset(10.f), t.text, 1.8f);
  app.hits.push_back({{prev_r.x - 2.f, hit_y, btn + 4.f, 44.f}, ActStepFrame, -1});
}

void layout_export(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  dl.rect({0, top, w, h - top}, t.bg);
  dl.glow(w * 0.5f, top + 40.f, w * 0.8f, with_alpha(t.accent, t.dark ? 0.12f : 0.08f));

  const float cw = std::min(w - 24.f, 360.f);
  const float cx = (w - cw) * 0.5f;
  const auto& presets = new_project_presets();
  const int pi = std::max(0, std::min(app.preset, static_cast<int>(presets.size()) - 1));
  int rw = presets[pi].width, rh = presets[pi].height;
  if (app.template_id == "vertical-story") {
    rw = 1080;
    rh = 1920;
  } else if (rw <= 0 || rh <= 0) {
    rw = 1920;
    rh = 1080;
  }

  const float pad = 16.f;
  const float row_h = 42.f;
  const char* labels[4] = {"FORMAT", "RESOLUTION", "FRAME RATE", "DURATION"};
  const std::string values[4] = {
      "MP4 \xC2\xB7 H.264",
      std::to_string(rw) + " \xC3\x97 " + std::to_string(rh),
      std::to_string(app.fps) + " fps",
      std::to_string(app.duration) + " s",
  };
  const std::string note = "The render queue connects to the engine in a later step.";
  const float note_s = fs(11.5f), note_ls = 1.45f;
  const float note_w = cw - 2.f * pad;
  const float note_h = dl.text_height(note, note_s, note_w, FontRole::Body, note_ls);

  const float card_h = 18.f + 24.f + 12.f + 4.f * row_h + 12.f + note_h + 18.f;
  const float card_y = top + std::max(14.f, (h - top - card_h) * 0.32f);
  const Rect card{cx, card_y, cw, card_h};
  dl.round_rect(card, 16.f, with_alpha(t.panel, 0.88f));
  dl.round_rect_stroke(card, 16.f, t.line_soft, 1.f);

  dl.text({card.x + pad, card.y + 18.f, card.w - 2.f * pad, 24.f}, "Export composition",
          fs(16.f), t.text, FontRole::Bold, Align::Left, TextAnchor::Middle, 1.f, -0.2f);

  float y = card.y + 18.f + 24.f + 12.f;
  for (int i = 0; i < 4; ++i) {
    if (i > 0) dl.line(card.x + pad, y, card.right() - pad, y, t.line_soft, 1.f);
    dl.text({card.x + pad, y, 110.f, row_h}, labels[i], fs(10.f), t.text_muted,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 1.0f);
    dl.text({card.x + pad + 100.f, y, card.w - 2.f * pad - 100.f, row_h}, values[i],
            fs(12.5f), t.text, FontRole::Medium, Align::Right, TextAnchor::Middle, 1.f);
    y += row_h;
  }
  y += 12.f;
  dl.line(card.x + pad, y, card.right() - pad, y, t.line, 1.f);
  y += 1.f;
  dl.text({card.x + pad, y, note_w, card.bottom() - y}, note, note_s, t.text_muted,
          FontRole::Body, Align::Left, TextAnchor::Middle, note_ls, 0.f, note_w);
}

void layout_placeholder(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  (void)app;
  dl.rect({0, top, w, h - top}, t.bg);
  dl.glow(w * 0.5f, top + 50.f, w * 0.8f, with_alpha(t.accent, t.dark ? 0.12f : 0.08f));

  const float cw = std::min(w - 24.f, 360.f);
  const float cx = (w - cw) * 0.5f;
  const float pad = 18.f;
  const std::string desc = placeholder_desc(app.workspace);
  const float d_s = fs(12.f), d_ls = 1.45f;
  const float d_w = cw - 2.f * pad;
  const float d_h = dl.text_height(desc, d_s, d_w, FontRole::Body, d_ls);
  const float icon_box = 46.f;
  const float title_s = fs(16.f);
  const float card_h = 22.f + icon_box + 12.f + title_s * 1.25f + 6.f + d_h + 22.f;
  const float card_y = top + std::max(14.f, (h - top - card_h) * 0.36f);
  const Rect card{cx, card_y, cw, card_h};
  dl.round_rect(card, 16.f, with_alpha(t.panel, 0.72f));
  dl.round_rect_stroke(card, 16.f, t.line_soft, 1.f);

  float y = card.y + 22.f;
  const Rect ib{card.cx() - icon_box * 0.5f, y, icon_box, icon_box};
  dl.round_rect(ib, 14.f, with_alpha(t.accent, 0.14f));
  dl.round_rect_stroke(ib, 14.f, with_alpha(t.accent, 0.30f), 1.f);
  Icon icon = Icon::Layers;
  for (int i = 0; i < kTabCount; ++i)
    if (kTabs[i].ws == app.workspace) icon = kTabs[i].icon;
  draw_icon(dl, icon, ib.inset(11.f), mix(t.accent, t.text, 0.35f), 1.7f);
  y += icon_box + 12.f;
  dl.text({card.x + pad, y, d_w, title_s * 1.25f}, placeholder_title(app.workspace), title_s,
          t.text, FontRole::Bold, Align::Center, TextAnchor::Middle, 1.f, -0.2f);
  y += title_s * 1.25f + 6.f;
  dl.text({card.x + pad, y, d_w, d_h}, desc, d_s, t.text_muted, FontRole::Body,
          Align::Center, TextAnchor::Top, d_ls, 0.f, d_w);
}

}  // namespace

void layout_editor(App& app, DrawList& dl, float w, float h) {
  const Theme t = app.light ? theme_light() : theme_dark();
  dl.rect({0, 0, w, h}, t.bg);
  dl.glow(-w * 0.1f, -30.f, w * 0.9f, with_alpha(t.accent, t.dark ? 0.12f : 0.08f));

  // ------------------------------------------------------------- top bar ---
  const float bar_h = 58.f;
  dl.rect({0, 0, w, bar_h}, with_alpha(t.panel, 0.96f));
  dl.line(0, bar_h, w, bar_h, t.line, 1.f);

  const Rect back{12.f, (bar_h - 36.f) * 0.5f, 36.f, 36.f};
  dl.round_rect(back, 11.f, t.chip);
  dl.round_rect_stroke(back, 11.f, t.line, 1.f);
  draw_icon(dl, Icon::ArrowLeft, back.inset(8.f), t.text, 1.8f);
  app.hits.push_back({{back.x - 4.f, (bar_h - 44.f) * 0.5f, 44.f, 44.f}, ActBackHome, 0});

  const float logo_sz = 26.f;
  const Rect logo{back.right() + 8.f, (bar_h - logo_sz) * 0.5f, logo_sz, logo_sz};
  dl.image(logo, "logo", 6.f, 1.f);

  const bool exporting = app.workspace == Workspace::Export;
  const char* exp_label = exporting ? "Close" : "Export";
  const float exp_tw = dl.text_width(exp_label, fs(12.5f), FontRole::Semibold);
  const float exp_icon = 15.f;
  const float exp_w = 12.f + exp_icon + 6.f + exp_tw + 12.f;
  const Rect exp_btn{w - 12.f - exp_w, (bar_h - 38.f) * 0.5f, exp_w, 38.f};
  dl.round_rect_grad(exp_btn, 12.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
  const float ex0 = exp_btn.x + 12.f;
  draw_icon(dl, exporting ? Icon::ArrowLeft : Icon::Download,
            {ex0, exp_btn.y + (38.f - exp_icon) * 0.5f, exp_icon, exp_icon}, t.accent_fg, 1.9f);
  dl.text({ex0 + exp_icon + 6.f, exp_btn.y, exp_tw + 6.f, 38.f}, exp_label, fs(12.5f),
          t.accent_fg, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  app.hits.push_back({{exp_btn.x, (bar_h - 44.f) * 0.5f, exp_w, 44.f}, ActExport, 0});

  const float title_x = logo.right() + 8.f;
  const float title_w = std::max(20.f, exp_btn.x - 8.f - title_x);
  dl.text({title_x, 0, title_w, bar_h},
          elide(dl, app.project_title, fs(13.5f), FontRole::Semibold, title_w), fs(13.5f),
          t.text, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, -0.1f);

  // ------------------------------------------------ workspace tab strip ---
  const float ws_h = 46.f;
  const float ws_y = bar_h;
  app.ws_bar_rect = {0, ws_y, w, ws_h};
  dl.rect({0, ws_y, w, ws_h}, t.panel_alt);
  dl.line(0, ws_y + ws_h, w, ws_y + ws_h, t.line, 1.f);

  struct TabGeom {
    float x, w;
  };
  TabGeom geom[kTabCount];
  const float tab_pad = 9.f, tab_gap = 6.f, tab_icon = 14.f;
  float tx = 8.f;
  for (int i = 0; i < kTabCount; ++i) {
    const float tw = tab_pad + tab_icon + 5.f +
                     dl.text_width(kTabs[i].label, fs(12.f), FontRole::Medium) + tab_pad;
    geom[i] = {tx, tw};
    tx += tw + tab_gap;
  }
  const float scroll_max = std::max(0.f, tx - tab_gap + 8.f - w);
  float scroll = std::max(0.f, std::min(app.ws_scroll, scroll_max));
  if (app.ws_show_active) {
    for (int i = 0; i < kTabCount; ++i) {
      if (kTabs[i].ws != app.workspace) continue;
      if (geom[i].x - 8.f < scroll) scroll = geom[i].x - 8.f;
      if (geom[i].x + geom[i].w + 8.f > scroll + w)
        scroll = geom[i].x + geom[i].w + 8.f - w;
    }
    app.ws_show_active = false;
  }
  scroll = std::max(0.f, std::min(scroll, scroll_max));
  app.ws_scroll = scroll;
  app.ws_scroll_max = scroll_max;

  dl.push_clip({0, ws_y, w, ws_h});
  for (int i = 0; i < kTabCount; ++i) {
    const bool active = kTabs[i].ws == app.workspace;
    const Rect r{geom[i].x - scroll, ws_y + 4.f, geom[i].w, 38.f};
    if (r.right() < -8.f || r.x > w + 8.f) continue;
    if (active) {
      dl.round_rect(r, 10.f, with_alpha(t.accent, t.dark ? 0.22f : 0.14f));
      dl.round_rect_stroke(r, 10.f, with_alpha(t.accent, 0.55f), 1.f);
    }
    const Colour fg = active ? t.text : t.text_muted;
    draw_icon(dl, kTabs[i].icon,
              {r.x + tab_pad, r.y + (r.h - tab_icon) * 0.5f, tab_icon, tab_icon},
              active ? mix(t.accent, t.text, 0.35f) : t.text_muted, 1.6f);
    dl.text({r.x + tab_pad + tab_icon + 5.f, r.y, r.w - tab_pad * 2.f - tab_icon - 5.f, r.h},
            kTabs[i].label, fs(12.f), fg, active ? FontRole::Semibold : FontRole::Medium,
            Align::Left, TextAnchor::Middle, 1.f);
    const float hx = std::max(0.f, r.x);
    const float hw = std::min(w, r.right()) - hx;
    if (hw > 16.f)
      app.hits.push_back({{hx, ws_y + 1.f, hw, 44.f}, ActWorkspace, static_cast<int>(kTabs[i].ws)});
  }
  dl.pop_clip();

  // -------------------------------------------------------------- body ----
  const float body_top = bar_h + ws_h;
  if (is_viewer_workspace(app.workspace)) {
    // Quick layer strip under the viewer, then the viewer, then the dock.
    // Edit and Compositing show the timeline dock, Animation shows the graph
    // editor, and the inspector replaces the dock while it is open.
    const float strip_h = 42.f;
    layout_quick_strip(app, dl, t, w, body_top);
    const float view_top = body_top + strip_h;
    const float transport_h = 58.f;
    const float avail = std::max(0.f, h - view_top - transport_h);
    float dock_h = 0.f;
    if (avail > 40.f) {
      dock_h = std::min(300.f, std::max(220.f, avail * 0.44f));
      dock_h = std::min(dock_h, avail * 0.62f);
    }
    const float dock_top = h - transport_h - dock_h;
    layout_viewer(app, dl, t, w, h, view_top, dock_top);
    if (dock_h > 0.f) {
      if (app.inspector_open)
        layout_inspector(app, dl, t, w, h, dock_top, dock_h);
      else if (app.workspace == Workspace::Animation)
        layout_graph(app, dl, t, w, h, dock_top, dock_h);
      else
        layout_timeline(app, dl, t, w, h, dock_top, dock_h);
    }
  } else if (app.workspace == Workspace::Export)
    layout_export(app, dl, t, w, h, body_top);
  else
    layout_placeholder(app, dl, t, w, h, body_top);
}

}  // namespace ui
}  // namespace ms
