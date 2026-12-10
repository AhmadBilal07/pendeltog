package dev.trainclock.drammen.data

import dev.trainclock.drammen.config.RouteConfig
import dev.trainclock.drammen.data.Network.fetch
import dev.trainclock.drammen.data.entur.EnturParser
import dev.trainclock.drammen.data.entur.EnturQueries
import dev.trainclock.drammen.data.entur.EnturResult
import dev.trainclock.drammen.time.Oslo
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.time.Duration
import java.time.Instant
import java.time.format.DateTimeFormatter

class EnturClient(private val http: OkHttpClient, private val config: RouteConfig) {
    suspend fun departures(start: Instant, range: Duration, count: Int, now: Instant): EnturResult {
        val body = buildJsonObject {
            put("query", EnturQueries.DEPARTURES)
            putJsonObject("variables") {
                put("id", config.originStopPlaceId)
                put("start", DateTimeFormatter.ISO_OFFSET_DATE_TIME.format(start.atZone(Oslo.ZONE)))
                put("range", range.seconds.toInt())
                put("n", count)
            }
        }.toString()
        val request = Request.Builder()
            .url(config.enturUrl)
            .header("ET-Client-Name", config.enturClientName)
            .header("Accept", "application/json")
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        return http.fetch(request) { r ->
            Network.requireSuccess(r, "Entur", now)
            EnturParser.parse(Network.jsonObject(r, "Entur"), config.destinationStopPlaceIds)
        }
    }
}
