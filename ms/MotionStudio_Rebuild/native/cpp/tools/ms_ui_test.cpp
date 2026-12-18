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
