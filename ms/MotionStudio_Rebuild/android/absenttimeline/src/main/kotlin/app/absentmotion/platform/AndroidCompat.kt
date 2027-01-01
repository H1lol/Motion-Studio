package app.absentmotion.platform

import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.isShiftPressed
import androidx.compose.ui.input.pointer.pointerInput

typealias Context = android.content.Context

fun xmlParser() = android.util.Xml.newPullParser().apply { runCatching { setFeature(org.xmlpull.v1.XmlPullParser.FEATURE_PROCESS_DOCDECL, false) } }

val LocalContext get() = androidx.compose.ui.platform.LocalContext

object PlatformFeatures {
    const val desktop = false
    const val timelineSideButtons = false
}

object SystemClock {
    fun uptimeMillis(): Long = android.os.SystemClock.uptimeMillis()
}

fun textFieldFocused(): Boolean = false
fun dragPastEdgeNow() {}
fun systemDarkLive(): Boolean = false

fun Modifier.resizeCursor(): Modifier = this

fun wheel(onScroll: (delta: Offset, at: Offset, zoom: Boolean) -> Unit): Modifier =
    Modifier.pointerInput(Unit) {
        awaitPointerEventScope {
            while (true) {
                val event = awaitPointerEvent()
                if (event.type != PointerEventType.Scroll) continue
                val change = event.changes.firstOrNull()?.takeUnless { it.isConsumed } ?: continue
                onScroll(change.scrollDelta, change.position, event.keyboardModifiers.isShiftPressed)
                change.consume()
            }
        }
    }

@Composable
fun BackHandler(enabled: Boolean = true, onBack: () -> Unit) {
    if (enabled) androidx.activity.compose.BackHandler(enabled = true, onBack = onBack)
}

@Composable
fun Hint(text: String, content: @Composable () -> Unit) {
    content()
}
