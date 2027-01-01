package app.absentmotion.editor

import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.absentmotion.ai.trimmedClip
import app.absentmotion.ai.withClip
import app.absentmotion.i18n.AppText
import app.absentmotion.library.AppSettings
import app.absentmotion.model.KeyScope
import app.absentmotion.model.Layer
import app.absentmotion.model.Scene
import app.absentmotion.model.XmlNode

/** Host side of the timeline bridge: the Android app connects Motion Studio to the timeline. */
interface TimelineHost {
    fun onSceneChanged(state: EditorState)
    fun onSelect(id: Long?)
    fun onSeek(frame: Int)
    fun onPlay(playing: Boolean)
    fun onRequest(op: String, id: Long, arg: String)
    fun onHint(text: String)
}

object TimelineBridge {
    var host: TimelineHost? = null

    /** True while native state is copied into the timeline (no commands go back). */
    var remote: Boolean = false
}

object PointMode

enum class EditorPanel { Tools, EditText }

object MultiSelect {
    var ids by mutableStateOf<Set<Long>>(emptySet())
    var active by mutableStateOf(false)

    fun clear() {
        ids = emptySet()
        active = false
    }

    fun toggle(id: Long) {
        ids = if (id in ids) ids - id else ids + id
        active = ids.isNotEmpty()
    }
}

object PreviewCache {
    enum class Phase { Idle, Rendering }

    val revision: Long get() = 0L
    val phase: Phase get() = Phase.Idle

    /** Frame runs rendered ahead (none in the bridge). */
    fun runsFor(state: EditorState): List<IntRange> = emptyList()

    fun interaction() {}
}

class TimelineEngine {
    val mediaRevision = mutableStateOf(0L)
}

class SourcePick(val usable: Set<Long> = emptySet())

class EditorState(val lookOnly: Boolean = false) {
    var scene by mutableStateOf(Scene(XmlNode("scene")))
        private set

    var selectedId: Long? = null
        set(value) {
            if (field == value) return
            field = value
            if (!TimelineBridge.remote) TimelineBridge.host?.onSelect(value)
        }

    private var frameState by mutableIntStateOf(0)

    var frame: Int
        get() = frameState
        set(value) {
            val v = value.coerceAtLeast(0)
            if (frameState == v) return
            frameState = v
            if (!TimelineBridge.remote) TimelineBridge.host?.onSeek(v)
        }

    var atEnd by mutableStateOf(false)

    var playing: Boolean = false
        set(value) {
            if (field == value) return
            field = value
            if (!TimelineBridge.remote) TimelineBridge.host?.onPlay(value)
        }

    var timelineZoom by mutableStateOf(60f)
    var keyScope: KeyScope? = null
    var panel: EditorPanel = EditorPanel.Tools
    var revealCount by mutableIntStateOf(0)
    var sourcePick: SourcePick? = null
    var drawing: Any? = null
    var addOpen by mutableStateOf(false)
    var beatLinkOpen by mutableStateOf(false)
    var beatMarkersOpen by mutableStateOf(false)
    var midiMarkersOpen by mutableStateOf(false)
    var easingOpen by mutableStateOf(false)
    var frameGridShown by mutableStateOf(false)
    var transitionButtonDismissed by mutableStateOf(false)

    val settings = AppSettings()
    val engine = TimelineEngine()
    val projectId: String = "motionstudio"
    val project: Scene get() = scene
    val playheadFrame: Int get() = if (atEnd) frame + 1 else frame
    val inGroup: Boolean get() = false
    val groupPath: List<Long> get() = emptyList()
    val missingMedia: Set<String> get() = emptySet()

    private var gestureBase: Scene? = null
    private var gestureKey: String? = null
    private var soloId: Long? = null

    fun soloActive(id: Long): Boolean = soloId == id

    fun setSolo(id: Long) {
        soloId = if (soloId == id) null else id
        scene = Scene(scene.node) // trigger redraw
    }

    fun stepTo(target: Int) {
        if (target > scene.lastFrame) {
            frame = scene.lastFrame.coerceAtLeast(0)
            atEnd = true
        } else {
            atEnd = false
            frame = target.coerceAtLeast(0)
        }
    }

    fun enterGroup(id: Long) {}

    fun hint(@StringRes id: Int, vararg args: Any) {
        TimelineBridge.host?.onHint(AppText.get(id, *args))
    }

    fun edit(key: String = "", change: (Scene) -> Scene) {
        if (gestureKey != key) {
            gestureBase = scene
            gestureKey = key
        }
        val next = change(scene)
        if (next == scene) return
        scene = next
        revealCount++
        if (!TimelineBridge.remote) TimelineBridge.host?.onSceneChanged(this)
    }

    fun endGesture() {
        gestureBase = null
        gestureKey = null
    }

    fun cancelGesture(key: String? = null) {
        if (key == null || key == gestureKey) {
            gestureBase?.let { base ->
                scene = base
                if (!TimelineBridge.remote) TimelineBridge.host?.onSceneChanged(this)
            }
        }
        gestureBase = null
        gestureKey = null
    }

    /** Replaces the scene from the native side. */
    fun applyRemote(scene: Scene, frame: Int, selectedId: Long?, playing: Boolean, zoom: Float) {
        val was = TimelineBridge.remote
        TimelineBridge.remote = true
        try {
            this.scene = scene
            this.frameState = frame.coerceAtLeast(0)
            this.selectedId = selectedId
            if (this.playing != playing) this.playing = playing
            if (zoom > 0f) this.timelineZoom = zoom
            this.atEnd = false
        } finally {
            TimelineBridge.remote = was
        }
    }
}

// ------------------------------------------------------------- timeline ops ----

val EditorState.chosenLayers: List<Layer>
    get() {
        val ids = MultiSelect.ids + listOfNotNull(selectedId)
        return scene.layers.filter { it.id in ids }
    }

val EditorState.hasEmptyGaps: Boolean get() = false

val EditorState.canPaste: Boolean get() = false

val EditorState.canPasteStyle: Boolean get() = false

val EditorState.soloActive: Boolean get() = false

fun EditorState.toggleSolo(id: Long) = setSolo(id)

fun EditorState.deselectLayer() {
    selectedId = null
}

fun EditorState.clearSelection() {
    MultiSelect.clear()
    selectedId = null
}

fun EditorState.switchLayer(id: Long) {
    MultiSelect.clear()
    selectedId = id
}

fun EditorState.selectAll() {
    MultiSelect.ids = scene.layers.map { it.id }.toSet()
    MultiSelect.active = MultiSelect.ids.isNotEmpty()
    selectedId = null
}

fun EditorState.toggleHidden(id: Long) {
    edit { it.update(id) { layer -> layer.withHidden(!layer.hidden) } }
}

fun EditorState.setLock(ids: Set<Long>, lock: String?) {
    if (ids.isEmpty()) return
    edit { it.updateAll(ids) { layer -> layer.withLock(lock) } }
}

fun EditorState.toggleLock(id: Long) {
    setLock(setOf(id), if (scene.layer(id)?.node?.get("lock") == null) "all" else null)
}

fun EditorState.toggleBookmark() {
    edit { it.withBookmarkToggled(frame) }
}

fun EditorState.setBookmark(t: Int, name: String?, colour: String?) {
    edit { it.withBookmarkDetails(t, name, colour) }
}

fun EditorState.removeBookmark(t: Int) {
    edit { it.withBookmarkRemoved(t) }
}

fun EditorState.removeAllBookmarks() {
    edit { it.withoutBookmarks() }
}

fun EditorState.removeEmptyGaps() {}

fun EditorState.setRangeIn() {
    app.absentmotion.export.ExportMarks.inMs = scene.frameStart(frame)
}

fun EditorState.setRangeOut() {
    app.absentmotion.export.ExportMarks.outMs = scene.frameEnd(frame)
}

fun EditorState.clearRange() {
    app.absentmotion.export.ExportMarks.inMs = null
    app.absentmotion.export.ExportMarks.outMs = null
}

fun EditorState.copySelected() {}

fun EditorState.copyKeyframes() {}

fun EditorState.pasteKeyframes() {}

fun EditorState.pasteLayer() {}

fun EditorState.pasteStyleOnChosen(): String? = null

fun EditorState.renameLayer(id: Long, name: String) {
    edit { it.update(id) { layer -> layer.withLabel(name) } }
}

fun EditorState.deleteChosen() {
    val ids = MultiSelect.ids + listOfNotNull(selectedId)
    if (ids.isEmpty()) return
    edit { s -> s.withLayers(s.layers.filter { it.id !in ids }) }
    MultiSelect.clear()
    selectedId = null
}

fun EditorState.duplicateChosen() {
    val id = chosenLayers.lastOrNull()?.id ?: return
    TimelineBridge.host?.onRequest("duplicate", id, "")
}

fun EditorState.split() {
    val id = selectedId ?: return
    TimelineBridge.host?.onRequest("split", id, "")
}

fun EditorState.groupLayersCentred(ids: Set<Long>) {
    TimelineBridge.host?.onRequest("group", ids.firstOrNull() ?: return, "")
}

fun EditorState.askUngroup() {}

fun EditorState.jumpAlong(layer: Layer, later: Boolean) {}

val Layer.isEditableGroup: Boolean get() = false

val Layer.isPlainGroup: Boolean get() = false

val Layer.canUngroup: Boolean get() = false
