package dev.trainclock.drammen.data.met

import dev.trainclock.drammen.data.ProviderFormatException
import dev.trainclock.drammen.data.json.arr
import dev.trainclock.drammen.data.json.instant
import dev.trainclock.drammen.data.json.num
import dev.trainclock.drammen.data.json.obj
import dev.trainclock.drammen.data.json.str
import dev.trainclock.drammen.domain.SolarDay
import dev.trainclock.drammen.domain.SolarSource
import dev.trainclock.drammen.domain.WeatherFeed
import dev.trainclock.drammen.domain.WeatherForecast
import dev.trainclock.drammen.time.Oslo
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.time.LocalDate

class MetFormatException(message: String) : ProviderFormatException(message)

/** Parses MET Norway Locationforecast 2.0 "compact" and Sunrise 3.0 "/sun" GeoJSON. */
object MetParser {
    fun forecast(root: JsonObject, fetchedAt: Instant, expires: Instant?, lastModified: String?): WeatherFeed {
        val props = root.obj("properties") ?: throw MetFormatException("Missing properties")
        val series = props.arr("timeseries") ?: throw MetFormatException("Missing timeseries")
        val steps = series.mapNotNull { el ->
            val o = el as? JsonObject ?: return@mapNotNull null
            val time = o.instant("time") ?: return@mapNotNull null
            val data = o.obj("data") ?: return@mapNotNull null
            val details = data.obj("instant")?.obj("details")
            val n1 = data.obj("next_1_hours")
            val n6 = data.obj("next_6_hours")
            WeatherForecast(
                time = time,
                temperatureC = details?.num("air_temperature"),
                windSpeedMs = details?.num("wind_speed"),
                cloudAreaFraction = details?.num("cloud_area_fraction"),
                symbolCode = n1?.obj("summary")?.str("symbol_code") ?: n6?.obj("summary")?.str("symbol_code"),
                precipitationNextHourMm = n1?.obj("details")?.num("precipitation_amount"),
            )
        }
        if (steps.isEmpty()) throw MetFormatException("Empty timeseries")
        return WeatherFeed(steps, props.obj("meta")?.instant("updated_at"), fetchedAt, expires, lastModified)
    }

    /** Returns null for polar day/night (sunrise or sunset missing). */
    fun sun(root: JsonObject, date: LocalDate): SolarDay? {
        val props = root.obj("properties") ?: throw MetFormatException("Missing properties")
        val rise = props.obj("sunrise")?.instant("time") ?: return null
        val set = props.obj("sunset")?.instant("time") ?: return null
        return SolarDay(date, Oslo.minuteOfDay(rise), Oslo.minuteOfDay(set), SolarSource.MET)
    }
}
