package dev.trainclock.drammen.display

import dev.trainclock.drammen.domain.Departure
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.domain.Plan
import dev.trainclock.drammen.domain.PlanKind
import dev.trainclock.drammen.domain.ServiceStatus
import dev.trainclock.drammen.time.Oslo

/** The leave instruction shown on the card and the board, and whether it should look urgent. */
internal data class LeaveText(val text: String, val urgent: Boolean)

/** Text formatting shared by the card and the board, so each phrase is defined once. */
internal object DisplayFormat {
    const val ROUTE_LABEL = "Oslo S"

    fun lineName(d: Departure) = if (d.replacementBus && d.line.isBlank()) "Bus" else d.line

    /** "Track 4", "Bus replacement" or "Track —". */
    fun trackText(d: Departure): String = when {
        d.replacementBus -> "Bus replacement"
        d.track != null -> "Track ${d.track}"
        else -> "Track —"
    }

    /** Same, short enough for the narrow "After that" box: "Track 4", "Bus" or "Track —". */
    fun trackShort(d: Departure): String = if (d.replacementBus) "Bus" else trackText(d)

    /** "1 minute", "5 minutes" (screen readers). */
    fun minutes(n: Long) = if (n == 1L) "$n minute" else "$n minutes"

    /** Demo and offline markers; shown on the card whenever the feed is not live and fresh. */
    fun feedTags(feed: DepartureFeed, stale: Boolean): List<Tag> = buildList {
        if (feed.demo) add(Tag("Demo data", TagKind.ALERT))
        if (stale) add(Tag("Offline · updated ${Oslo.time12(feed.fetchedAt)}", TagKind.ALERT))
    }

    /** Leave instruction. Uncertain and bus departures get "~" rather than a confident number. */
    fun leaveText(plan: Plan): LeaveText {
        val p = plan.primary ?: return LeaveText("—", false)
        val leave = plan.leaveMinutes ?: return LeaveText("—", false)
        if (plan.kind == PlanKind.TOO_LATE) return LeaveText("Too late now", true)
        if (plan.kind == PlanKind.MAY_MISS) return LeaveText("May miss train", true)
        val approx = p.status == ServiceStatus.UNCERTAIN || p.replacementBus
        return when {
            plan.mustRun -> LeaveText("Run now", true)
            leave <= 0 -> LeaveText("Leave now", true)
            approx -> LeaveText("Leave in ~$leave min", false)
            else -> LeaveText("Leave in $leave min", false)
        }
    }
}
