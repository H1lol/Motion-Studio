#pragma once
/**
 * State bridge (Step 6): connects the portable App model to the C++ engine.
 *
 * The App (layers, keys, colour grade, Look, tint, 3D / audio fields and the
 * node graph) stays the UI model. This bridge copies it into the engine's
 * ProjectSession (text clips, master grade / look / tint, layer UI fields and
 * the ui_state block), renders the playhead frame into the viewer image
 * ("viewer"), and uses the engine's snapshot undo as the only undo stack
 * (open, save, undo, redo, render).
 *
 * Unit note: the engine composites translation keys and text sizes in render
 * pixels. While a project is open the bridge keeps them in preview pixels
 * (kBridgePreviewW wide); saving converts them to project pixels and opening
 * converts back, so the saved .msproj stays in document units.
 */
#include "ui_internal.hpp"
#include "ms_engine.hpp"
#include <string>
#include <unordered_map>
#include <vector>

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
  // Export switches the engine to the delivery frame size; these keep the
  // preview size so it can be restored when the job ends.
  bool export_active = false;
  int export_prev_w = 0, export_prev_h = 0;
  float export_prev_scale = 1.f;
  // Decoded PCM of each audio layer for the export mix (path -> samples).
  struct ExportAudioClip {
    int rate = 0, channels = 0;
    std::vector<float> samples;
  };
  std::unordered_map<std::string, ExportAudioClip> export_audio;
};

/** Text / LUT asset folders for the engine side (hosts call this once). */
void set_ui_engine_dirs(const std::string& text_fonts_dir, const std::string& looks_dir);

/** Starts a new engine project from the App (title, size, fps, layers, grade). */
void bridge_new_app_project(App& app);
/** Opens a .msproj file into the engine and mirrors it into the App. */
bool bridge_open(App& app, const std::string& path);
/** Imports a Kdenlive / MLT project (.kdenlive, .mlt) as a new project. */
bool bridge_import_kdenlive(App& app, const std::string& path);
/** Imports a Blender mesh (.obj, .stl, .glb, .gltf) as a 3D layer. */
bool bridge_import_mesh(App& app, const std::string& path);
/** Imports an image, removes its background and adds the cutout PNG as a layer. */
bool bridge_import_image(App& app, const std::string& path);
/** Imports an audio file as an Audio workspace layer. */
bool bridge_import_audio(App& app, const std::string& path);
/** Splits audio layer `layer_index` into vocals + instrumental WAV stems, which
 *  replace the layer. */
bool bridge_split_vocals(App& app, int layer_index);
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
/** Syncs the whole App to the engine document without rendering. */
void bridge_sync(App& app);
/** Syncs the App to the engine and renders the playhead frame into "viewer". */
bool bridge_render_viewer(App& app);

/** Switches the engine to the export frame size and syncs the composition. */
bool bridge_export_begin(App& app);
/** Renders export frame `frame` (composition time frame / fps) as RGBA8 into
 *  `rgba` (`bytes` = export_w * export_h * 4), with the UI cutout layers on top. */
bool bridge_export_frame(App& app, int frame, void* rgba, size_t bytes);
/** Audio track of the export job (48 kHz stereo; frames 0 = no track). */
void bridge_export_audio_info(App& app, int* rate, int* channels, long long* frames);
/** Mixes export audio sample frames [start, start + frames) to int16 stereo. */
bool bridge_export_audio(App& app, long long start, int frames, int16_t* pcm);
/** Restores the preview scale and the viewer after an export job. */
void bridge_export_end(App& app);

/** Gives every layer without one a stable uid (shared with the Kotlin timeline UI). */
void bridge_timeline_ensure_uids(App& app);
/** One timeline layer line: uid|kind|name|startMs|endMs|keys|tag for the Kotlin timeline. */
std::string bridge_timeline_layer_line(const Layer& layer);
/** Applies a timeline edit: "uid|name|startMs|endMs" lines in display order.
 *  Layers missing from the lines are deleted; unknown uids are ignored. */
void bridge_timeline_edit(App& app, const std::string& payload);
/** Runs a timeline action on the layer with `uid`: "duplicate" or "split". */
void bridge_timeline_op(App& app, const std::string& op, long long uid);

}  // namespace ui
}  // namespace ms
