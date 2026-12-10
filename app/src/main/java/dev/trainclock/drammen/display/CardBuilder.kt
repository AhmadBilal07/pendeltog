package dev.trainclock.drammen.display

import dev.trainclock.drammen.display.DisplayFormat.ROUTE_LABEL
import dev.trainclock.drammen.display.DisplayFormat.lineName
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.domain.Plan
import dev.trainclock.drammen.domain.PlanKind
import dev.trainclock.drammen.domain.ServiceStatus
import dev.trainclock.drammen.domain.SkipReason
import dev.trainclock.drammen.time.Oslo

/** The "Next to Oslo S" card. */
internal object CardBuilder {
    private const val MAX_TAGS = 3

    fun build(plan: Plan?, feed: DepartureFeed?, error: String?, stale: Boolean): CardView {
        if (plan == null || feed == null) return waitingForData(offline = error != null)
        val p = plan.primary
        if (p == null || plan.kind == PlanKind.NONE) return noTrains(feed, stale)

        val label = if (plan.skipReason != null) "Next catchable to $ROUTE_LABEL" else "Next to $ROUTE_LABEL"
        val leave = DisplayFormat.leaveText(plan)
        val delay = p.delayMinutes.takeIf { it > 0 }?.let { "Delayed ${it}min" }
        val tags = DisplayFormat.feedTags(feed, stale).toMutableList()
        when (p.status) {
            ServiceStatus.UNCERTAIN -> tags += Tag("Estimate uncertain", TagKind.ALERT)
            ServiceStatus.REPLACEMENT_BUS -> tags += Tag(p.boardingLocation?.let { "Bus from $it" } ?: "Bus stop not announced", TagKind.ALERT)
            ServiceStatus.SCHEDULED_ONLY -> tags += Tag("Timetable only · no live data")
            else -> Unit
        }
        when (plan.skipReason) {
            SkipReason.EARLIER_CANCELLED -> tags += Tag("Earlier train cancelled", TagKind.ALERT)
            SkipReason.EARLIER_TOO_TIGHT -> tags += Tag("Earlier train too tight", TagKind.ALERT)
            SkipReason.RUN_TOO_SOON -> tags += Tag("Earlier train too late to catch", TagKind.ALERT)
            null -> Unit
        }
        if (p.airportExpress) tags += Tag("Flytoget · check ticket")

        val minutes = plan.departureMinutes ?: 0
        val trackText = DisplayFormat.trackText(p)
        val a11y = buildString {
            append("$label: ${lineName(p)} at ${Oslo.time12(p.scheduled)}, departs in ${DisplayFormat.minutes(minutes)}")
            if (delay != null) append(", delayed ${DisplayFormat.minutes(p.delayMinutes.toLong())}")
            append(". $trackText. ${leave.text}. Tap for departure board.")
        }
        return CardView(
            label = label,
            minutes = minutes.toString(),
            info = "${Oslo.time12(p.scheduled)} · ${lineName(p)}",
            delay = delay,
            track = trackText,
            leave = leave.text,
            leaveUrgent = leave.urgent,
            tags = tags.take(MAX_TAGS),
            a11y = a11y,
        )
    }

    private fun waitingForData(offline: Boolean) = CardView(
        label = "Next to $ROUTE_LABEL",
        minutes = "—",
        info = if (offline) "Departures unavailable" else "Loading departures…",
        delay = null,
        track = "Track —",
        leave = if (offline) "Offline" else "",
        leaveUrgent = false,
        tags = if (offline) listOf(Tag("No connection", TagKind.ALERT)) else emptyList(),
        a11y = if (offline) "Departures unavailable, no connection" else "Loading departures",
    )

    private fun noTrains(feed: DepartureFeed, stale: Boolean) = CardView(
        label = "Next to $ROUTE_LABEL",
        minutes = "—",
        info = "No upcoming trains",
        delay = null,
        track = "Track —",
        leave = "—",
        leaveUrgent = false,
        tags = DisplayFormat.feedTags(feed, stale),
        a11y = "No upcoming trains to $ROUTE_LABEL",
    )
}
