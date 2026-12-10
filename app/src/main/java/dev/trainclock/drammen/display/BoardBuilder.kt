package dev.trainclock.drammen.display

import dev.trainclock.drammen.display.DisplayFormat.ROUTE_LABEL
import dev.trainclock.drammen.display.DisplayFormat.lineName
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.domain.DeparturePlanner
import dev.trainclock.drammen.domain.Plan
import dev.trainclock.drammen.domain.PlanKind
import dev.trainclock.drammen.domain.PlannerSettings
import dev.trainclock.drammen.domain.ServiceStatus
import dev.trainclock.drammen.domain.SkipReason
import dev.trainclock.drammen.settings.DataMode
import dev.trainclock.drammen.time.Countdown
import dev.trainclock.drammen.time.Oslo
import java.time.Duration
import java.time.Instant

/** The departure board: highlighted train, notices, the other departures and the auto-close timer. */
internal object BoardBuilder {
    /** The leave-by bar drains over 20 minutes. */
    private const val LEAVE_BAR_SECONDS = 20 * 60.0
    private const val MAX_NOTICES = 4

    fun build(i: DisplayInputs, plan: Plan?, feed: DepartureFeed?, stale: Boolean, planner: PlannerSettings): BoardView {
        val now = i.now
        val p = plan?.primary
        val leave = plan?.let { DisplayFormat.leaveText(it) } ?: LeaveText("—", false)
        val timeLeft = i.board.closesAt?.let { Duration.between(now, it) }?.takeIf { !it.isNegative } ?: Duration.ZERO
        val timerSeconds = (timeLeft.toMillis() + 999) / 1000
        // Exact seconds to leave-by, not whole minutes, so the bar moves smoothly.
        val leaveSecondsLeft = plan?.leaveBy?.let { Duration.between(now, it).toMillis() / 1000.0 } ?: 0.0
        val details = if (p == null || plan == null) "" else listOfNotNull(
            lineName(p), p.destination, DisplayFormat.trackText(p),
            p.delayMinutes.takeIf { it > 0 }?.let { "+$it min" },
            "${plan.departureMinutes} min",
        ).joinToString(" · ")

        return BoardView(
            open = i.board.open,
            timerLabel = "Closes in $timerSeconds s",
            timerFraction = (timeLeft.toMillis().toDouble() / BoardState.TIMEOUT.toMillis()).coerceIn(0.0, 1.0),
            featureLabel = featureLabel(plan),
            featureTime = p?.let { Oslo.time12(it.effective) } ?: "—",
            featureDetails = details,
            featureLeave = leave.text.uppercase(),
            featureLeaveUrgent = leave.urgent,
            featureBy = plan?.leaveBy?.takeIf { plan.kind == PlanKind.CATCHABLE && !plan.mustRun }?.let { "Leave by ${Oslo.time12(it)}" } ?: "",
            progress = (leaveSecondsLeft / LEAVE_BAR_SECONDS).coerceIn(0.0, 1.0),
            notices = notices(i, plan, feed, stale, planner),
            rows = rows(plan, planner, now),
            rowsEmpty = if (feed == null) "" else "No other departures in the loaded window",
            footer = footer(i, feed),
        )
    }

    /** "6:30" for 6 minutes 30 seconds. */
    private fun clock(d: Duration) = "${d.toMinutes()}:${"%02d".format(d.seconds % 60)}"

    private fun featureLabel(plan: Plan?) = when (plan?.kind) {
        PlanKind.CATCHABLE, null -> "Next catchable service"
        PlanKind.TOO_LATE -> "Next departure · too late"
        PlanKind.MAY_MISS -> "Next departure · may miss"
        PlanKind.NONE -> "No upcoming trains"
    }

    private fun footer(i: DisplayInputs, feed: DepartureFeed?) = when {
        feed?.demo == true || i.settings.dataMode == DataMode.DEMO -> "Demo data · not live"
        feed != null -> "Entur · MET Norway forecast · updated ${Oslo.time12(feed.fetchedAt)}"
        else -> "Entur · MET Norway"
    }

    private fun notices(i: DisplayInputs, plan: Plan?, feed: DepartureFeed?, stale: Boolean, planner: PlannerSettings): List<String> {
        val notices = mutableListOf<String>()
        if (feed?.demo == true) notices += "Demo mode: these departures are sample data, not live information."
        if (stale && feed != null) notices += "Live updates unavailable since ${Oslo.time12(feed.fetchedAt)}. Times may be out of date."
        if (feed == null) notices += if (i.departureError != null) "Departures could not be loaded. Retrying automatically." else "Loading departures…"

        val p = plan?.primary
        if (plan != null && p != null) {
            plan.skipped?.let { skipped ->
                val at = "The ${Oslo.time12(skipped.scheduled)} ${lineName(skipped)}"
                when (plan.skipReason) {
                    SkipReason.EARLIER_CANCELLED -> notices += "$at is cancelled. The next catchable service is highlighted."
                    SkipReason.EARLIER_TOO_TIGHT ->
                        notices += "$at leaves too soon for a ${planner.walkFor(skipped).toMinutes()}-minute walk${skipped.track?.let { " to track $it" } ?: ""}."
                    SkipReason.RUN_TOO_SOON ->
                        notices += "$at is under ${clock(DeparturePlanner.RUN_FLOOR)} away and not on track ${DeparturePlanner.NEAR_HOME_TRACK}. The next catchable service is highlighted."
                    null -> Unit
                }
            }
            if (plan.kind == PlanKind.TOO_LATE) notices += "The ${Oslo.time12(p.scheduled)} ${lineName(p)} is too close to catch. The next train is shown once it is under ${clock(DeparturePlanner.TOO_LATE_UNTIL)} away."
            if (plan.kind == PlanKind.MAY_MISS) notices += "No loaded departure can be reached in time from home."
            if (p.replacementBus) notices += p.boardingLocation?.let { "Replacement bus from $it. Walking time to the bus stop is not verified." }
                ?: "Replacement bus. Boarding point not announced; walking time to the bus stop is not verified."
            if (p.status == ServiceStatus.UNCERTAIN) notices += "The departure estimate is uncertain. Allow additional time."
            if (p.status == ServiceStatus.SCHEDULED_ONLY) notices += "No live data for this departure; showing the timetable."
            if (p.airportExpress) notices += "Flytoget (airport express) may need a separate ticket."
            notices += p.notices
        } else if (plan?.kind == PlanKind.NONE) notices += "No upcoming departures to $ROUTE_LABEL were found."
        plan?.board.orEmpty().filter { it.cancelled && it.id != plan?.skipped?.id }
            .forEach { notices += "The ${Oslo.time12(it.scheduled)} ${lineName(it)} is cancelled." }
        return notices.distinct().take(MAX_NOTICES)
    }

    private fun rows(plan: Plan?, planner: PlannerSettings, now: Instant): List<BoardRow> = plan?.board.orEmpty().map { d ->
        val (status, tone) = when {
            d.cancelled -> "Cancelled" to RowTone.LATE
            d.replacementBus -> "Bus replacement" to RowTone.LATE
            d.status == ServiceStatus.UNCERTAIN -> "Uncertain" to RowTone.LATE
            d.delayMinutes > 0 -> "+${d.delayMinutes} min late" to RowTone.LATE
            d.trackChanged -> "Track changed" to RowTone.LATE
            d.status == ServiceStatus.SCHEDULED_ONLY -> "Scheduled" to RowTone.MUTED
            else -> "Leave by ${Oslo.time12(d.effective.minus(planner.reachBy(d)))}" to RowTone.MUTED
        }
        BoardRow(
            time = Oslo.time12(d.scheduled),
            line = lineName(d),
            destination = d.destination,
            status = status,
            tone = tone,
            track = if (d.cancelled || d.replacementBus) "—" else d.track ?: "—",
            inText = if (d.cancelled) "—" else "${Countdown.ceilMinutes(Duration.between(now, d.effective))}m",
            cancelled = d.cancelled,
        )
    }
}
