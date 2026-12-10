package dev.trainclock.drammen.domain

import java.time.Instant

/** Last successful departure fetch. [demo] marks fixture data, which must never look live. */
data class DepartureFeed(val departures: List<Departure>, val fetchedAt: Instant, val demo: Boolean = false)
