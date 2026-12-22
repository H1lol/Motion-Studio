#pragma once
/**
 * EGL + OpenGL ES 2.0 presenter for the native C++ phone UI.
 *
 * The portable shell (ui/ui_shell.cpp) rasterises the App's draw list into an
 * RGBA8 frame. This class owns the EGL display / context / window surface of
 * the Android SurfaceView, uploads that frame as one texture and draws it as a
 * full-view textured quad, flipped so frame row 0 is the top of the screen.
 */
struct ANativeWindow;

namespace ms {
namespace ui {

class GlPresenter {
 public:
  ~GlPresenter() { shutdown(); }

  /** Binds an EGL display, GLES 2 context and window surface to `window`. */
  bool init(ANativeWindow* window);
  /** Drawing-buffer size in pixels (the SurfaceView size). */
  void resize(int w_px, int h_px);
  /** Uploads one RGBA8 frame (top row first) and shows it on the surface. */
  bool present(const unsigned char* rgba, int w, int h);
  void shutdown();
  bool ready() const { return context_ != nullptr; }

 private:
  void* display_ = nullptr;  // EGLDisplay
  void* surface_ = nullptr;  // EGLSurface
  void* context_ = nullptr;  // EGLContext
  unsigned program_ = 0;
  unsigned texture_ = 0;
  int tex_w_ = 0, tex_h_ = 0;
  int view_w_ = 0, view_h_ = 0;
  int u_tex_ = -1, a_pos_ = -1, a_uv_ = -1;
};

}  // namespace ui
}  // namespace ms
