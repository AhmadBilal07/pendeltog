package dev.trainclock.drammen.time

import java.time.DayOfWeek
import java.time.Duration
import java.time.Instant
import java.time.Month
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.math.roundToInt

/** Single source of "now" so every engine can be tested with a fake clock. */
fun interface TimeSource {
    fun now(): Instant
}

object SystemTimeSource : TimeSource {
    override fun now(): Instant = Instant.now()
}

/** All user-facing time is Europe/Oslo (DST handled by java.time). */
object Oslo {
    val ZONE: ZoneId = ZoneId.of("Europe/Oslo")

    fun at(instant: Instant): ZonedDateTime = instant.atZone(ZONE)

    /** "9:22 AM", "12:05 AM", "12:30 PM". Fixed English, independent of device locale. */
    fun time12(instant: Instant): String = clockParts(instant).let { (time, period) -> "$time $period" }

    /** Clock parts for the big display clock: ("9:12", "AM"). */
    fun clockParts(instant: Instant): Pair<String, String> {
        val t = at(instant)
        return "${hour12(t.hour)}:${t.minute.toString().padStart(2, '0')}" to period(t.hour)
    }

    /** "Tuesday 8 December" (en-GB order, as rendered by the prototype). */
    fun dateLine(instant: Instant): String {
        val t = at(instant)
        return "${dayName(t.dayOfWeek)} ${t.dayOfMonth} ${monthName(t.month)}"
    }

    /** Fractional wall-clock minute of the local day, 0 until 1440. On the two DST days this is not elapsed time. */
    fun minuteOfDay(instant: Instant): Double {
        val t = at(instant)
        return t.hour * 60.0 + t.minute + (t.second + t.nano / 1e9) / 60.0
    }

    /** "7:05 AM" for a local minute of the day, rounded to the minute (1440 wraps to 12:00 AM). */
    fun minuteLabel(minuteOfDay: Double): String {
        val t = Math.floorMod(minuteOfDay.roundToInt(), 1440)
        return "${hour12(t / 60)}:${(t % 60).toString().padStart(2, '0')} ${period(t / 60)}"
    }

    private fun hour12(h: Int) = if (h % 12 == 0) 12 else h % 12
    private fun period(h: Int) = if (h < 12) "AM" else "PM"

    private fun dayName(d: DayOfWeek) = when (d) {
        DayOfWeek.MONDAY -> "Monday"; DayOfWeek.TUESDAY -> "Tuesday"; DayOfWeek.WEDNESDAY -> "Wednesday"
        DayOfWeek.THURSDAY -> "Thursday"; DayOfWeek.FRIDAY -> "Friday"; DayOfWeek.SATURDAY -> "Saturday"
        DayOfWeek.SUNDAY -> "Sunday"
    }

    private fun monthName(m: Month) = when (m) {
        Month.JANUARY -> "January"; Month.FEBRUARY -> "February"; Month.MARCH -> "March"
        Month.APRIL -> "April"; Month.MAY -> "May"; Month.JUNE -> "June"; Month.JULY -> "July"
        Month.AUGUST -> "August"; Month.SEPTEMBER -> "September"; Month.OCTOBER -> "October"
        Month.NOVEMBER -> "November"; Month.DECEMBER -> "December"
    }
}

/** Whole-minute countdowns, defined once so the rounding rules are consistent. */
object Countdown {
    /** ceil(d / 60 s). 14:00 -> 14, 13:01 -> 14, 0:00 -> 0, -0:30 -> 0, -1:30 -> -1. */
    fun ceilMinutes(d: Duration): Long = -Math.floorDiv(-d.toMillis(), 60_000L)

    /** floor(d / 60 s). 5:59 -> 5, 0:30 -> 0, -0:30 -> -1. */
    fun floorMinutes(d: Duration): Long = Math.floorDiv(d.toMillis(), 60_000L)
}
