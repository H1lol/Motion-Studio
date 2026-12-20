#pragma once
/**
 * State bridge (Step 6): connects the portable App model to the C++ engine.
 *
 * The App (layers, keys, colour grade) stays the UI model. This bridge copies
 * it into the engine's ProjectSession as text clips + master grade, renders
 * the playhead frame into the viewer image ("viewer"), and uses the engine's
 * snapshot undo as the undo stack (open, save, undo, redo, render).
 *
 * Unit note: the engine composites translation keys and text sizes in render
 * pixels. While a project is open the bridge keeps them in preview pixels
 * (kBridgePreviewW wide); saving converts them to project pixels and opening
 * converts back, so the saved .msproj stays in document units.
 */
#include "ui_internal.hpp"
#include "ms_engine.hpp"
#include <string>

namespace ms {
namespace ui {

/** Fixed width of the engine preview frame. The viewer scales the image. */
constexpr int kBridgePreviewW = 480;

/** Per-App bridge state. Owned by App (ms_ui.hpp only forward-declares it). */
struct StateBridge {
  bool ready = false;        // an engine project is open
  float scale = 1.f;         // preview pixels / project pixels
  int project_w = 0, project_h = 0;  // document size
  int preview_w = 0, preview_h = 0;  // engine preview frame size
  std::string look_loaded;   // .cube path loaded in the engine look slot
  // Look selection is not in the engine document yet, so the bridge keeps it
  // in a parallel stack next to the engine undo / redo stacks.
  struct LookAux {
    int lut = 0;
    float lut_intensity = 100.f;
  };
  std::vector<LookAux> aux_undo, aux_redo;
};

/** Text / LUT asset folders for the engine side (hosts call this once). */
void set_ui_engine_dirs(const std::string& text_fonts_dir, const std::string& looks_dir);

/** Starts a new engine project from the App (title, size, fps, layers, grade). */
void bridge_new_app_project(App& app);
/** Opens a .msproj file into the engine and mirrors it into the App. */
bool bridge_open(App& app, const std::string& path);
/** Saves the App as a .msproj file (document units) through the engine. */
bool bridge_save(App& app, const std::string& path);
/** Snapshots the current engine state on the undo stack before a UI edit. */
void bridge_push_undo(App& app);
/** Mirrors the App colour grade and Look LUT into the engine right away. */
void bridge_sync_grade(App& app);
bool bridge_undo(App& app);
bool bridge_redo(App& app);
bool bridge_can_undo(const App& app);
bool bridge_can_redo(const App& app);
/** Syncs the App to the engine and renders the playhead frame into "viewer". */
bool bridge_render_viewer(App& app);

}  // namespace ui
}  // namespace ms
