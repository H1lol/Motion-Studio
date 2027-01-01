package app.absentmotion.export

object ExportMarks {
    var inMs: Int? = null
    var outMs: Int? = null
    var group: List<Long> = emptyList()
}

object ExportRun {
    val running: Boolean get() = false
}

data class Choice<T>(val value: T, val reason: Any? = null, val risky: Boolean = false)
