package app.absentmotion.audio

import android.content.Context
import app.absentmotion.model.Layer

val Layer.soundUri: String? get() = if (kind == "audio") node["src"] else mediaFill?.takeIf { it.video }?.uri

class WavePeaks {
    fun peak(from: Double, to: Double): Float = 0f
}

object Waveforms {
    fun request(context: Context, uri: String) {}
    fun peaks(uri: String): WavePeaks? = null
}
