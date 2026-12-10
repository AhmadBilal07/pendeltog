package dev.trainclock.drammen.display

import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.domain.SolarDay
import dev.trainclock.drammen.domain.WeatherFeed
import dev.trainclock.drammen.settings.AppSettings
import java.time.Duration
import java.time.Instant

data class BoardState(val open: Boolean = false, val closesAt: Instant? = null) {
    companion object {
        val TIMEOUT: Duration = Duration.ofSeconds(20)
    }
}

/** Everything [DisplayStateBuilder] needs, captured at one instant. */
data class DisplayInputs(
    val now: Instant,
    val departures: DepartureFeed?,
    /** Set when the latest departure refresh failed (feed may still hold older data). */
    val departureError: String?,
    val weather: WeatherFeed?,
    val solar: SolarDay?,
    val settings: AppSettings,
    val board: BoardState,
    val systemReducedMotion: Boolean = false,
)
