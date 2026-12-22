#include "ms_ui_egl.h"
#include <EGL/egl.h>
#include <GLES2/gl2.h>
#include <android/native_window.h>
#include <cstdio>

namespace ms {
namespace ui {
namespace {

const char* const kVertexSrc =
    "attribute vec2 a_pos;\n"
    "attribute vec2 a_uv;\n"
    "varying vec2 v_uv;\n"
    "void main() {\n"
    "  v_uv = a_uv;\n"
    "  gl_Position = vec4(a_pos, 0.0, 1.0);\n"
    "}\n";

const char* const kFragmentSrc =
    "precision mediump float;\n"
    "varying vec2 v_uv;\n"
    "uniform sampler2D u_tex;\n"
    "void main() {\n"
    "  gl_FragColor = texture2D(u_tex, v_uv);\n"
    "}\n";

GLuint compile_shader(GLenum type, const char* src) {
  const GLuint s = glCreateShader(type);
  if (!s) return 0;
  glShaderSource(s, 1, &src, nullptr);
  glCompileShader(s);
  GLint ok = 0;
  glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
  if (!ok) {
    char log[256] = {0};
    GLsizei n = 0;
    glGetShaderInfoLog(s, static_cast<GLsizei>(sizeof(log) - 1), &n, log);
    std::fprintf(stderr, "ms_ui_egl: shader compile failed: %.*s\n", static_cast<int>(n), log);
    glDeleteShader(s);
    return 0;
  }
  return s;
}

}  // namespace

void GlPresenter::shutdown() {
  if (display_ != nullptr) {
    const EGLDisplay dpy = static_cast<EGLDisplay>(display_);
    eglMakeCurrent(dpy, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    if (texture_) glDeleteTextures(1, &texture_);
    if (program_) glDeleteProgram(program_);
    if (context_ != nullptr) eglDestroyContext(dpy, static_cast<EGLContext>(context_));
    if (surface_ != nullptr) eglDestroySurface(dpy, static_cast<EGLSurface>(surface_));
    eglTerminate(dpy);
  }
  display_ = nullptr;
  surface_ = nullptr;
  context_ = nullptr;
  program_ = 0;
  texture_ = 0;
  tex_w_ = tex_h_ = view_w_ = view_h_ = 0;
  u_tex_ = a_pos_ = a_uv_ = -1;
}

bool GlPresenter::init(ANativeWindow* window) {
  shutdown();
  if (window == nullptr) return false;
  const EGLDisplay dpy = eglGetDisplay(EGL_DEFAULT_DISPLAY);
  if (dpy == EGL_NO_DISPLAY) return false;
  EGLint major = 0, minor = 0;
  if (!eglInitialize(dpy, &major, &minor)) return false;

  const EGLint cfg_attribs[] = {EGL_RENDERABLE_TYPE, EGL_OPENGL_ES2_BIT,
                                EGL_SURFACE_TYPE, EGL_WINDOW_BIT,
                                EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8,
                                EGL_ALPHA_SIZE, 8, EGL_NONE};
  EGLConfig cfg = nullptr;
  EGLint count = 0;
  if (!eglChooseConfig(dpy, cfg_attribs, &cfg, 1, &count) || count < 1) {
    eglTerminate(dpy);
    return false;
  }
  const EGLSurface surf = eglCreateWindowSurface(dpy, cfg, window, nullptr);
  if (surf == EGL_NO_SURFACE) {
    eglTerminate(dpy);
    return false;
  }
  const EGLint ctx_attribs[] = {EGL_CONTEXT_CLIENT_VERSION, 2, EGL_NONE};
  const EGLContext ctx = eglCreateContext(dpy, cfg, EGL_NO_CONTEXT, ctx_attribs);
  if (ctx == EGL_NO_CONTEXT || !eglMakeCurrent(dpy, surf, surf, ctx)) {
    if (ctx != EGL_NO_CONTEXT) eglDestroyContext(dpy, ctx);
    eglDestroySurface(dpy, surf);
    eglTerminate(dpy);
    return false;
  }
  display_ = dpy;
  surface_ = surf;
  context_ = ctx;

  const GLuint vs = compile_shader(GL_VERTEX_SHADER, kVertexSrc);
  const GLuint fs = compile_shader(GL_FRAGMENT_SHADER, kFragmentSrc);
  if (!vs || !fs) {
    if (vs) glDeleteShader(vs);
    if (fs) glDeleteShader(fs);
    shutdown();
    return false;
  }
  program_ = glCreateProgram();
  glAttachShader(program_, vs);
  glAttachShader(program_, fs);
  glLinkProgram(program_);
  glDeleteShader(vs);
  glDeleteShader(fs);
  GLint linked = 0;
  glGetProgramiv(program_, GL_LINK_STATUS, &linked);
  if (!linked) {
    std::fprintf(stderr, "ms_ui_egl: program link failed\n");
    shutdown();
    return false;
  }
  a_pos_ = glGetAttribLocation(program_, "a_pos");
  a_uv_ = glGetAttribLocation(program_, "a_uv");
  u_tex_ = glGetUniformLocation(program_, "u_tex");
  if (a_pos_ < 0 || a_uv_ < 0 || u_tex_ < 0) {
    shutdown();
    return false;
  }
  glGenTextures(1, &texture_);
  glBindTexture(GL_TEXTURE_2D, texture_);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  eglSwapInterval(dpy, 1);
  view_w_ = ANativeWindow_getWidth(window);
  view_h_ = ANativeWindow_getHeight(window);
  return true;
}

void GlPresenter::resize(int w_px, int h_px) {
  if (w_px > 0 && h_px > 0) {
    view_w_ = w_px;
    view_h_ = h_px;
  }
}

bool GlPresenter::present(const unsigned char* rgba, int w, int h) {
  if (context_ == nullptr || rgba == nullptr || w <= 0 || h <= 0) return false;
  if (view_w_ <= 0 || view_h_ <= 0) return false;
  const EGLDisplay dpy = static_cast<EGLDisplay>(display_);
  glViewport(0, 0, view_w_, view_h_);
  glClearColor(0.043f, 0.051f, 0.075f, 1.f);
  glClear(GL_COLOR_BUFFER_BIT);
  glUseProgram(program_);
  glActiveTexture(GL_TEXTURE0);
  glBindTexture(GL_TEXTURE_2D, texture_);
  glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
  if (w != tex_w_ || h != tex_h_) {
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, rgba);
    tex_w_ = w;
    tex_h_ = h;
  } else {
    glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, w, h, GL_RGBA, GL_UNSIGNED_BYTE, rgba);
  }
  glUniform1i(u_tex_, 0);
  // Frame row 0 is the top row and texture v = 0 is the first uploaded row, so
  // v = 0 maps to clip-space y = +1 (the top of the screen).
  static const GLfloat kQuad[] = {
      -1.f, 1.f,  0.f, 0.f,  // top-left     -> (u 0, v 0)
      1.f,  1.f,  1.f, 0.f,  // top-right    -> (u 1, v 0)
      -1.f, -1.f, 0.f, 1.f,  // bottom-left  -> (u 0, v 1)
      1.f,  -1.f, 1.f, 1.f}; // bottom-right -> (u 1, v 1)
  glEnableVertexAttribArray(static_cast<GLuint>(a_pos_));
  glEnableVertexAttribArray(static_cast<GLuint>(a_uv_));
  glVertexAttribPointer(static_cast<GLuint>(a_pos_), 2, GL_FLOAT, GL_FALSE,
                        4 * sizeof(GLfloat), kQuad);
  glVertexAttribPointer(static_cast<GLuint>(a_uv_), 2, GL_FLOAT, GL_FALSE,
                        4 * sizeof(GLfloat), kQuad + 2);
  glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
  glDisableVertexAttribArray(static_cast<GLuint>(a_pos_));
  glDisableVertexAttribArray(static_cast<GLuint>(a_uv_));
  return eglSwapBuffers(dpy, static_cast<EGLSurface>(surface_)) == EGL_TRUE;
}

}  // namespace ui
}  // namespace ms
