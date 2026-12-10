package dev.trainclock.drammen.settings

import dev.trainclock.drammen.domain.DeparturePlanner
import dev.trainclock.drammen.domain.PlannerSettings
import dev.trainclock.drammen.domain.WeatherKind
import java.time.Duration

enum class MotionMode { FULL, REDUCED }
enum class DataMode { LIVE, DEMO }

/** Valid range of every numeric setting; shared by the Settings screen, storage and the display builder. */
object SettingsLimits {
    val WALK_MINUTES = 1..60
    val BUFFER_MINUTES = 0..30
    val STALE_MINUTES = 1..30
    val REFRESH_SECONDS = 30..120
    val FPS = 10..60
    val DENSITY = 0.25f..1f
    val MINUTE_OF_DAY = 0..1439
}

/** User settings. Defaults follow the brief; route and time zone are fixed for the MVP. */
data class AppSettings(
    val walkMinutes: Int = 9,
    /** Track -> walk minutes. Track 6 is closer to home (7 min). Unknown tracks use [walkMinutes]. */
    val trackWalkMinutes: Map<String, Int> = mapOf(DeparturePlanner.NEAR_HOME_TRACK to 7),
    val bufferMinutes: Int = 0,
    /** Optional: use a longer walk in heavy snow / sleet (prototype used 12 min). Off by default. */
    val badWeatherWalkEnabled: Boolean = false,
    val badWeatherWalkMinutes: Int = 12,
    val keepScreenOn: Boolean = true,
    /** Dims between [dimStartMinute] and [dimEndMinute]; equal values mean never. */
    val dimEnabled: Boolean = true,
    val dimStartMinute: Int = 23 * 60,
    val dimEndMinute: Int = 6 * 60,
    val motion: MotionMode = MotionMode.FULL,
    val maxFps: Int = 30,
    /** 0.25..1.0 multiplier on the prototype's particle counts. */
    val particleDensity: Float = 1f,
    val refreshSeconds: Int = 30,
    val staleAfterMinutes: Int = 3,
    val burnInShift: Boolean = true,
    /** Flytoget needs its own ticket; excluded until the owner opts in. */
    val includeAirportExpress: Boolean = false,
    val includeReplacementBus: Boolean = true,
    val dataMode: DataMode = DataMode.LIVE,
) {
    /** Default walk for the current weather. Bad weather can only lengthen the walk, never shorten it. */
    fun defaultWalk(weather: WeatherKind?): Duration {
        val bad = weather == WeatherKind.HEAVY_SNOW || weather == WeatherKind.SLEET
        return Duration.ofMinutes((if (badWeatherWalkEnabled && bad) maxOf(badWeatherWalkMinutes, walkMinutes) else walkMinutes).toLong())
    }

    fun planner(weather: WeatherKind?): PlannerSettings {
        val walk = defaultWalk(weather)
        // In bad weather each track override gets the same extra time as the default walk.
        val extra = walk.toMinutes() - walkMinutes
        return PlannerSettings(
            walk = walk,
            trackWalk = trackWalkMinutes.mapValues { (_, m) -> Duration.ofMinutes(m + extra) },
            buffer = Duration.ofMinutes(bufferMinutes.toLong()),
            includeAirportExpress = includeAirportExpress,
            includeReplacementBus = includeReplacementBus,
        )
    }

    /** True inside the dimming window; handles windows that wrap midnight. */
    fun isDimmed(minuteOfDay: Double): Boolean {
        if (!dimEnabled || dimStartMinute == dimEndMinute) return false
        return if (dimStartMinute < dimEndMinute) minuteOfDay >= dimStartMinute && minuteOfDay < dimEndMinute
        else minuteOfDay >= dimStartMinute || minuteOfDay < dimEndMinute
    }

    /** Every numeric value forced into its [SettingsLimits] range, applied when reading and writing storage. */
    fun sanitized(): AppSettings = copy(
        walkMinutes = walkMinutes.coerceIn(SettingsLimits.WALK_MINUTES),
        trackWalkMinutes = trackWalkMinutes.filterValues { it in SettingsLimits.WALK_MINUTES },
        bufferMinutes = bufferMinutes.coerceIn(SettingsLimits.BUFFER_MINUTES),
        badWeatherWalkMinutes = badWeatherWalkMinutes.coerceIn(SettingsLimits.WALK_MINUTES),
        dimStartMinute = dimStartMinute.coerceIn(SettingsLimits.MINUTE_OF_DAY),
        dimEndMinute = dimEndMinute.coerceIn(SettingsLimits.MINUTE_OF_DAY),
        maxFps = maxFps.coerceIn(SettingsLimits.FPS),
        particleDensity = particleDensity.coerceIn(SettingsLimits.DENSITY),
        refreshSeconds = refreshSeconds.coerceIn(SettingsLimits.REFRESH_SECONDS),
        staleAfterMinutes = staleAfterMinutes.coerceIn(SettingsLimits.STALE_MINUTES),
    )
}

/** Stored as "6=7,5=8". Invalid entries are dropped. */
object TrackWalkCodec {
    fun encode(m: Map<String, Int>): String = m.entries.sortedBy { it.key }.joinToString(",") { "${it.key}=${it.value}" }
    fun decode(s: String?): Map<String, Int>? = s?.split(',')?.mapNotNull { e ->
        val parts = e.split('=')
        val k = parts.getOrNull(0)?.trim().orEmpty()
        val v = parts.getOrNull(1)?.trim()?.toIntOrNull()
        if (k.isEmpty() || v == null || v !in 1..60) null else k to v
    }?.toMap()
}
