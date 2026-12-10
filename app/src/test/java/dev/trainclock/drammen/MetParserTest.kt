package dev.trainclock.drammen

import dev.trainclock.drammen.data.met.MetParser
import dev.trainclock.drammen.domain.SolarSource
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

class MetParserTest {
    @Test fun metCompactParsing() {
        val json = """
        {"type":"Feature","properties":{"meta":{"updated_at":"2026-12-08T08:30:00Z","units":{}},
         "timeseries":[
          {"time":"2026-12-08T08:00:00Z","data":{"instant":{"details":{"air_temperature":-5.2,"wind_speed":1.4,"cloud_area_fraction":3.1}},
            "next_1_hours":{"summary":{"symbol_code":"clearsky_day"},"details":{"precipitation_amount":0.0}}}},
          {"time":"2026-12-08T09:00:00Z","data":{"instant":{"details":{"air_temperature":-4.0,"wind_speed":2.0}},
            "next_6_hours":{"summary":{"symbol_code":"lightsnow"}}}}
         ]}}
        """.trimIndent()
        val feed = MetParser.forecast(Json.parseToJsonElement(json).jsonObject, Instant.parse("2026-12-08T08:31:00Z"), null, null)
        assertEquals(2, feed.steps.size)
        val cur = feed.current(Instant.parse("2026-12-08T08:40:00Z"))!!
        assertEquals("clearsky_day", cur.symbolCode)
        assertEquals("lightsnow", feed.steps[1].symbolCode)
        assertNull(feed.current(Instant.parse("2026-12-08T14:00:00Z")))
    }

    @Test fun sunriseParsing() {
        val json = """{"properties":{"sunrise":{"time":"2026-12-08T09:10+01:00"},"sunset":{"time":"2026-12-08T15:15+01:00"}}}"""
        val day = MetParser.sun(Json.parseToJsonElement(json).jsonObject, LocalDate.of(2026, 12, 8))!!
        assertEquals(550.0, day.sunriseMinute, 0.01)
        assertEquals(915.0, day.sunsetMinute, 0.01)
    }

    @Test fun sunriseIsTaggedAsMetData() {
        val json = """{"properties":{"sunrise":{"time":"2026-12-08T09:10+01:00"},"sunset":{"time":"2026-12-08T15:15+01:00"}}}"""
        assertEquals(SolarSource.MET, MetParser.sun(Json.parseToJsonElement(json).jsonObject, LocalDate.of(2026, 12, 8))!!.source)
    }
}
