package com.motionstudio.app.nativeui

import android.util.Log
import android.view.Surface
import java.nio.ByteBuffer

/**
 * JNI binding to `libmotionstudio_ui.so`: the native C++ phone UI.
 *
 * The portable shell (native/cpp/ui/ui_shell.cpp) owns the App, lays it out and
 * rasterises the frame; the EGL/GLES presenter (native/cpp/ms_ui_egl.cpp) shows
 * that frame on the Surface; ms_ui_jni.cpp connects both to this class.
 *
 * Every native call runs on the UI thread inside the JNI call (touch, text,
 * timer tick). Native code calls the @JvmStatic callbacks below back on the
 * same thread to ask for the system file picker, to hand a saved project to the
 * picked document, or to show / hide the soft keyboard.
 */
object NativeUi {

    /** False when `libmotionstudio_ui.so` could not be loaded. */
    val available: Boolean = try {
        System.loadLibrary("motionstudio_ui")
        true
    } catch (t: Throwable) {
        Log.e("MotionStudio", "native UI library failed to load", t)
        false
    }

    /** Set by the activity while it is alive. */
    @Volatile
    var host: Host? = null

    /** Android side of the requests the native shell makes. */
    interface Host {
        /** kind: 1 open, 2 import, 3 save. */
        fun onPickRequest(kind: Int)
        fun onKeyboard(show: Boolean)
        fun onSaveDone(path: String)
        /** Start encoding a video: frames rendered by nativeExportFrame and
         *  mixed audio pulled by nativeExportAudio (audioFrames 0 = no track). */
        fun onExportStart(
            name: String,
            width: Int,
            height: Int,
            fps: Int,
            frames: Int,
            audioRate: Int,
            audioChannels: Int,
            audioFrames: Long,
        )
        /** Timeline state text for the Compose timeline ("\n"-separated key=value lines). */
        fun onTimelineState(state: String)
    }

    // ---- called from Kotlin (UI thread) ------------------------------------

    external fun nativeStart(
        surface: Surface,
        width: Int,
        height: Int,
        density: Float,
        fontsDir: String,
        textDir: String,
        looksDir: String,
    ): Boolean

    external fun nativeResize(width: Int, height: Int, density: Float)
    external fun nativeStop()

    /** action: 0 down, 1 move, 2 up / cancel. Pixels of the surface. */
    external fun nativePointer(action: Int, x: Float, y: Float)

    /** Typed text (UTF-8); "\n" is Enter. */
    external fun nativeText(text: String)

    /** 0 backspace, 1 enter, 2 escape / back. Returns true when the app handled it. */
    external fun nativeKey(key: Int): Boolean

    /** File picker result: a plain file path, or "" when the picker was cancelled. */
    external fun nativePicked(path: String): Boolean

    /** One timer step (playback, long-press timer, queued redraw). */
    external fun nativeTick()

    /** True while the app still needs timer ticks. */
    external fun nativeAnimating(): Boolean

    /**
     * Renders export frame `frame` as RGBA8 into the direct buffer (width *
     * height * 4 bytes). Called from the encoder thread. Returns 0 ok, 1 error,
     * 2 cancelled (the job was stopped from the UI).
     */
    external fun nativeExportFrame(frame: Int, rgba: ByteBuffer): Int

    /**
     * Fills the direct buffer with `frames` sample frames of the export audio
     * mix (int16 stereo at the request's audioRate). Called from the encoder
     * thread. Returns 0 ok, 1 error, 2 cancelled.
     */
    external fun nativeExportAudio(start: Long, frames: Int, pcm: ByteBuffer): Int

    /**
     * Export progress from the UI thread. With `finished` true the job ends:
     * result 0 saved (path, message), 1 failed, 2 cancelled.
     */
    external fun nativeExportStatus(
        done: Int,
        finished: Boolean,
        result: Int,
        path: String,
        message: String,
    )

    /** Compose timeline commands: seek to frame, select layer uid (0 = none). */
    external fun nativeTimelineSeek(frame: Int)
    external fun nativeTimelineSelect(uid: Long)

    /** Compose timeline: start / stop playback. */
    external fun nativeTimelinePlay(playing: Boolean)

    /** Compose timeline edit: "uid|name|startMs|endMs" lines in display order. */
    external fun nativeTimelineEdit(payload: String)

    /** Compose timeline action on a layer uid: "duplicate" or "split". */
    external fun nativeTimelineOp(op: String, uid: Long)

    // ---- called from native (same UI thread) -------------------------------

    @JvmStatic
    fun onPickRequest(kind: Int) {
        host?.onPickRequest(kind)
    }

    @JvmStatic
    fun onKeyboard(show: Boolean) {
        host?.onKeyboard(show)
    }

    @JvmStatic
    fun onSaveDone(path: String) {
        host?.onSaveDone(path)
    }

    @JvmStatic
    fun onExportStart(
        name: String,
        width: Int,
        height: Int,
        fps: Int,
        frames: Int,
        audioRate: Int,
        audioChannels: Int,
        audioFrames: Long,
    ) {
        host?.onExportStart(name, width, height, fps, frames, audioRate, audioChannels, audioFrames)
    }

    @JvmStatic
    fun onTimelineState(state: String) {
        host?.onTimelineState(state)
    }
}
