package dev.trainclock.drammen

import dev.trainclock.drammen.data.HttpStatusException
import dev.trainclock.drammen.data.Network
import dev.trainclock.drammen.data.ProviderFormatException
import dev.trainclock.drammen.data.RefreshOutcome
import dev.trainclock.drammen.data.toRefreshFailure
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.IOException
import java.time.Duration
import javax.net.ssl.SSLHandshakeException

class NetworkTest {
    private val now = oslo(2026, 12, 8, 9, 12)

    private fun response(retryAfter: String?, code: Int = 429): Response =
        Response.Builder()
            .request(Request.Builder().url("https://example.test/").build())
            .protocol(Protocol.HTTP_1_1).code(code).message("x")
            .apply { retryAfter?.let { header("Retry-After", it) } }
            .build()

    @Test fun retryAfterAsSeconds() {
        assertEquals(Duration.ofSeconds(30), Network.retryAfter(response("30"), now))
        assertEquals(Duration.ofSeconds(1), Network.retryAfter(response("0"), now))
        assertEquals(Duration.ofSeconds(1), Network.retryAfter(response("-5"), now))
    }

    @Test fun retryAfterIsCappedAtOneHour() {
        assertEquals(Duration.ofHours(1), Network.retryAfter(response("999999"), now))
        // An HTTP date far in the future must not park a provider for days.
        assertEquals(Duration.ofHours(1), Network.retryAfter(response("Wed, 21 Oct 2037 07:28:00 GMT"), now))
    }

    @Test fun retryAfterAsHttpDate() {
        val d = Network.retryAfter(response("Tue, 08 Dec 2026 08:42:00 GMT"), now) // 09:42 Oslo = 30 min after 09:12
        assertEquals(Duration.ofMinutes(30), d)
    }

    @Test fun retryAfterIgnoresPastMalformedAndMissing() {
        assertNull(Network.retryAfter(response("Mon, 07 Dec 2026 08:00:00 GMT"), now))
        assertNull(Network.retryAfter(response("soon"), now))
        assertNull(Network.retryAfter(response(null), now))
    }

    @Test fun failuresMapToShortUserMessages() {
        assertEquals("Rate limited by provider", HttpStatusException(429, Duration.ofSeconds(5), "x").toRefreshFailure().message)
        assertEquals(Duration.ofSeconds(5), HttpStatusException(429, Duration.ofSeconds(5), "x").toRefreshFailure().retryAfter)
        assertEquals("Request refused (check client name / User-Agent)", HttpStatusException(403, null, "x").toRefreshFailure().message)
        assertEquals("Request rejected (404)", HttpStatusException(404, null, "x").toRefreshFailure().message)
        assertEquals("Server error 503", HttpStatusException(503, null, "x").toRefreshFailure().message)
        assertEquals("Unexpected data: no stop", ProviderFormatException("no stop").toRefreshFailure().message)
        assertEquals("No connection", IOException("boom").toRefreshFailure().message)
        assertEquals(
            "Secure connection failed (check the device date and time)",
            SSLHandshakeException("bad cert").toRefreshFailure().message,
        )
    }

    @Test fun unknownErrorsNeverLeakRawMessages() {
        val failed: RefreshOutcome.Failed = IllegalStateException("<html>secret page</html>").toRefreshFailure()
        assertEquals("IllegalStateException", failed.message)
    }
}
