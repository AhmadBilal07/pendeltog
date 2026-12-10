package dev.trainclock.drammen.data

import java.io.IOException
import java.time.Duration
import javax.net.ssl.SSLException

internal const val TAG = "TrainClock"

sealed interface RefreshOutcome {
    data object Ok : RefreshOutcome
    /** Another refresh of the same data is already running; nothing was fetched. */
    data object Skipped : RefreshOutcome
    data class Failed(val message: String, val retryAfter: Duration?) : RefreshOutcome
}

/** Short, user-readable reason for a failed refresh. Never includes raw response text. */
internal fun Exception.toRefreshFailure(): RefreshOutcome.Failed = when (this) {
    is HttpStatusException -> RefreshOutcome.Failed(
        when (code) {
            429 -> "Rate limited by provider"
            403 -> "Request refused (check client name / User-Agent)"
            in 400..499 -> "Request rejected ($code)"
            else -> "Server error $code"
        }, retryAfter,
    )
    is ProviderFormatException -> RefreshOutcome.Failed("Unexpected data: $message", null)
    is SSLException -> RefreshOutcome.Failed("Secure connection failed (check the device date and time)", null)
    is IOException -> RefreshOutcome.Failed("No connection", null)
    else -> RefreshOutcome.Failed(javaClass.simpleName, null)
}
