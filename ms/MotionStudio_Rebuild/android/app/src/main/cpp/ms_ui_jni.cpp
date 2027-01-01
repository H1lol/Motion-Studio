// JNI glue for the native C++ phone UI (libmotionstudio_ui.so).
//
// Kotlin (NativeUiActivity) owns the SurfaceView, the soft keyboard input
// connection and the system file picker. Every JNI call runs on the UI thread
// and does the work synchronously: apply the event to the portable shell
// (ui/ui_shell.cpp), rasterise a new frame when the app needs one, show it
// through the EGL/GLES presenter (ms_ui_egl.cpp), then answer the shell's
// requests by calling the @JvmStatic callbacks on com.motionstudio.app.nativeui.NativeUi.
#include "ms_ui_egl.h"
#include "ms_ui_shell.hpp"

#include <android/log.h>
#include <android/native_window.h>
#include <android/native_window_jni.h>
#include <jni.h>
#include <string>

namespace {

const char* const kTag = "MotionStudio";
const char* const kClass = "com/motionstudio/app/nativeui/NativeUi";

ms::ui::Shell* g_shell = nullptr;
ms::ui::GlPresenter g_gl;
ANativeWindow* g_window = nullptr;
bool g_gl_ready = false;

jclass g_cls = nullptr;            // global ref to NativeUi
jmethodID g_on_pick = nullptr;     // onPickRequest(int)
jmethodID g_on_keyboard = nullptr; // onKeyboard(boolean)
jmethodID g_on_save = nullptr;     // onSaveDone(String)
jmethodID g_on_export = nullptr;   // onExportStart(String, int, int, int, int)
jmethodID g_on_timeline = nullptr; // onTimelineState(String)
bool g_keyboard_shown = false;
int g_pick_sent = 0;  // picker request the host was already told about

std::string jstr(JNIEnv* env, jstring s) {
  if (s == nullptr) return {};
  const char* c = env->GetStringUTFChars(s, nullptr);
  std::string out = c ? c : "";
  if (c) env->ReleaseStringUTFChars(s, c);
  return out;
}

/** Applies the events of one JNI call: frame, picker, keyboard, save. */
void after_event(JNIEnv* env) {
  if (g_shell == nullptr) return;
  ms::ui::Shell& s = *g_shell;

  if (ms::ui::shell_render(s) && g_gl_ready) {
    if (!g_gl.present(s.frame.data(), s.frame_w, s.frame_h))
      __android_log_print(ANDROID_LOG_WARN, kTag, "ms_ui_egl: present failed");
  }

  if (g_cls == nullptr) return;

  const int req = ms::ui::shell_pick_request(s);
  if (req != 0 && req != g_pick_sent) {
    g_pick_sent = req;
    env->CallStaticVoidMethod(g_cls, g_on_pick, static_cast<jint>(req));
  } else if (req == 0) {
    g_pick_sent = 0;
  }

  const bool want_kb = ms::ui::shell_wants_keyboard(s);
  if (want_kb != g_keyboard_shown) {
    g_keyboard_shown = want_kb;
    env->CallStaticVoidMethod(g_cls, g_on_keyboard, static_cast<jboolean>(want_kb));
  }

  std::string path;
  if (ms::ui::shell_take_save(s, &path)) {
    jstring jpath = env->NewStringUTF(path.c_str());
    if (jpath) {
      env->CallStaticVoidMethod(g_cls, g_on_save, jpath);
      env->DeleteLocalRef(jpath);
    }
  }

  ms::ui::ExportRequest er;
  if (ms::ui::shell_take_export_request(s, &er)) {
    jstring jname = env->NewStringUTF(er.name.c_str());
    if (jname) {
      env->CallStaticVoidMethod(g_cls, g_on_export, jname, static_cast<jint>(er.width),
                                static_cast<jint>(er.height), static_cast<jint>(er.fps),
                                static_cast<jint>(er.frames), static_cast<jint>(er.audio_rate),
                                static_cast<jint>(er.audio_channels),
                                static_cast<jlong>(er.audio_frames));
      env->DeleteLocalRef(jname);
    }
  }

  std::string tls;
  if (ms::ui::shell_timeline_state(s, &tls)) {
    jstring jstate = env->NewStringUTF(tls.c_str());
    if (jstate) {
      env->CallStaticVoidMethod(g_cls, g_on_timeline, jstate);
      env->DeleteLocalRef(jstate);
    }
  }

  if (env->ExceptionCheck()) {
    env->ExceptionDescribe();
    env->ExceptionClear();
  }
}

}  // namespace

extern "C" {

JNIEXPORT jboolean JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeStart(JNIEnv* env, jclass, jobject surface,
                                                        jint width, jint height, jfloat density,
                                                        jstring fonts_dir, jstring text_dir,
                                                        jstring looks_dir) {
  if (surface == nullptr) return JNI_FALSE;
  ms::ui::shell_set_asset_dirs(jstr(env, fonts_dir), jstr(env, text_dir), jstr(env, looks_dir));

  g_gl.shutdown();
  g_gl_ready = false;
  if (g_window != nullptr) {
    ANativeWindow_release(g_window);
    g_window = nullptr;
  }
  g_window = ANativeWindow_fromSurface(env, surface);
  if (g_window != nullptr) g_gl_ready = g_gl.init(g_window);
  __android_log_print(ANDROID_LOG_INFO, kTag, "native UI surface %dx%d density %.2f gl=%d",
                      static_cast<int>(width), static_cast<int>(height),
                      static_cast<double>(density), g_gl_ready ? 1 : 0);

  if (g_cls == nullptr) {
    jclass local = env->FindClass(kClass);
    if (local != nullptr) {
      g_cls = static_cast<jclass>(env->NewGlobalRef(local));
      env->DeleteLocalRef(local);
      g_on_pick = env->GetStaticMethodID(g_cls, "onPickRequest", "(I)V");
      g_on_keyboard = env->GetStaticMethodID(g_cls, "onKeyboard", "(Z)V");
      g_on_save = env->GetStaticMethodID(g_cls, "onSaveDone", "(Ljava/lang/String;)V");
      g_on_export = env->GetStaticMethodID(g_cls, "onExportStart", "(Ljava/lang/String;IIIIIIJ)V");
      g_on_timeline = env->GetStaticMethodID(g_cls, "onTimelineState", "(Ljava/lang/String;)V");
      if (env->ExceptionCheck()) env->ExceptionClear();
    }
  }
  if (g_shell == nullptr) g_shell = new ms::ui::Shell();
  if (width > 0 && height > 0) ms::ui::shell_resize(*g_shell, width, height, density);
  if (g_gl_ready && width > 0 && height > 0) g_gl.resize(width, height);
  g_pick_sent = 0;
  g_keyboard_shown = false;
  g_shell->app.needs_frame = true;
  after_event(env);
  return g_gl_ready ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeResize(JNIEnv* env, jclass, jint width,
                                                         jint height, jfloat density) {
  if (g_shell == nullptr || width <= 0 || height <= 0) return;
  ms::ui::shell_resize(*g_shell, width, height, density);
  if (g_gl_ready) g_gl.resize(width, height);
  after_event(env);
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeStop(JNIEnv* env, jclass) {
  if (env != nullptr && g_cls != nullptr && g_keyboard_shown) {
    g_keyboard_shown = false;
    env->CallStaticVoidMethod(g_cls, g_on_keyboard, static_cast<jboolean>(JNI_FALSE));
    if (env->ExceptionCheck()) env->ExceptionClear();
  }
  g_keyboard_shown = false;
  g_gl.shutdown();
  g_gl_ready = false;
  if (g_window != nullptr) {
    ANativeWindow_release(g_window);
    g_window = nullptr;
  }
  g_pick_sent = 0;
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativePointer(JNIEnv* env, jclass, jint action,
                                                          jfloat x, jfloat y) {
  if (g_shell == nullptr) return;
  if (action == 0)
    ms::ui::shell_pointer_down(*g_shell, x, y);
  else if (action == 1)
    ms::ui::shell_pointer_move(*g_shell, x, y);
  else
    ms::ui::shell_pointer_up(*g_shell, x, y);
  after_event(env);
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeText(JNIEnv* env, jclass, jstring text) {
  if (g_shell == nullptr) return;
  ms::ui::shell_text(*g_shell, jstr(env, text));
  after_event(env);
}

JNIEXPORT jboolean JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeKey(JNIEnv* env, jclass, jint key) {
  if (g_shell == nullptr) return JNI_FALSE;
  const bool handled = ms::ui::shell_key(*g_shell, key);
  after_event(env);
  return handled ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativePicked(JNIEnv* env, jclass, jstring path) {
  if (g_shell == nullptr) return JNI_FALSE;
  const bool ok = ms::ui::shell_pick_result(*g_shell, jstr(env, path));
  after_event(env);
  return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeTick(JNIEnv* env, jclass) {
  if (g_shell == nullptr) return;
  ms::ui::shell_tick(*g_shell, 1.0 / 30.0);
  after_event(env);
}

JNIEXPORT jboolean JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeAnimating(JNIEnv*, jclass) {
  if (g_shell == nullptr) return JNI_FALSE;
  return ms::ui::shell_animating(*g_shell) ? JNI_TRUE : JNI_FALSE;
}

// Renders one export frame into the direct ByteBuffer the encoder thread gave
// us: RGBA8, width * height * 4 bytes. Returns 0 ok, 1 error, 2 cancelled.
JNIEXPORT jint JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeExportFrame(JNIEnv* env, jclass,
                                                              jint frame, jobject buffer) {
  if (g_shell == nullptr || buffer == nullptr) return 1;
  void* ptr = env->GetDirectBufferAddress(buffer);
  const jlong cap = env->GetDirectBufferCapacity(buffer);
  if (ptr == nullptr || cap <= 0) return 1;
  return static_cast<jint>(ms::ui::shell_export_frame(
      *g_shell, static_cast<int>(frame), ptr, static_cast<size_t>(cap)));
}

// Fills one chunk of the export audio mix into the direct ByteBuffer the
// encoder thread gave us: int16 little-endian stereo. Returns 0 ok, 1 error,
// 2 cancelled.
JNIEXPORT jint JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeExportAudio(JNIEnv* env, jclass,
                                                              jlong start, jint frames,
                                                              jobject buffer) {
  if (g_shell == nullptr || buffer == nullptr) return 1;
  void* ptr = env->GetDirectBufferAddress(buffer);
  const jlong cap = env->GetDirectBufferCapacity(buffer);
  if (ptr == nullptr || cap <= 0) return 1;
  return static_cast<jint>(ms::ui::shell_export_audio(
      *g_shell, static_cast<long long>(start), static_cast<int>(frames), ptr,
      static_cast<size_t>(cap)));
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeExportStatus(JNIEnv* env, jclass, jint done,
                                                               jboolean finished, jint result,
                                                               jstring path, jstring message) {
  if (g_shell == nullptr) return;
  ms::ui::shell_export_status(*g_shell, static_cast<int>(done), finished == JNI_TRUE,
                              static_cast<int>(result), jstr(env, path), jstr(env, message));
  after_event(env);
}


// ---- Kotlin Compose timeline bridge commands --------------------------------

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeTimelineSeek(JNIEnv* env, jclass, jint frame) {
  if (g_shell == nullptr) return;
  ms::ui::shell_timeline_seek(*g_shell, static_cast<int>(frame));
  after_event(env);
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeTimelineSelect(JNIEnv* env, jclass, jlong uid) {
  if (g_shell == nullptr) return;
  ms::ui::shell_timeline_select(*g_shell, static_cast<long long>(uid));
  after_event(env);
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeTimelinePlay(JNIEnv* env, jclass,
                                                               jboolean playing) {
  if (g_shell == nullptr) return;
  ms::ui::shell_timeline_play(*g_shell, playing == JNI_TRUE);
  after_event(env);
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeTimelineEdit(JNIEnv* env, jclass, jstring payload) {
  if (g_shell == nullptr) return;
  ms::ui::shell_timeline_edit(*g_shell, jstr(env, payload));
  after_event(env);
}

JNIEXPORT void JNICALL
Java_com_motionstudio_app_nativeui_NativeUi_nativeTimelineOp(JNIEnv* env, jclass, jstring op,
                                                             jlong uid) {
  if (g_shell == nullptr) return;
  ms::ui::shell_timeline_op(*g_shell, jstr(env, op), static_cast<long long>(uid));
  after_event(env);
}

}  // extern "C"
