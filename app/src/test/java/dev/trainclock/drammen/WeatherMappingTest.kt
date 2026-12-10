package dev.trainclock.drammen

import dev.trainclock.drammen.domain.WeatherKind
import dev.trainclock.drammen.domain.WeatherMapping
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WeatherMappingTest {
    @Test fun symbolMapping() {
        assertEquals(WeatherKind.CLEAR, WeatherMapping.kind("clearsky_night", null, null))
        assertEquals(WeatherKind.PARTLY, WeatherMapping.kind("fair_day", null, null))
        assertEquals(WeatherKind.CLOUDY, WeatherMapping.kind("cloudy", null, null))
        assertEquals(WeatherKind.FOG, WeatherMapping.kind("fog", null, null))
        assertEquals(WeatherKind.LIGHT_SNOW, WeatherMapping.kind("lightsnow", null, 0.3))
        assertEquals(WeatherKind.HEAVY_SNOW, WeatherMapping.kind("snow", null, 2.0))
        assertEquals(WeatherKind.HEAVY_SNOW, WeatherMapping.kind("heavysnowshowers_day", null, null))
        assertEquals(WeatherKind.SLEET, WeatherMapping.kind("lightsleetshowers_day", null, null))
        assertEquals(WeatherKind.THUNDER, WeatherMapping.kind("rainandthunder", null, null))
        assertEquals(WeatherKind.SHOWERS, WeatherMapping.kind("rainshowers_day", null, null))
        assertEquals(WeatherKind.RAIN, WeatherMapping.kind("heavyrain", null, null))
        assertEquals(WeatherKind.CLOUDY, WeatherMapping.kind(null, 95.0, null))
    }

    @Test fun degreesAndWindChill() {
        assertEquals("−5°", WeatherMapping.degrees(-4.6))
        assertEquals("+4°", WeatherMapping.degrees(4.4))
        assertEquals("0°", WeatherMapping.degrees(-0.4))
        assertNull(WeatherMapping.windChill(15.0, 5.0))
        assertNull(WeatherMapping.windChill(-5.0, 0.5))
        val wc = WeatherMapping.windChill(-5.0, 5.0)!!
        assertTrue(wc < -9 && wc > -13)
    }
}
