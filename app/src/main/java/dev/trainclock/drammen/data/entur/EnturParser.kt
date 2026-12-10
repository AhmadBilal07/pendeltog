package dev.trainclock.drammen.data.entur

import dev.trainclock.drammen.data.ProviderFormatException
import dev.trainclock.drammen.data.json.arr
import dev.trainclock.drammen.data.json.bool
import dev.trainclock.drammen.data.json.instant
import dev.trainclock.drammen.data.json.obj
import dev.trainclock.drammen.data.json.str
import dev.trainclock.drammen.domain.Departure
import dev.trainclock.drammen.domain.deriveStatus
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

/**
 * Entur Journey Planner v3 query: departures from the origin stop place, each with the
 * service journey's remaining calls so we can verify it actually stops (and allows
 * alighting) at Oslo S after Drammen. Field names checked against the published schema
 * (EstimatedCall, SJEstimatedCalls, StopPlace) and run against the live API on 2026-12-08.
 */
object EnturQueries {
    val DEPARTURES = """
        query Departures(${'$'}id: String!, ${'$'}start: DateTime!, ${'$'}range: Int!, ${'$'}n: Int!) {
          stopPlace(id: ${'$'}id) {
            id
            name
            estimatedCalls(startTime: ${'$'}start, timeRange: ${'$'}range, numberOfDepartures: ${'$'}n,
                           arrivalDeparture: departures, includeCancelledTrips: true) {
              aimedDepartureTime
              expectedDepartureTime
              realtime
              cancellation
              predictionInaccurate
              forBoarding
              date
              quay { id publicCode name }
              scheduledQuay { id publicCode name }
              destinationDisplay { frontText }
              situations { id summary { value language } description { value language } }
              serviceJourney {
                id
                transportSubmode
                line { id publicCode name transportMode transportSubmode operator { id name } }
              }
              serviceJourneyEstimatedCalls {
                next {
                  forAlighting
                  cancellation
                  quay { id stopPlace { id parent { id } } }
                }
              }
            }
          }
        }
    """.trimIndent()
}

data class EnturResult(
    val stopPlaceName: String?,
    val departures: List<Departure>,
    /** Calls dropped because they do not serve the destination, are not boardable, or are not trains/rail buses. */
    val ignored: Int,
)

class EnturFormatException(message: String) : ProviderFormatException(message)

object EnturParser {

    fun parse(root: JsonObject, destinationStopIds: Set<String>): EnturResult {
        root["errors"]?.let { errs ->
            if (errs is JsonArray && errs.isNotEmpty()) {
                val msg = (errs.first() as? JsonObject)?.str("message") ?: "GraphQL error"
                throw EnturFormatException(msg)
            }
        }
        val data = root.obj("data") ?: throw EnturFormatException("Missing data")
        val stop = data.obj("stopPlace") ?: throw EnturFormatException("Stop place not found")
        val calls = stop.arr("estimatedCalls") ?: throw EnturFormatException("Missing estimatedCalls")
        var ignored = 0
        val out = ArrayList<Departure>()
        for (el in calls) {
            val d = (el as? JsonObject)?.let { parseCall(it, destinationStopIds) }
            if (d == null) ignored++ else out += d
        }
        return EnturResult(stop.str("name"), out, ignored)
    }

    internal fun parseCall(c: JsonObject, dest: Set<String>): Departure? {
        if (c.bool("forBoarding") == false) return null
        val sj = c.obj("serviceJourney") ?: return null
        val line = sj.obj("line")
        val mode = line?.str("transportMode")
        val submode = sj.str("transportSubmode") ?: line?.str("transportSubmode")
        val replacementBus = mode == "bus" && submode == "railReplacementBus"
        if (mode != "rail" && !replacementBus) return null

        // Must call at Oslo S later in the journey, with alighting allowed.
        val next = c.obj("serviceJourneyEstimatedCalls")?.arr("next") ?: return null
        val destCall = next.asSequence().mapNotNull { it as? JsonObject }.firstOrNull { n ->
            val sp = n.obj("quay")?.obj("stopPlace")
            val ids = setOfNotNull(sp?.str("id"), sp?.obj("parent")?.str("id"))
            ids.any { it in dest }
        } ?: return null
        if (destCall.bool("forAlighting") == false) return null

        val journeyId = sj.str("id") ?: return null
        val aimed = c.instant("aimedDepartureTime") ?: return null
        val realtime = c.bool("realtime") == true
        val expected = if (realtime) c.instant("expectedDepartureTime") else null
        val cancelled = c.bool("cancellation") == true || destCall.bool("cancellation") == true
        val inaccurate = c.bool("predictionInaccurate") == true
        val quay = c.obj("quay")
        val scheduledQuay = c.obj("scheduledQuay")
        val operatorName = line?.obj("operator")?.str("name").orEmpty()
        val publicCode = line?.str("publicCode").orEmpty()
        val airport = submode == "airportLinkRail" || operatorName.contains("Flytoget", ignoreCase = true) ||
            publicCode.startsWith("FLY", ignoreCase = true)

        val notices = c.arr("situations").orEmpty().mapNotNull { s -> (s as? JsonObject)?.let(::situationText) }.toMutableList()
        if (destCall.bool("cancellation") == true && c.bool("cancellation") != true) {
            notices.add(0, "This departure does not stop at Oslo S today.")
        }
        val boarding = if (replacementBus) listOfNotNull(quay?.str("name"), quay?.str("publicCode")?.let { "stop $it" })
            .joinToString(", ").ifBlank { null } else null

        return Departure(
            id = "$journeyId|${c.str("date") ?: ""}|$aimed",
            line = publicCode.ifBlank { if (replacementBus) "Bus" else line?.str("name").orEmpty() },
            destination = c.obj("destinationDisplay")?.str("frontText") ?: line?.str("name").orEmpty(),
            scheduled = aimed,
            expected = expected,
            track = quay?.str("publicCode")?.ifBlank { null },
            scheduledTrack = scheduledQuay?.str("publicCode")?.ifBlank { null },
            cancelled = cancelled,
            replacementBus = replacementBus,
            status = deriveStatus(cancelled, replacementBus, inaccurate, aimed, expected),
            length = null, // not supplied by Entur; never inferred from line code
            notices = notices.distinct(),
            airportExpress = airport,
            boardingLocation = boarding,
        )
    }

    private fun situationText(s: JsonObject): String? {
        fun pick(arr: JsonArray?): String? {
            val items = arr.orEmpty().mapNotNull { it as? JsonObject }
            val en = items.firstOrNull { it.str("language")?.startsWith("en") == true }
            return (en ?: items.firstOrNull())?.str("value")?.trim()?.ifBlank { null }
        }
        return pick(s.arr("summary")) ?: pick(s.arr("description"))
    }
}
