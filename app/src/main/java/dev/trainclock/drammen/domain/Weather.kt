package dev.trainclock.drammen.domain

import java.time.Duration
import java.time.Instant
import java.util.Locale
import kotlin.math.pow
import kotlin.math.roundToInt

/** The ten weather scenes the approved artwork supports. [js] matches the prototype's weather table keys. */
enum class WeatherKind(val js: String, val label: String, val precipitating: Boolean) {
    CLEAR("clear", "Clear", false),
    PARTLY("partly", "Partly cloudy", false),
    CLOUDY("cloudy", "Cloudy", false),
    FOG("fog", "Fog", false),
    LIGHT_SNOW("snow", "Light snow", true),
    HEAVY_SNOW("heavySnow", "Heavy snow", true),
    RAIN("rain", "Rain", true),
    SLEET("sleet", "Sleet", true),
    THUNDER("thunder", "Thunder", true),
    SHOWERS("showers", "Rain showers", true),
}

/** One forecast step from MET Locationforecast (forecast, not an observation). */
data class WeatherForecast(
    /** Start of the forecast step this value describes. */
    val time: Instant,
    val temperatureC: Double?,
    val windSpeedMs: Double?,
    val cloudAreaFraction: Double?,
    val symbolCode: String?,
    val precipitationNextHourMm: Double?,
)

data class WeatherFeed(
    val steps: List<WeatherForecast>,
    /** Model run time reported by MET (meta.updated_at). */
    val updatedAt: Instant?,
    val fetchedAt: Instant,
    /** From the Expires header. */
    val expires: Instant?,
    val lastModified: String?,
) {
    /** The step covering [now]: the latest step that has started, if not older than 3 h. */
    fun current(now: Instant): WeatherForecast? =
        steps.filter { !it.time.isAfter(now) }.maxByOrNull { it.time }
            ?.takeIf { Duration.between(it.time, now).toHours() < 3 }
            ?: steps.filter { it.time.isAfter(now) }.minByOrNull { it.time }
                ?.takeIf { Duration.between(now, it.time).toMinutes() <= 60 }
}

object WeatherMapping {
    /** Map a MET symbol_code (e.g. "lightrainshowers_day") onto one of the ten scenes. */
    fun kind(symbol: String?, cloudFraction: Double?, precipMm: Double?): WeatherKind {
        val base = symbol?.substringBefore('_')?.lowercase()
        if (base == null) {
            val c = cloudFraction ?: return WeatherKind.CLEAR
            return when { c < 20 -> WeatherKind.CLEAR; c < 75 -> WeatherKind.PARTLY; else -> WeatherKind.CLOUDY }
        }
        return when {
            "thunder" in base -> WeatherKind.THUNDER
            "sleet" in base -> WeatherKind.SLEET
            "snow" in base -> when {
                base.startsWith("heavy") -> WeatherKind.HEAVY_SNOW
                (precipMm ?: 0.0) >= 1.5 -> WeatherKind.HEAVY_SNOW
                else -> WeatherKind.LIGHT_SNOW
            }
            "rainshowers" in base -> WeatherKind.SHOWERS
            "rain" in base -> WeatherKind.RAIN
            base == "fog" -> WeatherKind.FOG
            base == "cloudy" -> WeatherKind.CLOUDY
            base == "partlycloudy" || base == "fair" -> WeatherKind.PARTLY
            base == "clearsky" -> WeatherKind.CLEAR
            else -> kind(null, cloudFraction, precipMm)
        }
    }

    /**
     * Wind chill (Environment Canada / NWS metric formula, as used by MET Norway's "føles som"),
     * valid for T <= 10 °C and wind >= 4.8 km/h. Returns null when the formula does not apply.
     */
    fun windChill(tempC: Double, windMs: Double): Double? {
        val v = windMs * 3.6
        if (tempC > 10.0 || v < 4.8) return null
        val vp = v.pow(0.16)
        val wc = 13.12 + 0.6215 * tempC - 11.37 * vp + 0.3965 * tempC * vp
        return if (wc < tempC) wc else null
    }

    /** "−5°", "+4°", "0°" with a true minus sign, like the approved design. */
    fun degrees(c: Double): String {
        val r = c.roundToInt()
        return when { r < 0 -> "−${-r}°"; r > 0 -> "+$r°"; else -> "0°" }
    }

    fun detail(f: WeatherForecast, kind: WeatherKind): String {
        val parts = mutableListOf<String>()
        val precip = f.precipitationNextHourMm
        val t = f.temperatureC
        val w = f.windSpeedMs
        if (kind.precipitating && precip != null && precip > 0.0) {
            parts += "${"%.1f".format(Locale.ROOT, precip)} mm next hour"
        } else if (t != null && w != null) {
            windChill(t, w)?.let { parts += "Feels ${degrees(it)}" }
        }
        if (parts.isEmpty() && kind == WeatherKind.CLOUDY && f.cloudAreaFraction != null) {
            parts += "Cloud cover ${f.cloudAreaFraction.roundToInt()}%"
        }
        if (w != null) parts += "Wind ${w.roundToInt()} m/s"
        return parts.joinToString(" · ")
    }
}
