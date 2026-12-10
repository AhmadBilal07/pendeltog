package dev.trainclock.drammen.data.demo

import dev.trainclock.drammen.domain.Departure
import dev.trainclock.drammen.domain.TrainLength
import dev.trainclock.drammen.domain.WeatherFeed
import dev.trainclock.drammen.domain.WeatherForecast
import dev.trainclock.drammen.domain.deriveStatus
import java.time.Duration
import java.time.Instant

/**
 * Deterministic fixtures for Demo mode and tests. Timestamps are fixed absolute instants
 * built from an anchor; they do not move with the lighting clock. Always labelled "Demo data".
 * Line codes are illustrative and make no claim about the real timetable.
 */
object DemoData {
    enum class Scenario { DELAYED, ON_TIME, CANCELLED_FIRST, TOO_TIGHT, BUS, UNCERTAIN, TRACK_CHANGED, NONE }

    private fun dep(
        id: String, line: String, dest: String, anchor: Instant, schedMin: Long, expMin: Long?,
        track: String?, schedTrack: String? = track, cancelled: Boolean = false, bus: Boolean = false,
        inaccurate: Boolean = false, length: TrainLength? = null, notices: List<String> = emptyList(),
    ): Departure {
        val s = anchor.plus(Duration.ofMinutes(schedMin))
        val e = expMin?.let { anchor.plus(Duration.ofMinutes(it)) }
        return Departure(
            id = id, line = line, destination = dest, scheduled = s, expected = e,
            track = if (bus) null else track, scheduledTrack = if (bus) null else schedTrack,
            cancelled = cancelled, replacementBus = bus,
            status = deriveStatus(cancelled, bus, inaccurate, s, e),
            length = length, notices = notices,
            boardingLocation = if (bus) "Drammen stasjon, stop A" else null,
        )
    }

    /**
     * The brief's reference fixture when anchor = 9:12 AM: R11 scheduled 9:22, expected 9:26,
     * so 14 min to departure and "Run in 5 min" with a 9-minute walk.
     */
    fun departures(anchor: Instant, scenario: Scenario = Scenario.DELAYED): List<Departure> {
        if (scenario == Scenario.NONE) return emptyList()
        val first = when (scenario) {
            Scenario.DELAYED -> dep("demo-1", "R11", "Eidsvoll", anchor, 10, 14, "3", length = TrainLength.SHORT)
            Scenario.ON_TIME -> dep("demo-1", "R11", "Eidsvoll", anchor, 14, 14, "3", length = TrainLength.NORMAL)
            Scenario.CANCELLED_FIRST -> dep("demo-1", "R11", "Eidsvoll", anchor, 14, null, "3", cancelled = true,
                notices = listOf("Sample notice: R11 is cancelled due to a signal fault."))
            Scenario.TOO_TIGHT -> dep("demo-1", "R11", "Eidsvoll", anchor, 5, 5, "3")
            Scenario.BUS -> dep("demo-1", "Bus", "Oslo S", anchor, 14, 14, null, bus = true)
            Scenario.UNCERTAIN -> dep("demo-1", "R11", "Eidsvoll", anchor, 14, 17, "3", inaccurate = true)
            Scenario.TRACK_CHANGED -> dep("demo-1", "R11", "Eidsvoll", anchor, 14, 14, "4", schedTrack = "3")
            Scenario.NONE -> error("unreachable")
        }
        return listOf(
            first,
            dep("demo-2", "RE10", "Lillehammer", anchor, 25, 25, "2"),
            dep("demo-3", "R12", "Eidsvoll", anchor, 34, 36, "3"),
            dep("demo-4", "R13", "Dal", anchor, 47, 47, "5"),
            dep("demo-5", "RE11", "Eidsvoll", anchor, 55, null, "3"),
            dep("demo-6", "RE10", "Lillehammer", anchor, 70, 70, "2"),
            dep("demo-7", "R12", "Eidsvoll", anchor, 77, 77, "3"),
        )
    }

    fun weather(anchor: Instant): WeatherFeed = WeatherFeed(
        steps = (0..6).map { h ->
            WeatherForecast(anchor.plus(Duration.ofHours(h.toLong() - 1)), -5.0, 1.6, 4.0, "clearsky_day", 0.0)
        },
        updatedAt = anchor, fetchedAt = anchor, expires = null, lastModified = null,
    )
}
