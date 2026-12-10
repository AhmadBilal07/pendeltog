package dev.trainclock.drammen.domain

import java.time.Duration
import java.time.Instant

enum class ServiceStatus {
    ON_TIME,
    DELAYED,
    CANCELLED,
    REPLACEMENT_BUS,
    /** Provider says estimates are expected to be inaccurate (Entur predictionInaccurate). */
    UNCERTAIN,
    /** No real-time data: timetable only, not verified on time. */
    SCHEDULED_ONLY,
}

enum class TrainLength { SHORT, NORMAL }

/** One departure from Drammen that stops at (and allows alighting at) Oslo S. */
data class Departure(
    val id: String,
    val line: String,
    val destination: String,
    val scheduled: Instant,
    /** Real-time expected departure. Null when the provider has no real-time data. */
    val expected: Instant?,
    /** Latest confirmed track (real-time quay if changed). Null = not announced. */
    val track: String?,
    val scheduledTrack: String?,
    val cancelled: Boolean,
    val replacementBus: Boolean,
    val status: ServiceStatus,
    val length: TrainLength? = null,
    val notices: List<String> = emptyList(),
    val airportExpress: Boolean = false,
    /** Provider-supplied boarding point name for replacement buses, if any. */
    val boardingLocation: String? = null,
) {
    /** Expected if known, otherwise planned. */
    val effective: Instant get() = expected ?: scheduled

    /** The provider supplied a real-time estimate. */
    val realtime: Boolean get() = expected != null

    /** Positive delay in whole minutes, truncated (59 s late = on time, 4 min 30 s = 4). */
    val delayMinutes: Int
        get() {
            val e = expected ?: return 0
            val s = Duration.between(scheduled, e).seconds
            return if (s >= LATE_SECONDS) (s / 60).toInt() else 0
        }

    val trackChanged: Boolean
        get() = track != null && scheduledTrack != null && track != scheduledTrack
}

/** An estimate at least this much later than planned counts as a delay; less is on time. */
private const val LATE_SECONDS = 60L

/** Derive a status from provider flags. Order matters: cancellation wins. */
fun deriveStatus(
    cancelled: Boolean,
    replacementBus: Boolean,
    predictionInaccurate: Boolean,
    scheduled: Instant,
    expected: Instant?,
): ServiceStatus = when {
    cancelled -> ServiceStatus.CANCELLED
    replacementBus -> ServiceStatus.REPLACEMENT_BUS
    predictionInaccurate -> ServiceStatus.UNCERTAIN
    expected == null -> ServiceStatus.SCHEDULED_ONLY
    Duration.between(scheduled, expected).seconds >= LATE_SECONDS -> ServiceStatus.DELAYED
    else -> ServiceStatus.ON_TIME
}
