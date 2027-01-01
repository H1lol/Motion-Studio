package com.motionstudio.app.nativeui

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.text.InputType
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import java.io.File
import java.util.concurrent.Executors

/**
 * The native C++ phone UI screen.
 *
 * A SurfaceView shows the frame the C++ shell renders through EGL / OpenGL ES
 * (`libmotionstudio_ui.so`). This activity is the thin Android glue the
 * portable core cannot do by itself:
 *  - touch events -> nativePointer (pixels of the surface)
 *  - soft / hardware keyboard text -> nativeText / nativeKey through an
 *    InputConnection, so composing text (swipe typing, autocorrect) works
 *  - the system file picker -> nativePicked with a plain file path: a picked
 *    document is copied into app storage, and a picked save destination gets a
 *    temp path that is copied back into the document after the native save
 */
@Suppress("DEPRECATION")
class NativeUiActivity : Activity(), NativeUi.Host {

    private lateinit var container: FrameLayout
    private lateinit var view: NativeUiSurfaceView
    private lateinit var timeline: TimelineController
    private lateinit var timelineView: ComposeView
    private val handler = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private var tickPosted = false
    private var dirs: NativeUiDirs.Dirs? = null

    // Save hand-back: the picked document URI and the temp file native writes.
    private var saveUri: Uri? = null
    private var saveTempPath: String? = null

    private val ticker = object : Runnable {
        override fun run() {
            tickPosted = false
            if (!NativeUi.available) return
            // Forward export progress / the finished result to the native UI.
            val res = NativeUiExporter.takeResult()
            if (res != null) {
                NativeUi.nativeExportStatus(res.done, true, res.code, res.path, res.message)
            } else if (NativeUiExporter.active) {
                NativeUi.nativeExportStatus(NativeUiExporter.doneFrames, false, 0, "", "")
            }
            NativeUi.nativeTick()
            if (NativeUi.nativeAnimating()) scheduleTick()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        NativeUi.host = this
        container = FrameLayout(this)
        container.setBackgroundColor(0xFF0B0D13.toInt())
        view = NativeUiSurfaceView(this)
        view.onHardwareKey = {
            if (NativeUi.available) scheduleTick()
        }
        view.layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        container.addView(view)
        // Android 15 draws apps edge to edge. Pad the container by the system
        // bars and the cutout so the top bar and the bottom dock stay reachable.
        container.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout(),
                )
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(
                    insets.systemWindowInsetLeft,
                    insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,
                    insets.systemWindowInsetBottom,
                )
            }
            insets
        }
        // The AbsentMotion Compose timeline sits over the native Edit dock.
        timeline = TimelineController(this)
        timelineView = ComposeView(this).apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindowOrReleasedFromPool)
            setContent { AbsentTimelinePanel(timeline) }
            visibility = View.GONE
        }
        container.addView(timelineView, FrameLayout.LayoutParams(0, 0))
        timeline.onLayout = { visible, dock ->
            if (!visible || dock[2] <= 0 || dock[3] <= 0) {
                if (timelineView.visibility != View.GONE) timelineView.visibility = View.GONE
            } else {
                val lp = timelineView.layoutParams as FrameLayout.LayoutParams
                if (lp.width != dock[2] || lp.height != dock[3] ||
                    lp.leftMargin != dock[0] || lp.topMargin != dock[1]
                ) {
                    lp.width = dock[2]
                    lp.height = dock[3]
                    lp.leftMargin = dock[0]
                    lp.topMargin = dock[1]
                    timelineView.layoutParams = lp
                }
                if (timelineView.visibility != View.VISIBLE) timelineView.visibility = View.VISIBLE
            }
        }
        view.setOnTouchListener { _, ev -> onTouch(ev) }
        view.isFocusable = true
        view.isFocusableInTouchMode = true
        view.holder.addCallback(object : SurfaceHolder.Callback {
            override fun surfaceCreated(holder: SurfaceHolder) {
                if (!NativeUi.available) return
                val d = dirs ?: NativeUiDirs.ensure(this@NativeUiActivity).also { dirs = it }
                val density = resources.displayMetrics.density
                NativeUi.nativeStart(
                    holder.surface,
                    view.width.coerceAtLeast(1),
                    view.height.coerceAtLeast(1),
                    density,
                    d.uiFonts,
                    d.textFonts,
                    d.looks,
                )
                scheduleTick()
            }

            override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
                if (!NativeUi.available) return
                NativeUi.nativeResize(width, height, resources.displayMetrics.density)
                scheduleTick()
            }

            override fun surfaceDestroyed(holder: SurfaceHolder) {
                handler.removeCallbacks(ticker)
                tickPosted = false
                if (NativeUi.available) NativeUi.nativeStop()
            }
        })
        setContentView(container)
    }

    override fun onStop() {
        super.onStop()
        handler.removeCallbacks(ticker)
        tickPosted = false
    }

    override fun onDestroy() {
        handler.removeCallbacks(ticker)
        tickPosted = false
        NativeUiExporter.cancel()
        NativeUi.host = null
        io.shutdownNow()
        super.onDestroy()
    }

    private fun scheduleTick() {
        if (tickPosted || !NativeUi.available || isFinishing) return
        tickPosted = true
        handler.postDelayed(ticker, TICK_MS)
    }

    private fun onTouch(ev: MotionEvent): Boolean {
        if (!NativeUi.available) return true
        val x = ev.x
        val y = ev.y
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                view.requestFocus()
                NativeUi.nativePointer(0, x, y)
            }
            MotionEvent.ACTION_MOVE -> NativeUi.nativePointer(1, x, y)
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> NativeUi.nativePointer(2, x, y)
            else -> return true
        }
        scheduleTick()
        return true
    }

    override fun onBackPressed() {
        if (NativeUi.available && NativeUi.nativeKey(KEY_ESCAPE)) {
            scheduleTick()
            return
        }
        super.onBackPressed()
    }

    // ---- NativeUi.Host: requests from the native shell ---------------------

    override fun onPickRequest(kind: Int) {
        if (kind == KIND_SAVE) startSavePicker() else startOpenPicker()
    }

    override fun onKeyboard(show: Boolean) {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager ?: return
        if (show) {
            view.requestFocus()
            imm.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
        } else {
            imm.hideSoftInputFromWindow(view.windowToken, 0)
        }
    }

    override fun onExportStart(
        name: String,
        width: Int,
        height: Int,
        fps: Int,
        frames: Int,
        audioRate: Int,
        audioChannels: Int,
        audioFrames: Long,
    ) {
        NativeUiExporter.start(
            this, name, width, height, fps, frames, audioRate, audioChannels, audioFrames,
        )
        scheduleTick()
    }

    override fun onTimelineState(state: String) {
        timeline.onState(state)
    }

    override fun onSaveDone(path: String) {
        val uri = saveUri ?: return
        if (path != saveTempPath) return
        // Copy the file native just wrote into the document the user picked.
        io.execute {
            val ok = copyToUri(uri, File(path))
            if (!ok) Log.w("MotionStudio", "could not write the picked document")
        }
    }

    // ---- System file picker ------------------------------------------------

    private fun startOpenPicker() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        try {
            startActivityForResult(intent, REQ_OPEN)
        } catch (t: Throwable) {
            Log.e("MotionStudio", "file picker failed to open", t)
            if (NativeUi.available) NativeUi.nativePicked("")
            scheduleTick()
        }
    }

    private fun startSavePicker() {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/json"
            putExtra(Intent.EXTRA_TITLE, saveTempPath?.let { File(it).name } ?: "project.msproj")
        }
        try {
            startActivityForResult(intent, REQ_SAVE)
        } catch (t: Throwable) {
            Log.e("MotionStudio", "save picker failed to open", t)
            if (NativeUi.available) NativeUi.nativePicked("")
            scheduleTick()
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_OPEN && requestCode != REQ_SAVE) return
        val uri: Uri? = if (resultCode == RESULT_OK) data?.data else null
        if (uri == null) {
            if (NativeUi.available) NativeUi.nativePicked("")
            scheduleTick()
            return
        }
        if (requestCode == REQ_SAVE) {
            // Native saves to a temp file; onSaveDone copies it to this URI.
            val name = safeName(displayName(uri) ?: "project.msproj")
            val dir = File(cacheDir, "save_out").apply { mkdirs() }
            val tmp = File(dir, name)
            if (tmp.exists()) tmp.delete()
            saveUri = uri
            saveTempPath = tmp.absolutePath
            if (NativeUi.available) NativeUi.nativePicked(tmp.absolutePath)
            scheduleTick()
            return
        }
        // Open / import: copy the document into app storage first, so the C++
        // side receives a plain file path it can read.
        io.execute {
            val dst = copyToStorage(uri)
            handler.post {
                if (NativeUi.available) NativeUi.nativePicked(dst?.absolutePath ?: "")
                scheduleTick()
            }
        }
    }

    private fun copyToStorage(uri: Uri): File? {
        val name = safeName(displayName(uri) ?: "file")
        val dir = File(filesDir, "picked").apply { mkdirs() }
        val dst = File(dir, name)
        return try {
            contentResolver.openInputStream(uri)?.use { input ->
                dst.outputStream().use { out -> input.copyTo(out) }
            }
            dst
        } catch (t: Throwable) {
            Log.e("MotionStudio", "cannot read the picked document", t)
            null
        }
    }

    private fun copyToUri(uri: Uri, file: File): Boolean {
        return try {
            contentResolver.openOutputStream(uri, "wt")?.use { out ->
                file.inputStream().use { input -> input.copyTo(out) }
                out.flush()
            } != null
        } catch (t: Throwable) {
            Log.e("MotionStudio", "cannot write the picked document", t)
            false
        }
    }

    private fun displayName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst() && !c.isNull(0)) c.getString(0) else null
            }
        } catch (t: Throwable) {
            null
        }
    }

    private fun safeName(raw: String): String {
        val base = raw.substringAfterLast('/').substringAfterLast('\\')
        val kept = base.map { ch ->
            if (ch.isLetterOrDigit() || ch == '.' || ch == '_' || ch == '-' || ch == ' ') ch else '_'
        }.joinToString("").trim().trimStart('.')
        val name = kept.ifEmpty { "project" }.take(80)
        return name
    }

    companion object {
        private const val TICK_MS = 33L
        private const val REQ_OPEN = 0x4E01
        private const val REQ_SAVE = 0x4E02
        private const val KIND_OPEN = 1
        private const val KIND_IMPORT = 2
        private const val KIND_SAVE = 3
        private const val KEY_BACKSPACE = 0
        private const val KEY_ENTER = 1
        private const val KEY_ESCAPE = 2
    }
}

/**
 * SurfaceView with a text editor personality: Android's input method service
 * asks it for an InputConnection, which turns soft-keyboard text into
 * nativeText / nativeKey calls on the C++ UI.
 */
private class NativeUiSurfaceView(context: Context) : SurfaceView(context) {
    var onHardwareKey: (() -> Unit)? = null

    override fun onCheckIsTextEditor(): Boolean = true

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection {
        outAttrs.inputType = InputType.TYPE_CLASS_TEXT or
            InputType.TYPE_TEXT_FLAG_MULTI_LINE or
            InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        outAttrs.imeOptions = EditorInfo.IME_ACTION_NONE or
            EditorInfo.IME_FLAG_NO_FULLSCREEN or
            EditorInfo.IME_FLAG_NO_EXTRACT_UI
        return NativeInputConnection(this)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (!NativeUi.available) return super.onKeyDown(keyCode, event)
        when (keyCode) {
            KeyEvent.KEYCODE_DEL, KeyEvent.KEYCODE_FORWARD_DEL -> {
                NativeUi.nativeKey(0)
                onHardwareKey?.invoke()
                return true
            }
            KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                NativeUi.nativeKey(1)
                onHardwareKey?.invoke()
                return true
            }
            KeyEvent.KEYCODE_ESCAPE -> {
                NativeUi.nativeKey(2)
                onHardwareKey?.invoke()
                return true
            }
        }
        val uc = event.unicodeChar
        if (uc != 0 && !event.isCtrlPressed && !event.isAltPressed) {
            NativeUi.nativeText(String(Character.toChars(uc)))
            onHardwareKey?.invoke()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }
}

/**
 * InputConnection for the native UI: committed text goes straight to the App,
 * and composing text (swipe typing) is shown live and rolled back with
 * backspaces before the next composing or committed text replaces it.
 */
private class NativeInputConnection(target: View) : BaseInputConnection(target, true) {
    private var composing = 0

    private fun backspace(n: Int) {
        for (i in 0 until n) NativeUi.nativeKey(0)
    }

    override fun setComposingText(text: CharSequence?, newCursorPosition: Int): Boolean {
        val t = text?.toString() ?: ""
        backspace(composing)
        composing = 0
        if (t.isNotEmpty()) {
            NativeUi.nativeText(t)
            composing = t.codePointCount(0, t.length)
        }
        return true
    }

    override fun commitText(text: CharSequence?, newCursorPosition: Int): Boolean {
        val t = text?.toString() ?: ""
        backspace(composing)
        composing = 0
        if (t.isNotEmpty()) NativeUi.nativeText(t)
        return true
    }

    override fun finishComposingText(): Boolean {
        composing = 0
        return true
    }

    override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
        // Backspace while composing: the keyboard follows up with
        // setComposingText for the shorter text, so the count stays in step.
        val n = beforeLength.coerceAtLeast(0)
        backspace(n)
        composing = (composing - n).coerceAtLeast(0)
        return true
    }

    override fun sendKeyEvent(event: KeyEvent?): Boolean {
        if (event == null) return true
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DEL, KeyEvent.KEYCODE_FORWARD_DEL -> {
                    composing = 0
                    NativeUi.nativeKey(0)
                    return true
                }
                KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
                    NativeUi.nativeKey(1)
                    return true
                }
                KeyEvent.KEYCODE_ESCAPE -> {
                    NativeUi.nativeKey(2)
                    return true
                }
                else -> {
                    val uc = event.unicodeChar
                    if (uc != 0 && !event.isCtrlPressed && !event.isAltPressed) {
                        NativeUi.nativeText(String(Character.toChars(uc)))
                        return true
                    }
                }
            }
        }
        // No editable buffer behind this connection: nothing else to forward.
        return true
    }
}
