package app.absentmotion.engine

const val FONT_WEIGHT_EFFECT = "absent.fontweight"
const val TEXT_SPACING_EFFECT = "absent.textspacing"
val TextSpacingEffects = setOf(TEXT_SPACING_EFFECT)

object NativeEngine {
    fun ease(easing: String, u: Float): Float = u.coerceIn(0f, 1f)
    fun ease(easing: String, u: FloatArray): FloatArray = u
    fun shapeOutline(scene: String, t: Float, rounded: Boolean): String? = null
}
