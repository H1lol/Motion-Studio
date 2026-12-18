#include "ui_internal.hpp"
#include <algorithm>

namespace ms {
namespace ui {

const std::vector<PresetInfo>& new_project_presets() {
  static const std::vector<PresetInfo> v = {
      {"1080p Landscape (1920×1080)", 1920, 1080},
      {"Vertical Reel (1080×1920)", 1080, 1920},
      {"Square Social (1080×1080)", 1080, 1080},
      {"4K UHD (3840×2160)", 3840, 2160},
      {"4K Vertical (2160×3840)", 2160, 3840},
      {"Custom", 0, 0},
  };
  return v;
}

const std::vector<TemplateInfo>& starter_templates() {
  static const std::vector<TemplateInfo> v = {
      {"16:9", "Title Reveal", "Animated title with an accent line, 6 s", "title-reveal"},
      {"16:9", "Lower Third", "Name and role sliding in over footage, 6 s", "lower-third"},
      {"16:9", "End Card", "Closing card with a ring and handle, 5 s", "end-card"},
      {"9:16", "Vertical Story", "9:16 hook and call to action, 10 s", "vertical-story"},
  };
  return v;
}

App::App() { project_title = "Title Reveal"; }

int App::hit_at(float x, float y) const {
  for (int i = static_cast<int>(hits.size()) - 1; i >= 0; --i)
    if (hits[i].rect.contains(x, y)) return i;
  return -1;
}

void App::layout(DrawList& list, float w, float h) {
  list.clear();
  hits.clear();
  if (screen == Screen::Home)
    layout_home(*this, list, w, h);
  else
    layout_editor(*this, list, w, h);
  if (sheet != Sheet::None) layout_sheet(*this, list, w, h);
  needs_frame = false;
}

bool App::pointer_down(float x, float y) {
  const int i = hit_at(x, y);
  pressed_action_ = i >= 0 ? hits[i].action : -1;
  pressed_param_ = i >= 0 ? hits[i].param : -1;
  // Pressing outside a focused field drops keyboard focus for the sheet form.
  if (sheet == Sheet::NewProject && i >= 0 && hits[i].action != ActSheetName) name_focus_ = false;
  return i >= 0;
}

bool App::pointer_up(float x, float y) {
  const int i = hit_at(x, y);
  const int a = pressed_action_, p = pressed_param_;
  pressed_action_ = pressed_param_ = -1;
  if (i >= 0 && a >= 0 && hits[i].action == a && hits[i].param == p) {
    dispatch(a, p);
    return true;
  }
  return false;
}

bool App::pointer_move(float x, float y) {
  (void)x;
  (void)y;
  return false;
}

void App::type_text(const std::string& utf8) {
  if (sheet != Sheet::NewProject) return;
  for (unsigned char ch : utf8)
    if (ch >= 0x20 && ch != 0x7F && project_name.size() < 64) project_name.push_back(static_cast<char>(ch));
  name_error_ = false;
  needs_frame = true;
}

void App::key_backspace() {
  if (sheet != Sheet::NewProject || project_name.empty()) return;
  size_t i = project_name.size() - 1;
  while (i > 0 && (static_cast<unsigned char>(project_name[i]) & 0xC0) == 0x80) --i;
  project_name.erase(i);
  needs_frame = true;
}

void App::key_escape() {
  if (sheet != Sheet::None) {
    sheet = Sheet::None;
    needs_frame = true;
  } else if (screen == Screen::Editor) {
    screen = Screen::Home;
    needs_frame = true;
  }
}

void App::dispatch(int action, int param) {
  switch (action) {
    case ActOpenNewProject:
    case ActHomeCreate:
      sheet = Sheet::NewProject;
      project_name = "Untitled Project";
      preset = 0;
      fps = 30;
      duration = 8;
      name_error_ = false;
      name_focus_ = true;
      break;
    case ActCloseSheet:
    case ActSheetCancel:
      sheet = Sheet::None;
      break;
    case ActSheetName:
      name_focus_ = true;
      name_error_ = false;
      break;
    case ActSheetCreate: {
      const size_t a = project_name.find_first_not_of(" \t\r\n");
      if (a == std::string::npos) {
        name_error_ = true;
        name_focus_ = true;
        break;
      }
      const size_t b = project_name.find_last_not_of(" \t\r\n");
      project_title = project_name.substr(a, b - a + 1);
      project_name = project_title;
      sheet = Sheet::None;
      screen = Screen::Editor;
      break;
    }
    case ActPresetCycle: {
      const int n = static_cast<int>(new_project_presets().size());
      preset = (preset + 1) % n;
      break;
    }
    case ActFpsCycle: {
      static const int kFps[] = {24, 25, 30, 50, 60};
      int i = 0;
      for (; i < 5; ++i)
        if (kFps[i] == fps) break;
      fps = kFps[(i + 1) % 5];
      break;
    }
    case ActDurationStep: {
      static const int kDur[] = {4, 6, 8, 10, 12, 15, 30};
      int i = 0;
      for (; i < 7; ++i)
        if (kDur[i] == duration) break;
      duration = kDur[(i + 1) % 7];
      break;
    }
    case ActThemeDark:
      light = false;
      break;
    case ActThemeLight:
      light = true;
      break;
    case ActHomeSettings:
      sheet = Sheet::Settings;
      break;
    case ActTemplate: {
      const auto& tpls = starter_templates();
      if (param >= 0 && param < static_cast<int>(tpls.size())) {
        template_id = tpls[param].id;
        project_title = tpls[param].title;
        sheet = Sheet::None;
        screen = Screen::Editor;
      }
      break;
    }
    case ActBackHome:
      screen = Screen::Home;
      sheet = Sheet::None;
      break;
    case ActHomeOpen:
    case ActHomeImport:
    case ActHomeSearch:
    case ActNone:
    default:
      // Platform hooks (file picker, media import, search) arrive with the
      // Android shell; nothing to do in the portable core yet.
      break;
  }
  needs_frame = true;
}

}  // namespace ui
}  // namespace ms
