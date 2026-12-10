package dev.trainclock.drammen.data

import dev.trainclock.drammen.config.RouteConfig
import dev.trainclock.drammen.data.Network.fetch
import dev.trainclock.drammen.data.met.MetParser
import dev.trainclock.drammen.domain.SolarDay
import dev.trainclock.drammen.domain.WeatherFeed
import dev.trainclock.drammen.time.Oslo
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.time.Instant
import java.time.LocalDate
import java.util.Locale

sealed interface ForecastResult {
    data class Fresh(val feed: WeatherFeed, val expires: Instant?) : ForecastResult
    /** 304: the cached forecast is still current; [expires] is the new expiry, if the server sent one. */
    data class NotModified(val expires: Instant?) : ForecastResult
}

class MetClient(private val http: OkHttpClient, private val config: RouteConfig) {
    private fun coord(v: Double) = String.format(Locale.ROOT, "%.4f", v)

    private fun url(path: String): HttpUrl.Builder = config.metBaseUrl.toHttpUrl().newBuilder()
        .addPathSegments(path)
        .addQueryParameter("lat", coord(config.latitude))
        .addQueryParameter("lon", coord(config.longitude))

    suspend fun forecast(lastModified: String?, now: Instant): ForecastResult {
        val url = url("weatherapi/locationforecast/2.0/compact")
            .addQueryParameter("altitude", config.altitudeM.toString())
            .build()
        val request = Request.Builder().url(url).apply { lastModified?.let { header("If-Modified-Since", it) } }.build()
        return http.fetch(request) { r ->
            val expires = Network.httpDate(r, "Expires")
            if (r.code == 304) return@fetch ForecastResult.NotModified(expires)
            Network.requireSuccess(r, "MET", now) // 203 = deprecated product version, still valid data
            ForecastResult.Fresh(MetParser.forecast(Network.jsonObject(r, "MET"), now, expires, r.header("Last-Modified")), expires)
        }
    }

    suspend fun sun(date: LocalDate, now: Instant): SolarDay? {
        val offset = date.atTime(12, 0).atZone(Oslo.ZONE).offset.id
        val url = url("weatherapi/sunrise/3.0/sun")
            .addQueryParameter("date", date.toString())
            .addQueryParameter("offset", offset)
            .build()
        return http.fetch(Request.Builder().url(url).build()) { r ->
            Network.requireSuccess(r, "MET Sunrise", now)
            MetParser.sun(Network.jsonObject(r, "MET Sunrise"), date)
        }
    }
}
