package dev.trainclock.drammen.display

import dev.trainclock.drammen.domain.DeparturePlanner
import dev.trainclock.drammen.domain.SeasonEngine
import dev.trainclock.drammen.domain.WeatherForecast
import dev.trainclock.drammen.domain.WeatherKind
import dev.trainclock.drammen.domain.WeatherMapping
import dev.trainclock.drammen.time.Oslo
import java.time.Duration

/**
 * Turns the app's state at one instant into everything the screen shows: one pure function,
 * so the whole display is unit-testable without Android. The card, the board and the scene
 * settings are built by [CardBuilder], [BoardBuilder] and [EnvBuilder].
 */
object DisplayStateBuilder {
    fun build(i: DisplayInputs): DisplayState {
        val now = i.now
        val s = i.settings
        val forecast = i.weather?.current(now)
        val kind = forecast?.let { WeatherMapping.kind(it.symbolCode, it.cloudAreaFraction, it.precipitationNextHourMm) }
        val planner = s.planner(kind)
        val feed = i.departures
        val plan = feed?.let { DeparturePlanner.plan(it.departures, now, planner) }
        val stale = feed != null && !feed.demo &&
            Duration.between(feed.fetchedAt, now) > Duration.ofMinutes(s.staleAfterMinutes.toLong())
        val (clockTime, period) = Oslo.clockParts(now)
        val minute = Oslo.minuteOfDay(now)

        return DisplayState(
            lightMinute = minute,
            monthFraction = SeasonEngine.monthFraction(now),
            solar = i.solar?.let { it.sunriseMinute to it.sunsetMinute },
            date = Oslo.dateLine(now),
            clockTime = clockTime,
            clockPeriod = period,
            weather = weatherView(forecast, kind),
            card = CardBuilder.build(plan, feed, i.departureError, stale),
            following = plan?.following.orEmpty().map {
                FollowingLine("${Oslo.time12(it.scheduled)} · ${DisplayFormat.lineName(it)}", DisplayFormat.trackShort(it))
            },
            followingEmpty = if (feed == null) "Waiting for departures" else "No later departures",
            board = BoardBuilder.build(i, plan, feed, stale, planner),
            env = EnvBuilder.build(s, minute, now, plan, i.systemReducedMotion),
        )
    }

    private fun weatherView(f: WeatherForecast?, kind: WeatherKind?): WeatherView {
        if (f == null || kind == null) return WeatherView(WeatherKind.CLEAR.js, "—", "Weather unavailable", "")
        return WeatherView(
            kind = kind.js,
            temp = f.temperatureC?.let { WeatherMapping.degrees(it) } ?: "—",
            condition = kind.label,
            detail = WeatherMapping.detail(f, kind),
        )
    }
}
