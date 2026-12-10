package dev.trainclock.drammen

import dev.trainclock.drammen.domain.DeparturePlanner
import dev.trainclock.drammen.domain.PlanKind
import dev.trainclock.drammen.domain.PlannerSettings
import dev.trainclock.drammen.domain.ServiceStatus
import dev.trainclock.drammen.domain.SkipReason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration

class DeparturePlannerTest {
    private val walk9 = PlannerSettings(walk = Duration.ofMinutes(9))
    private val now = oslo(2026, 12, 8, 9, 12)

    @Test fun briefReferenceFixture() {
        val d = train("a", oslo(2026, 12, 8, 9, 22), oslo(2026, 12, 8, 9, 26))
        val p = DeparturePlanner.plan(listOf(d), now, walk9)
        assertEquals(PlanKind.CATCHABLE, p.kind)
        assertEquals(14L, p.departureMinutes)
        assertEquals(5L, p.leaveMinutes)
        assertEquals(4, p.primary!!.delayMinutes)
        assertEquals(ServiceStatus.DELAYED, p.primary!!.status)
        assertNull(p.skipReason)
    }

    @Test fun exactlyWalkingTimeIsCatchableAndLeaveNow() {
        val d = train("a", now.plus(Duration.ofMinutes(9)), track = "6")
        val p = DeparturePlanner.plan(listOf(d), now, walk9)
        assertEquals(PlanKind.CATCHABLE, p.kind)
        assertEquals(0L, p.leaveMinutes)
        assertEquals(9L, p.departureMinutes)
    }

    @Test fun underTheRunFloorSkipsToNextCatchable() {
        // 4 minutes away: under the 5-minute mark, so it is dropped and the next train is shown.
        val tight = train("a", now.plus(Duration.ofMinutes(4)))
        val next = train("b", now.plus(Duration.ofMinutes(20)))
        val p = DeparturePlanner.plan(listOf(next, tight), now, walk9)
        assertEquals("b", p.primary!!.id)
        assertEquals(SkipReason.EARLIER_TOO_TIGHT, p.skipReason)
        assertEquals("a", p.skipped!!.id)
        assertEquals(listOf("a"), p.board.map { it.id })
    }

    @Test fun cancelledFirstServiceIsSkippedAndKeptOnBoard() {
        val c = train("a", now.plus(Duration.ofMinutes(14)), null, cancelled = true)
        val n = train("b", now.plus(Duration.ofMinutes(25)))
        val p = DeparturePlanner.plan(listOf(c, n), now, walk9)
        assertEquals("b", p.primary!!.id)
        assertEquals(SkipReason.EARLIER_CANCELLED, p.skipReason)
        assertTrue(p.board.any { it.cancelled })
        assertTrue(p.following.none { it.cancelled })
    }

    @Test fun noTrains() {
        val p = DeparturePlanner.plan(emptyList(), now, walk9)
        assertEquals(PlanKind.NONE, p.kind)
        assertNull(p.primary)
    }

    @Test fun nothingCatchableShowsNextWithMayMiss() {
        val d = train("a", now.plus(Duration.ofMinutes(4)))
        val p = DeparturePlanner.plan(listOf(d), now, walk9)
        assertEquals(PlanKind.MAY_MISS, p.kind)
        assertEquals(-5L, p.leaveMinutes)
        assertEquals(4L, p.departureMinutes)
    }

    @Test fun departedTrainsAreIgnored() {
        val gone = train("a", now.minusSeconds(30))
        val p = DeparturePlanner.plan(listOf(gone), now, walk9)
        assertEquals(PlanKind.NONE, p.kind)
    }

    @Test fun scheduledOnlyFallsBackToPlannedTime() {
        val d = train("a", now.plus(Duration.ofMinutes(15)), expected = null)
        val p = DeparturePlanner.plan(listOf(d), now, walk9)
        assertEquals(ServiceStatus.SCHEDULED_ONLY, p.primary!!.status)
        assertEquals(15L, p.departureMinutes)
        assertEquals(0, p.primary!!.delayMinutes)
    }

    @Test fun delayChangesAreReflectedFromTimestamps() {
        val sched = now.plus(Duration.ofMinutes(15))
        val up = DeparturePlanner.plan(listOf(train("a", sched, sched.plusSeconds(7 * 60 + 40))), now, walk9)
        assertEquals(7, up.primary!!.delayMinutes)
        assertEquals(23L, up.departureMinutes) // 22:40 -> ceil 23
        assertEquals(13L, up.leaveMinutes)     // 13:40 -> floor 13
        val down = DeparturePlanner.plan(listOf(train("a", sched, sched.plusSeconds(50))), now, walk9)
        assertEquals(0, down.primary!!.delayMinutes)
        assertEquals(ServiceStatus.ON_TIME, down.primary!!.status)
    }

    @Test fun sameDepartureTimeIsStableAndBothShown() {
        val t = now.plus(Duration.ofMinutes(20))
        val a = train("a", t, line = "R12")
        val b = train("b", t, line = "RE10")
        val first = train("c", now.plus(Duration.ofMinutes(12)), track = "6")
        val p = DeparturePlanner.plan(listOf(b, a, first), now, walk9)
        assertEquals("c", p.primary!!.id)
        assertEquals(listOf("a", "b"), p.following.map { it.id })
    }

    @Test fun afterMidnight() {
        val late = oslo(2026, 12, 8, 23, 55)
        val d = train("a", oslo(2026, 12, 9, 0, 10))
        val p = DeparturePlanner.plan(listOf(d), late, walk9)
        assertEquals(15L, p.departureMinutes)
        assertEquals(6L, p.leaveMinutes)
    }

    @Test fun airportExpressExcludedByDefaultAndOptIn() {
        val fly = train("f", now.plus(Duration.ofMinutes(12)), line = "FLY1", track = "6", airport = true)
        val r = train("r", now.plus(Duration.ofMinutes(30)))
        assertEquals("r", DeparturePlanner.plan(listOf(fly, r), now, walk9).primary!!.id)
        assertEquals("f", DeparturePlanner.plan(listOf(fly, r), now, walk9.copy(includeAirportExpress = true)).primary!!.id)
    }

    @Test fun bufferIsAddedToWalk() {
        val withBuffer = walk9.copy(buffer = Duration.ofMinutes(2))
        // 9 + 2 = 11 minutes to walk: a train 10 minutes out can only be run for.
        val d = DeparturePlanner.plan(listOf(train("a", now.plus(Duration.ofMinutes(10)))), now, withBuffer)
        assertEquals(PlanKind.CATCHABLE, d.kind)
        assertTrue(d.mustRun)
        val ok = DeparturePlanner.plan(listOf(train("a", now.plus(Duration.ofMinutes(12)))), now, withBuffer)
        assertFalse(ok.mustRun)
    }

    @Test fun duplicateIdsCollapse() {
        val d = train("a", now.plus(Duration.ofMinutes(15)))
        val p = DeparturePlanner.plan(listOf(d, d), now, walk9)
        assertTrue(p.following.isEmpty())
        assertTrue(p.board.isEmpty())
    }

    @Test fun boardHoldsAtMostFiveOthers() {
        val list = (1..10).map { train("t$it", now.plus(Duration.ofMinutes(10L + it * 5))) }
        val p = DeparturePlanner.plan(list, now, walk9)
        assertEquals(5, p.board.size)
        assertEquals(3, p.following.size)
    }

    @Test fun trainCloserThanWalkIsCatchableOnlyByRunning() {
        val eight = DeparturePlanner.plan(listOf(train("a", now.plus(Duration.ofMinutes(8)))), now, walk9)
        assertEquals(PlanKind.CATCHABLE, eight.kind)
        assertTrue(eight.mustRun)
        val ten = DeparturePlanner.plan(listOf(train("a", now.plus(Duration.ofMinutes(10)))), now, walk9)
        assertEquals(PlanKind.CATCHABLE, ten.kind)
        assertFalse(ten.mustRun)
    }

    @Test fun runFloorIsSixAndAHalfMinutes() {
        val at = { seconds: Long -> DeparturePlanner.plan(listOf(train("a", now.plusSeconds(seconds))), now, walk9) }
        assertEquals(PlanKind.CATCHABLE, at(6 * 60 + 30).kind) // exactly 6:30 can still be run for
        assertTrue(at(6 * 60 + 30).mustRun)
        assertEquals(PlanKind.TOO_LATE, at(6 * 60 + 29).kind)  // a second less is too late
    }

    @Test fun aTooLateTrainStaysOnTheCardUntilFiveMinutesRemain() {
        val soon = { seconds: Long -> train("a", now.plusSeconds(seconds)) }
        val next = train("b", now.plus(Duration.ofMinutes(20)))
        val late = DeparturePlanner.plan(listOf(soon(5 * 60), next), now, walk9)
        assertEquals(PlanKind.TOO_LATE, late.kind)
        assertEquals("a", late.primary!!.id)
        assertEquals(listOf("b"), late.following.map { it.id }) // the next train is already listed after it
        val gone = DeparturePlanner.plan(listOf(soon(5 * 60 - 1), next), now, walk9)
        assertEquals(PlanKind.CATCHABLE, gone.kind)
        assertEquals("b", gone.primary!!.id)
        assertEquals(SkipReason.EARLIER_TOO_TIGHT, gone.skipReason)
    }

    @Test fun onlyAVeryCloseTrainLeftIsMayMiss() {
        val p = DeparturePlanner.plan(listOf(train("a", now.plus(Duration.ofMinutes(4)))), now, walk9)
        assertEquals(PlanKind.MAY_MISS, p.kind)
    }

    @Test fun shortWalkOnAnotherTrackStillNeedsTheRunFloor() {
        // A 3-minute walk could reach a train 4:30 out, but only track 6 may go below the running floor.
        val short = PlannerSettings(walk = Duration.ofMinutes(3))
        val tight = train("a", now.plus(Duration.ofSeconds(4 * 60 + 30)), track = "3")
        val next = train("b", now.plus(Duration.ofMinutes(20)), track = "3")
        val p = DeparturePlanner.plan(listOf(tight, next), now, short)
        assertEquals("b", p.primary!!.id)
        assertEquals(SkipReason.RUN_TOO_SOON, p.skipReason)
    }

    @Test fun trackSixKeepsItsOwnShortWalkBelowTheRunFloor() {
        val settings = PlannerSettings(walk = Duration.ofMinutes(9), trackWalk = mapOf("6" to Duration.ofMinutes(5)))
        val p = DeparturePlanner.plan(listOf(train("a", now.plus(Duration.ofMinutes(6)), track = "6")), now, settings)
        assertEquals(PlanKind.CATCHABLE, p.kind)
        assertFalse(p.mustRun)
    }

    @Test fun onlyCancelledTrainsGiveNoPrimaryButStayOnTheBoard() {
        val p = DeparturePlanner.plan(listOf(train("a", now.plus(Duration.ofMinutes(30)), cancelled = true)), now, walk9)
        assertEquals(PlanKind.NONE, p.kind)
        assertNull(p.primary)
        assertEquals(listOf("a"), p.board.map { it.id })
    }

    @Test fun replacementBusCanBeExcluded() {
        val bus = train("bus", now.plus(Duration.ofMinutes(15)), bus = true)
        val rail = train("rail", now.plus(Duration.ofMinutes(30)))
        assertEquals("bus", DeparturePlanner.plan(listOf(bus, rail), now, walk9).primary!!.id)
        assertEquals("rail", DeparturePlanner.plan(listOf(bus, rail), now, walk9.copy(includeReplacementBus = false)).primary!!.id)
    }

    @Test fun followingKeepsTheNextThreeAfterThePrimary() {
        val list = (1..6).map { train("t$it", now.plus(Duration.ofMinutes(10L + it * 10))) }
        val p = DeparturePlanner.plan(list, now, walk9)
        assertEquals("t1", p.primary!!.id)
        assertEquals(listOf("t2", "t3", "t4"), p.following.map { it.id })
    }
}
