// Unit tests for the native C++ UI core (ms_ui.hpp).
#include "ms_ui.hpp"
#include <cmath>
#include <cstdio>

using namespace ms;
using namespace ms::ui;

static int g_fail = 0;
#define CHECK(cond, msg)                          \
  do {                                            \
    if (!(cond)) {                                \
      std::printf("FAIL: %s\n", msg);             \
      ++g_fail;                                   \
    } else {                                      \
      std::printf("  ok: %s\n", msg);             \
    }                                             \
  } while (0)

static const Hit* find_hit(const App& app, int action, int param = -2) {
  for (const Hit& h : app.hits)
    if (h.action == action && (param == -2 || h.param == param)) return &h;
  return nullptr;
}

static void tap(App& app, float x, float y, DrawList& dl, float w, float h) {
  app.layout(dl, w, h);
  app.pointer_down(x, y);
  app.pointer_up(x, y);
  app.layout(dl, w, h);
}

static void tap_hit(App& app, const Hit* hit, DrawList& dl, float w, float h) {
  if (hit) tap(app, hit->rect.cx(), hit->rect.cy(), dl, w, h);
}

int main() {
  const float W = 390.f, H = 844.f;
  App app;
  DrawList dl;
  (void)W;
  (void)H;
  app.layout(dl, W, H);

  // ---------------------------------------------------------------- Home ---
  CHECK(app.screen == Screen::Home, "app starts on Home");
  CHECK(!dl.cmds.empty(), "Home draws commands");
  CHECK(find_hit(app, ActOpenNewProject) != nullptr, "New Project button is hit-testable");
  const Hit* np = find_hit(app, ActOpenNewProject);
  if (np) {
    CHECK(np->rect.h >= 44.f && np->rect.w >= 44.f, "New Project target is at least 44 dp");
    CHECK(np->rect.x >= 0.f && np->rect.right() <= W && np->rect.y >= 0.f &&
              np->rect.bottom() <= H,
          "New Project button fits the 390x844 screen");
  }
  for (int i = 0; i < 4; ++i) {
    const Hit* t = find_hit(app, ActTemplate, i);
    CHECK(t != nullptr, "starter card is hit-testable");
    if (t) {
      CHECK(t->rect.h >= 44.f, "starter card touch height is at least 44 dp");
      CHECK(t->rect.x >= 0.f && t->rect.right() <= W, "starter card fits the screen width");
    }
  }
  CHECK(find_hit(app, ActHomeSettings) != nullptr, "settings gear is hit-testable");
  CHECK(find_hit(app, ActHomeSearch) != nullptr, "search field is hit-testable");

  // Brand mark: the supplied logo image is drawn in the top bar, not a text badge.
  {
    const DrawCmd* mark = nullptr;
    for (const DrawCmd& c : dl.cmds)
      if (c.type == CmdType::Image && c.image == "logo") mark = &c;
    CHECK(mark != nullptr, "Home draws the logo image in the top bar");
    if (mark) {
      CHECK(mark->rect.w >= 24.f && mark->rect.h >= 24.f && mark->rect.y + mark->rect.h <= 58.f,
            "logo sits inside the 58 dp top bar");
    }
    const std::shared_ptr<const UiImage> logo = ui_image("logo");
    CHECK(logo && logo->width == 128 && logo->height == 128 &&
              logo->rgba.size() == 128u * 128u * 4u && !logo->mips.empty(),
          "built-in logo image decodes to 128x128 RGBA with mips");
    CHECK(!ui_image("missing"), "unknown image name returns null");
  }

  // --------------------------------------------------------- New Project ---
  tap_hit(app, np, dl, W, H);
  CHECK(app.sheet == Sheet::NewProject, "tapping New Project opens the sheet");
  CHECK(app.project_name == "Untitled Project", "sheet starts with the default project name");
  CHECK(app.name_focused(), "name field takes focus on open");
  const Hit* create = find_hit(app, ActSheetCreate);
  const Hit* cancel = find_hit(app, ActSheetCancel);
  CHECK(create != nullptr && cancel != nullptr, "Create and Cancel buttons are present");
  if (create)
    CHECK(create->rect.h >= 44.f && create->rect.right() <= W, "Create button is 44 dp and on screen");
  if (cancel)
    CHECK(cancel->rect.right() <= W && cancel->rect.x >= 0.f, "Cancel button is on screen");

  const Hit* preset = find_hit(app, ActPresetCycle);
  if (preset) tap_hit(app, preset, dl, W, H);
  CHECK(app.preset == 1, "tapping the preset field cycles to the next preset");
  const Hit* fps = find_hit(app, ActFpsCycle);
  if (fps) tap_hit(app, fps, dl, W, H);
  CHECK(app.fps == 50, "tapping FPS cycles 30 -> 50");
  const Hit* dur = find_hit(app, ActDurationStep);
  if (dur) tap_hit(app, dur, dl, W, H);
  CHECK(app.duration == 10, "tapping duration cycles 8 -> 10");

  // Typing: clear the default name, then enter a new one.
  for (int i = 0; i < 16; ++i) app.key_backspace();
  CHECK(app.project_name.empty(), "backspace clears the default name");
  // Tap the name field to focus it again before typing.
  const Hit* name_box = find_hit(app, ActSheetName);
  if (name_box) tap_hit(app, name_box, dl, W, H);
  app.type_text("Client Promo");
  CHECK(app.project_name == "Client Promo", "typing fills the name field");
  app.key_backspace();
  CHECK(app.project_name == "Client Prom", "backspace removes one character");

  // Create -> Editor.
  app.layout(dl, W, H);
  create = find_hit(app, ActSheetCreate);
  if (create) tap_hit(app, create, dl, W, H);
  CHECK(app.screen == Screen::Editor, "Create goes to the Editor screen");
  CHECK(app.sheet == Sheet::None, "Create closes the sheet");
  CHECK(app.project_title == "Client Prom", "project title comes from the name field");
  CHECK(find_hit(app, ActBackHome) != nullptr, "Editor has a Back to projects button");
  const Hit* back = find_hit(app, ActBackHome);
  if (back) tap_hit(app, back, dl, W, H);
  CHECK(app.screen == Screen::Home, "Back returns to Home");

  // Blank name validation.
  app.layout(dl, W, H);
  tap_hit(app, find_hit(app, ActHomeCreate), dl, W, H);
  CHECK(app.sheet == Sheet::NewProject, "Create Project opens the New Project sheet");
  for (int i = 0; i < 24; ++i) app.key_backspace();
  app.layout(dl, W, H);
  const Hit* create2 = find_hit(app, ActSheetCreate);
  if (create2) tap_hit(app, create2, dl, W, H);
  CHECK(app.sheet == Sheet::NewProject, "Create keeps the sheet open for a blank name");
  CHECK(app.name_error(), "blank name shows the error state");
  const Hit* cancel2 = find_hit(app, ActSheetCancel);
  if (cancel2) tap_hit(app, cancel2, dl, W, H);
  CHECK(app.sheet == Sheet::None, "Cancel closes the sheet");

  // Tapping the dimmed backdrop closes the sheet.
  app.layout(dl, W, H);
  tap_hit(app, find_hit(app, ActOpenNewProject), dl, W, H);
  CHECK(app.sheet == Sheet::NewProject, "sheet reopens");
  tap(app, 195.f, 40.f, dl, W, H);
  CHECK(app.sheet == Sheet::None, "tapping the scrim closes the sheet");

  // Template -> Editor, Escape -> Home.
  app.layout(dl, W, H);
  tap_hit(app, find_hit(app, ActTemplate, 0), dl, W, H);
  CHECK(app.screen == Screen::Editor && app.template_id == "title-reveal",
        "tapping a starter template opens it in the Editor");
  app.key_escape();
  CHECK(app.screen == Screen::Home, "Escape on the Editor goes back to Home");

  // Settings sheet + theme switch.
  app.layout(dl, W, H);
  tap_hit(app, find_hit(app, ActHomeSettings), dl, W, H);
  CHECK(app.sheet == Sheet::Settings, "gear opens Studio settings");
  app.layout(dl, W, H);
  tap_hit(app, find_hit(app, ActThemeLight), dl, W, H);
  CHECK(app.light, "Light theme button switches the theme");
  CHECK(app.sheet == Sheet::Settings, "theme switch keeps the sheet open");
  app.key_escape();
  CHECK(app.sheet == Sheet::None, "Escape closes the settings sheet");
  app.layout(dl, W, H);
  {
    const Theme lt = theme_light();
    // The first draw command is the page background in the light palette.
    bool found_bg = false;
    for (const DrawCmd& c : dl.cmds)
      if (c.type == CmdType::Rect && c.rect.w == W && c.rect.h == H) {
        found_bg = true;
        CHECK(std::fabs(c.colour.r - lt.bg.r) < 0.001f && std::fabs(c.colour.b - lt.bg.b) < 0.001f,
              "Home paints the light background token");
        break;
      }
    CHECK(found_bg, "Home paints a full-screen background");
  }
  app.dispatch(ActThemeDark);
  CHECK(!app.light, "Dark theme button switches back");

  // Moon: default palette matches the deep-ink tokens.
  {
    const Theme dk = theme_dark();
    CHECK(dk.bg.r < 0.06f && dk.accent.b > 0.9f, "dark theme uses the deep-ink palette");
  }

  // ------------------------------------------------------ small screens ---
  for (int wi = 0; wi < 2; ++wi) {
    const float sw = wi == 0 ? 320.f : 360.f;
    const float sh = wi == 0 ? 720.f : 800.f;
    App small;
    DrawList sdl;
    small.layout(sdl, sw, sh);
    bool inside = true;
    for (const Hit& h : small.hits)
      if (h.rect.x < -0.01f || h.rect.right() > sw + 0.01f) inside = false;
    CHECK(inside, "every Home hit region fits the screen width at 320 and 360 dp");
    const Hit* p = find_hit(small, ActOpenNewProject);
    CHECK(p != nullptr && p->rect.h >= 44.f, "New Project button stays 44 dp tall on small phones");
    small.dispatch(ActOpenNewProject);
    small.layout(sdl, sw, sh);
    const Hit* sc = find_hit(small, ActSheetCreate);
    CHECK(sc != nullptr && sc->rect.right() <= sw && sc->rect.x >= 0.f &&
              sc->rect.bottom() <= sh,
          "New Project sheet actions fit at 320 and 360 dp");
    const Hit* pc = find_hit(small, ActPresetCycle);
    CHECK(pc != nullptr && pc->rect.h >= 44.f, "preset selector is 44 dp tall");
  }

  // Landscape phone (844 x 390): the sheet still fits the width and its
  // actions stay inside the viewport.
  {
    App land;
    DrawList ldl;
    land.layout(ldl, 844.f, 390.f);
    const Hit* p = find_hit(land, ActOpenNewProject);
    CHECK(p != nullptr && p->rect.right() <= 844.f && p->rect.x >= 0.f,
          "Home fits a landscape phone");
    land.dispatch(ActOpenNewProject);
    land.layout(ldl, 844.f, 390.f);
    const Hit* sc = find_hit(land, ActSheetCreate);
    CHECK(sc != nullptr && sc->rect.right() <= 844.f && sc->rect.bottom() <= 390.f,
          "New Project sheet fits a landscape phone");
  }

  // -------------------------------------------------------- editor shell ---
  {
    App ed;
    DrawList edl;
    ed.dispatch(ActOpenNewProject);
    ed.layout(edl, W, H);
    tap_hit(ed, find_hit(ed, ActSheetCreate), edl, W, H);
    CHECK(ed.screen == Screen::Editor, "editor opens for the shell checks");
    ed.layout(edl, W, H);
    CHECK(find_hit(ed, ActBackHome) != nullptr, "editor top bar has Back");
    CHECK(find_hit(ed, ActExport) != nullptr, "editor top bar has Export");
    CHECK(find_hit(ed, ActPlayToggle) != nullptr, "transport has Play");
    CHECK(find_hit(ed, ActStepFrame, -1) != nullptr && find_hit(ed, ActStepFrame, 1) != nullptr,
          "transport has previous/next frame buttons");
    CHECK(find_hit(ed, ActLoopToggle) != nullptr, "transport has a loop toggle");
    {
      bool has_title = false, has_logo = false, has_tc = false;
      for (const DrawCmd& c : edl.cmds) {
        if (c.type == CmdType::Text && c.text == ed.project_title) has_title = true;
        if (c.type == CmdType::Image && c.image == "logo") has_logo = true;
        if (c.type == CmdType::Text && c.text == "00:00:00:00") has_tc = true;
      }
      CHECK(has_title, "editor top bar draws the project title");
      CHECK(has_logo, "editor top bar draws the logo image");
      CHECK(has_tc, "transport shows the start timecode");
    }
    CHECK(ed.workspace == Workspace::Edit, "editor opens in the Edit workspace");
    for (int i = 0; i < 4; ++i)
      CHECK(find_hit(ed, ActWorkspace, i) != nullptr, "visible workspace tab is hit-testable");
    const Hit* anim = find_hit(ed, ActWorkspace, static_cast<int>(Workspace::Animation));
    if (anim) tap_hit(ed, anim, edl, W, H);
    CHECK(ed.workspace == Workspace::Animation, "tapping Animation switches workspace");
    CHECK(find_hit(ed, ActPlayToggle) != nullptr, "Animation keeps the viewer and transport");

    // The strip scrolls by drag so the last tabs stay reachable on a phone.
    const float strip_y = ed.ws_bar_rect.cy();
    ed.layout(edl, W, H);
    ed.pointer_down(320.f, strip_y);
    ed.pointer_move(200.f, strip_y);
    ed.pointer_move(80.f, strip_y);
    ed.pointer_up(80.f, strip_y);
    ed.layout(edl, W, H);
    CHECK(ed.ws_scroll > 0.f, "dragging the workspace strip scrolls it");
    const Hit* script_tab = find_hit(ed, ActWorkspace, static_cast<int>(Workspace::Script));
    CHECK(script_tab != nullptr, "Script tab is reachable after scrolling");
    if (script_tab) {
      CHECK(script_tab->rect.x >= 0.f && script_tab->rect.right() <= W,
            "scrolled Script tab sits on screen");
      tap_hit(ed, script_tab, edl, W, H);
    }
    CHECK(ed.workspace == Workspace::Script, "tapping Script switches workspace");
    ed.layout(edl, W, H);
    {
      bool has_script_title = false;
      for (const DrawCmd& c : edl.cmds)
        if (c.type == CmdType::Text && c.text == "Script") has_script_title = true;
      CHECK(has_script_title, "Script workspace draws its card title");
      CHECK(find_hit(ed, ActPlayToggle) == nullptr, "Script workspace hides the transport");
    }

    // Export opens from the top bar and returns to the workspace it came from.
    ed.layout(edl, W, H);
    tap_hit(ed, find_hit(ed, ActExport), edl, W, H);
    CHECK(ed.workspace == Workspace::Export, "Export button opens the Export panel");
    ed.layout(edl, W, H);
    {
      bool has_export = false;
      for (const DrawCmd& c : edl.cmds)
        if (c.type == CmdType::Text && c.text == "Export composition") has_export = true;
      CHECK(has_export, "Export panel draws its export card");
    }
    tap_hit(ed, find_hit(ed, ActExport), edl, W, H);
    CHECK(ed.workspace == Workspace::Script, "Export button closes back to the last workspace");
    ed.dispatch(ActExport);
    ed.key_escape();
    CHECK(ed.workspace == Workspace::Script, "Escape closes Export before leaving the editor");
    ed.key_escape();
    CHECK(ed.screen == Screen::Home, "Escape on a workspace goes back to Home");

    // Transport behaviour on a fresh editor.
    App tr;
    DrawList tdl;
    tr.dispatch(ActTemplate, 0);
    CHECK(tr.duration == 6 && tr.fps == 30, "template sets duration and fps");
    tr.layout(tdl, W, H);
    tap_hit(tr, find_hit(tr, ActPlayToggle), tdl, W, H);
    CHECK(tr.is_playing, "Play starts playback");
    tr.tick(0.5f);
    tr.layout(tdl, W, H);
    {
      bool tc = false, pause_label = false;
      for (const DrawCmd& c : tdl.cmds) {
        if (c.type == CmdType::Text && c.text == "00:00:00:15") tc = true;
        if (c.type == CmdType::Text && c.text == "Pause") pause_label = true;
      }
      CHECK(tc, "tick advances the timecode");
      CHECK(pause_label, "Play button shows Pause while playing");
    }
    tap_hit(tr, find_hit(tr, ActPlayToggle), tdl, W, H);
    CHECK(!tr.is_playing, "Pause stops playback");

    tr.dispatch(ActStepFrame, 1);
    CHECK(std::fabs(tr.current_time - (0.5f + 1.f / 30.f)) < 1e-4f,
          "next frame steps by 1/fps");
    tr.dispatch(ActStepFrame, -1);
    tr.dispatch(ActStepFrame, -1);
    CHECK(std::fabs(tr.current_time - (0.5f - 1.f / 30.f)) < 1e-4f, "previous frame steps back");
    tr.current_time = 0.f;
    tr.layout(tdl, W, H);
    tap_hit(tr, find_hit(tr, ActLoopToggle), tdl, W, H);
    CHECK(!tr.loop, "loop toggle turns loop off");
    tr.dispatch(ActPlayToggle);
    tr.tick(10.f);
    CHECK(!tr.is_playing && std::fabs(tr.current_time - 6.f) < 1e-4f,
          "playback stops at the end when loop is off");
    tr.dispatch(ActLoopToggle);
    CHECK(tr.loop, "loop toggle turns loop back on");
    tr.dispatch(ActPlayToggle);
    CHECK(tr.current_time == 0.f && tr.is_playing, "Play at the end restarts from zero");
    tr.tick(7.f);
    CHECK(tr.is_playing && std::fabs(tr.current_time - 1.f) < 1e-4f,
          "loop wraps the playhead back into the clip");

    // Editor fits small phones in every workspace.
    for (int wi = 0; wi < 2; ++wi) {
      const float sw = wi == 0 ? 320.f : 360.f;
      const float sh = wi == 0 ? 720.f : 800.f;
      App small2;
      DrawList sdl2;
      small2.dispatch(ActTemplate, 0);
      small2.layout(sdl2, sw, sh);
      bool inside = true;
      for (const Hit& hh : small2.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > sw + 0.01f) inside = false;
      CHECK(inside, "every Edit workspace hit region fits the width at 320 and 360 dp");
      const Hit* pl = find_hit(small2, ActPlayToggle);
      const Hit* ex = find_hit(small2, ActExport);
      const Hit* bk = find_hit(small2, ActBackHome);
      CHECK(pl && pl->rect.h >= 44.f && pl->rect.w >= 44.f,
            "Play button stays at least 44 dp on small phones");
      CHECK(ex && ex->rect.h >= 44.f && bk && bk->rect.h >= 44.f,
            "Back and Export keep 44 dp touch height on small phones");
      small2.dispatch(ActWorkspace, static_cast<int>(Workspace::Script));
      small2.layout(sdl2, sw, sh);
      const Hit* st = find_hit(small2, ActWorkspace, static_cast<int>(Workspace::Script));
      CHECK(st && st->rect.x >= 0.f && st->rect.right() <= sw,
            "active Script tab scrolls into view on small phones");
    }
  }

  // -------------------------------------------------- timeline & graph ---
  {
    App tl;
    DrawList tdl;
    tl.dispatch(ActTemplate, 0);  // Title Reveal, 6 s, 30 fps, 3 layers
    tl.layout(tdl, W, H);
    CHECK(tl.layers.size() == 3, "template seeds three timeline layers");
    CHECK(tl.layers[0].name == "Title" && tl.layers[0].keys[1].size() == 3,
          "template layers carry keyframes");
    CHECK(tl.tl_pps > 0.f && tl.tl_ruler_rect.w > 100.f && tl.tl_track_rect.h > 80.f,
          "Edit workspace lays out the timeline dock");
    CHECK(tl.tl_dock_rect.y > 104.f + 100.f && tl.tl_dock_rect.bottom() <= H - 58.f + 0.01f,
          "timeline dock sits between the viewer and the transport");
    CHECK(find_hit(tl, ActPlayToggle) != nullptr && find_hit(tl, ActExport) != nullptr,
          "timeline dock keeps the transport and top bar");
    {
      const Hit* curves = nullptr;
      for (const Hit& hh : tl.hits)
        if (hh.action == ActWorkspace && hh.param == static_cast<int>(Workspace::Animation) &&
            hh.rect.y >= tl.tl_dock_rect.y)
          curves = &hh;
      CHECK(curves != nullptr && curves->rect.x >= 0.f && curves->rect.right() <= W,
            "timeline header has a Curves chip inside the dock");
    }
    {
      bool has_title = false, has_ruler = false, has_layer = false;
      int tc_count = 0;
      for (const DrawCmd& c : tdl.cmds) {
        if (c.type == CmdType::Text && c.text == "Timeline") has_title = true;
        if (c.type == CmdType::Text && c.text == "0s") has_ruler = true;
        if (c.type == CmdType::Text && c.text == "Title") has_layer = true;
        if (c.type == CmdType::Text && c.text == "00:00:00:00") ++tc_count;
      }
      CHECK(has_title, "timeline dock draws its header title");
      CHECK(has_ruler, "ruler draws time labels");
      CHECK(has_layer, "track rows draw the clip and layer names");
      CHECK(tc_count >= 2, "ruler shows the playhead timecode bubble");
    }

    // Scrub on the ruler.
    tl.layout(tdl, W, H);
    const float ry = tl.tl_ruler_rect.cy();
    tl.pointer_down(tl.tl_origin_x + 2.f * tl.tl_pps, ry);
    CHECK(std::fabs(tl.current_time - 2.f) < 0.02f, "tapping the ruler seeks to that time");
    tl.pointer_move(tl.tl_origin_x + 3.5f * tl.tl_pps, ry);
    tl.pointer_up(tl.tl_origin_x + 3.5f * tl.tl_pps, ry);
    CHECK(std::fabs(tl.current_time - 3.5f) < 0.02f, "dragging on the ruler scrubs the playhead");
    tl.dispatch(ActPlayToggle);
    CHECK(tl.is_playing, "playback starts before a scrub");
    tl.pointer_down(tl.tl_origin_x + 1.f * tl.tl_pps, ry);
    tl.pointer_up(tl.tl_origin_x + 1.f * tl.tl_pps, ry);
    CHECK(!tl.is_playing && std::fabs(tl.current_time - 1.f) < 0.02f,
          "scrubbing stops playback");

    // Tap a clip: selects its layer.
    tl.dispatch(ActTemplate, 0);
    tl.layout(tdl, W, H);
    const float row1_y = tl.tl_row_y + 1.5f * tl.tl_row_h;
    float cx1 = tl.tl_origin_x + (tl.layers[1].start + tl.layers[1].duration * 0.5f) * tl.tl_pps;
    tap(tl, cx1, row1_y, tdl, W, H);
    CHECK(tl.selected_layer == 1, "tapping a clip selects its layer");
    // Label tap selects too.
    tl.layout(tdl, W, H);
    tap(tl, tl.tl_label_w * 0.5f, tl.tl_row_y + 2.5f * tl.tl_row_h, tdl, W, H);
    CHECK(tl.selected_layer == 2, "tapping a layer label selects that layer");

    // Drag a clip body: moves the clip by whole frames.
    tl.dispatch(ActTemplate, 0);
    tl.layout(tdl, W, H);
    const float orig_dur = tl.layers[1].duration;
    const float orig_start = tl.layers[1].start;
    cx1 = tl.tl_origin_x + (orig_start + orig_dur * 0.5f) * tl.tl_pps;
    tl.pointer_down(cx1, row1_y);
    tl.pointer_move(cx1 + 6.f, row1_y);
    tl.pointer_move(cx1 + tl.tl_pps, row1_y);
    tl.pointer_up(cx1 + tl.tl_pps, row1_y);
    CHECK(std::fabs(tl.layers[1].start - (orig_start + 1.f)) < 1e-3f &&
              std::fabs(tl.layers[1].duration - orig_dur) < 1e-3f,
          "dragging a clip moves it one second and keeps its length");
    // Drag far right: clamped inside the composition duration.
    tl.layout(tdl, W, H);
    cx1 = tl.tl_origin_x + (tl.layers[1].start + tl.layers[1].duration * 0.5f) * tl.tl_pps;
    tl.pointer_down(cx1, row1_y);
    tl.pointer_move(cx1 + 30.f * tl.tl_pps, row1_y);
    tl.pointer_up(cx1 + 30.f * tl.tl_pps, row1_y);
    CHECK(std::fabs(tl.layers[1].start - (6.f - orig_dur)) < 1e-3f,
          "clip drag clamps at the end of the composition");

    // Trim the end of a clip.
    tl.dispatch(ActTemplate, 0);
    tl.layout(tdl, W, H);
    const float l1_end = tl.layers[1].start + tl.layers[1].duration;
    const float edge_r = tl.tl_origin_x + l1_end * tl.tl_pps;
    tl.pointer_down(edge_r - 2.f, row1_y);
    tl.pointer_move(edge_r - 2.f - tl.tl_pps, row1_y);
    tl.pointer_up(edge_r - 2.f - tl.tl_pps, row1_y);
    CHECK(std::fabs(tl.layers[1].start - 0.4f) < 1e-3f &&
              std::fabs(tl.layers[1].duration - (2.4f - 1.f)) < 0.04f,
          "dragging the right edge trims the clip end by one second");
    // Trim the start of a clip: the end stays put.
    tl.layout(tdl, W, H);
    const float trimmed_end = tl.layers[1].start + tl.layers[1].duration;
    const float edge_l = tl.tl_origin_x + tl.layers[1].start * tl.tl_pps;
    tl.pointer_down(edge_l + 2.f, row1_y);
    tl.pointer_move(edge_l + 2.f + 0.5f * tl.tl_pps, row1_y);
    tl.pointer_up(edge_l + 2.f + 0.5f * tl.tl_pps, row1_y);
    CHECK(std::fabs(tl.layers[1].start - 0.9f) < 1e-3f &&
              std::fabs(tl.layers[1].start + tl.layers[1].duration - trimmed_end) < 1e-3f,
          "dragging the left edge trims the clip start and keeps the end");
    // Trim clamps to the minimum clip length.
    tl.dispatch(ActTemplate, 0);
    tl.layout(tdl, W, H);
    const float bg_r = tl.tl_origin_x + 6.f * tl.tl_pps;
    const float row2_y = tl.tl_row_y + 2.5f * tl.tl_row_h;
    tl.pointer_down(bg_r - 1.f, row2_y);
    tl.pointer_move(bg_r - 10.f * tl.tl_pps, row2_y);
    tl.pointer_up(bg_r - 10.f * tl.tl_pps, row2_y);
    CHECK(std::fabs(tl.layers[2].duration - 0.1f) < 1e-3f,
          "trim clamps to the minimum clip length");

    // Graph editor in the Animation workspace.
    tl.dispatch(ActTemplate, 0);
    tl.dispatch(ActWorkspace, static_cast<int>(Workspace::Animation));
    tl.layout(tdl, W, H);
    CHECK(tl.tl_track_rect.w == 0.f && tl.graph_plot_rect.h > 60.f && tl.graph_pps > 0.f,
          "Animation workspace shows the graph editor dock");
    CHECK(tl.graph_prop == static_cast<int>(Prop::Y), "graph editor starts on the Y curve");
    for (int i = 0; i < 5; ++i) {
      CHECK(find_hit(tl, ActGraphProp, i) != nullptr, "graph has a property chip");
      CHECK(find_hit(tl, ActGraphMode, i) != nullptr, "graph has an interpolation chip");
    }
    CHECK(find_hit(tl, ActGraphAddKey) != nullptr, "graph has an add keyframe chip");
    CHECK(find_hit(tl, ActGraphReverse) != nullptr, "graph has a reverse chip");
    {
      bool back_to_timeline = false, has_editor_title = false;
      for (const Hit& hh : tl.hits)
        if (hh.action == ActWorkspace && hh.param == static_cast<int>(Workspace::Edit))
          back_to_timeline = true;
      for (const DrawCmd& c : tdl.cmds)
        if (c.type == CmdType::Text && c.text == "Graph Editor") has_editor_title = true;
      CHECK(back_to_timeline, "graph header has a Timeline chip");
      CHECK(has_editor_title, "graph dock draws its header title");
    }
    {
      int curve_lines = 0;
      const ms::ui::Rect& p = tl.graph_plot_rect;
      for (const DrawCmd& c : tdl.cmds)
        if (c.type == CmdType::Line && c.ax >= p.x - 1.f && c.ax <= p.right() + 1.f &&
            c.ay >= p.y - 1.f && c.ay <= p.bottom() + 1.f && c.bx >= p.x - 1.f &&
            c.bx <= p.right() + 1.f && std::fabs(c.colour.r - theme_dark().accent.r) < 0.02f)
          ++curve_lines;
      CHECK(curve_lines > 12, "graph draws the keyframe curve between keys");
    }
    CHECK(find_hit(tl, ActGraphKey, 0) != nullptr && find_hit(tl, ActGraphKey, 2) != nullptr,
          "graph keyframes are hit-testable");

    // Tap a keyframe: selects it and moves the playhead to its time.
    tap_hit(tl, find_hit(tl, ActGraphKey, 1), tdl, W, H);
    CHECK(tl.selected_key == 1, "tapping a curve point selects that keyframe");
    CHECK(std::fabs(tl.current_time - tl.layers[0].keys[1][1].time) < 1e-3f,
          "selecting a keyframe seeks the playhead to it");
    // Interpolation chips change the selected keyframe.
    tap_hit(tl, find_hit(tl, ActGraphMode, static_cast<int>(Interp::Hold)), tdl, W, H);
    CHECK(tl.layers[0].keys[1][1].interp == Interp::Hold,
          "tapping Hold sets the selected keyframe interpolation");
    tap_hit(tl, find_hit(tl, ActGraphMode, static_cast<int>(Interp::Linear)), tdl, W, H);
    CHECK(tl.layers[0].keys[1][1].interp == Interp::Linear, "Linear chip sets linear interpolation");

    // Add a keyframe at the playhead along the curve.
    tl.seek(1.f);
    tl.layout(tdl, W, H);
    const float curve_val = tl.eval_prop(0, static_cast<int>(Prop::Y), 1.f);
    const size_t before_n = tl.layers[0].keys[1].size();
    tap_hit(tl, find_hit(tl, ActGraphAddKey), tdl, W, H);
    CHECK(tl.layers[0].keys[1].size() == before_n + 1, "+ Key adds a keyframe at the playhead");
    if (tl.selected_key >= 0 && tl.selected_key < static_cast<int>(tl.layers[0].keys[1].size())) {
      const Keyframe& nk = tl.layers[0].keys[1][tl.selected_key];
      CHECK(std::fabs(nk.time - 1.f) < 1e-3f && std::fabs(nk.value - curve_val) < 0.05f,
            "new keyframe sits on the curve at the playhead");
    }
    {
      bool sorted = true;
      const auto& tr = tl.layers[0].keys[1];
      for (size_t i = 1; i < tr.size(); ++i)
        if (tr[i].time < tr[i - 1].time) sorted = false;
      CHECK(sorted, "keyframes stay sorted by time");
    }
    // Second + Key at the same time updates instead of adding a duplicate.
    const size_t after_add = tl.layers[0].keys[1].size();
    tl.dispatch(ActGraphAddKey);
    CHECK(tl.layers[0].keys[1].size() == after_add, "+ Key at an existing key updates it");

    // Reverse swaps the keyframe values.
    {
      const std::vector<Keyframe> before = tl.layers[0].keys[1];
      tl.dispatch(ActGraphReverse);
      bool reversed = true;
      for (size_t i = 0; i < before.size(); ++i)
        if (std::fabs(tl.layers[0].keys[1][i].value - before[before.size() - 1 - i].value) > 1e-4f)
          reversed = false;
      CHECK(reversed, "Reverse flips the keyframe values");
    }

    // Property chips switch the curve; an empty property shows the empty state.
    tl.layout(tdl, W, H);
    tap_hit(tl, find_hit(tl, ActGraphProp, static_cast<int>(Prop::Rotation)), tdl, W, H);
    CHECK(tl.graph_prop == static_cast<int>(Prop::Rotation) && tl.selected_key == -1,
          "property chip switches the graph to Rotation");
    tl.layout(tdl, W, H);
    {
      bool has_msg = false;
      for (const DrawCmd& c : tdl.cmds)
        if (c.type == CmdType::Text &&
            c.text == "Add at least 2 keyframes on Rotation to see its curve.")
          has_msg = true;
      CHECK(has_msg, "empty curve property draws the add-keyframe hint");
    }
    tl.seek(1.f);
    tl.dispatch(ActGraphAddKey);
    tl.seek(2.f);
    tl.dispatch(ActGraphAddKey);
    CHECK(tl.layers[0].keys[static_cast<size_t>(Prop::Rotation)].size() == 2,
          "+ Key creates keyframes from the empty state");
    tl.layout(tdl, W, H);
    CHECK(find_hit(tl, ActGraphKey, 0) != nullptr && find_hit(tl, ActGraphKey, 1) != nullptr,
          "curve points appear once the property has two keys");

    // Graph plot tap (not on a key) moves the playhead.
    tl.layout(tdl, W, H);
    {
      const float tap_x = tl.graph_origin_x + 4.f * tl.graph_pps;
      const float tap_y = tl.graph_plot_rect.y + 6.f;
      tap(tl, tap_x, tap_y, tdl, W, H);
      CHECK(std::fabs(tl.current_time - 4.f) < 0.05f, "tapping the curve plot seeks the playhead");
    }

    // The Curves / Timeline chips switch between the two docks.
    tl.layout(tdl, W, H);
    {
      const Hit* to_tl = nullptr;
      for (const Hit& hh : tl.hits)
        if (hh.action == ActWorkspace && hh.param == static_cast<int>(Workspace::Edit)) to_tl = &hh;
      if (to_tl) tap_hit(tl, to_tl, tdl, W, H);
    }
    CHECK(tl.workspace == Workspace::Edit && tl.tl_track_rect.w > 0.f,
          "Timeline chip returns to the timeline dock");
    tl.dispatch(ActWorkspace, static_cast<int>(Workspace::Compositing));
    tl.layout(tdl, W, H);
    CHECK(tl.tl_track_rect.w > 0.f, "Compositing workspace keeps the timeline dock");

    // Small phones: timeline and graph fit the width and keep viewer space.
    for (int wi = 0; wi < 2; ++wi) {
      const float sw = wi == 0 ? 320.f : 360.f;
      const float sh = wi == 0 ? 720.f : 800.f;
      App small3;
      DrawList sdl3;
      small3.dispatch(ActTemplate, 0);
      small3.layout(sdl3, sw, sh);
      bool inside = true;
      for (const Hit& hh : small3.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > sw + 0.01f) inside = false;
      CHECK(inside, "timeline hits fit the screen width at 320 and 360 dp");
      CHECK(small3.tl_dock_rect.bottom() <= sh - 58.f + 0.01f &&
                small3.tl_dock_rect.y - 104.f > 120.f,
            "timeline leaves the viewer usable on small phones");
      CHECK(small3.tl_track_rect.h > 80.f, "timeline rows fit on small phones");
      small3.dispatch(ActWorkspace, static_cast<int>(Workspace::Animation));
      small3.layout(sdl3, sw, sh);
      inside = true;
      for (const Hit& hh : small3.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > sw + 0.01f) inside = false;
      CHECK(inside, "graph hits fit the screen width at 320 and 360 dp");
      CHECK(small3.graph_plot_rect.h >= 60.f, "graph curve keeps real height on small phones");
    }
  }

  // ------------------------------------------- quick strip & inspector ---
  {
    App ql;
    DrawList qdl;
    ql.dispatch(ActTemplate, 0);  // Title Reveal, 6 s, 3 layers
    ql.layout(qdl, W, H);
    CHECK(ql.qs_rect.h >= 40.f && ql.qs_rect.y >= 104.f - 0.01f &&
              ql.qs_rect.bottom() <= ql.tl_dock_rect.y,
          "quick layer strip sits under the viewer above the timeline dock");
    for (int i = 0; i < 3; ++i)
      CHECK(find_hit(ql, ActLayerSelect, i) != nullptr, "quick strip has a pill for each layer");
    CHECK(find_hit(ql, ActInspectorToggle) != nullptr, "quick strip has the Adjust button");
    CHECK(find_hit(ql, ActLayerDuplicate) != nullptr && find_hit(ql, ActLayerDelete) != nullptr,
          "quick strip has duplicate and delete buttons");
    tap_hit(ql, find_hit(ql, ActLayerSelect, 1), qdl, W, H);
    CHECK(ql.selected_layer == 1, "tapping a pill selects that layer");

    // Adjust opens the inspector in the dock.
    tap_hit(ql, find_hit(ql, ActInspectorToggle), qdl, W, H);
    CHECK(ql.inspector_open, "Adjust opens the inspector");
    ql.layout(qdl, W, H);
    CHECK(ql.insp_rect.bottom() <= H - 58.f + 0.01f && ql.insp_rect.h > 200.f &&
              ql.insp_rect.y >= ql.qs_rect.bottom() + 100.f,
          "inspector fills the dock between the viewer and the transport");
    CHECK(ql.tl_track_rect.w == 0.f && ql.insp_slider_rect.w > 60.f,
          "inspector replaces the timeline dock and exposes slider tracks");
    {
      bool has_title = false;
      for (const DrawCmd& c : qdl.cmds)
        if (c.type == CmdType::Text && c.text == "Inspector") has_title = true;
      CHECK(has_title, "inspector draws its header title");
    }

    // Slider drag writes the value of the selected layer at the playhead.
    ql.dispatch(ActLayerSelect, 0);  // Title: Y key at 0.24 s = 60
    ql.layout(qdl, W, H);
    const float y_row = ql.insp_slider_rect.y + 1.5f * ql.insp_row_h;
    const float sx0 = ql.insp_slider_rect.x;
    const float sw = ql.insp_slider_rect.w;
    ql.pointer_down(sx0 + sw * 0.5f, y_row);
    ql.pointer_move(sx0 + sw, y_row);
    ql.pointer_up(sx0 + sw, y_row);
    CHECK(std::fabs(ql.eval_prop(0, static_cast<int>(Prop::Y), 0.24f) - 540.f) < 1.5f,
          "dragging the Y slider writes the value at the playhead");
    CHECK(ql.layers[0].keys[static_cast<size_t>(Prop::Y)].size() == 3,
          "the slider updates the key already at the playhead");
    // X has no keys on Title: the drag adds one key at the playhead.
    ql.layout(qdl, W, H);
    const float x_row = ql.insp_slider_rect.y + 0.5f * ql.insp_row_h;
    ql.pointer_down(sx0 + sw, x_row);
    ql.pointer_up(sx0 + sw, x_row);
    CHECK(ql.layers[0].keys[static_cast<size_t>(Prop::X)].size() == 1 &&
              std::fabs(ql.eval_prop(0, static_cast<int>(Prop::X), 0.24f) - 960.f) < 1.5f,
          "dragging an unkeyed slider adds one keyframe at the playhead");
    // Diamond toggles the keyframe at the playhead.
    ql.layout(qdl, W, H);
    tap_hit(ql, find_hit(ql, ActPropKey, static_cast<int>(Prop::X)), qdl, W, H);
    CHECK(ql.layers[0].keys[static_cast<size_t>(Prop::X)].empty(),
          "tapping the diamond removes the key at the playhead");
    ql.layout(qdl, W, H);
    tap_hit(ql, find_hit(ql, ActPropKey, static_cast<int>(Prop::X)), qdl, W, H);
    CHECK(ql.layers[0].keys[static_cast<size_t>(Prop::X)].size() == 1 &&
              ql.has_key_at_playhead(0, static_cast<int>(Prop::X)),
          "tapping the diamond again adds a key at the playhead");
    // Reset returns every transform property to its default at the playhead.
    ql.layout(qdl, W, H);
    tap_hit(ql, find_hit(ql, ActInspectorReset), qdl, W, H);
    CHECK(std::fabs(ql.eval_prop(0, static_cast<int>(Prop::Y), 0.24f)) < 0.5f &&
              std::fabs(ql.eval_prop(0, static_cast<int>(Prop::Scale), 0.24f) - 100.f) < 0.5f &&
              std::fabs(ql.eval_prop(0, static_cast<int>(Prop::Opacity), 0.24f) - 100.f) < 0.5f,
          "Reset returns the transform to its default values at the playhead");

    // Duplicate and delete from the quick strip.
    ql.layout(qdl, W, H);
    tap_hit(ql, find_hit(ql, ActLayerDuplicate), qdl, W, H);
    CHECK(ql.layers.size() == 4 && ql.selected_layer == 0 && ql.layers[0].name == "Title Copy",
          "quick strip duplicate adds a copy above the source layer");
    ql.layout(qdl, W, H);
    tap_hit(ql, find_hit(ql, ActLayerDelete), qdl, W, H);
    CHECK(ql.layers.size() == 3 && ql.layers[0].name == "Title",
          "quick strip delete removes the selected layer");

    // Close the inspector: the timeline dock returns.
    ql.layout(qdl, W, H);
    tap_hit(ql, find_hit(ql, ActInspectorToggle), qdl, W, H);
    CHECK(!ql.inspector_open, "Adjust closes the inspector");
    ql.layout(qdl, W, H);
    CHECK(ql.tl_track_rect.w > 0.f && ql.insp_rect.w == 0.f,
          "the timeline dock returns when the inspector closes");

    // The inspector also shows in Animation and Escape closes it first.
    ql.dispatch(ActWorkspace, static_cast<int>(Workspace::Animation));
    ql.dispatch(ActInspectorToggle);
    ql.layout(qdl, W, H);
    CHECK(ql.inspector_open && ql.graph_plot_rect.h == 0.f && ql.insp_rect.w > 0.f,
          "inspector replaces the graph dock in Animation too");
    ql.key_escape();
    CHECK(!ql.inspector_open && ql.screen == Screen::Editor,
          "Escape closes the inspector before leaving the editor");

    // Quick strip and inspector fit small phones.
    for (int wi = 0; wi < 2; ++wi) {
      const float sw2 = wi == 0 ? 320.f : 360.f;
      const float sh2 = wi == 0 ? 720.f : 800.f;
      App small4;
      DrawList sdl4;
      small4.dispatch(ActTemplate, 0);
      small4.layout(sdl4, sw2, sh2);
      bool inside = true;
      for (const Hit& hh : small4.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > sw2 + 0.01f) inside = false;
      CHECK(inside, "quick strip hits fit the width at 320 and 360 dp");
      CHECK(small4.qs_pills_rect.w > 90.f, "pill area stays usable on small phones");
      small4.dispatch(ActInspectorToggle);
      small4.layout(sdl4, sw2, sh2);
      inside = true;
      for (const Hit& hh : small4.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > sw2 + 0.01f) inside = false;
      CHECK(inside, "inspector hits fit the width at 320 and 360 dp");
      CHECK(small4.insp_rect.bottom() <= sh2 - 58.f + 0.01f &&
                small4.insp_slider_rect.w >= 60.f &&
                small4.insp_row_y + 5.f * small4.insp_row_h <= small4.insp_rect.bottom() + 0.01f,
            "inspector rows and sliders fit the dock on small phones");
    }
  }

  // --------------------------------------------- clip long-press menu ---
  {
    App cm;
    DrawList cdl;
    cm.dispatch(ActTemplate, 0);  // Title 0.24..4.84, Accent 0.4..2.8, Background 0..6
    cm.layout(cdl, W, H);
    const float row1_y = cm.tl_row_y + 1.5f * cm.tl_row_h;
    const float cx1 = cm.tl_origin_x + (cm.layers[1].start + cm.layers[1].duration * 0.5f) * cm.tl_pps;
    cm.pointer_down(cx1, row1_y);
    cm.tick(0.2f);
    cm.layout(cdl, W, H);
    CHECK(cm.clip_menu_layer == -1, "a short press does not open the clip menu");
    cm.tick(0.35f);
    cm.layout(cdl, W, H);
    CHECK(cm.clip_menu_layer == 1 && cm.clip_menu_rect.w >= 180.f,
          "holding a clip opens the clip menu after half a second");
    CHECK(cm.clip_menu_rect.x >= 0.f && cm.clip_menu_rect.right() <= W &&
              cm.clip_menu_rect.y >= 0.f && cm.clip_menu_rect.bottom() <= H,
          "clip menu fits the screen");
    CHECK(cm.selected_layer == 1, "long press selects the clip layer");
    CHECK(find_hit(cm, ActClipMenuClose) != nullptr, "clip menu has an outside-tap scrim");
    cm.pointer_up(cx1, row1_y);
    cm.layout(cdl, W, H);
    CHECK(cm.clip_menu_layer == 1, "lifting the finger keeps the clip menu open");
    {
      bool has_hdr = false;
      for (const DrawCmd& c : cdl.cmds)
        if (c.type == CmdType::Text && c.text == "Split at Playhead") has_hdr = true;
      CHECK(has_hdr, "clip menu draws its Split at Playhead row");
    }
    CHECK(find_hit(cm, ActLayerSplit) == nullptr,
          "Split is disabled when the playhead is outside the clip");
    CHECK(find_hit(cm, ActLayerDuplicate) != nullptr &&
              find_hit(cm, ActLayerRippleDelete) != nullptr &&
              find_hit(cm, ActLayerDelete) != nullptr,
          "clip menu offers Duplicate, Ripple Delete and Delete");

    // Split at the playhead inside the clip.
    cm.seek(1.5f);
    cm.layout(cdl, W, H);
    Hit split_hit{};
    bool has_split = false;
    for (const Hit& hh : cm.hits)
      if (hh.action == ActLayerSplit && hh.param == 1) {
        split_hit = hh;
        has_split = true;
      }
    CHECK(has_split, "Split is enabled when the playhead is inside the clip");
    const float orig_start = cm.layers[1].start, orig_dur = cm.layers[1].duration;
    if (has_split) tap_hit(cm, &split_hit, cdl, W, H);
    CHECK(cm.clip_menu_layer == -1, "choosing a clip menu item closes the menu");
    CHECK(cm.layers.size() == 4, "Split at Playhead adds a second clip");
    if (cm.layers.size() == 4) {
      CHECK(std::fabs(cm.layers[1].start - orig_start) < 1e-3f &&
                std::fabs(cm.layers[1].duration - (1.5f - orig_start)) < 1e-3f,
            "split keeps the left half from the clip start to the playhead");
      CHECK(cm.layers[2].name == "Accent Line (2)" &&
                std::fabs(cm.layers[2].start - 1.5f) < 1e-3f &&
                std::fabs(cm.layers[2].duration - (orig_start + orig_dur - 1.5f)) < 1e-3f,
            "split adds the right half from the playhead to the clip end");
      CHECK(cm.layers[2].tag == cm.layers[1].tag &&
                !cm.layers[2].keys[static_cast<size_t>(Prop::Scale)].empty() &&
                std::fabs(cm.eval_prop(2, static_cast<int>(Prop::Scale), 2.f) - 100.f) < 1.f,
            "split copies the clip colour and keeps the curve value on the right half");
    }

    // Duplicate from the menu inserts a copy above the clip and selects it.
    cm.dispatch(ActLayerDuplicate, 1);
    CHECK(cm.layers.size() == 5 && cm.layers[1].name == "Accent Line Copy" &&
              cm.selected_layer == 1,
          "Duplicate inserts '<name> Copy' above the clip");
    cm.dispatch(ActLayerDelete, 1);
    CHECK(cm.layers.size() == 4 && cm.layers[1].name == "Accent Line",
          "Delete removes the clip without moving the others");

    // Tapping outside the menu closes it; Escape closes it too.
    cm.layout(cdl, W, H);
    const float r1y = cm.tl_row_y + 1.5f * cm.tl_row_h;
    const float c1x = cm.tl_origin_x + (cm.layers[1].start + cm.layers[1].duration * 0.5f) * cm.tl_pps;
    cm.pointer_down(c1x, r1y);
    cm.tick(0.5f);
    cm.pointer_up(c1x, r1y);
    cm.layout(cdl, W, H);
    CHECK(cm.clip_menu_layer == 1, "clip menu reopens on the left half");
    tap(cm, 20.f, 20.f, cdl, W, H);
    CHECK(cm.clip_menu_layer == -1 && cm.screen == Screen::Editor,
          "tapping outside the clip menu closes it");
    cm.layout(cdl, W, H);
    cm.pointer_down(c1x, r1y);
    cm.tick(0.5f);
    cm.pointer_up(c1x, r1y);
    cm.key_escape();
    CHECK(cm.clip_menu_layer == -1 && cm.screen == Screen::Editor,
          "Escape closes the clip menu first");

    // Dragging a clip cancels the long-press menu.
    {
      App dg;
      DrawList ddl;
      dg.dispatch(ActTemplate, 0);
      dg.layout(ddl, W, H);
      const float dx0 = dg.tl_origin_x + (dg.layers[1].start + dg.layers[1].duration * 0.5f) * dg.tl_pps;
      const float dy0 = dg.tl_row_y + 1.5f * dg.tl_row_h;
      dg.pointer_down(dx0, dy0);
      dg.pointer_move(dx0 + 8.f, dy0);
      dg.tick(0.6f);
      dg.layout(ddl, W, H);
      CHECK(dg.clip_menu_layer == -1, "dragging a clip cancels the long-press menu");
      dg.pointer_up(dx0 + 8.f, dy0);
    }

    // Ripple Delete closes the gap: later clips slide left by the removed length.
    {
      App rp;
      DrawList rdl2;
      rp.dispatch(ActTemplate, 0);
      rp.layers[0].start = 3.0f;
      rp.layout(rdl2, W, H);
      rp.dispatch(ActLayerRippleDelete, 1);  // Accent Line: 0.4 .. 2.8
      CHECK(rp.layers.size() == 2 && rp.layers[0].name == "Title" &&
                rp.layers[1].name == "Background",
            "ripple delete removes the clip");
      CHECK(std::fabs(rp.layers[0].start - 0.6f) < 1e-3f,
            "ripple delete slides later clips left by the removed length");
      CHECK(std::fabs(rp.layers[1].start) < 1e-3f,
            "ripple delete keeps clips before the removed clip in place");
    }
  }

  // ------------------------------------------------- software rendering ---
  {
    App r;
    DrawList rdl;
    r.layout(rdl, W, H);
    ImageBuffer img;
    CHECK(img.allocate(390, 844, PixelFormat::RGBA8), "preview buffer allocates");
    img.clear(0.f, 0.f, 0.f, 1.f);
    render_software(rdl, img);
    long nonblack = 0;
    for (size_t i = 0; i < img.size_bytes(); i += 4)
      if (img.data()[i] + img.data()[i + 1] + img.data()[i + 2] > 24) ++nonblack;
    CHECK(nonblack > 100000, "software renderer paints the Home frame");
    // The logo tile centre is the lavender mark, not the old solid accent square.
    {
      const int lx = 12 + 16, ly = (58 - 32) / 2 + 16;
      const uint8_t* p = img.data() + static_cast<size_t>(ly) * img.stride() + lx * 4;
      CHECK(p[2] > 200 && p[0] > 140 && p[0] < 220, "logo pixels are painted in the top bar");
    }
    // Editor frame renders the shell, viewer and transport.
    {
      App e;
      DrawList edl;
      e.dispatch(ActTemplate, 0);
      e.layout(edl, W, H);
      ImageBuffer eimg;
      CHECK(eimg.allocate(390, 844, PixelFormat::RGBA8), "editor preview buffer allocates");
      eimg.clear(0.f, 0.f, 0.f, 1.f);
      render_software(edl, eimg);
      long lit = 0;
      for (size_t i = 0; i < eimg.size_bytes(); i += 4)
        if (eimg.data()[i] + eimg.data()[i + 1] + eimg.data()[i + 2] > 24) ++lit;
      CHECK(lit > 100000, "software renderer paints the Editor frame");
      // Timeline and graph docks render lit pixels too.
      e.dispatch(ActWorkspace, static_cast<int>(Workspace::Animation));
      e.layout(edl, W, H);
      eimg.clear(0.f, 0.f, 0.f, 1.f);
      render_software(edl, eimg);
      long glit = 0;
      for (size_t i = 0; i < eimg.size_bytes(); i += 4)
        if (eimg.data()[i] + eimg.data()[i + 1] + eimg.data()[i + 2] > 24) ++glit;
      CHECK(glit > 100000, "software renderer paints the graph editor frame");
      // Inspector frame renders the slider rows.
      e.dispatch(ActWorkspace, static_cast<int>(Workspace::Edit));
      e.dispatch(ActInspectorToggle);
      e.layout(edl, W, H);
      eimg.clear(0.f, 0.f, 0.f, 1.f);
      render_software(edl, eimg);
      long ilit = 0;
      for (size_t i = 0; i < eimg.size_bytes(); i += 4)
        if (eimg.data()[i] + eimg.data()[i + 1] + eimg.data()[i + 2] > 24) ++ilit;
      CHECK(ilit > 100000, "software renderer paints the inspector frame");
    }
    r.dispatch(ActOpenNewProject);
    DrawList rdl2;
    r.layout(rdl2, W, H);
    ImageBuffer sheet_img;
    sheet_img.allocate(390, 844, PixelFormat::RGBA8);
    sheet_img.clear(0.f, 0.f, 0.f, 1.f);
    render_software(rdl2, sheet_img);
    CHECK(!rdl2.cmds.empty(), "sheet frame builds command list");
  }

  std::printf(g_fail == 0 ? "ms_ui_test: all checks passed\n" : "ms_ui_test: %d FAILED\n", g_fail);
  return g_fail == 0 ? 0 : 1;
}
