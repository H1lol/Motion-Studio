package app.absentmotion.media

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import app.absentmotion.model.Scene

fun modelKey(uri: String, pose: String? = null, looks: List<Pair<String, String>> = emptyList(), look: String? = null): String =
    listOf(uri, pose.orEmpty(), look.orEmpty(), looks.joinToString(";") { it.first + "=" + it.second }).joinToString("|")

object VideoProxies {
    private val making = MutableStateFlow<Map<String, Float>>(emptyMap())
    private val made = MutableStateFlow(0)
    val progress: StateFlow<Map<String, Float>> = making.asStateFlow()
    val revision: StateFlow<Int> = made.asStateFlow()
    fun among(context: Context, uris: Set<String>): Set<String> = emptySet()
}

fun Scene.videoUris(): Set<String> = emptySet()
