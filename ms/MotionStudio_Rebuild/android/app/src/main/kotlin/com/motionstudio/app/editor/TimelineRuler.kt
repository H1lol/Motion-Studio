package com.motionstudio.app.editor

import androidx.compose.ui.unit.Dp
import java.util.Locale
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * Tick spacing and labels for the timeline ruler.
 *
 * These are pure calculations, so they live with the editor model rather than
 * with the (now removed) Compose panes, and stay covered by TimelineRulerTest.
 */

/** Smallest step whose labels clear ~78dp at the current zoom. */
internal fun rulerStep(span: Double, width: Dp): Double {
    val perDp = span / width.value.coerceAtLeast(1f).toDouble()
    val minimum = perDp * 78.0
    val ladder = listOf(
        1.0 / 30.0, 1.0 / 15.0, 0.1, 0.2, 0.5, 1.0, 2.0, 5.0, 10.0, 15.0, 30.0,
        60.0, 120.0, 300.0, 600.0, 1800.0, 3600.0,
    )
    return ladder.firstOrNull { it >= minimum } ?: 7200.0
}

/**
 * One unambiguous unit per zoom level: seconds below a minute, m:ss above it, and
 * a decimal only when ticks are closer together than a second.
 *
 * The old label was mm:ss:ff, so a 15 s tick printed "00:15:00" and the axis
 * looked like it jumped from ten seconds to a minute and nineteen.
 */
internal fun rulerLabel(seconds: Double, step: Double): String {
    val s = seconds.coerceAtLeast(0.0)
    if (step < 1.0) {
        val whole = floor(s).toInt()
        // Locale.US: a decimal comma would read as a separator in a timecode.
        if (whole < 60) return "%.1fs".format(Locale.US, s)
        val frac = ((s - whole) * 10.0).roundToInt().coerceIn(0, 9)
        return "%d:%02d.%d".format(Locale.US, whole / 60, whole % 60, frac)
    }
    val total = s.roundToInt()
    return if (total < 60) "${total}s" else "%d:%02d".format(Locale.US, total / 60, total % 60)
}
