package dev.trainclock.drammen.data.cache

import dev.trainclock.drammen.data.json.arr
import dev.trainclock.drammen.data.json.bool
import dev.trainclock.drammen.data.json.num
import dev.trainclock.drammen.data.json.str
import dev.trainclock.drammen.domain.Departure
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.domain.ServiceStatus
import dev.trainclock.drammen.domain.SolarDay
import dev.trainclock.drammen.domain.SolarSource
import dev.trainclock.drammen.domain.TrainLength
import dev.trainclock.drammen.domain.WeatherFeed
import dev.trainclock.drammen.domain.WeatherForecast
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.time.Instant
import java.time.LocalDate

/**
 * Last successful provider data, kept so a cold start or an outage can show what was
 * last known, always with its timestamp (the UI labels it as stale). Demo data is never stored.
 * Only departure/forecast data is cached; no personal data.
 */
class SnapshotStore(private val dir: File) {
    private fun file(name: String) = File(dir, "$name.json")

    fun saveDepartures(feed: DepartureFeed) { if (!feed.demo) write("departures", SnapshotCodec.encodeDepartures(feed)) }
    fun loadDepartures(): DepartureFeed? = read("departures")?.let { runCatching { SnapshotCodec.decodeDepartures(it) }.getOrNull() }
    fun saveWeather(feed: WeatherFeed) = write("weather", SnapshotCodec.encodeWeather(feed))
    fun loadWeather(): WeatherFeed? = read("weather")?.let { runCatching { SnapshotCodec.decodeWeather(it) }.getOrNull() }
    fun saveSolar(day: SolarDay) = write("solar", SnapshotCodec.encodeSolar(day))
    fun loadSolar(): SolarDay? = read("solar")?.let { runCatching { SnapshotCodec.decodeSolar(it) }.getOrNull() }

    /** Best effort: write a temp file, flush it to disk, then atomically replace the old snapshot. */
    private fun write(name: String, json: JsonObject) {
        try {
            dir.mkdirs()
            val tmp = File(dir, "$name.json.tmp")
            FileOutputStream(tmp).use { out ->
                out.write(json.toString().toByteArray())
                out.fd.sync()
            }
            Files.move(tmp.toPath(), file(name).toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } catch (_: IOException) {
            // The cache is an optimisation; a full or read-only disk must not break a refresh.
        }
    }

    private fun read(name: String): JsonObject? = runCatching {
        file(name).takeIf { it.exists() }?.readText()?.let { Json.parseToJsonElement(it).jsonObject }
    }.getOrNull()
}

object SnapshotCodec {
    private const val VERSION = 1

    fun encodeDepartures(feed: DepartureFeed): JsonObject = buildJsonObject {
        put("v", VERSION)
        put("fetchedAt", feed.fetchedAt.toString())
        put("items", JsonArray(feed.departures.map { d ->
            buildJsonObject {
                put("id", d.id); put("line", d.line); put("destination", d.destination)
                put("scheduled", d.scheduled.toString()); d.expected?.let { put("expected", it.toString()) }
                d.track?.let { put("track", it) }; d.scheduledTrack?.let { put("scheduledTrack", it) }
                put("cancelled", d.cancelled); put("bus", d.replacementBus)
                put("status", d.status.name); d.length?.let { put("length", it.name) }
                put("notices", JsonArray(d.notices.map { JsonPrimitive(it) }))
                put("airport", d.airportExpress); d.boardingLocation?.let { put("boarding", it) }
            }
        }))
    }

    fun decodeDepartures(o: JsonObject): DepartureFeed {
        require(o.num("v")?.toInt() == VERSION)
        return DepartureFeed(
            departures = o.arr("items").orEmpty().map { e ->
                val d = e as JsonObject
                Departure(
                    id = d.str("id")!!, line = d.str("line").orEmpty(), destination = d.str("destination").orEmpty(),
                    scheduled = Instant.parse(d.str("scheduled")), expected = d.str("expected")?.let(Instant::parse),
                    track = d.str("track"), scheduledTrack = d.str("scheduledTrack"),
                    cancelled = d.bool("cancelled") == true,
                    replacementBus = d.bool("bus") == true, status = ServiceStatus.valueOf(d.str("status")!!),
                    length = d.str("length")?.let(TrainLength::valueOf),
                    notices = d.arr("notices").orEmpty().mapNotNull { (it as? JsonPrimitive)?.content },
                    airportExpress = d.bool("airport") == true, boardingLocation = d.str("boarding"),
                )
            },
            fetchedAt = Instant.parse(o.str("fetchedAt")),
            demo = false,
        )
    }

    fun encodeWeather(f: WeatherFeed): JsonObject = buildJsonObject {
        put("v", VERSION)
        put("fetchedAt", f.fetchedAt.toString())
        f.updatedAt?.let { put("updatedAt", it.toString()) }
        f.expires?.let { put("expires", it.toString()) }
        f.lastModified?.let { put("lastModified", it) }
        put("steps", JsonArray(f.steps.map { s ->
            buildJsonObject {
                put("time", s.time.toString())
                s.temperatureC?.let { put("t", it) }; s.windSpeedMs?.let { put("w", it) }
                s.cloudAreaFraction?.let { put("c", it) }; s.symbolCode?.let { put("sym", it) }
                s.precipitationNextHourMm?.let { put("p", it) }
            }
        }))
    }

    fun decodeWeather(o: JsonObject): WeatherFeed {
        require(o.num("v")?.toInt() == VERSION)
        return WeatherFeed(
            steps = o.arr("steps").orEmpty().map { e ->
                val s = e as JsonObject
                WeatherForecast(Instant.parse(s.str("time")), s.num("t"), s.num("w"), s.num("c"), s.str("sym"), s.num("p"))
            },
            updatedAt = o.str("updatedAt")?.let(Instant::parse),
            fetchedAt = Instant.parse(o.str("fetchedAt")),
            expires = o.str("expires")?.let(Instant::parse),
            lastModified = o.str("lastModified"),
        )
    }

    fun encodeSolar(d: SolarDay): JsonObject = buildJsonObject {
        put("v", VERSION); put("date", d.date.toString()); put("rise", d.sunriseMinute); put("set", d.sunsetMinute); put("source", d.source.name)
    }

    fun decodeSolar(o: JsonObject): SolarDay =
        SolarDay(LocalDate.parse(o.str("date")), o.num("rise")!!, o.num("set")!!, SolarSource.parse(o.str("source")))
}

