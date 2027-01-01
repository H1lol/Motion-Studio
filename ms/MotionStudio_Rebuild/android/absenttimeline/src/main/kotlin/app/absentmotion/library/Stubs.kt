package app.absentmotion.library

import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue

class PreviewQuality(val divisor: Int = 1)

class AppSettings {
    var timelineSnap by androidx.compose.runtime.mutableStateOf(true)
    var timelineAutoScroll by androidx.compose.runtime.mutableStateOf(true)
    var vibration by androidx.compose.runtime.mutableStateOf(true)
    var scrubSnap by androidx.compose.runtime.mutableStateOf(true)
    var useProxies by androidx.compose.runtime.mutableStateOf(false)
    var lengthInFrames by androidx.compose.runtime.mutableStateOf(false)
    var emojiCacheKey by androidx.compose.runtime.mutableStateOf("")
    var fullMotionBlur by androidx.compose.runtime.mutableStateOf(false)
    var previewQuality by androidx.compose.runtime.mutableStateOf(PreviewQuality(1))
    var theme: Int = 0
    var systemDark by androidx.compose.runtime.mutableStateOf(false)
}

object CrashLogs {
    fun note(message: String) {}
}

object TimelineRows {
    var factor: Float = 1f
    var audioNames: Boolean = true
}
