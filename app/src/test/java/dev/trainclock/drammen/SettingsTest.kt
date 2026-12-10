package dev.trainclock.drammen

import dev.trainclock.drammen.domain.WeatherKind
import dev.trainclock.drammen.settings.AppSettings
import dev.trainclock.drammen.settings.SettingsLimits
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SettingsTest {
    @Test fun dimWindowWrapsMidnight() {
        val st = AppSettings()
        assertTrue(st.isDimmed(23 * 60 + 30.0))
        assertTrue(st.isDimmed(2 * 60.0))
        assertFalse(st.isDimmed(12 * 60.0))
    }

    @Test fun equalDimStartAndEndNeverDims() {
        val st = AppSettings(dimStartMinute = 22 * 60, dimEndMinute = 22 * 60)
        assertFalse(st.isDimmed(22 * 60.0))
        assertFalse(st.isDimmed(3 * 60.0))
    }

    @Test fun badWeatherWalkIsOptional() {
        assertEquals(12L, AppSettings(badWeatherWalkEnabled = true).defaultWalk(WeatherKind.HEAVY_SNOW).toMinutes())
        assertEquals(9L, AppSettings().defaultWalk(WeatherKind.HEAVY_SNOW).toMinutes())
        assertEquals(9L, AppSettings(badWeatherWalkEnabled = true).defaultWalk(WeatherKind.CLEAR).toMinutes())
    }

    @Test fun badWeatherCanNeverShortenTheWalk() {
        val st = AppSettings(walkMinutes = 9, badWeatherWalkEnabled = true, badWeatherWalkMinutes = 5)
        assertEquals(9L, st.defaultWalk(WeatherKind.HEAVY_SNOW).toMinutes())
        // The track-6 override gets the same (zero) extra time, not a negative one.
        assertEquals(7L, st.planner(WeatherKind.HEAVY_SNOW).trackWalk["6"]!!.toMinutes())
    }

    @Test fun sanitizedClampsEveryNumericSetting() {
        val wild = AppSettings(
            walkMinutes = 0, bufferMinutes = 99, badWeatherWalkMinutes = 500, dimStartMinute = -5, dimEndMinute = 5000,
            maxFps = 1000, particleDensity = 7f, refreshSeconds = 1, staleAfterMinutes = 0,
        ).sanitized()
        assertEquals(SettingsLimits.WALK_MINUTES.first, wild.walkMinutes)
        assertEquals(SettingsLimits.BUFFER_MINUTES.last, wild.bufferMinutes)
        assertEquals(SettingsLimits.WALK_MINUTES.last, wild.badWeatherWalkMinutes)
        assertEquals(0, wild.dimStartMinute)
        assertEquals(SettingsLimits.MINUTE_OF_DAY.last, wild.dimEndMinute)
        assertEquals(SettingsLimits.FPS.last, wild.maxFps)
        assertEquals(SettingsLimits.DENSITY.endInclusive, wild.particleDensity)
        assertEquals(SettingsLimits.REFRESH_SECONDS.first, wild.refreshSeconds)
        assertEquals(SettingsLimits.STALE_MINUTES.first, wild.staleAfterMinutes)
    }

    @Test fun sanitizedLeavesValidSettingsAlone() {
        assertEquals(AppSettings(), AppSettings().sanitized())
    }

    @Test fun sanitizedDropsOutOfRangeTrackWalks() {
        val st = AppSettings(trackWalkMinutes = mapOf("6" to 7, "3" to 0, "4" to 999)).sanitized()
        assertEquals(mapOf("6" to 7), st.trackWalkMinutes)
    }
}
