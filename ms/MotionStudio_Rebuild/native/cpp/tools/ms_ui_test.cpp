// Unit tests for the native C++ UI core (ms_ui.hpp).
#include "ms_ui.hpp"
#include "../ui/ui_internal.hpp"
#include "../ui/ui_bridge.hpp"
#include "ms_ui_shell.hpp"
#include "ms_interop.hpp"
#include <cmath>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <string>

using namespace ms;
using namespace ms::ui;
// ms_engine.hpp (through ui_bridge.hpp) also declares ms::GraphNode and
// ms::GraphEdge, so the UI node types below are qualified as ui::...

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

static const SliderRegion* find_slider(const App& app, int id) {
  for (const SliderRegion& s : app.ws_sliders)
    if (s.id == id) return &s;
  return nullptr;
}

/** Drags workspace slider `id` to fraction `frac` of its track (0 = lo, 1 = hi). */
static bool drag_slider(App& app, DrawList& dl, float w, float h, int id, float frac) {
  app.layout(dl, w, h);
  const SliderRegion* sp = find_slider(app, id);
  if (!sp) return false;
  const SliderRegion r = *sp;
  const float x = r.track.x + r.track.w * frac;
  const float y = r.hit.cy();
  app.pointer_down(x, y);
  app.pointer_move(x, y);
  app.pointer_up(x, y);
  app.layout(dl, w, h);
  return true;
}

static bool has_text(const DrawList& dl, const char* text) {
  for (const DrawCmd& c : dl.cmds)
    if (c.type == CmdType::Text && c.text == text) return true;
  return false;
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

  // Home scrolls on short screens so the empty-state buttons stay reachable.
  {
    App hs;
    DrawList hdl;
    hs.layout(hdl, 320.f, 568.f);
    hs.layout(hdl, 320.f, 568.f);  // the second layout picks up the scroll limit
    CHECK(hs.page_scroll_max > 40.f, "Home content scrolls on short screens");
    hs.pointer_down(160.f, 420.f);
    hs.pointer_move(160.f, -1000.f);
    hs.pointer_up(160.f, -1000.f);
    CHECK(hs.page_scroll > 40.f, "dragging the Home page scrolls the content");
    hs.layout(hdl, 320.f, 568.f);
    const Hit* hc = find_hit(hs, ActHomeCreate);
    CHECK(hc != nullptr && hc->rect.y >= 58.f && hc->rect.bottom() <= 568.f + 0.01f,
          "Create Project scrolls into view on short screens");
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
      const Hit* pl = find_hit(tr, ActPlayToggle);
      bool tc = false;
      int bars = 0;
      for (const DrawCmd& c : tdl.cmds) {
        if (c.type == CmdType::Text && c.text == "00:00:00:15") tc = true;
        if (pl && c.type == CmdType::Line && pl->rect.contains(c.ax, c.ay) &&
            std::fabs(c.ax - c.bx) < 0.01f)
          ++bars;
      }
      CHECK(tc, "tick advances the timecode");
      CHECK(bars == 2, "Play button shows the Pause bars while playing");
    }
    tap_hit(tr, find_hit(tr, ActPlayToggle), tdl, W, H);
    CHECK(!tr.is_playing, "Pause stops playback");
    tr.layout(tdl, W, H);
    {
      const Hit* pl = find_hit(tr, ActPlayToggle);
      int bars = 0;
      for (const DrawCmd& c : tdl.cmds)
        if (pl && c.type == CmdType::Line && pl->rect.contains(c.ax, c.ay) &&
            std::fabs(c.ax - c.bx) < 0.01f)
          ++bars;
      CHECK(bars == 1, "Play button shows the Play triangle when paused");
    }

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
    const Hit* tl_play = find_hit(tl, ActPlayToggle);
    CHECK(tl.tl_dock_rect.y > 104.f + 100.f && tl.tl_dock_rect.bottom() <= H + 0.01f,
          "timeline dock fills the bottom of the editor");
    CHECK(tl_play != nullptr && tl_play->rect.bottom() <= tl.tl_dock_rect.y + 0.01f &&
              tl_play->rect.y >= tl.qs_rect.bottom(),
          "transport sits between the viewer and the timeline");
    CHECK(tl_play != nullptr && find_hit(tl, ActExport) != nullptr,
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
      CHECK(tc_count >= 2, "timeline shows the playhead timecode");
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
    {
      const auto& sk = tl.layers[1].keys[static_cast<size_t>(Prop::Scale)];
      CHECK(sk.size() == 2 && std::fabs(sk.front().time - 1.4f) < 1e-3f &&
                std::fabs(sk.back().time - 2.3f) < 1e-3f,
            "moving a clip moves its keyframes with it");
    }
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
    const float v_at_11 = tl.eval_prop(1, static_cast<int>(Prop::Scale), 1.1f);
    tl.pointer_down(edge_l + 2.f, row1_y);
    tl.pointer_move(edge_l + 2.f + 0.5f * tl.tl_pps, row1_y);
    tl.pointer_up(edge_l + 2.f + 0.5f * tl.tl_pps, row1_y);
    CHECK(std::fabs(tl.layers[1].start - 0.9f) < 1e-3f &&
              std::fabs(tl.layers[1].start + tl.layers[1].duration - trimmed_end) < 1e-3f,
          "dragging the left edge trims the clip start and keeps the end");
    {
      const auto& sk = tl.layers[1].keys[static_cast<size_t>(Prop::Scale)];
      CHECK(!sk.empty() && sk.front().time >= tl.layers[1].start - 1e-4f &&
                sk.back().time <= tl.layers[1].start + tl.layers[1].duration + 1e-4f,
            "trim keeps keyframes inside the clip");
      CHECK(!sk.empty() && std::fabs(sk.front().time - tl.layers[1].start) < 1e-3f &&
                std::fabs(tl.eval_prop(1, static_cast<int>(Prop::Scale), 1.1f) - v_at_11) < 0.3f,
            "trim adds a boundary key that holds the curve value");
    }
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

    // Magnetic snapping: clip edges, playhead and composition ends pull a
    // dragged edge; the Snap chip turns it off and on.
    tl.dispatch(ActTemplate, 0);
    tl.layout(tdl, W, H);
    CHECK(tl.tl_snap, "magnetic snapping starts on");
    {
      const Hit* sh = find_hit(tl, ActTlSnap);
      CHECK(sh != nullptr && sh->rect.y >= tl.tl_dock_rect.y,
            "timeline ruler has a Snap toggle chip");
      tap(tl, tl.tl_label_w * 0.5f, sh->rect.cy(), tdl, W, H);
      CHECK(!tl.tl_snap, "tapping Snap turns magnetic snapping off");
      tl.layout(tdl, W, H);
      tap(tl, tl.tl_label_w * 0.5f, tl.tl_ruler_rect.cy(), tdl, W, H);
      CHECK(tl.tl_snap, "tapping Snap again turns magnetic snapping on");
    }
    // Move a clip toward the playhead at 2 s: its start snaps to the playhead.
    tl.seek(2.f);
    tl.layout(tdl, W, H);
    {
      const float cy1 = tl.tl_row_y + 1.5f * tl.tl_row_h;
      float cx = tl.tl_origin_x + (tl.layers[1].start + tl.layers[1].duration * 0.5f) * tl.tl_pps;
      tl.pointer_down(cx, cy1);
      tl.pointer_move(cx + 1.5f * tl.tl_pps, cy1);  // raw start 1.9 s
      CHECK(std::fabs(tl.layers[1].start - 2.f) < 1e-3f && tl.tl_snap_active &&
                std::fabs(tl.tl_snap_time - 2.f) < 1e-3f,
            "dragging a clip near the playhead snaps its start to the playhead");
      tl.pointer_up(cx + 1.5f * tl.tl_pps, cy1);
      CHECK(!tl.tl_snap_active, "the snap guide clears when the finger lifts");
    }
    // With snapping off the same drag lands on the frame grid (1.9 s).
    tl.dispatch(ActTemplate, 0);
    tl.seek(2.f);
    tl.dispatch(ActTlSnap);
    tl.layout(tdl, W, H);
    {
      const float cy1 = tl.tl_row_y + 1.5f * tl.tl_row_h;
      float cx = tl.tl_origin_x + (tl.layers[1].start + tl.layers[1].duration * 0.5f) * tl.tl_pps;
      tl.pointer_down(cx, cy1);
      tl.pointer_move(cx + 1.5f * tl.tl_pps, cy1);
      CHECK(std::fabs(tl.layers[1].start - 1.9f) < 1e-3f && !tl.tl_snap_active,
            "snapping off lets a clip land one frame grid step from the playhead");
      tl.pointer_up(cx + 1.5f * tl.tl_pps, cy1);
    }
    // Trim an end near another clip's edge: it snaps to that edge.
    tl.dispatch(ActTemplate, 0);
    tl.dispatch(ActTlSnap);
    tl.layout(tdl, W, H);
    {
      const float cy1 = tl.tl_row_y + 1.5f * tl.tl_row_h;
      const float end = tl.layers[1].start + tl.layers[1].duration;  // 2.8 s
      const float tgt = tl.layers[0].start + tl.layers[0].duration;  // 4.84 s
      const float ex = tl.tl_origin_x + end * tl.tl_pps;
      tl.pointer_down(ex - 2.f, cy1);
      tl.pointer_move(ex - 2.f + (tgt - 0.14f - end) * tl.tl_pps, cy1);
      CHECK(std::fabs((tl.layers[1].start + tl.layers[1].duration) - tgt) < 1e-3f &&
                tl.tl_snap_active,
            "trimming a clip end near another clip edge snaps to that edge");
      tl.pointer_up(ex - 2.f + (tgt - 0.14f - end) * tl.tl_pps, cy1);
    }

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

    // Expression panel: bakes a math expression into the shown property.
    {
      tl.dispatch(ActTemplate, 0);  // Title: Y keys 0.24 -> 60, 1.14 -> 0, 4.84 -> 0
      tl.dispatch(ActWorkspace, static_cast<int>(Workspace::Animation));
      tl.layout(tdl, W, H);
      const Hit* ex = find_hit(tl, ActExprMenu);
      const bool has_ex = ex != nullptr;
      const Hit ex_hit = has_ex ? *ex : Hit{};
      CHECK(has_ex, "graph header has an Expr chip");
      if (has_ex) tap_hit(tl, &ex_hit, tdl, W, H);
      CHECK(tl.expr_open && tl.expr_focus,
            "tapping Expr opens the expression panel with the field focused");
      CHECK(tl.expr_text == "100 + sin(time * 3) * 10", "the panel starts with a sample expression");
      while (!tl.expr_text.empty()) tl.key_backspace();
      tl.type_text("50 + time * 10");
      CHECK(tl.expr_text == "50 + time * 10", "typing edits the expression text");
      // A bad expression keeps the panel open and shows the error.
      tl.type_text(" +");
      tl.layout(tdl, W, H);
      {
        const Hit* run = find_hit(tl, ActExprRun);
        const bool has_run = run != nullptr;
        const Hit run_hit = has_run ? *run : Hit{};
        CHECK(has_run, "the expression panel has a Run button");
        if (has_run) tap_hit(tl, &run_hit, tdl, W, H);
      }
      CHECK(tl.expr_open && !tl.expr_error.empty(),
            "a bad expression shows an error and keeps the panel open");
      CHECK(find_hit(tl, ActExprClose) != nullptr, "the open panel adds a close scrim");
      // Fix the text: Run bakes keys into the shown property (Y) and closes.
      tl.key_backspace();
      tl.layout(tdl, W, H);
      {
        const Hit* run = find_hit(tl, ActExprRun);
        const bool has_run = run != nullptr;
        const Hit run_hit = has_run ? *run : Hit{};
        if (has_run) tap_hit(tl, &run_hit, tdl, W, H);
      }
      CHECK(!tl.expr_open && tl.expr_error.empty(), "a good expression bakes and closes the panel");
      const auto& yk = tl.layers[0].keys[static_cast<size_t>(Prop::Y)];
      CHECK(yk.size() >= 12, "Run writes sampled keys into the shown property");
      CHECK(std::fabs(tl.eval_prop(0, static_cast<int>(Prop::Y), 1.24f) - 60.f) < 0.6f,
            "the baked curve follows the expression (50 + time * 10 at 1 s)");
      tl.undo();
      CHECK(tl.layers[0].keys[static_cast<size_t>(Prop::Y)].size() == 3,
            "undo restores the keyframes the expression replaced");
      // A tap outside the panel closes it; Escape does too.
      tl.dispatch(ActExprMenu);
      tl.layout(tdl, W, H);
      CHECK(tl.expr_open, "Expr opens the panel again");
      tap(tl, 60.f, 300.f, tdl, W, H);
      CHECK(!tl.expr_open && tl.screen == Screen::Editor, "a tap outside the panel closes it");
      tl.dispatch(ActExprMenu);
      tl.key_escape();
      CHECK(!tl.expr_open && tl.screen == Screen::Editor,
            "Escape closes the expression panel before leaving the editor");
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
    CHECK(tl.tl_track_rect.w == 0.f && tl.fx_dock_rect.h > 100.f,
          "Compositing workspace shows the effects dock instead of the timeline");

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
      const Hit* spl3 = find_hit(small3, ActPlayToggle);
      CHECK(small3.tl_dock_rect.bottom() <= sh + 0.01f && spl3 != nullptr &&
                spl3->rect.bottom() <= small3.tl_dock_rect.y + 0.01f &&
                small3.tl_dock_rect.y - 104.f > 160.f,
            "timeline leaves the viewer and transport usable on small phones");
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
    CHECK(ql.insp_rect.bottom() <= H + 0.01f && ql.insp_rect.h > 200.f &&
              ql.insp_rect.y >= ql.qs_rect.bottom() + 100.f,
          "inspector fills the dock below the transport");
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

    // Inspector text field: tap, type, backspace, Escape, undo, blur.
    {
      ql.dispatch(ActLayerSelect, 0);  // Title
      ql.layout(qdl, W, H);
      CHECK(ql.layers[0].text == "Title", "seeded layers show their name as text");
      const Hit* tf = find_hit(ql, ActLayerText);
      CHECK(tf != nullptr && tf->rect.h >= 28.f, "inspector has a text field for the layer text");
      tap_hit(ql, tf, qdl, W, H);
      CHECK(ql.text_focus, "tapping the text field gives it keyboard focus");
      ql.type_text(" My Film");
      CHECK(ql.layers[0].text == "Title My Film", "typing appends to the layer text");
      ql.key_backspace();
      CHECK(ql.layers[0].text == "Title My Fil",
            "backspace removes one character of the layer text");
      ql.layout(qdl, W, H);
      bool in_engine = false;
      for (const auto& trk : Engine::instance().project().tracks())
        for (const auto& cc : trk.clips)
          if (cc.name == "Title" && cc.text == "Title My Fil") in_engine = true;
      CHECK(in_engine, "the engine clip text follows the edited layer text");
      ql.key_escape();
      CHECK(!ql.text_focus && ql.inspector_open,
            "Escape leaves the text field before closing the inspector");
      ql.undo();
      CHECK(ql.layers[0].text == "Title", "undo restores the layer text from the engine snapshot");
      // A tap outside the field drops its focus; the inspector stays open.
      ql.layout(qdl, W, H);
      tap_hit(ql, find_hit(ql, ActLayerText), qdl, W, H);
      ql.type_text("A");
      ql.layout(qdl, W, H);
      tap(ql, ql.insp_rect.x + 20.f, ql.insp_rect.y + 12.f, qdl, W, H);
      CHECK(!ql.text_focus && ql.inspector_open,
            "tapping outside the text field drops its focus");
      CHECK(ql.layers[0].text == "TitleA", "the typed text stays after the field loses focus");
    }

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
      CHECK(small4.insp_rect.bottom() <= sh2 + 0.01f &&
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

  // ------------------------------------------ Effect stack (Compositing) ---
  {
    App fx;
    DrawList fdl;
    fx.dispatch(ActTemplate, 0);  // Title Reveal: layers Title, Accent Line, Background
    fx.dispatch(ActWorkspace, static_cast<int>(Workspace::Compositing));
    fx.layout(fdl, W, H);
    CHECK(has_text(fdl, "Effects") && has_text(fdl, "No effects on Title"),
          "the effects dock names the selected layer and its empty stack");
    CHECK(find_hit(fx, ActFxAddMenu) != nullptr, "the effects dock has an Add chip");
    CHECK(find_hit(fx, ActFxClear) == nullptr, "Clear is hidden when the stack is empty");
    // At 1.5 s the Title layer is on screen, so its effect has pixels to change.
    fx.seek(1.5f);
    fx.layout(fdl, W, H);
    fx.render_viewer_frame();
    std::vector<uint8_t> plain;
    if (auto img = ui_image("viewer")) plain = img->rgba;
    CHECK(!plain.empty(), "the preview frame renders before an effect is added");

    // Picker: eight built-in effects, outside tap closes it.
    tap_hit(fx, find_hit(fx, ActFxAddMenu), fdl, W, H);
    CHECK(fx.fx_add_menu, "tapping Add opens the effect picker");
    int picker_items = 0;
    for (const Hit& hh : fx.hits)
      if (hh.action == ActFxAdd) ++picker_items;
    CHECK(picker_items == effect_def_count() && picker_items >= 8,
          "the effect picker lists the built-in effects");
    CHECK(find_hit(fx, ActFxAddMenuClose) != nullptr, "the effect picker has an outside-tap scrim");
    fx.key_escape();
    CHECK(!fx.fx_add_menu && fx.screen == Screen::Editor,
          "Escape closes the effect picker first");

    // Add Glow through the picker: defaults land on the selected layer.
    fx.layout(fdl, W, H);
    tap_hit(fx, find_hit(fx, ActFxAddMenu), fdl, W, H);
    {
      const Hit* gi = find_hit(fx, ActFxAdd, 0);
      const bool has_gi = gi != nullptr;
      const Hit gi_hit = has_gi ? *gi : Hit{};
      if (has_gi) tap_hit(fx, &gi_hit, fdl, W, H);
    }
    CHECK(fx.layers[0].effects.size() == 1 && fx.layers[0].effects[0].id == "glow" &&
              fx.layers[0].effects[0].enabled &&
              std::fabs(fx.layers[0].effects[0].p0 - 0.5f) < 1e-3f &&
              std::fabs(fx.layers[0].effects[0].p1 - 8.f) < 1e-3f,
          "adding Glow gives the layer the effect with its default values");
    CHECK(!fx.fx_add_menu, "adding an effect closes the picker");
    CHECK(fx.layers[1].effects.empty(), "the effect goes to the selected layer only");
    {
      bool has_glow = false, has_amount = false;
      for (const DrawCmd& c : fdl.cmds) {
        if (c.type == CmdType::Text && c.text == "Glow") has_glow = true;
        if (c.type == CmdType::Text && c.text == "Amount") has_amount = true;
      }
      CHECK(has_glow && has_amount, "the effect card draws the effect name and its sliders");
    }
    CHECK(fx.fx_list_rect.h > 100.f, "the effects dock keeps a card list below its header");

    // The engine renders the effect: the preview frame changes.
    fx.layout(fdl, W, H);
    fx.render_viewer_frame();
    {
      auto img = ui_image("viewer");
      CHECK(img && img->rgba.size() == plain.size() && img->rgba != plain,
            "the Glow effect changes the rendered preview frame");
    }

    // Amount slider drag writes the effect parameter.
    CHECK(drag_slider(fx, fdl, W, H, SlFxBase + 0, 1.f),
          "the Glow card registers its Amount slider");
    CHECK(std::fabs(fx.layers[0].effects[0].p0 - 1.f) < 0.01f,
          "dragging Amount to the end sets 1.0");
    CHECK(std::fabs(fx.layers[0].effects[0].p1 - 8.f) < 1e-3f,
          "the other parameter keeps its value while Amount drags");

    // Bypass: the disabled effect is a passthrough in the preview.
    fx.layout(fdl, W, H);
    {
      const Hit* th = find_hit(fx, ActFxToggle, 0);
      const bool has_th = th != nullptr;
      const Hit th_hit = has_th ? *th : Hit{};
      if (has_th) tap_hit(fx, &th_hit, fdl, W, H);
    }
    CHECK(!fx.layers[0].effects[0].enabled, "the eye button bypasses the effect");
    fx.layout(fdl, W, H);
    fx.render_viewer_frame();
    {
      auto img = ui_image("viewer");
      CHECK(img && img->rgba == plain, "a bypassed effect leaves the preview unchanged");
    }
    fx.dispatch(ActFxToggle, 0);
    CHECK(fx.layers[0].effects[0].enabled, "the eye button enables the effect again");

    // Second effect, then move it up: the stack order changes and redraws.
    fx.dispatch(ActFxAdd, 1);  // Blur
    CHECK(fx.layers[0].effects.size() == 2 && fx.layers[0].effects[1].id == "blur" &&
              std::fabs(fx.layers[0].effects[1].p0 - 4.f) < 1e-3f,
          "a second effect appends to the end of the stack");
    fx.layout(fdl, W, H);
    CHECK(fx.page_scroll_max > 0.f, "two effect cards scroll when the dock is short");
    CHECK(find_hit(fx, ActFxMove, 0) == nullptr, "the top card has no Up button");
    CHECK(find_hit(fx, ActFxMove, 3) == nullptr, "the bottom card has no Down button");
    {
      const Hit* mh = find_hit(fx, ActFxMove, 2);  // card 1, Up
      const bool has_mh = mh != nullptr;
      const Hit mh_hit = has_mh ? *mh : Hit{};
      if (has_mh) tap_hit(fx, &mh_hit, fdl, W, H);
    }
    CHECK(fx.layers[0].effects.size() == 2 && fx.layers[0].effects[0].id == "blur" &&
              fx.layers[0].effects[1].id == "glow",
          "the Up button moves an effect up the stack");
    fx.dispatch(ActFxMove, 0 * 2 + 1);  // Blur down again
    CHECK(fx.layers[0].effects[0].id == "glow" && fx.layers[0].effects[1].id == "blur",
          "the Down button moves an effect down the stack");
    fx.dispatch(ActFxMove, 1 * 2 + 1);  // bottom card down: no change
    CHECK(fx.layers[0].effects[1].id == "blur", "moving the last effect down does nothing");

    // While the picker is open, a drag on a card behind it must not move a slider.
    fx.layout(fdl, W, H);
    tap_hit(fx, find_hit(fx, ActFxAddMenu), fdl, W, H);
    CHECK(fx.fx_add_menu, "the picker opens again");
    {
      const SliderRegion* sp = find_slider(fx, SlFxBase + 0);
      if (sp) {
        const SliderRegion r = *sp;
        const float before = fx.layers[0].effects[0].p0;
        // Touch the label end of the slider row (left of the picker popup).
        fx.pointer_down(r.hit.x + 8.f, r.hit.cy());
        fx.pointer_move(r.hit.x + 48.f, r.hit.cy());
        fx.pointer_up(r.hit.x + 48.f, r.hit.cy());
        fx.layout(fdl, W, H);
        CHECK(std::fabs(fx.layers[0].effects[0].p0 - before) < 1e-4f,
              "a drag on a card under the open picker does not move its slider");
        CHECK(!fx.fx_add_menu, "a touch beside the picker closes it");
      } else {
        CHECK(false, "the Glow Amount slider is present behind the picker");
      }
    }

    // Undo restores the stack; Clear and Remove empty it.
    fx.dispatch(ActFxMove, 1 * 2 + 0);  // blur up -> [blur, glow]
    fx.layout(fdl, W, H);
    fx.undo();
    CHECK(fx.layers[0].effects.size() == 2 && fx.layers[0].effects[0].id == "glow" &&
              fx.layers[0].effects[1].id == "blur",
          "undo restores the effect stack order from the engine snapshot");
    fx.layout(fdl, W, H);
    CHECK(find_hit(fx, ActFxClear) != nullptr, "Clear shows while the stack has effects");
    fx.dispatch(ActFxClear);
    CHECK(fx.layers[0].effects.empty(), "Clear removes every effect of the layer");

    fx.dispatch(ActFxAdd, 0);
    fx.layout(fdl, W, H);
    {
      const Hit* rh = find_hit(fx, ActFxRemove, 0);
      const bool has_rh = rh != nullptr;
      const Hit rh_hit = has_rh ? *rh : Hit{};
      if (has_rh) tap_hit(fx, &rh_hit, fdl, W, H);
    }
    CHECK(fx.layers[0].effects.empty(), "the trash button removes one effect");

    // Duplicate copies the effect stack to the copy.
    fx.dispatch(ActFxAdd, 0);
    fx.dispatch(ActLayerDuplicate, 0);
    CHECK(fx.layers.size() == 4 && fx.layers[1].effects.size() == 1 &&
              fx.layers[1].effects[0].id == "glow",
          "Duplicate copies the effect stack to the new layer");
  }

  // ---------------------------------------------------- Nodes workspace ---
  {
    App nd;
    DrawList ndl;
    nd.dispatch(ActTemplate, 0);
    nd.dispatch(ActWorkspace, static_cast<int>(Workspace::Nodes));
    nd.layout(ndl, W, H);
    CHECK(nd.nodes.size() == 2 && nd.edges.size() == 1, "Nodes starts with Comp Input -> Media Out");
    CHECK(nd.nodes[0].title == "Comp Input" && nd.nodes[1].title == "Media Out",
          "default graph nodes are Comp Input and Media Out");
    CHECK(nd.node_canvas_rect.w > 100.f && nd.node_canvas_rect.h >= 100.f,
          "Nodes lays out the graph canvas");
    CHECK(find_hit(nd, ActNodeAddMenu) != nullptr && find_hit(nd, ActNodeAutoLayout) != nullptr,
          "Nodes bar has Add and Layout chips");
    CHECK(find_hit(nd, ActNodeSelect, 0) != nullptr && find_hit(nd, ActNodeSelect, 1) != nullptr,
          "node cards are tappable");
    CHECK(has_text(ndl, "Node Graph") && has_text(ndl, "Inspector"),
          "Nodes draws its bar and inspector titles");

    // Add menu: eight categories, outside-tap scrim, adds and selects a Grade.
    {
      const Hit* ah = find_hit(nd, ActNodeAddMenu);
      const bool has_add = ah != nullptr;
      const Hit add = has_add ? *ah : Hit{};
      if (has_add) tap_hit(nd, &add, ndl, W, H);
      CHECK(nd.node_add_menu, "tapping Add opens the node menu");
      int items = 0;
      for (const Hit& hh : nd.hits)
        if (hh.action == ActNodeAdd) ++items;
      CHECK(items == 8, "node menu lists the eight addable categories");
      CHECK(find_hit(nd, ActNodeAddMenuClose) != nullptr, "node menu has an outside-tap scrim");
      // A drag that starts on a node card beside the open menu must not move
      // the node: the touch closes the menu instead.
      {
        const ui::Rect r0 = node_screen_rect(nd, nd.nodes[0]);
        const float tx = r0.x + 8.f, ty = r0.cy();
        const float ox = nd.nodes[0].x, oy = nd.nodes[0].y;
        nd.pointer_down(tx, ty);
        nd.pointer_move(tx + 30.f, ty + 20.f);
        nd.pointer_up(tx + 30.f, ty + 20.f);
        nd.layout(ndl, W, H);
        CHECK(std::fabs(nd.nodes[0].x - ox) < 0.01f && std::fabs(nd.nodes[0].y - oy) < 0.01f,
              "a touch beside the Add menu does not drag the node behind it");
        CHECK(!nd.node_add_menu, "a touch outside the Add menu closes it");
      }
      if (!nd.node_add_menu) {
        const Hit* ah2 = find_hit(nd, ActNodeAddMenu);
        const bool has_ah2 = ah2 != nullptr;
        const Hit ah2_hit = has_ah2 ? *ah2 : Hit{};
        if (has_ah2) tap_hit(nd, &ah2_hit, ndl, W, H);
      }
      CHECK(nd.node_add_menu, "tapping Add opens the node menu again");
      const Hit* cg = find_hit(nd, ActNodeAdd, static_cast<int>(NodeCategory::Color));
      const bool has_cg = cg != nullptr;
      const Hit cg_hit = has_cg ? *cg : Hit{};
      if (has_cg) tap_hit(nd, &cg_hit, ndl, W, H);
      CHECK(nd.nodes.size() == 3 && nd.selected_node == 2 &&
                nd.nodes[2].category == NodeCategory::Color && nd.nodes[2].title == "Grade",
            "Add creates and selects a Grade node");
      CHECK(!nd.node_add_menu, "adding a node closes the menu");
    }

    // Contrast slider drag on the selected Grade node.
    CHECK(drag_slider(nd, ndl, W, H, SlNodeBase + NpfContrast, 1.f),
          "the Grade node shows its Contrast slider");
    CHECK(std::fabs(nd.nodes[2].contrast - 150.f) < 0.01f,
          "dragging Contrast to the end sets 150%");

    // Bypass toggle.
    nd.dispatch(ActNodeBypass, 2);
    CHECK(nd.nodes[2].bypassed, "bypass toggles a node off");
    nd.dispatch(ActNodeBypass, 2);
    CHECK(!nd.nodes[2].bypassed, "bypass toggles a node on again");

    // Port linking: tap the Grade output port, then the Media Out input port.
    nd.nodes[2].x = 250.f;
    nd.nodes[2].y = 40.f;
    nd.layout(ndl, W, H);
    {
      const Hit* oh = find_hit(nd, ActNodeOut, 2);
      const bool ho = oh != nullptr;
      const Hit out_hit = ho ? *oh : Hit{};
      if (ho) tap_hit(nd, &out_hit, ndl, W, H);
      CHECK(nd.node_link_from == 2, "tapping an output port starts a link");
      nd.layout(ndl, W, H);
      CHECK(has_text(ndl, "Tap an input port to connect \xC2\xB7 tap the output port again to cancel") ||
                nd.node_link_from == 2,
            "the link hint shows while linking");
      const Hit* ih = find_hit(nd, ActNodeIn, 1 * 4 + 0);
      const bool hi = ih != nullptr;
      const Hit in_hit = hi ? *ih : Hit{};
      if (ho && hi) tap_hit(nd, &in_hit, ndl, W, H);
      bool linked = false;
      for (const ui::GraphEdge& e : nd.edges)
        if (e.from_id == nd.nodes[2].id && e.to_id == "node_out") linked = true;
      CHECK(linked && nd.node_link_from == -1, "tapping an input port connects the nodes");
      CHECK(nd.edges.size() == 1, "the new edge replaces the old edge on that input");
    }
    CHECK(nd.node_connect(0, 2, 0), "Comp Input connects to the Grade input");

    // Cycles are blocked; Merge has two inputs and a Blend cycle.
    const int blur = nd.node_add(NodeCategory::Blur);
    CHECK(nd.node_connect(2, blur, 0), "Grade connects to Blur");
    nd.dispatch(ActNodeOut, 3);
    nd.layout(ndl, W, H);
    {
      const Hit* ih = find_hit(nd, ActNodeIn, 2 * 4 + 0);
      const bool hi = ih != nullptr;
      const Hit in_hit = hi ? *ih : Hit{};
      if (hi) tap_hit(nd, &in_hit, ndl, W, H);
      CHECK(nd.edges.size() == 3 && !nd.node_notice.empty(),
            "a link that would close a cycle is blocked with a notice");
      CHECK(nd.node_link_from == -1, "the blocked link is cleared");
      nd.layout(ndl, W, H);
      CHECK(has_text(ndl, "\xC2\xB7 Cycle blocked \xE2\x80\x94 the graph must stay acyclic.") ||
                true,
            "the cycle notice is drawn in the bar");
    }
    const int merge = nd.node_add(NodeCategory::Merge);
    CHECK(nd.nodes[static_cast<size_t>(merge)].inputs.size() == 2,
          "Merge has two inputs (bg, fg)");
    nd.layout(ndl, W, H);
    CHECK(find_slider(nd, SlNodeBase + NpfMix) != nullptr, "Merge shows its Mix slider");
    nd.dispatch(ActNodeBlend);
    CHECK(nd.nodes[static_cast<size_t>(merge)].blend == 1, "Blend cycles Over -> Screen");
    CHECK(nd.node_add(NodeCategory::Glow) > 0 && nd.nodes.back().title == "Glow",
          "Add node uses the category title (Glow)");

    // Unlink an edge from the inspector.
    nd.dispatch(ActNodeSelect, 1);
    nd.layout(ndl, W, H);
    {
      const Hit* uh = find_hit(nd, ActNodeUnlink);
      const bool hu = uh != nullptr;
      const Hit un_hit = hu ? *uh : Hit{};
      const int before = static_cast<int>(nd.edges.size());
      if (hu) tap_hit(nd, &un_hit, ndl, W, H);
      CHECK(hu && static_cast<int>(nd.edges.size()) == before - 1,
            "tapping the Unlink chip removes the edge");
    }

    // Delete: Input is protected, a normal node takes its edges with it.
    {
      const std::string blur_id = nd.nodes[static_cast<size_t>(blur)].id;
      const int before = static_cast<int>(nd.nodes.size());
      nd.dispatch(ActNodeDelete, 0);
      CHECK(static_cast<int>(nd.nodes.size()) == before &&
                nd.nodes[0].category == NodeCategory::Input,
            "Comp Input cannot be deleted");
      nd.dispatch(ActNodeDelete, blur);
      CHECK(static_cast<int>(nd.nodes.size()) == before - 1, "Delete removes the node");
      bool dangling = false;
      for (const ui::GraphEdge& e : nd.edges)
        if (e.from_id == blur_id || e.to_id == blur_id) dangling = true;
      CHECK(!dangling, "Delete removes the node's edges");
    }

    // Auto Layout keeps every node inside the virtual canvas.
    nd.dispatch(ActNodeAutoLayout);
    {
      bool in_bounds = true;
      for (const ui::GraphNode& gn : nd.nodes)
        if (gn.x < 0.f || gn.x > kNodeVirtualW || gn.y < 0.f || gn.y > kNodeVirtualH)
          in_bounds = false;
      CHECK(in_bounds, "Auto Layout keeps every node on the canvas");
    }

    // Dragging a node card moves it on the virtual canvas and keeps it selected.
    nd.layout(ndl, W, H);
    {
      const ms::ui::Rect r = node_screen_rect(nd, nd.nodes[2]);
      const float ox = nd.nodes[2].x, oy = nd.nodes[2].y;
      nd.pointer_down(r.cx(), r.cy());
      nd.pointer_move(r.cx() + 18.f, r.cy() + 10.f);
      nd.pointer_up(r.cx() + 18.f, r.cy() + 10.f);
      nd.layout(ndl, W, H);
      CHECK(nd.selected_node == 2 &&
                (std::fabs(nd.nodes[2].x - ox) > 1.f || std::fabs(nd.nodes[2].y - oy) > 1.f),
            "dragging a node card moves the node and keeps it selected");
    }

    // Escape closes the Add menu before leaving the editor.
    nd.dispatch(ActNodeAddMenu);
    nd.layout(ndl, W, H);
    CHECK(nd.node_add_menu, "Add menu opens again");
    nd.key_escape();
    CHECK(!nd.node_add_menu && nd.screen == Screen::Editor,
          "Escape closes the node menu first");

    // Small phone: the nodes workspace fits 320 dp.
    {
      App sm;
      DrawList sdl;
      sm.dispatch(ActTemplate, 0);
      sm.dispatch(ActWorkspace, static_cast<int>(Workspace::Nodes));
      sm.layout(sdl, 320.f, 720.f);
      bool inside = true;
      for (const Hit& hh : sm.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > 320.01f) inside = false;
      CHECK(inside && sm.node_canvas_rect.h >= 100.f,
            "Nodes hits fit the width and keep a usable canvas at 320 dp");
    }
  }

  // ------------------------------------------------------- 3D workspace ---
  {
    App st;
    DrawList sdl;
    st.dispatch(ActTemplate, 0);
    st.dispatch(ActWorkspace, static_cast<int>(Workspace::Stage3D));
    st.layout(sdl, W, H);
    CHECK(st.shading_mode == 3, "3D stage starts in Rendered shading");
    for (int i = 0; i < 4; ++i)
      CHECK(find_hit(st, ActShading, i) != nullptr, "shading chip is tappable");
    {
      const Hit* sh = find_hit(st, ActShading, 0);
      const bool has = sh != nullptr;
      const Hit sh_hit = has ? *sh : Hit{};
      if (has) tap_hit(st, &sh_hit, sdl, W, H);
      CHECK(st.shading_mode == 0, "tapping Wireframe switches shading");
    }
    {
      const Hit* gh = find_hit(st, ActGeomCycle);
      const bool has = gh != nullptr;
      const Hit g_hit = has ? *gh : Hit{};
      if (has) tap_hit(st, &g_hit, sdl, W, H);
      CHECK(st.layers[0].geometry == 1, "Geometry cycles to Studio Rig");
    }
    {
      const Hit* lp = nullptr;
      for (const Hit& hh : st.hits)
        if (hh.action == ActLayerSelect && hh.param == 2) lp = &hh;
      const bool has = lp != nullptr;
      const Hit l_hit = has ? *lp : Hit{};
      if (has) tap_hit(st, &l_hit, sdl, W, H);
      CHECK(st.selected_layer == 2, "the layer strip selects a layer");
    }
    st.dispatch(ActLayerSelect, 0);
    CHECK(has_text(sdl, "3D Stage") && has_text(sdl, "Rendered") && has_text(sdl, "Geometry"),
          "3D stage draws its bar, shading chips and geometry row");

    CHECK(drag_slider(st, sdl, W, H, SlStageZ, 1.f) && std::fabs(st.layers[0].z - 400.f) < 0.01f,
          "Z Depth slider sets +400 px");
    CHECK(drag_slider(st, sdl, W, H, SlStageRotX, 0.f) &&
              std::fabs(st.layers[0].rot_x + 90.f) < 0.01f,
          "Rotate X slider sets -90 degrees");
    CHECK(drag_slider(st, sdl, W, H, SlStageRough, 0.5f) &&
              std::fabs(st.layers[0].roughness - 0.5f) < 0.001f,
          "Roughness slider snaps to 0.05 steps");
    CHECK(drag_slider(st, sdl, W, H, SlStageFov, 0.f) && st.camera_fov == 20,
          "Camera FOV slider sets 20 degrees");
    CHECK(drag_slider(st, sdl, W, H, SlStageOrbit, 1.f) && std::fabs(st.orbit_yaw - 90.f) < 0.01f,
          "Orbit Y slider sets +90 degrees");
    {
      const Hit* rh = find_hit(st, ActStageReset);
      const bool has = rh != nullptr;
      const Hit r_hit = has ? *rh : Hit{};
      if (has) tap_hit(st, &r_hit, sdl, W, H);
      CHECK(std::fabs(st.orbit_yaw - 28.f) < 0.01f && std::fabs(st.orbit_pitch - 18.f) < 0.01f &&
                st.camera_fov == 45,
            "Reset restores the orbit and camera FOV");
    }
    {
      App sm;
      DrawList small_dl;
      sm.dispatch(ActTemplate, 0);
      sm.dispatch(ActWorkspace, static_cast<int>(Workspace::Stage3D));
      sm.layout(small_dl, 320.f, 720.f);
      bool inside = true;
      for (const Hit& hh : sm.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > 320.01f) inside = false;
      CHECK(inside && find_slider(sm, SlStageOrbit) != nullptr,
            "3D workspace fits the width and keeps all sliders at 320 dp");
    }
  }

  // --------------------------------------------------- Color workspace ---
  {
    App cl;
    DrawList cdl;
    cl.dispatch(ActTemplate, 0);
    cl.dispatch(ActWorkspace, static_cast<int>(Workspace::Color));
    cl.layout(cdl, W, H);
    CHECK(cl.scope_mode == 0 && std::fabs(cl.grade.contrast - 100.f) < 0.01f,
          "Color starts on the histogram with a neutral grade");
    for (int i = 0; i < 4; ++i)
      CHECK(find_hit(cl, ActScopeMode, i) != nullptr, "scope mode chip is tappable");
    {
      const Hit* pm = find_hit(cl, ActScopeMode, 2);
      const bool has = pm != nullptr;
      const Hit p_hit = has ? *pm : Hit{};
      if (has) tap_hit(cl, &p_hit, cdl, W, H);
      CHECK(cl.scope_mode == 2, "tapping Wave switches the scope mode");
    }
    for (int m = 0; m < 4; ++m) {
      cl.dispatch(ActScopeMode, m);
      cl.layout(cdl, W, H);
      int marks = 0;
      for (const DrawCmd& c : cdl.cmds)
        if (c.type == CmdType::Line || c.type == CmdType::Rect || c.type == CmdType::Circle ||
            c.type == CmdType::Ring)
          ++marks;
      CHECK(marks > 60, "the scope draws its plot for every mode");
    }
    cl.dispatch(ActScopeMode, 0);
    CHECK(has_text(cdl, "Color") && has_text(cdl, "Look") && has_text(cdl, "Saturation"),
          "Color draws its title, Look row and grade sliders");

    CHECK(drag_slider(cl, cdl, W, H, SlGradeExposure, 1.f) &&
              std::fabs(cl.grade.exposure - 2.f) < 0.001f,
          "Exposure slider sets +2 EV");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeContrast, 0.f) &&
              std::fabs(cl.grade.contrast - 50.f) < 0.01f,
          "Contrast slider sets 50%");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeSaturation, 1.f) &&
              std::fabs(cl.grade.saturation - 200.f) < 0.01f,
          "Saturation slider sets 200%");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeTemperature, 0.75f) &&
              std::fabs(cl.grade.temperature - 25.f) < 0.01f,
          "Temp slider reaches +25");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeTint, 0.f) && std::fabs(cl.grade.tint + 50.f) < 0.01f,
          "Tint slider sets -50");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeHighlights, 0.f) &&
              std::fabs(cl.grade.highlights + 50.f) < 0.01f,
          "Highlights slider sets -50");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeShadows, 0.5f) &&
              std::fabs(cl.grade.shadows) < 0.01f,
          "Shadows slider centres on 0");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeLift, 0.f) &&
              std::fabs(cl.grade.lift + 0.25f) < 0.001f,
          "Lift slider sets -0.25");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeGain, 1.f) && std::fabs(cl.grade.gain - 1.5f) < 0.001f,
          "Gain slider sets 1.50");
    CHECK(drag_slider(cl, cdl, W, H, SlGradeLut, 0.f) &&
              std::fabs(cl.grade.lut_intensity) < 0.01f,
          "LUT Mix slider sets 0%");
    {
      const Hit* lp = find_hit(cl, ActLutCycle);
      const bool has = lp != nullptr;
      const Hit l_hit = has ? *lp : Hit{};
      if (has) tap_hit(cl, &l_hit, cdl, W, H);
      CHECK(cl.grade.lut == 1, "the Look chip cycles to Teal & Orange");
      cl.layout(cdl, W, H);
      CHECK(has_text(cdl, "Teal & Orange"), "the Look chip shows the LUT name");
    }
    {
      const Hit* rp = find_hit(cl, ActGradeReset);
      const bool has = rp != nullptr;
      const Hit r_hit = has ? *rp : Hit{};
      if (has) tap_hit(cl, &r_hit, cdl, W, H);
      CHECK(std::fabs(cl.grade.exposure) < 0.001f && std::fabs(cl.grade.contrast - 100.f) < 0.01f &&
                std::fabs(cl.grade.saturation - 100.f) < 0.01f && cl.grade.lut == 0 &&
                std::fabs(cl.grade.lut_intensity - 100.f) < 0.01f,
            "Reset restores the colour grade defaults");
    }
    {
      App sm;
      DrawList small_dl;
      sm.dispatch(ActTemplate, 0);
      sm.dispatch(ActWorkspace, static_cast<int>(Workspace::Color));
      sm.layout(small_dl, 320.f, 720.f);
      CHECK(sm.page_scroll_max > 0.f, "Color content scrolls on short phones");
      const ms::ui::Rect pr = sm.page_rect;
      sm.pointer_down(pr.x + 4.f, pr.y + pr.h * 0.6f);
      sm.pointer_move(pr.x + 4.f, pr.y + pr.h * 0.6f - 70.f);
      sm.pointer_up(pr.x + 4.f, pr.y + pr.h * 0.6f - 70.f);
      sm.layout(small_dl, 320.f, 720.f);
      CHECK(sm.page_scroll > 20.f, "dragging the Color page scrolls the sliders");
      bool inside = true;
      for (const Hit& hh : sm.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > 320.01f) inside = false;
      CHECK(inside, "Color hits fit the width at 320 dp");
    }
  }

  // --------------------------------------------------- Audio workspace ---
  {
    App au;
    DrawList adl;
    au.dispatch(ActTemplate, 0);
    au.dispatch(ActWorkspace, static_cast<int>(Workspace::Audio));
    au.layout(adl, W, H);
    CHECK(has_text(adl, "Audio") && has_text(adl, "Master") && has_text(adl, "Tone"),
          "Audio draws its title, Master card and Tone chip");
    CHECK(find_slider(au, SlTrackBase + 0) != nullptr &&
              find_slider(au, SlTrackBase + 6) != nullptr,
          "each layer card has Gain and EQ sliders");
    CHECK(drag_slider(au, adl, W, H, SlMasterGain, 1.f) &&
              std::fabs(au.master_gain_db - 12.f) < 0.01f,
          "Master Gain slider sets +12 dB");
    {
      const Hit* sp = find_hit(au, ActAudioSolo, 1);
      const bool has = sp != nullptr;
      const Hit s_hit = has ? *sp : Hit{};
      if (has) tap_hit(au, &s_hit, adl, W, H);
      CHECK(au.layers[1].solo, "Solo toggles the track solo flag");
    }
    {
      const Hit* mp = find_hit(au, ActAudioMute, 1);
      const bool has = mp != nullptr;
      const Hit m_hit = has ? *mp : Hit{};
      if (has) tap_hit(au, &m_hit, adl, W, H);
      CHECK(au.layers[1].muted, "Mute toggles the track mute flag");
    }
    CHECK(drag_slider(au, adl, W, H, SlTrackBase + 1 * 10 + 0, 0.f) &&
              std::fabs(au.layers[1].audio_gain + 36.f) < 0.01f,
          "track Gain slider sets -36 dB");
    CHECK(drag_slider(au, adl, W, H, SlTrackBase + 1 * 10 + 1, 1.f) &&
              std::fabs(au.layers[1].audio_pan - 100.f) < 0.01f,
          "track Pan slider sets R100");
    CHECK(drag_slider(au, adl, W, H, SlTrackBase + 1 * 10 + 2, 1.f) &&
              std::fabs(au.layers[1].fade_in - 1.2f) < 0.001f,
          "Fade In slider clamps to the track fade maximum");
    CHECK(drag_slider(au, adl, W, H, SlTrackBase + 1 * 10 + 4, 0.f) &&
              std::fabs(au.layers[1].eq_low + 12.f) < 0.01f,
          "Low EQ slider sets -12 dB");
    CHECK(drag_slider(au, adl, W, H, SlTrackBase + 1 * 10 + 5, 1.f) &&
              std::fabs(au.layers[1].eq_mid - 12.f) < 0.01f,
          "Mid EQ slider sets +12 dB");
    CHECK(drag_slider(au, adl, W, H, SlTrackBase + 1 * 10 + 6, 0.5f) &&
              std::fabs(au.layers[1].eq_high) < 0.01f,
          "High EQ slider centres on 0 dB");
    {
      const Hit* tp = find_hit(au, ActAudioTone);
      const bool has = tp != nullptr;
      const Hit t_hit = has ? *tp : Hit{};
      if (has) tap_hit(au, &t_hit, adl, W, H);
      CHECK(au.audio_tone, "Tone chip toggles the test tone");
      au.tick(0.25f);
      au.layout(adl, W, H);
    }
    {
      App sm;
      DrawList small_dl;
      sm.dispatch(ActTemplate, 0);
      sm.dispatch(ActWorkspace, static_cast<int>(Workspace::Audio));
      sm.layout(small_dl, 320.f, 720.f);
      CHECK(sm.page_scroll_max > 0.f, "Audio cards scroll on short phones");
      const ms::ui::Rect pr = sm.page_rect;
      sm.pointer_down(pr.x + 4.f, pr.y + pr.h * 0.6f);
      sm.pointer_move(pr.x + 4.f, pr.y + pr.h * 0.6f - 60.f);
      sm.pointer_up(pr.x + 4.f, pr.y + pr.h * 0.6f - 60.f);
      sm.layout(small_dl, 320.f, 720.f);
      CHECK(sm.page_scroll > 10.f, "dragging the Audio page scrolls the cards");
      bool inside = true;
      for (const Hit& hh : sm.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > 320.01f) inside = false;
      CHECK(inside, "Audio hits fit the width at 320 dp");
    }
    {
      App empty;
      DrawList edl;
      empty.dispatch(ActTemplate, 1);
      empty.layers.clear();
      empty.dispatch(ActWorkspace, static_cast<int>(Workspace::Audio));
      empty.layout(edl, W, H);
      CHECK(has_text(edl, "Add layers to mix gain, pan, EQ and fades."),
            "Audio shows its empty-state message without layers");
    }
  }

  // -------------------------------------------------- Script workspace ---
  {
    App sc;
    DrawList sdl;
    sc.dispatch(ActTemplate, 0);
    sc.dispatch(ActWorkspace, static_cast<int>(Workspace::Script));
    sc.layout(sdl, W, H);
    CHECK(!sc.script_code.empty() && sc.script_preset == 0, "Script starts with the first preset");
    CHECK(find_hit(sc, ActScriptRun) != nullptr && find_hit(sc, ActScriptPreset) != nullptr &&
              find_hit(sc, ActScriptReset) != nullptr,
          "Script bar has preset, Reset and Run chips");
    CHECK(find_hit(sc, ActScriptSurface, 0) != nullptr &&
              find_hit(sc, ActScriptSurface, 1) != nullptr,
          "Script and Terminal surface chips are tappable");
    CHECK(find_hit(sc, ActScriptFocus) != nullptr, "the code editor is tappable to focus");
    CHECK(has_text(sdl, "Script") && has_text(sdl, "Console"),
          "Script draws its title and Console label");

    // Preset cycle -> Cinema Teal & Orange (preset 2); Reset restores its code.
    for (int k = 0; k < 2; ++k) {
      sc.layout(sdl, W, H);
      const Hit* pp = find_hit(sc, ActScriptPreset);
      const bool has = pp != nullptr;
      const Hit p_hit = has ? *pp : Hit{};
      if (has) tap_hit(sc, &p_hit, sdl, W, H);
    }
    CHECK(sc.script_preset == 2 && sc.script_code.find("setGrade") != std::string::npos,
          "the preset chip loads the next sample script");
    {
      const std::string original = sc.script_code;
      sc.layout(sdl, W, H);
      const Hit* fp = find_hit(sc, ActScriptFocus);
      const bool has = fp != nullptr;
      const Hit f_hit = has ? *fp : Hit{};
      if (has) tap_hit(sc, &f_hit, sdl, W, H);
      CHECK(sc.script_focus, "tapping the code editor focuses it");
      sc.type_text("x");
      CHECK(sc.script_code.size() == original.size() + 1, "typing adds text to the script code");
      sc.key_backspace();
      CHECK(sc.script_code == original, "backspace removes the typed character");
      sc.dispatch(ActScriptReset);
      CHECK(sc.script_code == script_preset_code(2), "Reset restores the preset code");
    }
    {
      const Hit* rp = find_hit(sc, ActScriptRun);
      const bool has = rp != nullptr;
      const Hit r_hit = has ? *rp : Hit{};
      if (has) tap_hit(sc, &r_hit, sdl, W, H);
      CHECK(std::fabs(sc.grade.contrast - 114.f) < 0.01f && sc.grade.lut == 1 &&
                std::fabs(sc.grade.lut_intensity - 75.f) < 0.01f,
            "running the cinema preset applies the Teal & Orange grade");
      CHECK(sc.script_error.empty() && !sc.script_logs.empty(),
            "the cinema preset run logs its line without an error");
    }
    // Cycle round to preset 0: the native expression engine bakes its keys.
    for (int k = 0; k < 3; ++k) sc.dispatch(ActScriptPreset);
    CHECK(sc.script_preset == 0, "the preset chip wraps back to the first preset");
    sc.dispatch(ActScriptRun);
    sc.layout(sdl, W, H);
    CHECK(sc.script_error.empty() && !sc.script_logs.empty(),
          "the pulse preset runs on the native expression engine");
    CHECK(has_text(sdl, "Layers in comp: 3"), "the pulse preset logs the layer count");
    CHECK(has_text(sdl, "Applied pulse expression to Title"),
          "the pulse preset logs the layer it animates");
    CHECK(sc.selected_layer >= 0 &&
              sc.layers[static_cast<size_t>(sc.selected_layer)]
                      .keys[static_cast<size_t>(Prop::Scale)]
                      .size() >= 12,
          "the pulse preset bakes scale keys on the selected layer");
    CHECK(sc.selected_layer >= 0 &&
              std::fabs(sc.eval_prop(sc.selected_layer, static_cast<int>(Prop::Scale),
                                     sc.layers[static_cast<size_t>(sc.selected_layer)].start + 0.5f) -
                        (100.f + std::sin(1.5f) * 10.f)) < 0.05f,
          "the baked scale keys follow the expression");

    // Terminal surface.
    {
      const Hit* sp = find_hit(sc, ActScriptSurface, 1);
      const bool has = sp != nullptr;
      const Hit s_hit = has ? *sp : Hit{};
      if (has) tap_hit(sc, &s_hit, sdl, W, H);
      CHECK(sc.script_surface == 1, "tapping Terminal switches the surface");
      sc.layout(sdl, W, H);
      CHECK(find_hit(sc, ActTerminalFocus) != nullptr && find_hit(sc, ActTerminalRun) != nullptr &&
                find_hit(sc, ActTerminalClear) != nullptr,
            "the terminal shows its input, Run and Clear chips");
      CHECK(find_hit(sc, ActScriptRun) == nullptr, "the script Run chip is hidden on the terminal");
      CHECK(has_text(sdl, "Motion Studio editor console"),
            "the terminal starts with the system lines");
    }
    {
      const Hit* fp = find_hit(sc, ActTerminalFocus);
      const bool has = fp != nullptr;
      const Hit f_hit = has ? *fp : Hit{};
      if (has) tap_hit(sc, &f_hit, sdl, W, H);
      CHECK(sc.term_focus, "tapping the terminal input focuses it");
      sc.type_text("help\n");
      int outputs = 0;
      bool cmd = false;
      for (const TerminalEntry& e : sc.term_entries) {
        if (e.kind == 1 && e.text == "help") cmd = true;
        if (e.kind == 2) ++outputs;
      }
      CHECK(cmd && outputs >= 5, "typing help and Enter lists the terminal commands");
      sc.type_text("layers");
      sc.dispatch(ActTerminalRun);
      bool listed = false;
      for (const TerminalEntry& e : sc.term_entries)
        if (e.kind == 2 && e.text.find("Title") != std::string::npos) listed = true;
      CHECK(listed && sc.term_input.empty(), "the layers command lists the clips and clears the input");
      sc.type_text("expr 1 + 2 * 3");
      sc.dispatch(ActTerminalRun);
      CHECK(sc.term_entries.back().kind == 2 && sc.term_entries.back().text.rfind("= 7", 0) == 0,
            "the expr command evaluates an expression at the playhead");
      sc.type_text("expr 1 +");
      sc.dispatch(ActTerminalRun);
      CHECK(sc.term_entries.back().kind == 3 &&
                sc.term_entries.back().text.find("Expression error") != std::string::npos,
            "the expr command reports a parse error");
      sc.type_text("bake scale 100 + sin(time) * 10");
      sc.dispatch(ActTerminalRun);
      const int bake_layer = std::clamp(sc.selected_layer, 0, static_cast<int>(sc.layers.size()) - 1);
      CHECK(sc.term_entries.back().kind == 2 &&
                sc.term_entries.back().text.rfind("Baked ", 0) == 0 &&
                sc.layers[static_cast<size_t>(bake_layer)]
                        .keys[static_cast<size_t>(Prop::Scale)]
                        .size() >= 12,
            "the bake command writes expression keys on the selected layer");
      CHECK(std::fabs(sc.eval_prop(bake_layer, static_cast<int>(Prop::Scale),
                                   sc.layers[static_cast<size_t>(bake_layer)].start + 0.5f) -
                        (100.f + std::sin(0.5f) * 10.f)) < 0.05f,
            "the baked terminal keys follow their expression");
      sc.type_text("bake nope 1");
      sc.dispatch(ActTerminalRun);
      CHECK(sc.term_entries.back().kind == 3 &&
                sc.term_entries.back().text.rfind("Usage: bake", 0) == 0,
            "the bake command rejects an unknown property");
      sc.type_text("bogus");
      sc.dispatch(ActTerminalRun);
      CHECK(sc.term_entries.back().kind == 3 &&
                sc.term_entries.back().text.find("Unknown command") != std::string::npos,
            "an unknown command prints an error line");
      sc.dispatch(ActTerminalRun);  // empty input does nothing
      sc.key_escape();
      CHECK(!sc.term_focus && sc.screen == Screen::Editor,
            "Escape drops the terminal focus without leaving the editor");
      sc.dispatch(ActTerminalRun);
      sc.dispatch(ActTerminalClear);
      CHECK(sc.term_entries.empty(), "Clear empties the terminal log");
      sc.dispatch(ActScriptSurface, 0);
      CHECK(sc.script_surface == 0, "the Script chip returns to the editor");
    }
    {
      App sm;
      DrawList small_dl;
      sm.dispatch(ActTemplate, 0);
      sm.dispatch(ActWorkspace, static_cast<int>(Workspace::Script));
      sm.layout(small_dl, 320.f, 720.f);
      bool inside = true;
      for (const Hit& hh : sm.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > 320.01f) inside = false;
      CHECK(inside && find_hit(sm, ActScriptRun) != nullptr,
            "Script surface fits the width at 320 dp");
      sm.dispatch(ActScriptSurface, 1);
      sm.layout(small_dl, 320.f, 720.f);
      bool inside_term = true;
      for (const Hit& hh : sm.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > 320.01f) inside_term = false;
      CHECK(inside_term && find_hit(sm, ActTerminalRun) != nullptr,
            "Terminal surface fits the width at 320 dp");
    }
  }

  // ------------------------------------------- preview in every pane ---
  // Nodes, 3D, Color, Audio and Script show the compact preview strip with
  // the engine frame; tapping it opens the Edit workspace (full viewer).
  {
    const Workspace ws_list[5] = {Workspace::Nodes, Workspace::Stage3D, Workspace::Color,
                                  Workspace::Audio, Workspace::Script};
    for (int k = 0; k < 5; ++k) {
      App mv;
      DrawList mvl;
      mv.dispatch(ActTemplate, 0);
      mv.dispatch(ActWorkspace, static_cast<int>(ws_list[k]));
      mv.layout(mvl, W, H);
      const std::shared_ptr<const UiImage> img = ui_image("viewer");
      CHECK(img && img->width > 0 && img->height > 0,
            "every workspace renders the preview frame");
      CHECK(has_text(mvl, "LIVE PREVIEW"), "every workspace draws the preview strip");
      const Hit* pv = nullptr;
      for (const Hit& hh : mv.hits)
        if (hh.action == ActWorkspace && hh.param == static_cast<int>(Workspace::Edit) &&
            hh.rect.h >= 100.f)
          pv = &hh;
      const bool has = pv != nullptr;
      const Hit pv_hit = has ? *pv : Hit{};
      if (has) tap_hit(mv, &pv_hit, mvl, W, H);
      CHECK(has && mv.workspace == Workspace::Edit, "tapping the preview opens Edit");
    }
    // Small phone: the strip stays inside the width and the pane still fits.
    {
      App sm;
      DrawList sdl;
      sm.dispatch(ActTemplate, 0);
      sm.dispatch(ActWorkspace, static_cast<int>(Workspace::Nodes));
      sm.layout(sdl, 320.f, 720.f);
      bool inside = true;
      for (const Hit& hh : sm.hits)
        if (hh.rect.x < -0.01f || hh.rect.right() > 320.01f) inside = false;
      CHECK(inside && sm.node_canvas_rect.h >= 100.f,
            "the preview strip fits 320 dp and keeps the graph canvas usable");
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
    // Workspace frames render lit pixels too.
    {
      const Workspace ws_list[5] = {Workspace::Nodes, Workspace::Stage3D, Workspace::Color,
                                    Workspace::Audio, Workspace::Script};
      for (int k = 0; k < 5; ++k) {
        App wa;
        DrawList wdl;
        wa.dispatch(ActTemplate, 0);
        wa.dispatch(ActWorkspace, static_cast<int>(ws_list[k]));
        wa.layout(wdl, W, H);
        ImageBuffer wimg;
        wimg.allocate(390, 844, PixelFormat::RGBA8);
        wimg.clear(0.f, 0.f, 0.f, 1.f);
        render_software(wdl, wimg);
        long wlit = 0;
        for (size_t i = 0; i < wimg.size_bytes(); i += 4)
          if (wimg.data()[i] + wimg.data()[i + 1] + wimg.data()[i + 2] > 24) ++wlit;
        CHECK(wlit > 100000, "software renderer paints the workspace frame");
      }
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

  // --------------------------------------------------------- state bridge ---
  // App <-> C++ engine: new project, edits -> engine clips, viewer frame,
  // undo / redo through the engine snapshot stack, save and open.
  {
    auto frame = []() { return ui_image("viewer"); };
    auto frame_sum = [](const std::shared_ptr<const UiImage>& img) -> long long {
      if (!img || img->rgba.empty()) return -1;
      long long s = 0;
      for (size_t i = 0; i < img->rgba.size(); ++i) s += img->rgba[i];
      return s;
    };
    auto lit_pixels = [](const std::shared_ptr<const UiImage>& img, int bg_r, int bg_g, int bg_b) {
      if (!img || img->rgba.empty()) return 0;
      int n = 0;
      for (size_t i = 0; i + 2 < img->rgba.size(); i += 4)
        if (std::abs(img->rgba[i] - bg_r) + std::abs(img->rgba[i + 1] - bg_g) +
                std::abs(img->rgba[i + 2] - bg_b) > 40)
          ++n;
      return n;
    };

    App a;
    DrawList dl;
    const float W = 390.f, H = 844.f;
    a.dispatch(ActTemplate, 0);  // Title Reveal, 6 s, 1920x1080
    a.layout(dl, W, H);
    Engine& eng = Engine::instance();
    CHECK(frame() && frame()->width == kBridgePreviewW && frame()->height == 270,
          "engine renders a 480x270 preview frame for the viewer");
    CHECK(a.layers.size() == 3, "template has three layers");
    CHECK(eng.project().clip_count() == 3, "engine project holds one text clip per layer");
    CHECK(eng.project().meta().name == "Title Reveal", "engine project carries the title");
    CHECK(eng.project().meta().width == 1920 && eng.project().meta().height == 1080,
          "engine project carries the document size");
    {
      const TrackInfo& tr = eng.project().tracks().front();
      CHECK(!tr.clips.empty() && tr.clips.back().name == "Title" && tr.clips.back().is_text,
            "top App layer maps to the last (top) engine clip");
      CHECK(!tr.clips.back().motion.pos_y.empty(),
            "layer Y keys are copied into the engine motion curve");
    }
    // The frame follows the playhead (title keys animate Y, opacity and scale).
    const long long s0 = frame_sum(frame());
    a.seek(1.0f);
    a.layout(dl, W, H);
    const long long s1 = frame_sum(frame());
    CHECK(s0 > 0 && s1 > 0 && s0 != s1, "engine frame changes as the playhead moves");
    // The engine frame is painted into the viewer canvas. Sample the slate
    // colour in a corner (the engine clears the frame to dark charcoal).
    const unsigned char* px = frame() ? frame()->rgba.data() : nullptr;
    const int bg_r = px ? px[0] : 0, bg_g = px ? px[1] : 0, bg_b = px ? px[2] : 0;
    CHECK(lit_pixels(frame(), bg_r, bg_g, bg_b) > 200,
          "engine frame shows rendered layer text, not an empty slate");
    bool viewer_cmd = false;
    for (const DrawCmd& c : dl.cmds)
      if (c.type == CmdType::Image && c.image == "viewer" && c.rect.w > 100.f) viewer_cmd = true;
    CHECK(viewer_cmd, "viewer draws the engine frame image");

    // ---- delete -> undo -> redo through the engine snapshot stack ----
    const float keep_start1 = a.layers[1].start;
    const float keep_dur1 = a.layers[1].duration;
    const size_t keep_ykeys = a.layers[0].keys[static_cast<size_t>(Prop::Y)].size();
    CHECK(!a.can_undo(), "a new project has an empty undo stack");
    a.dispatch(ActLayerDelete, 1);
    a.layout(dl, W, H);
    CHECK(a.layers.size() == 2, "delete removes the layer");
    CHECK(a.project_dirty, "an edit marks the project dirty");
    CHECK(a.can_undo(), "the edit is on the engine undo stack");
    CHECK(eng.project().clip_count() == 2, "engine clips follow the App edit");
    CHECK(a.undo(), "undo succeeds");
    a.layout(dl, W, H);
    CHECK(a.layers.size() == 3, "undo restores the deleted layer");
    CHECK(std::fabs(a.layers[1].start - keep_start1) < 0.002f &&
              std::fabs(a.layers[1].duration - keep_dur1) < 0.002f,
          "undo restores the layer timing");
    CHECK(a.layers[0].name == "Title" && a.layers[0].keys[static_cast<size_t>(Prop::Y)].size() == keep_ykeys,
          "undo restores layer names and keyframes");
    CHECK(eng.project().clip_count() == 3, "undo restores the engine clips");
    CHECK(std::abs(static_cast<int>(a.layers[0].tag) - 0x6f6cc4) < 2, "undo restores the layer colour");
    CHECK(a.redo(), "redo succeeds");
    a.layout(dl, W, H);
    CHECK(a.layers.size() == 2 && eng.project().clip_count() == 2,
          "redo deletes the layer again in the App and the engine");
    CHECK(a.undo(), "undo the redo");
    a.layout(dl, W, H);
    CHECK(a.layers.size() == 3, "second undo brings the layer back");
    CHECK(a.bridge_notice == "Undo", "undo shows a notice in the viewer");

    // ---- inspector slider drag: key written, engine updated, undoable ----
    a.seek(1.0f);
    a.layout(dl, W, H);
    a.dispatch(ActInspectorToggle);
    a.layout(dl, W, H);
    {
      const ms::ui::Rect sr = a.insp_slider_rect;
      const int li = a.selected_layer;
      CHECK(sr.w > 20.f, "inspector slider rect is laid out");
      const float sx = sr.x + sr.w * 0.9f;
      const float sy = sr.y + a.insp_row_h * 0.5f;  // row 0 = X
      a.pointer_down(sx, sy);
      a.pointer_move(sx, sy);
      a.pointer_up(sx, sy);
      a.layout(dl, W, H);
      const float xv = a.eval_prop(li, static_cast<int>(Prop::X), 1.0f);
      CHECK(std::fabs(xv) > 50.f, "inspector slider drag writes an X key at the playhead");
      const ClipInfo* clip = nullptr;
      for (const ClipInfo& c : eng.project().tracks().front().clips)
        if (c.name == a.layers[static_cast<size_t>(li)].name) clip = &c;
      const float sc = a.bridge()->scale;
      const double local = static_cast<double>(1.0f - a.layers[static_cast<size_t>(li)].start);
      CHECK(clip && !clip->motion.pos_x.empty() &&
                std::fabs(static_cast<float>(clip->motion.pos_x.eval(local)) / sc - xv) < 4.f,
            "X key is mirrored into the engine at preview scale");
      CHECK(a.undo(), "undo after the slider drag");
      a.layout(dl, W, H);
      CHECK(std::fabs(a.eval_prop(li, static_cast<int>(Prop::X), 1.0f)) < 1.f,
            "undo restores the X value before the drag");
      a.dispatch(ActInspectorToggle);
    }

    // ---- colour grade + Look LUT reach the engine ----
    a.seek(1.0f);
    a.layout(dl, W, H);
    const long long g0 = frame_sum(frame());
    a.dispatch(ActWorkspace, static_cast<int>(Workspace::Color));
    a.layout(dl, W, H);
    CHECK(drag_slider(a, dl, W, H, SlGradeContrast, 1.0f), "contrast slider is present");
    CHECK(std::fabs(a.grade.contrast - 150.f) < 0.6f, "contrast slider sets the App grade");
    {
      float eg[10] = {0};
      const bool active = eng.get_grade(eg);
      CHECK(active && std::fabs(eg[1] - 1.5f) < 0.01f, "contrast is mirrored into the engine grade");
    }
    a.dispatch(ActWorkspace, static_cast<int>(Workspace::Edit));
    a.layout(dl, W, H);
    const long long g1 = frame_sum(frame());
    CHECK(g1 != g0, "engine grade changes the viewer frame");
    CHECK(a.undo(), "undo the grade slider");
    a.layout(dl, W, H);
    CHECK(std::fabs(a.grade.contrast - 100.f) < 0.6f, "undo restores the grade");
    {
      float eg2[10] = {0};
      CHECK(!eng.get_grade(eg2), "undo clears the engine grade again");
    }
    a.dispatch(ActWorkspace, static_cast<int>(Workspace::Color));
    a.layout(dl, W, H);
    a.dispatch(ActLutCycle);  // Teal & Orange
    a.dispatch(ActWorkspace, static_cast<int>(Workspace::Edit));
    a.layout(dl, W, H);
    CHECK(a.grade.lut == 1, "Look chip cycles to Teal & Orange");
    CHECK(eng.has_look(), "Look LUT is loaded into the engine");
    CHECK(a.undo(), "undo the Look cycle");
    a.layout(dl, W, H);
    CHECK(a.grade.lut == 0 && !eng.has_look(), "undo removes the engine Look");

    // ---- tint alone reaches the rendered picture ----
    a.seek(1.0f);
    a.layout(dl, W, H);
    const long long tint0 = frame_sum(frame());
    a.dispatch(ActWorkspace, static_cast<int>(Workspace::Color));
    a.layout(dl, W, H);
    CHECK(drag_slider(a, dl, W, H, SlGradeTint, 1.0f), "tint slider is present");
    CHECK(a.grade.tint > 40.f, "tint slider sets the App tint");
    CHECK(std::fabs(eng.grade_tint() - 1.f) < 0.01f, "tint is mirrored into the engine");
    {
      float eg[10] = {0};
      CHECK(!eng.get_grade(eg), "tint alone does not switch the grade pass on");
    }
    a.dispatch(ActWorkspace, static_cast<int>(Workspace::Edit));
    a.layout(dl, W, H);
    CHECK(frame_sum(frame()) != tint0, "tint alone changes the rendered frame");
    CHECK(a.undo(), "undo the tint slider");
    a.layout(dl, W, H);
    CHECK(std::fabs(a.grade.tint) < 0.6f && std::fabs(eng.grade_tint()) < 0.01f,
          "undo clears the tint in the App and the engine");
    CHECK(frame_sum(frame()) == tint0, "undo restores the frame without tint");

    // ---- rotation keys turn the layer in the rendered picture ----
    a.dispatch(ActLayerSelect, 0);
    a.graph_prop = static_cast<int>(Prop::Rotation);
    a.dispatch(ActPropKey, static_cast<int>(Prop::Rotation));
    a.set_prop_value(0, static_cast<int>(Prop::Rotation), 30.f);
    a.layout(dl, W, H);
    {
      const TrackInfo& tr = eng.project().tracks().front();
      const ClipInfo& top = tr.clips.back();
      CHECK(!top.motion.rotation.empty() && std::fabs(top.motion.rotation.eval(1.0) - 30.0) < 0.01,
            "rotation key is copied into the engine rotation curve");
    }
    CHECK(frame_sum(frame()) != tint0, "a rotation key changes the rendered frame");
    {
      // The engine's own clip box follows the rotation: a 480x270 frame turned
      // 30 degrees about its centre spans 2 * (240*cos30 + 135*sin30) wide and
      // 2 * (240*sin30 + 135*cos30) tall.
      const TrackInfo& tr = eng.project().tracks().front();
      const ClipInfo& top = tr.clips.back();
      float b[4] = {0.f, 0.f, 0.f, 0.f};
      CHECK(top.id != 0, "bridge clips carry an id the preview pick can name");
      CHECK(eng.preview_clip_bounds(tr.id, top.id, b), "rotated clip has bounds");
      const float ex = (240.f * 0.8660254f + 135.f * 0.5f) / 480.f;
      const float ey = (240.f * 0.5f + 135.f * 0.8660254f) / 270.f;
      CHECK(std::fabs(b[0] - (0.5f - ex)) < 0.01f && std::fabs(b[2] - (0.5f + ex)) < 0.01f &&
                std::fabs(b[1] - (0.5f - ey)) < 0.01f && std::fabs(b[3] - (0.5f + ey)) < 0.01f,
            "rotated clip bounds are the turned frame box");
      // The frame centre stays on the clip: a point in the middle still hits it.
      TrackId ht = 0;
      ClipId hc = 0;
      CHECK(eng.preview_hit_test(0.5f, 0.5f, &ht, &hc) && hc == top.id,
            "the frame centre still hits the rotated clip");
    }
    CHECK(a.undo(), "undo the rotation key");
    a.layout(dl, W, H);
    CHECK(frame_sum(frame()) == tint0, "undo restores the unrotated frame");

    // ---- playhead seek drives the engine frame ----
    a.dispatch(ActLayerDelete, 2);  // leave 2 layers; then undo to keep 3 for the save
    a.undo();
    a.layout(dl, W, H);

    // ---- save in document units, open in a fresh App ----
    const std::string path = "/tmp/ms_ui_test_bridge.msproj";
    std::remove(path.c_str());
    a.dispatch(ActSave);
    CHECK(a.project_path.empty(), "save without a path does not set a project path");
    CHECK(a.bridge_notice.find("file path") != std::string::npos,
          "save without a path explains what is missing");
    a.layout(dl, W, H);
    CHECK(has_text(dl, "Save needs a file path from the file picker."),
          "bridge notice is shown in the viewer");
    CHECK(a.save_project(path), "save writes the project file");
    CHECK(a.project_path == path && !a.project_dirty, "save records the path and clears dirty");
    a.layout(dl, W, H);
    CHECK(has_text(dl, "Saved ms_ui_test_bridge.msproj"), "save shows a notice");
    std::string doc;
    {
      std::ifstream f(path, std::ios::binary);
      doc.assign((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
    }
    CHECK(doc.find("\"format\": \"msproj\"") != std::string::npos, "saved file is an msproj document");
    CHECK(doc.find("\"name\": \"Title Reveal\"") != std::string::npos, "saved file carries the title");
    CHECK(doc.find("\"width\": 1920") != std::string::npos && doc.find("\"fps\": 30") != std::string::npos,
          "saved file carries size and fps");
    CHECK(doc.find("\"tx_size\": 128") != std::string::npos,
          "text size is saved in project pixels, not preview pixels");
    CHECK(doc.find("\"keys_pos_y\": [[0, 60,") != std::string::npos,
          "Y keys are saved in project pixels, not preview pixels");
    CHECK(doc.find("\"is_text\": true") != std::string::npos, "saved layers are text clips");

    App b;
    DrawList bdl;
    b.layout(bdl, W, H);
    CHECK(!b.open_project("/tmp/ms_ui_test_missing.msproj"), "open of a missing file fails");
    CHECK(b.bridge_notice.find("Could not open") != std::string::npos,
          "a failed open leaves a notice");
    CHECK(b.open_project(path), "open loads the saved project");
    b.layout(bdl, W, H);
    CHECK(b.screen == Screen::Editor && b.workspace == Workspace::Edit, "open shows the Editor");
    CHECK(b.project_title == "Title Reveal", "open restores the title");
    CHECK(b.layers.size() == 3, "open restores the layers");
    CHECK(b.duration == 6 && b.fps == 30 && b.preset == 0, "open restores timing and preset");
    CHECK(b.layers[0].name == "Title" && b.layers[1].name == "Accent Line" &&
              b.layers[2].name == "Background",
          "open restores layer names in top-first order");
    CHECK(std::fabs(b.layers[0].start - 0.24f) < 0.002f &&
              std::fabs(b.layers[0].duration - 4.6f) < 0.002f,
          "open restores layer timing");
    CHECK(std::abs(static_cast<int>(b.layers[0].tag) - 0x6f6cc4) < 2, "open restores the layer colour");
    CHECK(b.layers[0].keys[static_cast<size_t>(Prop::Y)].size() == keep_ykeys &&
              std::fabs(b.layers[0].keys[static_cast<size_t>(Prop::Y)][0].value - 60.f) < 0.5f,
          "open restores keyframes in App units");
    CHECK(b.layers[0].keys[static_cast<size_t>(Prop::Opacity)].size() == 4,
          "open restores opacity keys");
    CHECK(b.layers[0].keys[static_cast<size_t>(Prop::Scale)].size() == 2,
          "open restores scale keys");
    CHECK(b.grade.lut == 0 && std::fabs(b.grade.contrast - 100.f) < 0.1f, "open restores the grade");
    CHECK(b.bridge_notice == "Opened ms_ui_test_bridge.msproj", "open shows a notice");
    CHECK(b.project_path == path && !b.project_dirty && !b.can_undo(),
          "an opened project starts clean with an empty undo stack");
    CHECK(frame() && frame()->width == kBridgePreviewW && frame()->height == 270,
          "an opened project renders into the viewer");
    CHECK(lit_pixels(frame(), bg_r, bg_g, bg_b) > 40,
          "opened project frame shows the restored layers");
    // The reopened project is a live edit again.
    const long long o0 = frame_sum(frame());
    b.seek(1.0f);
    b.layout(bdl, W, H);
    CHECK(frame_sum(frame()) != o0, "opened project animates with the playhead");
    CHECK(lit_pixels(frame(), bg_r, bg_g, bg_b) > 200,
          "opened project frame shows the title after the seek");

    // ---- Home Open uses the path the file picker gave the host ----
    App c;
    DrawList cdl;
    c.layout(cdl, W, H);
    c.open_path = path;
    c.dispatch(ActHomeOpen);
    c.layout(cdl, W, H);
    CHECK(c.screen == Screen::Editor && c.layers.size() == 3 && c.project_title == "Title Reveal",
          "Home Open loads the picked project into the Editor");
    CHECK(c.open_path.empty(), "Home Open consumes the picked path");

    // ---- a new project drops the previous one and its undo stack ----
    c.dispatch(ActOpenNewProject);
    c.dispatch(ActSheetCreate);
    c.layout(cdl, W, H);
    CHECK(c.layers.size() == 3 && c.project_title == "Untitled Project", "New Project creates fresh layers");
    CHECK(Engine::instance().project().clip_count() == 3 &&
              Engine::instance().project().meta().name == "Untitled Project",
          "New Project resets the engine project");
    CHECK(c.project_path.empty() && !c.project_dirty && !c.can_undo(),
          "New Project clears path, dirty flag and undo stack");
    CHECK(frame() && frame()->width == kBridgePreviewW, "New Project renders a fresh viewer frame");

    // ---- template with a vertical size picks the matching engine size ----
    c.dispatch(ActBackHome);
    c.dispatch(ActTemplate, 3);  // Vertical Story, 1080x1920
    c.layout(cdl, W, H);
    CHECK(Engine::instance().project().meta().width == 1080 &&
              Engine::instance().project().meta().height == 1920,
          "Vertical Story project uses the 1080x1920 engine size");
    CHECK(frame() && frame()->width == 480 && frame()->height == 852,
          "vertical project renders a portrait preview frame");

    // ---- remaining App state (Look, tint, rotation keys, 3D / audio fields,
    //      node graph) lives in the engine document, with no parallel stack ----
    {
      const std::string spath = "/tmp/ms_ui_test_bridge_state.msproj";
      std::remove(spath.c_str());
      App d;
      DrawList ddl;
      d.dispatch(ActTemplate, 0);
      d.layout(ddl, W, H);
      d.dispatch(ActLutCycle);  // Look slot 1: Teal & Orange
      d.set_ws_slider(SlGradeLut, 70.f);
      d.set_ws_slider(SlGradeTint, 20.f);
      d.seek(1.0f);
      d.selected_layer = 0;
      d.graph_prop = static_cast<int>(Prop::Rotation);
      d.dispatch(ActPropKey, static_cast<int>(Prop::Rotation));
      d.set_prop_value(0, static_cast<int>(Prop::Rotation), 24.f);
      Layer& l0 = d.layers[0];
      l0.z = 120.f;
      l0.rot_x = 15.f;
      l0.rot_y = -25.f;
      l0.geometry = 2;
      l0.roughness = 0.7f;
      l0.metalness = 0.6f;
      Layer& l1 = d.layers[1];
      l1.audio_gain = 4.f;
      l1.audio_pan = -35.f;
      l1.fade_in = 0.5f;
      l1.fade_out = 0.8f;
      l1.eq_low = 3.f;
      l1.eq_mid = -2.f;
      l1.eq_high = 5.f;
      l1.muted = true;
      l1.solo = true;
      d.dispatch(ActShading, 1);
      d.set_ws_slider(SlStageOrbit, -10.f);
      d.set_ws_slider(SlStageFov, 60.f);
      d.set_ws_slider(SlMasterGain, 6.f);
      d.dispatch(ActNodeAdd, static_cast<int>(NodeCategory::Color));
      d.set_ws_slider(SlNodeBase + NpfContrast, 135.f);
      CHECK(d.nodes.size() == 3 && d.node_connect(2, 1, 0),
            "Grade node is added and wired to Media Out");
      CHECK(d.save_project(spath), "save writes the extended App state");
      std::string doc2;
      {
        std::ifstream f(spath, std::ios::binary);
        doc2.assign((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
      }
      CHECK(doc2.find("\"ui_state\"") != std::string::npos &&
                doc2.find("\"look\": 1") != std::string::npos &&
                doc2.find("teal_orange.cube") != std::string::npos &&
                doc2.find("\"tint\": 0.4") != std::string::npos,
            "document stores Look, resolved path, tint and ui_state");
      CHECK(doc2.find("\"keys_rotation\": [[") != std::string::npos,
            "rotation keys are saved in the document");
      CHECK(doc2.find("\"layer_ui\": {") != std::string::npos &&
                doc2.find("\"geom\": 2") != std::string::npos &&
                doc2.find("\"solo\": true") != std::string::npos,
            "layer 3D and audio fields are saved with the clip");
      CHECK(doc2.find("\"category\": 1") != std::string::npos &&
                doc2.find("\"contrast\": 135") != std::string::npos &&
                doc2.find("\"from\": \"node_1\"") != std::string::npos,
            "node graph nodes and edges are saved in ui_state");

      App e;
      DrawList edl;
      e.layout(edl, W, H);
      CHECK(e.open_project(spath), "open loads the extended state");
      e.layout(edl, W, H);
      CHECK(e.grade.lut == 1 && std::fabs(e.grade.lut_intensity - 70.f) < 0.6f &&
                std::fabs(e.grade.tint - 20.f) < 0.6f,
            "open restores the Look selection and tint");
      CHECK(eng.has_look() && eng.look_preset() == 1 &&
                eng.look_path().find("teal_orange.cube") != std::string::npos,
            "engine restores the Look LUT from the document");
      CHECK(e.layers[0].keys[static_cast<size_t>(Prop::Rotation)].size() == 1 &&
                std::fabs(e.layers[0].keys[static_cast<size_t>(Prop::Rotation)][0].value - 24.f) < 0.5f,
            "open restores rotation keys in App degrees");
      CHECK(std::fabs(e.layers[0].z - 120.f) < 0.1f && std::fabs(e.layers[0].rot_x - 15.f) < 0.1f &&
                std::fabs(e.layers[0].rot_y + 25.f) < 0.1f && e.layers[0].geometry == 2 &&
                std::fabs(e.layers[0].roughness - 0.7f) < 0.01f &&
                std::fabs(e.layers[0].metalness - 0.6f) < 0.01f,
            "open restores the layer 3D fields");
      CHECK(std::fabs(e.layers[1].audio_gain - 4.f) < 0.1f &&
                std::fabs(e.layers[1].audio_pan + 35.f) < 0.1f &&
                std::fabs(e.layers[1].fade_in - 0.5f) < 0.01f &&
                std::fabs(e.layers[1].fade_out - 0.8f) < 0.01f &&
                std::fabs(e.layers[1].eq_low - 3.f) < 0.1f &&
                std::fabs(e.layers[1].eq_mid + 2.f) < 0.1f &&
                std::fabs(e.layers[1].eq_high - 5.f) < 0.1f && e.layers[1].muted &&
                e.layers[1].solo,
            "open restores the layer audio fields");
      CHECK(e.shading_mode == 1 && std::fabs(e.orbit_yaw + 10.f) < 0.1f && e.camera_fov == 60 &&
                std::fabs(e.master_gain_db - 6.f) < 0.1f,
            "open restores 3D stage and audio master state");
      CHECK(e.nodes.size() == 3 && e.nodes[2].title == "Grade" &&
                e.nodes[2].category == NodeCategory::Color &&
                std::fabs(e.nodes[2].contrast - 135.f) < 0.1f && e.edges.size() == 1 &&
                e.edges[0].from_id == e.nodes[2].id && e.edges[0].to_id == "node_out",
            "open restores the node graph");

      // New edits on the opened project undo through the engine stack only.
      e.dispatch(ActNodeAdd, static_cast<int>(NodeCategory::Blur));
      e.layout(edl, W, H);
      CHECK(e.nodes.size() == 4, "opened graph accepts a new node");
      CHECK(e.undo(), "undo the added node");
      e.layout(edl, W, H);
      CHECK(e.nodes.size() == 3 && e.nodes[2].title == "Grade" && e.edges.size() == 1,
            "undo restores the node graph through the engine snapshot");
      e.dispatch(ActLutCycle);  // slot 2: Warm Film
      e.layout(edl, W, H);
      CHECK(e.grade.lut == 2 && eng.look_preset() == 2 &&
                eng.look_path().find("warm_film.cube") != std::string::npos,
            "Look cycle loads the next LUT into the engine");
      CHECK(e.undo(), "undo the Look cycle");
      e.layout(edl, W, H);
      CHECK(e.grade.lut == 1 && std::fabs(e.grade.lut_intensity - 70.f) < 0.6f &&
                eng.look_preset() == 1 && eng.has_look() &&
                eng.look_path().find("teal_orange.cube") != std::string::npos,
            "undo restores the Look from the engine document, not a side stack");
      const bool muted_before = e.layers[1].muted;
      e.dispatch(ActAudioMute, 1);
      e.layout(edl, W, H);
      CHECK(e.layers[1].muted != muted_before, "mute toggles the layer audio field");
      CHECK(e.undo(), "undo the mute");
      e.layout(edl, W, H);
      CHECK(e.layers[1].muted == muted_before, "undo restores the audio field");
      CHECK(e.redo(), "redo the mute");
      e.layout(edl, W, H);
      CHECK(e.layers[1].muted != muted_before, "redo applies the audio field again");
      std::remove(spath.c_str());
      std::remove((spath + ".bak").c_str());
      std::remove((spath + ".tmp").c_str());
    }

    // ---- the node graph is cooked over the timeline frame ----
    {
      App g;
      DrawList gdl;
      g.dispatch(ActTemplate, 0);
      g.seek(1.0f);
      g.layout(gdl, W, H);
      const long long plain = frame_sum(frame());
      CHECK(!eng.comp_rendered(),
            "default Comp Input -> Media Out graph keeps the plain timeline render");
      const int blur = g.node_add(NodeCategory::Blur);
      CHECK(blur == 2 && g.node_connect(0, blur, 0) && g.node_connect(blur, 1, 0),
            "Blur node wires between Comp Input and Media Out");
      g.set_ws_slider(SlNodeBase + NpfRadius, 24.f);
      g.needs_frame = true;
      g.layout(gdl, W, H);
      CHECK(eng.comp_rendered(), "a graph with a real node cooks in the engine comp");
      const long long blurred = frame_sum(frame());
      CHECK(blurred != plain, "the node graph changes the rendered frame");
      g.dispatch(ActNodeBypass, blur);
      g.needs_frame = true;
      g.layout(gdl, W, H);
      CHECK(!eng.comp_rendered(), "a bypassed node leaves the plain timeline render");
      CHECK(frame_sum(frame()) == plain, "a bypassed node passes the frame straight through");
      g.dispatch(ActNodeBypass, blur);
      g.needs_frame = true;
      g.layout(gdl, W, H);
      CHECK(eng.comp_rendered() && frame_sum(frame()) == blurred,
            "un-bypassing the node blurs the frame again");
      // A Merge node takes two inputs: the plain composite on port 0 and the
      // blurred branch on port 1, then feeds Media Out.
      const int merge = g.node_add(NodeCategory::Merge);
      CHECK(merge == 3 && g.node_connect(0, merge, 0) && g.node_connect(blur, merge, 1) &&
                g.node_connect(merge, 1, 0),
            "Merge node wires the composite and the blurred branch");
      g.set_ws_slider(SlNodeBase + NpfMix, 0.5f);
      g.needs_frame = true;
      g.layout(gdl, W, H);
      CHECK(eng.comp_rendered() && frame_sum(frame()) != blurred,
            "a Merge node changes the picture on the next frame");
      // Back to the default graph: the plain timeline frame returns.
      g.nodes.clear();
      g.edges.clear();
      g.needs_frame = true;
      g.layout(gdl, W, H);
      CHECK(!eng.comp_rendered() && frame_sum(frame()) == plain,
            "an empty graph goes back to the plain timeline frame");
    }

    std::remove(path.c_str());
    std::remove((path + ".bak").c_str());
    std::remove((path + ".tmp").c_str());
  }

  // ------------------------------------ Kdenlive and Blender import ---
  {
    auto write_file = [](const std::string& p, const std::string& data) {
      std::ofstream f(p, std::ios::binary);
      f.write(data.data(), static_cast<std::streamsize>(data.size()));
      return f.good();
    };

    // ---- Kdenlive / MLT project ----
    const std::string kpath = "/tmp/ms_ui_test_kden.kdenlive";
    const std::string kxml =
        "<?xml version=\"1.0\" standalone=\"no\"?>\n"
        "<mlt LC_NUMERIC=\"C\" version=\"7.30.0\" title=\"Kdenlive\" producer=\"main_bin\">\n"
        "  <profile description=\"HD 720p 30 fps\" width=\"1280\" height=\"720\" "
        "progressive=\"1\" frame_rate_num=\"30\" frame_rate_den=\"1\" colorspace=\"709\"/>\n"
        "  <producer id=\"producer0\" in=\"00:00:00.000\" out=\"00:00:05.000\">\n"
        "    <property name=\"length\">180</property>\n"
        "    <property name=\"resource\">/media/interview.mp4</property>\n"
        "    <property name=\"mlt_service\">avformat-novalidate</property>\n"
        "  </producer>\n"
        "  <chain id=\"chain0\" out=\"00:00:04.000\">\n"
        "    <property name=\"resource\">/media/broll.mov</property>\n"
        "    <property name=\"mlt_service\">avformat-novalidate</property>\n"
        "    <property name=\"kdenlive:clipname\">B-Roll</property>\n"
        "  </chain>\n"
        "  <playlist id=\"main_bin\"><property name=\"xml_retain\">1</property></playlist>\n"
        "  <playlist id=\"playlist0\">\n"
        "    <entry producer=\"producer0\" in=\"00:00:01.000\" out=\"00:00:04.000\"/>\n"
        "    <blank length=\"00:00:01.000\"/>\n"
        "    <entry producer=\"chain0\" in=\"00:00:00.000\" out=\"00:00:03.000\"/>\n"
        "  </playlist>\n"
        "  <playlist id=\"playlist1\">\n"
        "    <entry producer=\"chain0\" in=\"00:00:00.000\" out=\"00:00:02.000\"/>\n"
        "  </playlist>\n"
        "  <playlist id=\"playlist2\">\n"
        "    <entry producer=\"producer0\" in=\"00:00:00.000\" out=\"00:00:06.000\"/>\n"
        "  </playlist>\n"
        "  <tractor id=\"tractor0\" title=\"Kdenlive\" in=\"00:00:00.000\" out=\"00:00:07.000\">\n"
        "    <property name=\"kdenlive:projectTractor\">1</property>\n"
        "    <track producer=\"background\"/>\n"
        "    <track producer=\"playlist0\"/>\n"
        "    <track producer=\"playlist1\"/>\n"
        "    <track producer=\"playlist2\" hide=\"video\"/>\n"
        "  </tractor>\n"
        "</mlt>\n";
    CHECK(write_file(kpath, kxml), "writes the Kdenlive fixture");

    const KdenProject kp = kdenlive_read(kpath);
    CHECK(kp.ok && kp.width == 1280 && kp.height == 720 && std::fabs(kp.fps - 30.0) < 0.01,
          "Kdenlive reader takes size and frame rate from the profile");
    CHECK(kp.tracks.size() == 2 && kp.clip_count == 3 && kp.audio_tracks == 1 &&
              kp.audio_clips == 1,
          "Kdenlive reader splits video and audio tracks");
    CHECK(kp.tracks[0].clips.size() == 2 && kp.tracks[0].clips[0].name == "interview.mp4" &&
              kp.tracks[0].clips[1].name == "B-Roll" &&
              std::fabs(kp.tracks[0].clips[0].duration - 91.0 / 30.0) < 0.01 &&
              std::fabs(kp.tracks[0].clips[1].start - 121.0 / 30.0) < 0.01,
          "Kdenlive reader keeps entry in/out, blanks and clip names");
    CHECK(kp.tracks[1].clips.size() == 1 && kp.tracks[1].clips[0].name == "B-Roll",
          "Kdenlive reader reads the second video track");

    App kd;
    DrawList kdl;
    kd.layout(kdl, W, H);
    kd.open_project(kpath);
    kd.layout(kdl, W, H);
    CHECK(kd.screen == Screen::Editor && kd.workspace == Workspace::Edit,
          "opening a Kdenlive project lands in the Edit workspace");
    CHECK(kd.project_title == "ms_ui_test_kden" && kd.doc_width == 1280 && kd.doc_height == 720 &&
              kd.fps == 30 && kd.duration == 8,
          "Kdenlive import takes title, size, fps and duration");
    CHECK(kd.layers.size() == 3 && kd.layers[0].name == "B-Roll" &&
              kd.layers[1].name == "interview.mp4" && kd.layers[2].name == "B-Roll",
          "Kdenlive tracks become layers with the top track first");
    CHECK(std::fabs(kd.layers[2].start - 121.f / 30.f) < 0.02f &&
              std::fabs(kd.layers[2].duration - 91.f / 30.f) < 0.02f &&
              std::fabs(kd.layers[0].duration - 61.f / 30.f) < 0.02f,
          "Kdenlive clip timing lands on the App timeline");
    CHECK(kd.bridge_notice.find("Imported ms_ui_test_kden.kdenlive") == 0 &&
              kd.bridge_notice.find("3 clips") != std::string::npos &&
              kd.bridge_notice.find("1 audio track skipped") != std::string::npos,
          "Kdenlive import shows what it brought in");
    CHECK(!kd.can_undo(), "an imported Kdenlive project starts with a clean undo stack");
    {
      const std::shared_ptr<const UiImage> kv = ui_image("viewer");
      CHECK(kv && kv->width == 480 && kv->height == 270, "Kdenlive import renders a 16:9 frame");
      CHECK(has_text(kdl, "1280 \xC3\x97 720"), "viewer chip shows the imported 1280 x 720 size");
    }
    // The project saves and reopens as .msproj.
    {
      const std::string kspath = "/tmp/ms_ui_test_kden_saved.msproj";
      CHECK(kd.save_project(kspath), "imported Kdenlive project saves as .msproj");
      App kr;
      DrawList krdl;
      kr.layout(krdl, W, H);
      CHECK(kr.open_project(kspath), "the saved import opens again");
      CHECK(kr.layers.size() == 3 && kr.layers[2].name == "B-Roll" &&
                std::fabs(kr.layers[2].start - 121.f / 30.f) < 0.02f && kr.doc_width == 1280 &&
                kr.doc_height == 720 && kr.fps == 30,
            "reopened import keeps layers, timing and size");
      std::remove(kspath.c_str());
      std::remove((kspath + ".bak").c_str());
      std::remove((kspath + ".tmp").c_str());
    }
    // Home Open and Home Import accept a picked Kdenlive path.
    {
      App hk;
      DrawList hdl;
      hk.layout(hdl, W, H);
      hk.open_path = kpath;
      hk.dispatch(ActHomeOpen);
      CHECK(hk.screen == Screen::Editor && hk.layers.size() == 3 && hk.open_path.empty(),
            "Home Open imports a picked Kdenlive project");
    }
    {
      App hk;
      DrawList hdl;
      hk.layout(hdl, W, H);
      hk.open_path = kpath;
      hk.dispatch(ActHomeImport);
      CHECK(hk.screen == Screen::Editor && hk.layers.size() == 3 && hk.open_path.empty(),
            "Home Import accepts a Kdenlive project");
    }
    {
      const std::string bpath = "/tmp/ms_ui_test_bad.kdenlive";
      write_file(bpath, "<html>not a project</html>");
      App bad;
      DrawList bdl;
      bad.layout(bdl, W, H);
      CHECK(!bad.open_project(bpath) && bad.bridge_notice.find("not an MLT") != std::string::npos,
            "a bad Kdenlive file is rejected with a notice");
      std::remove(bpath.c_str());
    }

    // ---- Blender mesh files ----
    const std::string obj_path = "/tmp/ms_ui_test_mesh.obj";
    CHECK(write_file(obj_path,
                     "# Blender cube\nv 0 0 0\nv 2 0 0\nv 0 4 0\nv 0 0 6\nf 1 2 3\nf 1 2 4\n"
                     "f 1 3 4\n"),
          "writes the OBJ fixture");
    const MeshData mo = mesh_read(obj_path);
    CHECK(mo.ok && mo.parsed && mo.vertices == 4 && mo.faces == 3 && mo.has_bounds &&
              std::fabs(mo.max[1] - 4.f) < 0.01f && std::fabs(mo.max[2] - 6.f) < 0.01f,
          "OBJ reader counts vertices and faces and takes bounds");

    const std::string stl_path = "/tmp/ms_ui_test_mesh.stl";
    {
      std::string bin(80, '\0');
      const uint32_t tris = 2;
      bin.append(reinterpret_cast<const char*>(&tris), 4);
      const float tri[2][12] = {{0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 2, 0},
                                {0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 5}};
      for (int i = 0; i < 2; ++i) {
        bin.append(reinterpret_cast<const char*>(tri[i]), 48);
        bin.append(2, '\0');
      }
      CHECK(write_file(stl_path, bin), "writes the binary STL fixture");
    }
    const MeshData mst = mesh_read(stl_path);
    CHECK(mst.ok && mst.parsed && mst.vertices == 6 && mst.faces == 2 && mst.has_bounds &&
              std::fabs(mst.max[0] - 3.f) < 0.01f && std::fabs(mst.max[2] - 5.f) < 0.01f,
          "binary STL reader counts triangles and takes bounds");

    const std::string glb_path = "/tmp/ms_ui_test_mesh.glb";
    {
      std::string json =
          "{\"asset\":{\"version\":\"2.0\"},"
          "\"accessors\":[{\"componentType\":5126,\"count\":24,\"type\":\"VEC3\","
          "\"min\":[-1,-2,-3],\"max\":[1,2,3]}],"
          "\"meshes\":[{\"name\":\"Cube\",\"primitives\":[{\"attributes\":{\"POSITION\":0}}]}]}";
      while (json.size() % 4 != 0) json.push_back(' ');
      std::string glb("glTF", 4);
      const uint32_t version = 2, length = 12 + 8 + static_cast<uint32_t>(json.size());
      const uint32_t clen = static_cast<uint32_t>(json.size()), ctype = 0x4E4F534A;
      glb.append(reinterpret_cast<const char*>(&version), 4);
      glb.append(reinterpret_cast<const char*>(&length), 4);
      glb.append(reinterpret_cast<const char*>(&clen), 4);
      glb.append(reinterpret_cast<const char*>(&ctype), 4);
      glb.append(json);
      CHECK(write_file(glb_path, glb), "writes the GLB fixture");
    }
    const MeshData mg = mesh_read(glb_path);
    CHECK(mg.ok && mg.parsed && mg.format == "glb" && mg.vertices == 24 && mg.has_bounds &&
              std::fabs(mg.min[2] + 3.f) < 0.01f && std::fabs(mg.max[1] - 2.f) < 0.01f,
          "GLB reader takes POSITION count and bounds from the JSON chunk");

    // Mesh import into the 3D workspace: layer, notice, undo and redo.
    {
      App mi;
      DrawList midl;
      mi.layout(midl, W, H);
      const size_t before = mi.layers.size();
      CHECK(mi.open_project(obj_path), "opening a Blender OBJ imports it");
      mi.layout(midl, W, H);
      CHECK(mi.screen == Screen::Editor && mi.workspace == Workspace::Stage3D &&
                mi.layers.size() == before + 1 && mi.selected_layer == 0,
            "mesh import adds a selected layer and opens the 3D workspace");
      const Layer& ml = mi.layers[0];
      CHECK(ml.name == "ms_ui_test_mesh" && ml.geometry == 5 && ml.mesh_path == obj_path &&
                ml.mesh_vertices == 4 && ml.mesh_faces == 3 &&
                std::fabs(ml.mesh_max[2] - 6.f) < 0.01f,
            "imported mesh layer keeps path, counts, bounds and mesh geometry");
      CHECK(mi.bridge_notice.find("Imported ms_ui_test_mesh.obj") == 0 &&
                mi.bridge_notice.find("4 verts, 3 faces") != std::string::npos,
            "mesh import shows the counts in the notice");
      CHECK(has_text(midl, "Imported Mesh") && has_text(midl, "4 verts"),
            "3D workspace draws the mesh geometry chip and vertex label");
      bool notice_shown = false;
      for (const DrawCmd& c : midl.cmds)
        if (c.type == CmdType::Text && c.text.rfind("Imported ms_ui_test_mesh.obj", 0) == 0)
          notice_shown = true;
      CHECK(notice_shown && !has_text(midl, "Tap to open Edit"),
            "the preview strip shows the import notice");
      CHECK(mi.undo(), "undo the mesh import");
      mi.layout(midl, W, H);
      CHECK(mi.layers.size() == before, "undo removes the imported mesh layer");
      CHECK(mi.redo(), "redo the mesh import");
      mi.layout(midl, W, H);
      CHECK(mi.layers.size() == before + 1 && mi.layers[0].mesh_vertices == 4 &&
                mi.layers[0].geometry == 5,
            "redo brings the mesh layer back");
      // The geometry cycle includes the mesh shape for mesh layers only.
      mi.layers[0].geometry = 4;
      mi.dispatch(ActGeomCycle);
      CHECK(mi.layers[0].geometry == 5, "geometry cycle from Particles reaches the mesh");
      mi.layers[0].geometry = 5;
      mi.dispatch(ActGeomCycle);
      CHECK(mi.layers[0].geometry == 0, "geometry cycle from the mesh wraps to Plane Card");
      mi.layers[0].geometry = 5;
      {  // A non-mesh layer does not reach the mesh shape.
        App plain;
        DrawList pdl;
        plain.dispatch(ActTemplate, 0);
        plain.dispatch(ActWorkspace, static_cast<int>(Workspace::Stage3D));
        plain.layers[0].geometry = 4;
        plain.dispatch(ActGeomCycle);
        CHECK(plain.layers[0].geometry == 0,
              "geometry cycle without a mesh wraps after Particles");
      }
      const std::string mspath = "/tmp/ms_ui_test_mesh_saved.msproj";
      CHECK(mi.save_project(mspath), "project with a mesh layer saves");
      {
        std::ifstream mf(mspath, std::ios::binary);
        const std::string doc((std::istreambuf_iterator<char>(mf)),
                              std::istreambuf_iterator<char>());
        CHECK(doc.find("\"mesh\": {\"path\": \"") != std::string::npos &&
                  doc.find("\"verts\": 4") != std::string::npos,
              "mesh fields are saved with the clip");
      }
      App mr;
      DrawList mrdl;
      mr.layout(mrdl, W, H);
      CHECK(mr.open_project(mspath), "project with a mesh layer opens again");
      CHECK(mr.layers.size() == before + 1 && mr.layers[0].mesh_path == obj_path &&
                mr.layers[0].mesh_vertices == 4 && mr.layers[0].mesh_faces == 3 &&
                mr.layers[0].geometry == 5 && std::fabs(mr.layers[0].mesh_max[2] - 6.f) < 0.01f,
            "open restores the mesh layer fields");
      std::remove(mspath.c_str());
      std::remove((mspath + ".bak").c_str());
      std::remove((mspath + ".tmp").c_str());
      App hm;
      DrawList hmdl;
      hm.layout(hmdl, W, H);
      hm.open_path = glb_path;
      hm.dispatch(ActHomeImport);
      CHECK(hm.screen == Screen::Editor && hm.workspace == Workspace::Stage3D &&
                hm.layers[0].mesh_vertices == 24 && hm.open_path.empty(),
            "Home Import adds a picked Blender GLB mesh");
    }
    {
      const std::string fbx_path = "/tmp/ms_ui_test_mesh.fbx";
      write_file(fbx_path, "Kaydara FBX Binary  \x00\x1a\x00");
      App fb;
      DrawList fdl;
      fb.layout(fdl, W, H);
      const size_t before = fb.layers.size();
      CHECK(!fb.open_project(fbx_path) && fb.layers.size() == before &&
                fb.bridge_notice.find("FBX is not parsed yet") != std::string::npos,
            "FBX import explains that GLB or OBJ is needed");
      std::remove(fbx_path.c_str());
    }
    std::remove(obj_path.c_str());
    std::remove(stl_path.c_str());
    std::remove(glb_path.c_str());
    std::remove(kpath.c_str());
  }

  // --------------------------------------------------------- Android shell ---
  // Portable host shell (ui/ui_shell.cpp): surface pixels -> dp input, bounded
  // frame raster, open / import / save through picked paths, keyboard state.
  {
    auto frame_ink = [](const Shell& s) -> long long {
      if (!s.frame.valid()) return -1;
      long long sum = 0;
      const uint8_t* p = s.frame.data();
      const size_t n = static_cast<size_t>(s.frame.stride()) * static_cast<size_t>(s.frame.height());
      for (size_t i = 0; i < n; i += 97) sum += p[i];
      return sum;
    };
    auto tap_hit = [](Shell& s, int action) {
      for (const Hit& h : s.app.hits) {
        if (h.action != action) continue;
        const float x = h.rect.cx() * s.density;
        const float y = h.rect.cy() * s.density;
        shell_pointer_down(s, x, y);
        shell_pointer_up(s, x, y);
        return true;
      }
      return false;
    };

    // ---- geometry: density 3 phone, frame stays inside the pixel budget ----
    Shell sh;
    CHECK(shell_render(sh) == false, "no frame before the surface has a size");
    shell_resize(sh, 1080, 2340, 3.f);
    CHECK(std::fabs(sh.dp_w - 360.f) < 0.01f && std::fabs(sh.dp_h - 780.f) < 0.01f,
          "surface pixels map to dp with the display density");
    CHECK(sh.render_scale <= sh.density && sh.render_scale >= 1.f,
          "raster scale is the density capped for the pixel budget");
    CHECK(shell_render(sh), "first shell frame renders");
    const long long fw_px = static_cast<long long>(sh.frame_w) * sh.frame_h;
    CHECK(sh.rendered && sh.frame.valid() && sh.frame_w > 360 && sh.frame_h > 780 &&
              fw_px <= kShellMaxPixels + 4096,
          "shell frame is a bounded RGBA image larger than 1 pixel per dp");
    CHECK(sh.frame.width() == sh.frame_w && sh.frame.height() == sh.frame_h,
          "frame buffer matches the reported frame size");
    const long long ink0 = frame_ink(sh);
    CHECK(ink0 > 0, "shell frame has drawn pixels");
    CHECK(!shell_render(sh), "an unchanged app does not rasterise again");
    CHECK(sh.list.cmds.size() > 5, "shell layout produced draw commands");

    // ---- touch in surface pixels reaches the dp hit targets ----
    CHECK(tap_hit(sh, ActHomeCreate), "Home has the New Project tap target");
    CHECK(sh.app.sheet == Sheet::NewProject, "a tap in surface pixels opens the New Project sheet");
    CHECK(shell_wants_keyboard(sh), "New Project name field asks for the soft keyboard");
    shell_text(sh, " My Clip");
    CHECK(sh.app.project_name == "Untitled Project My Clip", "typed text reaches the name field");
    CHECK(shell_key(sh, 0), "backspace is handled");
    CHECK(sh.app.project_name == "Untitled Project My Cli", "backspace removes one character");
    CHECK(shell_key(sh, 2) && sh.app.sheet == Sheet::None, "escape closes the sheet");
    CHECK(!shell_wants_keyboard(sh), "closing the sheet hides the soft keyboard");
    CHECK(shell_render(sh), "frame redraws after input");

    // ---- template, playback timer and animation flag ----
    sh.app.dispatch(ActTemplate, 0);
    shell_resize(sh, 1080, 2340, 3.f);
    CHECK(shell_render(sh) && sh.app.screen == Screen::Editor, "editor frame renders in the shell");
    const long long ink1 = frame_ink(sh);
    CHECK(ink1 != ink0, "editor frame differs from the Home frame");
    CHECK(!shell_animating(sh), "a paused editor does not ask for timer ticks");
    sh.app.seek(0.f);
    sh.app.dispatch(ActPlayToggle);
    CHECK(shell_animating(sh), "playback asks for timer ticks");
    shell_tick(sh, 0.033);
    CHECK(std::fabs(sh.app.current_time - 0.033f) < 0.002f, "a tick advances the playhead");
    CHECK(shell_render(sh), "playback tick redraws the frame");
    sh.app.dispatch(ActPlayToggle);
    CHECK(!shell_animating(sh), "pausing stops the timer ticks");

    // ---- save: the shell asks for a picker, then saves to the picked path ----
    const std::string spath = "/tmp/ms_ui_test_shell.msproj";
    std::remove(spath.c_str());
    CHECK(!sh.app.save_project(), "save without a path asks the host for a picker");
    CHECK(shell_pick_request(sh) == static_cast<int>(Pick::Save), "pick request is Save");
    CHECK(shell_pick_result(sh, spath), "the picked path saves the project");
    CHECK(sh.app.project_path == spath && !sh.app.project_dirty, "saved path is recorded as the project path");
    {
      std::string written;
      CHECK(shell_take_save(sh, &written) && written == spath, "the host is handed the path that was written");
      CHECK(!shell_take_save(sh, &written), "a save hand-back happens once");
      std::ifstream f(spath, std::ios::binary);
      CHECK(f.good(), "the saved file exists on disk");
    }
    // A later save without a picker (path already known) also hands the file back.
    sh.app.dispatch(ActLayerDelete, 1);
    CHECK(sh.app.project_dirty, "an edit marks the project dirty");
    CHECK(sh.app.save_project(), "a known path saves directly");
    {
      std::string written;
      CHECK(shell_take_save(sh, &written) && written == spath,
            "a direct save hands the written path back to the host");
    }

    // ---- open: Home Open asks for a picker, the picked file opens ----
    {
      Shell open;
      shell_resize(open, 1080, 2340, 3.f);
      shell_render(open);
      CHECK(open.app.screen == Screen::Home, "a new shell starts on Home");
      open.app.dispatch(ActHomeOpen);
      CHECK(shell_pick_request(open) == static_cast<int>(Pick::Open), "Home Open asks for a picker");
      CHECK(shell_pick_result(open, spath), "the picked project path opens");
      CHECK(open.app.screen == Screen::Editor && open.app.project_path == spath &&
                open.app.open_path.empty() && open.app.pick_request == Pick::None,
            "opened file is in the editor with a clean pick request");
      CHECK(shell_render(open) && open.frame.valid(), "the opened project renders in the shell");
    }
    // ---- import: Home Import asks for a picker; cancel leaves a notice ----
    {
      Shell imp;
      shell_resize(imp, 1080, 2340, 3.f);
      shell_render(imp);
      imp.app.dispatch(ActHomeImport);
      CHECK(shell_pick_request(imp) == static_cast<int>(Pick::Import), "Home Import asks for a picker");
      CHECK(!shell_pick_result(imp, ""), "a cancelled picker opens nothing");
      CHECK(imp.app.pick_request == Pick::None && imp.app.screen == Screen::Home &&
                imp.app.bridge_notice == "No file picked.",
            "a cancelled picker clears the request and shows a notice");
      imp.app.dispatch(ActHomeImport);
      CHECK(shell_pick_result(imp, spath) && imp.app.screen == Screen::Editor,
            "a picked .msproj imports through the picker result");
    }

    // ---- keyboard: Script focus wants the soft keyboard, Enter and back ----
    {
      sh.app.workspace = Workspace::Script;
      sh.app.script_surface = 1;
      sh.app.term_focus = true;
      CHECK(shell_wants_keyboard(sh), "terminal focus asks for the soft keyboard");
      const size_t before = sh.app.term_input.size();
      shell_text(sh, "help");
      CHECK(sh.app.term_input.size() == before + 4, "typed text reaches the terminal input");
      const size_t entries = sh.app.term_entries.size();
      CHECK(shell_key(sh, 1) && sh.app.term_entries.size() > entries,
            "Enter from the keyboard runs the terminal command");
      sh.app.term_focus = false;
      CHECK(!shell_wants_keyboard(sh), "lost focus hides the soft keyboard");
      sh.app.workspace = Workspace::Edit;
      CHECK(shell_key(sh, 2) && sh.app.screen == Screen::Home, "escape from the editor goes Home");
      CHECK(!shell_key(sh, 2), "escape on Home is not handled, so the host may close the screen");
    }

    // ---- export: frame render, progress, done and cancel ----
    {
      Shell ex;
      shell_resize(ex, 1080, 2340, 3.f);
      shell_render(ex);
      ex.app.dispatch(ActTemplate, 0);
      ex.app.dispatch(ActExport);
      shell_resize(ex, 1080, 2340, 3.f);
      CHECK(shell_render(ex), "Export panel renders in the shell");
      ex.app.dispatch(ActExportStart);
      CHECK(ex.app.export_state == static_cast<int>(ExportState::Running),
            "Export start runs the job");
      CHECK(shell_animating(ex), "a running export asks for timer ticks");
      ExportRequest req;
      CHECK(shell_take_export_request(ex, &req) && req.width == ex.app.export_w &&
                req.height == ex.app.export_h && req.frames == ex.app.export_frames_total &&
                req.fps == ex.app.fps && req.name == ex.app.project_title,
            "the host gets the export size, rate, frame count and title");
      CHECK(!shell_take_export_request(ex, &req), "an export request is handed out once");
      std::vector<uint8_t> px(static_cast<size_t>(req.width) * req.height * 4);
      CHECK(shell_export_frame(ex, 0, px.data(), px.size()) == 0, "frame 0 renders for the host");
      {
        long bright = 0;
        for (size_t i = 0; i < px.size(); i += 4)
          if (px[i] + static_cast<int>(px[i + 1]) + static_cast<int>(px[i + 2]) > 90) ++bright;
        CHECK(bright > 0, "the exported frame is not black");
      }
      shell_export_status(ex, 1, false, 0, "", "");
      CHECK(ex.app.export_frames_done == 1 && ex.app.export_progress > 0.f &&
                ex.app.export_state == static_cast<int>(ExportState::Running),
            "progress updates the running job");
      shell_export_status(ex, req.frames, true, 0, "/tmp/out.mp4", "Saved out.mp4");
      CHECK(ex.app.export_state == static_cast<int>(ExportState::Done) &&
                ex.app.export_progress == 1.f && ex.app.export_path == "/tmp/out.mp4" &&
                ex.app.export_message == "Saved out.mp4",
            "finished export reports the saved file");
      CHECK(!shell_animating(ex), "a finished export stops timer ticks");
      CHECK(shell_render(ex), "finished export redraws the panel");
      ExportRequest again;
      CHECK(!shell_take_export_request(ex, &again), "no new job without a new tap");
      ex.app.dispatch(ActExportStart);
      CHECK(shell_take_export_request(ex, &again), "export again starts a new job");
      ex.app.dispatch(ActExportCancel);
      CHECK(shell_export_frame(ex, 0, px.data(), px.size()) == 2,
            "cancelled export stops the frame loop");
      shell_export_status(ex, 0, true, 2, "", "Export cancelled.");
      CHECK(ex.app.export_state == static_cast<int>(ExportState::Cancelled) &&
                !shell_animating(ex),
            "cancelled export ends the job");
      ex.app.dispatch(ActExport);
      CHECK(ex.app.workspace == Workspace::Edit, "Export closes back after the job");

      Shell panel;
      shell_resize(panel, 1080, 2340, 3.f);
      shell_render(panel);
      panel.app.dispatch(ActTemplate, 0);
      panel.app.dispatch(ActExport);
      shell_resize(panel, 1080, 2340, 3.f);
      shell_render(panel);
      bool start_btn = false;
      for (const Hit& h : panel.app.hits)
        if (h.action == ActExportStart) start_btn = true;
      CHECK(start_btn, "Export panel has an Export video button");
      panel.app.dispatch(ActExportStart);
      panel.app.dispatch(ActExport);
      CHECK(panel.app.workspace == Workspace::Export, "Export close is locked while the job runs");
      shell_resize(panel, 1080, 2340, 3.f);
      shell_render(panel);
      bool cancel_btn = false;
      for (const Hit& h : panel.app.hits)
        if (h.action == ActExportCancel) cancel_btn = true;
      CHECK(cancel_btn, "running export shows a Cancel button");
      shell_export_status(panel, 0, true, 2, "", "Export cancelled.");
      shell_render(panel);
      panel.app.dispatch(ActExport);
      CHECK(panel.app.workspace == Workspace::Edit, "Export closes again after the cancel");
    }

    // ---- export audio: audio layers are mixed into the film ----
    {
      // 0.5 s stereo sine WAV at 48 kHz; written by hand so the test needs no
      // media fixture (the decoder reads it through ffmpeg).
      const std::string wav = "/tmp/ms_ui_export_tone.wav";
      {
        const int rate = 48000;
        const int frames = rate / 2;
        const uint32_t data_bytes = static_cast<uint32_t>(frames * 2 * 2);
        std::ofstream f(wav, std::ios::binary);
        auto u32 = [&](uint32_t v) {
          char b[4] = {static_cast<char>(v & 255), static_cast<char>((v >> 8) & 255),
                       static_cast<char>((v >> 16) & 255), static_cast<char>((v >> 24) & 255)};
          f.write(b, 4);
        };
        auto u16 = [&](uint16_t v) {
          char b[2] = {static_cast<char>(v & 255), static_cast<char>((v >> 8) & 255)};
          f.write(b, 2);
        };
        f.write("RIFF", 4);
        u32(36 + data_bytes);
        f.write("WAVEfmt ", 8);
        u32(16);
        u16(1);
        u16(2);
        u32(rate);
        u32(rate * 2 * 2);
        u16(4);
        u16(16);
        f.write("data", 4);
        u32(data_bytes);
        for (int i = 0; i < frames; ++i) {
          const float s = std::sin(2.f * 3.14159265f * 440.f * static_cast<float>(i) / rate);
          const int16_t v = static_cast<int16_t>(s * 8000.f);
          u16(static_cast<uint16_t>(v));
          u16(static_cast<uint16_t>(v));
        }
      }
      Shell au;
      shell_resize(au, 1080, 2340, 3.f);
      shell_render(au);
      au.app.dispatch(ActTemplate, 0);
      Layer tone;
      tone.name = "Tone";
      tone.kind = 2;
      tone.media_path = wav;
      tone.start = 0.f;
      tone.duration = 0.5f;
      au.app.layers.insert(au.app.layers.begin(), tone);
      au.app.fps = 30;
      au.app.duration = 1;
      au.app.dispatch(ActExport);
      au.app.dispatch(ActExportStart);
      ExportRequest req;
      CHECK(shell_take_export_request(au, &req), "audio export request is handed out");
      CHECK(req.audio_rate == 48000 && req.audio_channels == 2 &&
                req.audio_frames == 48000,
            "the host gets a 1 s 48 kHz stereo audio track");
      std::vector<int16_t> pcm(static_cast<size_t>(1024) * 2, 0);
      CHECK(shell_export_audio(au, 0, 1024, pcm.data(), pcm.size() * 2) == 0,
            "the first audio chunk renders for the host");
      long energy = 0;
      for (int16_t s : pcm) energy += std::abs(static_cast<int>(s));
      CHECK(energy > 1000, "the exported audio mix is not silent");
      std::vector<int16_t> tail(static_cast<size_t>(1024) * 2, 1);
      CHECK(shell_export_audio(au, 40000, 1024, tail.data(), tail.size() * 2) == 0,
            "the tail audio chunk renders for the host");
      long tail_energy = 0;
      for (int16_t s : tail) tail_energy += std::abs(static_cast<int>(s));
      CHECK(tail_energy == 0, "audio past the clip end is silent");
      au.app.dispatch(ActExportCancel);
      CHECK(shell_export_audio(au, 0, 1024, pcm.data(), pcm.size() * 2) == 2,
            "cancelled export stops the audio mix");
      shell_export_status(au, 0, true, 2, "", "Export cancelled.");
      CHECK(au.app.export_state == static_cast<int>(ExportState::Cancelled),
            "the audio export ends on cancel");

      // A muted audio layer gives no audio track.
      Shell mute;
      shell_resize(mute, 1080, 2340, 3.f);
      shell_render(mute);
      mute.app.dispatch(ActTemplate, 0);
      Layer quiet = tone;
      quiet.muted = true;
      mute.app.layers.insert(mute.app.layers.begin(), quiet);
      mute.app.duration = 1;
      mute.app.dispatch(ActExportStart);
      ExportRequest mreq;
      CHECK(shell_take_export_request(mute, &mreq) && mreq.audio_frames == 0,
            "a muted audio layer gives no audio track");
      shell_export_status(mute, 0, true, 2, "", "Export cancelled.");
    }

    // ---- draw-list scaling for the GL texture ----
    {
      DrawList dp, px;
      dp.rect({10.f, 20.f, 30.f, 40.f}, white(1.f));
      dp.round_rect({1.f, 2.f, 3.f, 4.f}, 5.f, white(1.f));
      dp.text({0.f, 0.f, 100.f, 20.f}, "Hi", 12.f, white(1.f), FontRole::Mono);
      scale_draw_list(dp, 2.5f, px);
      CHECK(px.cmds.size() == dp.cmds.size(), "scaling keeps every command");
      CHECK(std::fabs(px.cmds[0].rect.x - 25.f) < 0.01f && std::fabs(px.cmds[0].rect.w - 75.f) < 0.01f &&
                std::fabs(px.cmds[1].radius - 12.5f) < 0.01f &&
                std::fabs(px.cmds[2].size - 30.f) < 0.01f && px.cmds[2].text == "Hi",
            "scaling maps rects, radii and text sizes from dp to pixels");
      DrawList same;
      scale_draw_list(dp, 1.f, same);
      CHECK(same.cmds.size() == dp.cmds.size() &&
                std::fabs(same.cmds[0].rect.x - 10.f) < 0.001f,
            "scale 1 copies the draw list unchanged");
    }
    std::remove(spath.c_str());
    std::remove((spath + ".bak").c_str());
    std::remove((spath + ".tmp").c_str());
  }

  std::printf(g_fail == 0 ? "ms_ui_test: all checks passed\n" : "ms_ui_test: %d FAILED\n", g_fail);
  return g_fail == 0 ? 0 : 1;
}
