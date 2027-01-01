package com.motionstudio.app.nativeui

import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import app.absentmotion.editor.EditorState
import app.absentmotion.editor.TimelineBridge
import app.absentmotion.editor.TimelineHost
import app.absentmotion.i18n.AppText
import app.absentmotion.model.Scene
import app.absentmotion.model.XmlNode
import app.absentmotion.ui.editor.Timeline

/**
 * Connects AbsentMotion's Compose timeline (:absenttimeline) to Motion Studio.
 *
 * Native C++ pushes the state text (dock rect, fps, playhead, selection and the
 * layers). The timeline renders it as an AbsentMotion Scene. Edits in the
 * timeline (rename, move, trim, reorder, delete) go back as a layer list;
 * select, seek, play, duplicate and split go back as commands.
 */
class TimelineController(private val context: Context) : TimelineHost {

    val state = EditorState()

    /** Called with the dock rect in pixels (left, top, width, height) and visibility. */
    var onLayout: ((visible: Boolean, dock: IntArray) -> Unit)? = null

    data class TlLayer(
        val id: Long,
        val kind: String,
        val name: String,
        val start: Int,
        val end: Int,
        val keys: List<Int>,
        val tag: String,
    )

    init {
        AppText.install(context)
        TimelineBridge.host = this
    }

    /** State text from the native shell (see shell_timeline_state in ui_shell.cpp). */
    fun onState(text: String) {
        var visible = false
        var dock = IntArray(4)
        var fps = 30
        var total = 0
        var frame = 0
        var playing = false
        var selected: Long? = null
        val list = ArrayList<TlLayer>()
        for (line in text.lineSequence()) {
            val eq = line.indexOf('=')
            if (eq <= 0) continue
            val key = line.substring(0, eq)
            val value = line.substring(eq + 1)
            when (key) {
                "visible" -> visible = value == "1"
                "dock" -> {
                    val p = value.split(';')
                    if (p.size == 4) dock = IntArray(4) { p[it].toIntOrNull() ?: 0 }
                }
                "fps" -> fps = value.toIntOrNull()?.coerceAtLeast(1) ?: 30
                "total" -> total = value.toIntOrNull()?.coerceAtLeast(0) ?: 0
                "frame" -> frame = value.toIntOrNull()?.coerceAtLeast(0) ?: 0
                "playing" -> playing = value == "1"
                "selected" -> selected = value.toLongOrNull()?.takeIf { it != 0L }
                "layer" -> parseLayer(value)?.let { list.add(it) }
            }
        }
        onLayout?.invoke(visible, dock)
        val scene = Scene(buildScene(fps, total, list))
        // The native side echoes every edit back. Skip the copy when nothing
        // changed, so a drag in the timeline is not disturbed every frame.
        if (scene == state.scene && frame == state.frame &&
            selected == state.selectedId && playing == state.playing
        ) return
        state.applyRemote(scene, frame, selected, playing, 0f)
        state.engine.mediaRevision.value = state.engine.mediaRevision.value + 1
    }

    private fun parseLayer(v: String): TlLayer? {
        val f = v.split('|')
        if (f.size < 5) return null
        val id = f[0].toLongOrNull() ?: return null
        if (id == 0L) return null
        val start = f[3].toIntOrNull() ?: 0
        val end = f[4].toIntOrNull() ?: start + 100
        val keys = if (f.size > 5 && f[5].isNotEmpty()) {
            f[5].split(',').mapNotNull { it.toIntOrNull() }
        } else {
            emptyList()
        }
        val tag = if (f.size > 6) f[6] else ""
        return TlLayer(id, f[1], unescape(f[2]), start, end, keys, tag)
    }

    private fun buildScene(fps: Int, total: Int, list: List<TlLayer>): XmlNode {
        val kids = list.map { l ->
            val tag = when (l.kind) {
                "audio" -> "audio"
                "shape" -> "shape"
                else -> "text"
            }
            val attrs = mutableMapOf(
                "id" to l.id.toString(),
                "label" to l.name,
                "startTime" to l.start.toString(),
                "endTime" to l.end.toString(),
            )
            if (l.tag.isNotEmpty()) attrs["tag"] = l.tag
            val span = (l.end - l.start).coerceAtLeast(1)
            val keys = l.keys.map { ms ->
                val t = (ms.toFloat() / span).coerceIn(0f, 1f)
                XmlNode("kf", mapOf("t" to t.toString(), "v" to "0"))
            }
            XmlNode(tag, attrs, keys)
        }
        return XmlNode(
            "scene",
            mapOf(
                "fps" to fps.toString(),
                "totalTime" to total.toString(),
                "width" to "1080",
                "height" to "1920",
            ),
            kids,
        )
    }

    // ---- TimelineHost: edits from the Compose timeline ----------------------

    override fun onSceneChanged(state: EditorState) {
        val lines = state.scene.layers.joinToString("\n") { l ->
            l.id.toString() + "|" + escape(l.label) + "|" + l.startTime + "|" + l.endTime
        }
        NativeUi.nativeTimelineEdit(lines)
    }

    override fun onSelect(id: Long?) {
        NativeUi.nativeTimelineSelect(id ?: 0L)
    }

    override fun onSeek(frame: Int) {
        NativeUi.nativeTimelineSeek(frame)
    }

    override fun onPlay(playing: Boolean) {
        NativeUi.nativeTimelinePlay(playing)
    }

    override fun onRequest(op: String, id: Long, arg: String) {
        NativeUi.nativeTimelineOp(op, id)
    }

    override fun onHint(text: String) {
        Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
    }

    private fun escape(s: String): String =
        s.replace("%", "%25").replace("|", "%7C").replace("\n", " ").replace("\r", " ")

    private fun unescape(s: String): String =
        s.replace("%7C", "|").replace("%25", "%")
}

/** The real AbsentMotion timeline, hosted in Motion Studio's Edit dock. */
@Composable
fun AbsentTimelinePanel(controller: TimelineController) {
    MaterialTheme {
        Box(Modifier.fillMaxSize().background(Color(0xFF141722))) {
            Timeline(controller.state, Modifier.fillMaxSize())
        }
    }
}
