package app.absentmotion.ui.tutorial

import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import app.absentmotion.model.Layer

object TourFacts {
    const val MEDIA = "media"
    const val TEXT = "text"
}

object Tutorial {
    val running: Boolean get() = false
}

fun kindOf(layer: Layer): String = when (layer.kind) {
    "text" -> TourFacts.TEXT
    else -> TourFacts.MEDIA
}

fun Modifier.tutorialGuard(any: Boolean = false): Modifier = this

fun Modifier.tutorialRegion(id: String, rect: () -> List<Rect>): Modifier = this
