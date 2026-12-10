package dev.trainclock.drammen.domain

import dev.trainclock.drammen.time.Oslo
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.math.PI
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.tan

/** Where a [SolarDay] came from. */
enum class SolarSource {
    CALCULATED,
    MET;

    val label: String get() = if (this == MET) "MET Norway" else "calculated"

    companion object {
        /** Tolerant of values written by older builds. */
        fun parse(value: String?): SolarSource = if (value == "MET" || value == "MET Norway") MET else CALCULATED
    }
}

/** Sunrise/sunset as fractional local (Oslo) minutes of the day. */
data class SolarDay(val date: LocalDate, val sunriseMinute: Double, val sunsetMinute: Double, val source: SolarSource)

/**
 * NOAA solar position algorithm (sunrise/sunset with -0.833° refraction-corrected horizon).
 * Accuracy is about a minute at Drammen's latitude, which is ample for lighting.
 * Used as the offline fallback for MET Sunrise 3.0.
 */
object SolarCalculator {
    fun day(date: LocalDate, lat: Double, lon: Double): SolarDay? {
        val rise = event(date, lat, lon, true) ?: return null
        val set = event(date, lat, lon, false) ?: return null
        return SolarDay(date, Oslo.minuteOfDay(rise), Oslo.minuteOfDay(set), SolarSource.CALCULATED)
    }

    private fun event(date: LocalDate, lat: Double, lon: Double, rising: Boolean): Instant? {
        // Julian century at noon UTC of the date.
        val noonUtc = date.atTime(12, 0).toInstant(ZoneOffset.UTC)
        val jd = noonUtc.epochSecond / 86400.0 + 2440587.5
        val jc = (jd - 2451545.0) / 36525.0
        val l0 = (280.46646 + jc * (36000.76983 + jc * 0.0003032)).mod(360.0)
        val m = 357.52911 + jc * (35999.05029 - 0.0001537 * jc)
        val e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc)
        val mr = rad(m)
        val c = sin(mr) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) + sin(2 * mr) * (0.019993 - 0.000101 * jc) + sin(3 * mr) * 0.000289
        val trueLong = l0 + c
        val omega = 125.04 - 1934.136 * jc
        val appLong = trueLong - 0.00569 - 0.00478 * sin(rad(omega))
        val eps0 = 23.0 + (26.0 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60.0) / 60.0
        val eps = eps0 + 0.00256 * cos(rad(omega))
        val decl = asin(sin(rad(eps)) * sin(rad(appLong)))
        val y = tan(rad(eps / 2)).let { it * it }
        val l0r = rad(l0)
        val eqTime = 4 * deg(
            y * sin(2 * l0r) - 2 * e * sin(mr) + 4 * e * y * sin(mr) * cos(2 * l0r) -
                0.5 * y * y * sin(4 * l0r) - 1.25 * e * e * sin(2 * mr)
        )
        val cosHa = (cos(rad(90.833)) / (cos(rad(lat)) * cos(decl))) - tan(rad(lat)) * tan(decl)
        if (cosHa < -1.0 || cosHa > 1.0) return null // midnight sun / polar night
        val ha = deg(acos(cosHa))
        val solarNoonMin = 720 - 4 * lon - eqTime
        val minutesUtc = if (rising) solarNoonMin - ha * 4 else solarNoonMin + ha * 4
        val midnightUtc = date.atStartOfDay().toInstant(ZoneOffset.UTC)
        return midnightUtc.plusMillis((minutesUtc * 60_000).toLong())
    }

    private fun rad(d: Double) = d * PI / 180.0
    private fun deg(r: Double) = r * 180.0 / PI
}
