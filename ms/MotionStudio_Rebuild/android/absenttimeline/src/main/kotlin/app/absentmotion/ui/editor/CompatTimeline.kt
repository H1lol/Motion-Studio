package app.absentmotion.ui.editor

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.PopupPositionProvider
import app.absentmotion.editor.EditorState
import app.absentmotion.model.Layer
import app.absentmotion.model.Scene

internal val LocalWide = compositionLocalOf { false }
internal val LocalRail = compositionLocalOf { false }

internal val PanelHeight = 58.dp
internal val GridTimeline = 96.dp
internal val AddPopupHeight = 240.dp
internal val SourcePickBarHeight = 30.dp

internal object DeskTimelineControls {
    var headerDp: Float = 150f
    var zoom: ((Float) -> Unit)? = null
    var fit: (() -> Unit)? = null
    var slide: ((Boolean) -> Unit)? = null
}

internal object DeskDrop {
    var frameAt: ((Offset) -> Int?)? = null
    var slotAt: ((Offset) -> Int?)? = null
    var item: Any? = null
    var at: Offset = Offset.Unspecified
    var outside: Boolean = false
}

internal object ChromeIcons {
    val ChevronRight: ImageVector = ImageVector.Builder(
        name = "ChevronRight",
        defaultWidth = 24.dp,
        defaultHeight = 24.dp,
        viewportWidth = 24f,
        viewportHeight = 24f,
    ).apply {
        path(
            stroke = SolidColor(Color.Black),
            strokeLineWidth = 2f,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
        ) {
            moveTo(9f, 6f)
            lineTo(15f, 12f)
            lineTo(9f, 18f)
        }
    }.build()
}

internal data class StripPicture(
    val bitmap: ImageBitmap,
    val offset: IntOffset,
    val size: IntSize,
    val frames: List<Pair<Int, ImageBitmap>> = emptyList(),
)

internal fun mediaStripPicture(
    layer: Layer,
    scene: Scene,
    engine: Any,
    fromMs: Float = 0f,
    toMs: Float = 0f,
    tileMs: Float = 400f,
): StripPicture? = null

@Composable
internal fun LayerThumbnail(layer: Layer, engine: Any, modifier: Modifier = Modifier) {
    Box(modifier)
}

@Composable
internal fun StretchSheet(state: EditorState, ids: Set<Long>, onClose: () -> Unit) {}

@Composable
internal fun PasteStylePopup(state: EditorState, position: PopupPositionProvider, onDismiss: () -> Unit) {}

internal fun styleToast(context: Context, result: Any?) {}

@Composable
internal fun rememberProxied(uri: String): Boolean = false

internal fun toggleProxy(context: Context, uri: String, proxied: Boolean) {}

@Composable
internal fun rememberProxyMakeable(uri: String): Boolean = false
