#pragma once
/**
 * Host shell for the native C++ phone UI (Android shell step).
 *
 * This is the portable part of the Android host. It owns one App, turns
 * surface pixel input into dp input, rasterises the App's draw list into an
 * RGBA8 frame at the surface's pixel size, runs the playback timer and routes
 * picked file paths into open / import / save.
 *
 * The Android side (android/app/src/main/cpp/ms_ui_jni.cpp + ms_ui_egl.cpp)
 * feeds it touch, keyboard text and picker results, and shows `frame` on the
 * screen through EGL / OpenGL ES. The desktop tests drive the same code.
 */
#include "ms_ui.hpp"
#include <string>

namespace ms {
namespace ui {

/** Largest number of pixels one frame may rasterise. A denser screen gets a
 *  slightly smaller frame that OpenGL ES scales back up, so a tap never waits
 *  for a multi-megapixel CPU raster. */
constexpr int kShellMaxPixels = 1000000;

struct Shell {
  App app;

  // View geometry: surface size in pixels and display density (dp -> px).
  int view_w = 0, view_h = 0;   // surface pixels
  float density = 1.f;          // device density (dp -> pixels)
  float dp_w = 0.f, dp_h = 0.f; // logical view size in dp

  // Last rendered frame: RGBA8, frame_w x frame_h pixels, top row first.
  ImageBuffer frame;
  float render_scale = 1.f;     // frame pixels per dp
  int frame_w = 0, frame_h = 0;
  bool rendered = false;        // a frame exists and can be shown
  DrawList list;                // draw list of the last layout (dp)
  std::string timeline_sent;    // last timeline state text given to the host
};

/** One video export job the host encoder must run. */
struct ExportRequest {
  std::string name;  // project title (output file name)
  int width = 0, height = 0, fps = 30, frames = 0;
  // Mixed audio track for the MP4: 48 kHz stereo int16 PCM. audio_frames is the
  // number of sample frames per channel (0 = the project has no audible audio
  // layers, so the host writes no audio track).
  int audio_rate = 0, audio_channels = 0;
  long long audio_frames = 0;
};

/** UI fonts folder, engine text fonts folder and Look LUT folder. */
void shell_set_asset_dirs(const std::string& ui_fonts, const std::string& text_fonts,
                          const std::string& looks);

/** Sets the surface size in pixels and the display density (dp -> px). The
 *  raster scale is the density, capped so one frame stays within
 *  kShellMaxPixels and never below 1 pixel per dp. */
void shell_resize(Shell& s, int w_px, int h_px, float density);

/** Touch input in surface pixels (origin at the top-left corner). */
bool shell_pointer_down(Shell& s, float x_px, float y_px);
bool shell_pointer_move(Shell& s, float x_px, float y_px);
bool shell_pointer_up(Shell& s, float x_px, float y_px);

/** Text typed by the soft or hardware keyboard (UTF-8). "\n" is Enter. */
void shell_text(Shell& s, const std::string& utf8);
/** Keys without text: 0 = backspace, 1 = enter, 2 = escape / back.
 *  Returns true when the app handled the key (false = the host may close). */
bool shell_key(Shell& s, int key);

/** One timer step (seconds). Returns true while the app still wants ticks. */
bool shell_tick(Shell& s, double dt_seconds);
/** True while playback runs or a long press is being timed. */
bool shell_animating(const Shell& s);

/** Rasterises the UI into `s.frame` when the app needs a new frame.
 *  Returns true when a new frame is ready for presentation. */
bool shell_render(Shell& s);

/** File picker result (empty path = cancelled). Opens or imports the file, or
 *  saves to it, following `app.pick_request`. */
bool shell_pick_result(Shell& s, const std::string& path);
/** Saves the open project to a picked path. */
bool shell_save_file(Shell& s, const std::string& path);
/** Pending picker request (Pick as int: 0 none, 1 open, 2 import, 3 save). */
int shell_pick_request(const Shell& s);
/** Takes the path written by the last save (false when no save completed). */
bool shell_take_save(Shell& s, std::string* path);
/** True while the app has a focused text field and wants the soft keyboard. */
bool shell_wants_keyboard(const Shell& s);

/** Takes the pending video export job (once per start). */
bool shell_take_export_request(Shell& s, ExportRequest* req);
/** Renders export frame `frame` as RGBA8 into `rgba` (export_w * export_h * 4
 *  bytes). May be called from the encoder thread. Returns 0 ok, 1 error,
 *  2 cancelled (the job was stopped from the UI). */
int shell_export_frame(Shell& s, int frame, void* rgba, size_t bytes);
/** Fills `pcm` with the mixed audio of export sample frames [start, start +
 *  frames): int16 little-endian, interleaved stereo at req.audio_rate. May be
 *  called from the encoder thread. Returns 0 ok, 1 error, 2 cancelled. */
int shell_export_audio(Shell& s, long long start, int frames, void* pcm, size_t bytes);
/** Reports encoder progress from the UI thread. With `finished` true the job
 *  ends: `result` 0 saved (`path`, `message`), 1 failed, 2 cancelled. */
void shell_export_status(Shell& s, int done_frames, bool finished, int result,
                         const std::string& path, const std::string& message);

/** Timeline state text for the Kotlin Compose timeline ("\n"-separated
 *  key=value lines). Returns true and fills `out` when the state changed since
 *  the last call (dock rect in pixels, visibility, fps, duration, playhead,
 *  playing, selection, layers). */
bool shell_timeline_state(Shell& s, std::string* out);
/** Timeline commands from the Kotlin Compose timeline. */
void shell_timeline_seek(Shell& s, int frame);
void shell_timeline_select(Shell& s, long long uid);
void shell_timeline_play(Shell& s, bool playing);
void shell_timeline_edit(Shell& s, const std::string& payload);
void shell_timeline_op(Shell& s, const std::string& op, long long uid);

/** Scales every draw command of `in` by `s` (dp -> pixels) into `out`. */
void scale_draw_list(const DrawList& in, float s, DrawList& out);

}  // namespace ui
}  // namespace ms
