package app.absentmotion.ai

import app.absentmotion.model.Layer
import app.absentmotion.model.Scene
import app.absentmotion.model.withEdgeMotions
import app.absentmotion.model.trimmedTo

fun Scene.trimmedClip(layer: Layer, start: Int, end: Int): Layer =
    if (start == layer.startTime && end == layer.endTime) layer else withEdgeMotions(layer, layer.trimmedTo(start, end))

fun Scene.withClip(id: Long, layer: Layer, from: Scene = this): Scene = update(id) { layer }
