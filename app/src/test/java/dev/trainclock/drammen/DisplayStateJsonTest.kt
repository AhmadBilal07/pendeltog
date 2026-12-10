package dev.trainclock.drammen

import dev.trainclock.drammen.data.demo.DemoData
import dev.trainclock.drammen.display.BoardState
import dev.trainclock.drammen.display.DisplayInputs
import dev.trainclock.drammen.display.DisplayStateBuilder
import dev.trainclock.drammen.display.toJson
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.domain.SolarCalculator
import dev.trainclock.drammen.settings.AppSettings
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.LocalDate

/** The JSON is the contract with tools/display/bridge.js: these key names must not drift. */
class DisplayStateJsonTest {
    private val now = oslo(2026, 12, 8, 9, 12)

    private fun json(open: Boolean = true): JsonObject {
        val inputs = DisplayInputs(
            now, DepartureFeed(DemoData.departures(now), now), null, DemoData.weather(now),
            SolarCalculator.day(LocalDate.of(2026, 12, 8), 59.74, 10.2045), AppSettings(), BoardState(open, now.plus(Duration.ofSeconds(12))),
        )
        return DisplayStateBuilder.build(inputs).toJson()
    }

    private fun JsonObject.keys(name: String) = getValue(name).jsonObject.keys

    @Test fun topLevelAndNestedKeysMatchTheBridge() {
        val j = json()
        assertEquals(
            setOf("lightMinute", "monthFraction", "solar", "date", "clock", "weather", "card", "following", "followingEmpty", "board", "env"),
            j.keys,
        )
        assertEquals(setOf("rise", "set"), j.keys("solar"))
        assertEquals(setOf("time", "period"), j.keys("clock"))
        assertEquals(setOf("kind", "temp", "condition", "detail"), j.keys("weather"))
        assertTrue(j.keys("card").containsAll(setOf("label", "minutes", "info", "track", "leave", "leaveUrgent", "a11y", "tags")))
        assertEquals(
            setOf("open", "timerLabel", "timerFraction", "featureLabel", "featureTime", "featureDetails", "featureLeave",
                "featureLeaveUrgent", "featureBy", "progress", "footer", "rowsEmpty", "notices", "rows"),
            j.keys("board"),
        )
        assertEquals(setOf("dim", "motion", "fps", "density", "trainLength", "vehicle", "scene", "delayFlag", "shift"), j.keys("env"))
    }

    @Test fun rowsTagsAndFollowingUseTheBridgeFieldNames() {
        val j = json()
        assertEquals(setOf("left", "right"), j.getValue("following").jsonArray.first().jsonObject.keys)
        val row = j.getValue("board").jsonObject.getValue("rows").jsonArray.first().jsonObject
        assertEquals(setOf("time", "line", "dest", "status", "statusClass", "track", "inText", "cancelled"), row.keys)
        assertEquals(2, j.getValue("env").jsonObject.getValue("shift").jsonArray.size)
    }

    @Test fun enumsAreSentAsTheirPageValues() {
        val env = json().getValue("env").jsonObject
        assertEquals("full", env.getValue("motion").jsonPrimitive.content)
        assertEquals("train", env.getValue("vehicle").jsonPrimitive.content)
        assertEquals("short", env.getValue("trainLength").jsonPrimitive.content)
    }

    @Test fun awkwardTextSurvivesEscapingIntact() {
        val tricky = "He said \"hi\" and it's </script> \\ line\nbreak"
        val state = DisplayStateBuilder.build(
            DisplayInputs(now, null, null, null, null, AppSettings(), BoardState()),
        ).let { it.copy(card = it.card.copy(label = tricky, a11y = tricky)) }
        val text = state.toJson().toString()
        assertFalse("a raw newline would break the JS object literal", text.contains('\n'))
        val parsed = Json.parseToJsonElement(text).jsonObject.getValue("card").jsonObject
        assertEquals(tricky, parsed.getValue("label").jsonPrimitive.content)
        assertEquals(tricky, parsed.getValue("a11y").jsonPrimitive.content)
        assertTrue(Json.parseToJsonElement(text).jsonObject.getValue("following") is JsonArray)
    }
}
