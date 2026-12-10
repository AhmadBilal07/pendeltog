package dev.trainclock.drammen

import dev.trainclock.drammen.data.demo.DemoData
import dev.trainclock.drammen.display.BoardState
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.display.DisplayInputs
import dev.trainclock.drammen.display.DisplayStateBuilder
import dev.trainclock.drammen.domain.DeparturePlanner
import dev.trainclock.drammen.domain.PlanKind
import dev.trainclock.drammen.domain.SkipReason
import dev.trainclock.drammen.domain.WeatherKind
import dev.trainclock.drammen.settings.AppSettings
import dev.trainclock.drammen.settings.TrackWalkCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration

class TrackWalkTest {
    private val now = oslo(2026, 12, 8, 9, 12)
    private val planner = AppSettings().planner(null) // 9 min default, track 6 = 7 min

    @Test fun track6IsCatchableWithEightMinutesLeft() {
        val d = train("a", now.plus(Duration.ofMinutes(8)), track = "6")
        val p = DeparturePlanner.plan(listOf(d), now, planner)
        assertEquals(PlanKind.CATCHABLE, p.kind)
        assertEquals(1L, p.leaveMinutes)
        assertEquals(7L, p.primaryWalk!!.toMinutes())
    }

    @Test fun sameTimingOnTrack3NeedsRunningAndWellUnderTheFloorIsSkipped() {
        val t3 = train("a", now.plus(Duration.ofMinutes(8)), track = "3")
        val later = train("b", now.plus(Duration.ofMinutes(20)), track = "3")
        val run = DeparturePlanner.plan(listOf(t3, later), now, planner)
        assertEquals("a", run.primary!!.id)
        assertTrue(run.mustRun)
        val tooClose = train("a", now.plus(Duration.ofMinutes(4)), track = "3")
        val p = DeparturePlanner.plan(listOf(tooClose, later), now, planner)
        assertEquals("b", p.primary!!.id)
        assertEquals(SkipReason.EARLIER_TOO_TIGHT, p.skipReason)
    }

    @Test fun unannouncedTrackUsesDefaultWalk() {
        val d = train("a", now.plus(Duration.ofMinutes(8)), track = null)
        assertTrue(DeparturePlanner.plan(listOf(d), now, planner).mustRun)
    }

    @Test fun trackChangeAwayFrom6FallsBackToDefault() {
        val d = train("a", now.plus(Duration.ofMinutes(8)), track = "3", scheduledTrack = "6")
        // The default 9-minute walk applies, so 8 minutes out must be run for.
        assertTrue(DeparturePlanner.plan(listOf(d), now, planner).mustRun)
    }

    @Test fun busNeverUsesTrackOverride() {
        val bus = train("a", now.plus(Duration.ofMinutes(8)), track = "6", bus = true)
        assertTrue(DeparturePlanner.plan(listOf(bus), now, planner).mustRun)
    }

    @Test fun badWeatherAddsSameExtraToTrackOverride() {
        val s = AppSettings(badWeatherWalkEnabled = true).planner(WeatherKind.HEAVY_SNOW)
        assertEquals(12L, s.walk.toMinutes())
        assertEquals(10L, s.trackWalk["6"]!!.toMinutes())
    }

    @Test fun displayUsesTrackWalkForLeaveAndBoard() {
        val deps = listOf(train("a", now.plus(Duration.ofMinutes(10)), track = "6"), train("b", now.plus(Duration.ofMinutes(30)), track = "6"))
        val st = DisplayStateBuilder.build(DisplayInputs(now, DepartureFeed(deps, now), null, DemoData.weather(now), null, AppSettings(), BoardState()))
        assertEquals("Leave in 3 min", st.card.leave)
        assertEquals("Leave by 9:15 AM", st.board.featureBy)
        assertEquals("Leave by 9:35 AM", st.board.rows.single().status)
    }

    @Test fun codecRoundTripAndEmpty() {
        assertEquals(mapOf("6" to 7, "12" to 10), TrackWalkCodec.decode(TrackWalkCodec.encode(mapOf("6" to 7, "12" to 10))))
        assertEquals(emptyMap<String, Int>(), TrackWalkCodec.decode(""))
        assertEquals(mapOf("6" to 7), TrackWalkCodec.decode("6=7,x=,=3,9=999"))
    }
}
