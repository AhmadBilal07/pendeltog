package dev.trainclock.drammen

import dev.trainclock.drammen.data.entur.EnturFormatException
import dev.trainclock.drammen.data.entur.EnturParser
import dev.trainclock.drammen.domain.ServiceStatus
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EnturParserTest {
    /** Synthetic response shaped after the published Entur schema (not a captured live payload). */
    private val enturSample = """
    {"data":{"stopPlace":{"id":"NSR:StopPlace:11","name":"Drammen stasjon","estimatedCalls":[
      {"aimedDepartureTime":"2026-12-08T09:22:00+01:00","expectedDepartureTime":"2026-12-08T09:26:00+01:00",
       "realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
       "quay":{"id":"NSR:Quay:1","publicCode":"4","name":"Drammen stasjon"},"scheduledQuay":{"id":"NSR:Quay:2","publicCode":"3","name":"Drammen stasjon"},
       "destinationDisplay":{"frontText":"Eidsvoll"},
       "situations":[{"id":"s1","summary":[{"value":"Innstilt","language":"no"},{"value":"Signal fault at Asker","language":"en"}],"description":[]}],
       "serviceJourney":{"id":"VYG:ServiceJourney:1","transportSubmode":"regionalRail","line":{"id":"VYG:Line:R11","publicCode":"RE11","name":"x","transportMode":"rail","transportSubmode":"regionalRail","operator":{"id":"o","name":"Vy"}}},
       "serviceJourneyEstimatedCalls":{"next":[
          {"forAlighting":true,"cancellation":false,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:Asker","parent":null}}},
          {"forAlighting":true,"cancellation":false,"quay":{"id":"q2","stopPlace":{"id":"NSR:StopPlace:59872","parent":null}}}]}},
      {"aimedDepartureTime":"2026-12-08T09:30:00+01:00","expectedDepartureTime":"2026-12-08T09:30:00+01:00",
       "realtime":false,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
       "quay":{"id":"q","publicCode":"5","name":"Drammen stasjon"},"scheduledQuay":{"id":"q","publicCode":"5","name":"Drammen stasjon"},
       "destinationDisplay":{"frontText":"Kongsberg"},"situations":[],
       "serviceJourney":{"id":"VYG:ServiceJourney:2","transportSubmode":null,"line":{"id":"L","publicCode":"R12","name":"x","transportMode":"rail","transportSubmode":"localRail","operator":{"id":"o","name":"Vy"}}},
       "serviceJourneyEstimatedCalls":{"next":[{"forAlighting":true,"cancellation":false,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:Hokksund","parent":null}}}]}},
      {"aimedDepartureTime":"2026-12-08T09:40:00+01:00","expectedDepartureTime":"2026-12-08T09:40:00+01:00",
       "realtime":true,"cancellation":false,"predictionInaccurate":true,"forBoarding":true,"date":"2026-12-08",
       "quay":{"id":"bq","publicCode":"B","name":"Drammen stasjon bussterminal"},"scheduledQuay":{"id":"bq","publicCode":"B","name":"x"},
       "destinationDisplay":{"frontText":"Oslo S"},"situations":[],
       "serviceJourney":{"id":"BUS:1","transportSubmode":"railReplacementBus","line":{"id":"L","publicCode":"","name":"Buss for tog","transportMode":"bus","transportSubmode":"railReplacementBus","operator":null}},
       "serviceJourneyEstimatedCalls":{"next":[{"forAlighting":true,"cancellation":false,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:child","parent":{"id":"NSR:StopPlace:59872"}}}}]}},
      {"aimedDepartureTime":"2026-12-08T09:45:00+01:00","expectedDepartureTime":"2026-12-08T09:45:00+01:00",
       "realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
       "quay":{"id":"q","publicCode":"6","name":"x"},"scheduledQuay":{"id":"q","publicCode":"6","name":"x"},
       "destinationDisplay":{"frontText":"Oslo lufthavn"},"situations":[],
       "serviceJourney":{"id":"FLT:1","transportSubmode":"airportLinkRail","line":{"id":"L","publicCode":"FLY1","name":"x","transportMode":"rail","transportSubmode":"airportLinkRail","operator":{"id":"f","name":"Flytoget"}}},
       "serviceJourneyEstimatedCalls":{"next":[{"forAlighting":true,"cancellation":true,"quay":{"id":"q","stopPlace":{"id":"NSR:StopPlace:59872","parent":null}}}]}},
      {"aimedDepartureTime":"2026-12-08T09:50:00+01:00","expectedDepartureTime":"2026-12-08T09:50:00+01:00",
       "realtime":true,"cancellation":false,"predictionInaccurate":false,"forBoarding":true,"date":"2026-12-08",
       "quay":{"id":"q","publicCode":"1","name":"x"},"scheduledQuay":{"id":"q","publicCode":"1","name":"x"},
       "destinationDisplay":{"frontText":"Konnerud"},"situations":[],
       "serviceJourney":{"id":"CITY:1","transportSubmode":"localBus","line":{"id":"L","publicCode":"101","name":"x","transportMode":"bus","transportSubmode":"localBus","operator":null}},
       "serviceJourneyEstimatedCalls":{"next":[]}}
    ]}}}
    """.trimIndent()

    @Test fun enturParsing() {
        val r = EnturParser.parse(Json.parseToJsonElement(enturSample).jsonObject, setOf("NSR:StopPlace:59872"))
        assertEquals("Drammen stasjon", r.stopPlaceName)
        assertEquals(3, r.departures.size) // R12 to Kongsberg and city bus dropped
        assertEquals(2, r.ignored)
        val re11 = r.departures[0]
        assertEquals("RE11", re11.line)
        assertEquals(4, re11.delayMinutes)
        assertEquals("4", re11.track)
        assertTrue(re11.trackChanged)
        assertEquals(listOf("Signal fault at Asker"), re11.notices)
        assertNull(re11.length)
        val bus = r.departures[1]
        assertTrue(bus.replacementBus)
        assertEquals(ServiceStatus.REPLACEMENT_BUS, bus.status)
        assertEquals("Bus", bus.line)
        assertEquals("Drammen stasjon bussterminal, stop B", bus.boardingLocation)
        val fly = r.departures[2]
        assertTrue(fly.airportExpress)
        assertTrue(fly.cancelled) // does not stop at Oslo S today
        assertFalse(fly.notices.isEmpty())
    }

    @Test(expected = EnturFormatException::class)
    fun enturGraphqlErrorsSurface() {
        EnturParser.parse(Json.parseToJsonElement("""{"errors":[{"message":"Bad"}]}""").jsonObject, emptySet())
    }

    @Test fun scheduledOnlyFromEntur() {
        val json = enturSample.replace("\"realtime\":true,\"cancellation\":false,\"predictionInaccurate\":false,\"forBoarding\":true",
            "\"realtime\":false,\"cancellation\":false,\"predictionInaccurate\":false,\"forBoarding\":true")
        val d = EnturParser.parse(Json.parseToJsonElement(json).jsonObject, setOf("NSR:StopPlace:59872")).departures[0]
        assertNull(d.expected)
        assertEquals(ServiceStatus.SCHEDULED_ONLY, d.status)
    }
}
