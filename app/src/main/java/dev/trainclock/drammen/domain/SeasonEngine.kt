package dev.trainclock.drammen.domain

import dev.trainclock.drammen.time.Oslo
import java.time.Instant

/**
 * Calendar-based seasonal baseline. The artwork interpolates its own month table
 * (Jan–Feb winter … December winter) from this continuous month value, so a day
 * change never jumps. Actual snowfall is a separate weather input.
 */
object SeasonEngine {
    /** 0.0 = 1 January 00:00, 11.99 = late December, wrapping into January. */
    fun monthFraction(now: Instant): Double {
        val t = Oslo.at(now)
        val days = t.toLocalDate().lengthOfMonth()
        val dayFrac = (t.dayOfMonth - 1) + Oslo.minuteOfDay(now) / 1440.0
        return (t.monthValue - 1) + dayFrac / days
    }
}
