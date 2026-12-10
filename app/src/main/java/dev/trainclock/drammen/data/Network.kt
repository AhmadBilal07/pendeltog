package dev.trainclock.drammen.data

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException

object Network {
    private val MAX_RETRY_AFTER: Duration = Duration.ofHours(1)

    fun client(userAgent: String): OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .callTimeout(20, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .addInterceptor { chain ->
            chain.proceed(chain.request().newBuilder().header("User-Agent", userAgent).build())
        }
        .build()

    /**
     * Cancellable suspend call. [block] runs on OkHttp's thread (off the main thread) and must
     * consume the response body.
     */
    suspend fun <T> OkHttpClient.fetch(request: Request, block: (Response) -> T): T = suspendCancellableCoroutine { cont ->
        val call = newCall(request)
        cont.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) { if (cont.isActive) cont.resumeWithException(e) }
            override fun onResponse(call: Call, response: Response) {
                response.use {
                    val result = try { Result.success(block(it)) } catch (e: Exception) { Result.failure(e) }
                    if (cont.isActive) cont.resumeWith(result)
                }
            }
        })
    }

    /** Throws [HttpStatusException] (with any Retry-After) unless the response is 2xx. */
    fun requireSuccess(r: Response, provider: String, now: Instant) {
        if (!r.isSuccessful) throw HttpStatusException(r.code, retryAfter(r, now), "$provider HTTP ${r.code}")
    }

    /** Parses the body as a JSON object; anything else is a [ProviderFormatException]. */
    fun jsonObject(r: Response, provider: String): JsonObject {
        val text = r.body?.string().orEmpty()
        if (text.isBlank()) throw ProviderFormatException("$provider: empty response")
        return try {
            Json.parseToJsonElement(text) as? JsonObject ?: throw ProviderFormatException("$provider: expected a JSON object")
        } catch (e: IllegalArgumentException) {
            throw ProviderFormatException("$provider: malformed response")
        }
    }

    /** Retry-After as seconds or an HTTP date, capped at one hour. */
    fun retryAfter(r: Response, now: Instant): Duration? {
        val v = r.header("Retry-After")?.trim() ?: return null
        val wait = v.toLongOrNull()?.let { Duration.ofSeconds(it.coerceAtLeast(1)) }
            ?: runCatching { Duration.between(now, ZonedDateTime.parse(v, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant()) }
                .getOrNull()?.takeIf { !it.isNegative }
        return wait?.let { minOf(it, MAX_RETRY_AFTER) }
    }

    fun httpDate(r: Response, name: String): Instant? = r.header(name)?.let {
        runCatching { ZonedDateTime.parse(it, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant() }.getOrNull()
    }
}
