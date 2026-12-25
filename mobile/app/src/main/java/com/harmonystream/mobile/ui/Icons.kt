package com.harmonystream.mobile.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** The web app's icons.tsx, path for path. */
object Icons {
    private fun icon(vararg paths: String, fill: Boolean = false, stroke: Float = 2f): ImageVector =
        ImageVector.Builder(defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f).apply {
            val ink = SolidColor(Color.Black)
            paths.forEach {
                addPath(
                    addPathNodes(it), fill = if (fill) ink else null, stroke = if (fill) null else ink, strokeLineWidth = stroke,
                    strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
                )
            }
        }.build()

    private const val HEART = "M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"
    private val REPEAT = arrayOf("m17 2 4 4-4 4", "M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4")

    val Lock = icon("M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z", "M8 11V7a4 4 0 0 1 8 0v4")
    val Play = icon("M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z", fill = true)
    val Pause = icon("M7 5h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z", "M15 5h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z", fill = true)
    val Next = icon("M6 5.5v13a1 1 0 0 0 1.5.86L16 13.2V18a1 1 0 0 0 2 0V6a1 1 0 0 0-2 0v4.8L7.5 4.64A1 1 0 0 0 6 5.5Z", fill = true)
    val Prev = icon("M18 5.5v13a1 1 0 0 1-1.5.86L8 13.2V18a1 1 0 0 1-2 0V6a1 1 0 0 1 2 0v4.8l8.5-6.16A1 1 0 0 1 18 5.5Z", fill = true)
    val Shuffle = icon("M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5")
    val Repeat = icon(*REPEAT, "M21 13v1a4 4 0 0 1-4 4H3")
    val Repeat1 = icon(*REPEAT, "M21 13v1a4 4 0 0 1-4 4H3M11 10h1v4")
    val Heart = icon(HEART)
    val HeartFill = icon(HEART, fill = true)
    val Search = icon("M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0", "m21 21-4.3-4.3")
    val Home = icon("m3 10.5 9-7.5 9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z")
    val Plus = icon("M12 5v14M5 12h14")
    val Trash = icon("M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6")
    val Library = icon("M4 4v16M9 4v16M14.5 5.5l4.5 15M14.5 5.5 19 4l1 4")
    val Edit = icon("M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z")
    val Logo = icon("M5 15V9m4 8V7m4 10V10m4 5v-4m4 3v-2", stroke = 2.6f)
    val Download = icon("M12 4v11M7 10.5l5 5 5-5M5 20h14")
    val Check = icon("M5 12.5l4.5 4.5L19 7")
    val Down = icon("m6 9 6 6 6-6")
    val Back = icon("M15 5l-7 7 7 7")
    val More = icon("M12 5.5v.01M12 12v.01M12 18.5v.01", stroke = 3f)
    val Queue = icon("M4 6h16M4 12h10M4 18h10M18 14v6M15 17h6")
    val Drag = icon("M5 9h14M5 15h14")
    val Close = icon("M6 6l12 12M18 6 6 18")
}
