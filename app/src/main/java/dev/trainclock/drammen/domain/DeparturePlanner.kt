package dev.trainclock.drammen.domain

import dev.trainclock.drammen.time.Countdown
import java.time.Duration
import java.time.Instant

data class PlannerSettings(
    /** Default walk, used when a departure's track is unknown or has no override. */
    val walk: Duration = Duration.ofMinutes(9),
    /** Per-track walking times (e.g. track 6 is closer to home). Applied only to the latest confirmed track. */
    val trackWalk: Map<String, Duration> = emptyMap(),
    val buffer: Duration = Duration.ZERO,
    val includeAirportExpress: Boolean = false,
    val includeReplacementBus: Boolean = true,
) {
    /** Walk for this departure: track override if its track is announced, else the default. Buses never use a track override. */
    fun walkFor(d: Departure): Duration =
        if (d.replacementBus) walk else d.track?.let { trackWalk[it.trim()] } ?: walk

    fun reachBy(d: Departure): Duration = walkFor(d).plus(buffer)
}

enum class PlanKind {
    /** A departure can be reached, on foot or by running. */
    CATCHABLE,
    /**
     * The soonest train can no longer be caught but is still close: it stays on the card as "Too late now" until
     * [DeparturePlanner.TOO_LATE_UNTIL] is left, when the next train takes over.
     */
    TOO_LATE,
    /** Trains exist but none can be reached in time; showing the next one with a warning. */
    MAY_MISS,
    /** Nothing upcoming in the loaded data. */
    NONE,
}

enum class SkipReason {
    EARLIER_CANCELLED,
    /** An earlier train is too close to reach, even by running. */
    EARLIER_TOO_TIGHT,
    /** An earlier train can be walked to but is under the running floor on a track without its own walk time. */
    RUN_TOO_SOON,
}

data class Plan(
    val kind: PlanKind,
    val primary: Departure?,
    /** ceil((effective - now) / 1 min), never negative. */
    val departureMinutes: Long?,
    /** floor((effective - now - walk - buffer) / 1 min). Negative for MAY_MISS and for a train that must be run for. */
    val leaveMinutes: Long?,
    val leaveBy: Instant?,
    /** Walk used for the primary departure (track-specific when known). */
    val primaryWalk: Duration?,
    val skipReason: SkipReason?,
    /** The earlier departure that was skipped (for the explanation notice). */
    val skipped: Departure?,
    /** The next [DeparturePlanner.FOLLOWING_COUNT] running departures after the primary, by effective time. */
    val following: List<Departure>,
    /** Up to [DeparturePlanner.BOARD_ROWS] other upcoming departures for the board, including cancelled ones. */
    val board: List<Departure>,
    /** The primary train is catchable only by running: closer than the walk, but at or above the running floor. */
    val mustRun: Boolean = false,
)

/** Pure selection logic. Every comparison is on exact instants; only the display rounds to minutes. */
object DeparturePlanner {
    /** A train is catchable by running while at least this much time is left; under it, it is "Too late now". */
    val RUN_FLOOR: Duration = Duration.ofSeconds(6 * 60 + 30)
    /** A train that is too late stays on the card until this much time is left, then the next train is shown. */
    val TOO_LATE_UNTIL: Duration = Duration.ofMinutes(5)
    /** The track close to home: it has its own (shorter) walk time and is exempt from the running floor. */
    const val NEAR_HOME_TRACK = "6"
    const val FOLLOWING_COUNT = 3
    const val BOARD_ROWS = 5

    private val ORDER = compareBy<Departure>({ it.effective }, { it.scheduled }, { it.id })

    fun eligible(all: List<Departure>, s: PlannerSettings): List<Departure> = all.filter {
        (s.includeAirportExpress || !it.airportExpress) && (s.includeReplacementBus || !it.replacementBus)
    }

    fun plan(all: List<Departure>, now: Instant, s: PlannerSettings): Plan {
        val upcoming = eligible(all, s)
            .distinctBy { it.id }
            .filter { !it.effective.isBefore(now) }
            .sortedWith(ORDER)
        val running = upcoming.filterNot { it.cancelled }

        fun remaining(d: Departure) = Duration.between(now, d.effective)
        fun walkReachable(d: Departure) = remaining(d) >= s.reachBy(d)
        fun runReachable(d: Departure) = remaining(d) >= RUN_FLOOR
        fun nearHome(d: Departure) = d.track?.trim() == NEAR_HOME_TRACK
        fun reachable(d: Departure) = runReachable(d) || (nearHome(d) && walkReachable(d))
        fun tooLate(d: Departure) = !reachable(d) && remaining(d) >= TOO_LATE_UNTIL

        // The soonest train that can be caught, or that is too late but still close enough to keep showing.
        val primary = running.firstOrNull { reachable(it) || tooLate(it) } ?: running.firstOrNull()
        val kind = when {
            primary == null -> PlanKind.NONE
            reachable(primary) -> PlanKind.CATCHABLE
            tooLate(primary) -> PlanKind.TOO_LATE
            else -> PlanKind.MAY_MISS
        }

        val (skipReason, skipped) =
            if (kind == PlanKind.CATCHABLE) explainSkip(upcoming.takeWhile { it !== primary }, ::reachable, ::walkReachable)
            else null to null

        return Plan(
            kind = kind,
            primary = primary,
            departureMinutes = primary?.let { Countdown.ceilMinutes(Duration.between(now, it.effective)) },
            leaveMinutes = primary?.let { Countdown.floorMinutes(Duration.between(now, it.effective).minus(s.reachBy(it))) },
            leaveBy = primary?.let { it.effective.minus(s.reachBy(it)) },
            primaryWalk = primary?.let { s.walkFor(it) },
            skipReason = skipReason,
            skipped = skipped,
            following = primary?.let { running.dropWhile { d -> d !== it }.drop(1).take(FOLLOWING_COUNT) }.orEmpty(),
            board = upcoming.filter { it !== primary }.take(BOARD_ROWS),
            mustRun = kind == PlanKind.CATCHABLE && primary != null && !walkReachable(primary),
        )
    }

    /** Why the departures before the primary were passed over, for the card tag and board notice. */
    private fun explainSkip(
        earlier: List<Departure>,
        reachable: (Departure) -> Boolean,
        walkReachable: (Departure) -> Boolean,
    ): Pair<SkipReason?, Departure?> {
        val cancelledReachable = earlier.firstOrNull { it.cancelled && reachable(it) }
        val tooTight = earlier.lastOrNull { !it.cancelled }
        val anyCancelled = earlier.lastOrNull { it.cancelled }
        return when {
            cancelledReachable != null -> SkipReason.EARLIER_CANCELLED to cancelledReachable
            tooTight != null -> (if (walkReachable(tooTight)) SkipReason.RUN_TOO_SOON else SkipReason.EARLIER_TOO_TIGHT) to tooTight
            anyCancelled != null -> SkipReason.EARLIER_CANCELLED to anyCancelled
            else -> null to null
        }
    }
}
