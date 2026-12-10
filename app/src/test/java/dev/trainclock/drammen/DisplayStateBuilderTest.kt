package dev.trainclock.drammen

import dev.trainclock.drammen.data.demo.DemoData
import dev.trainclock.drammen.domain.TrainLength
import dev.trainclock.drammen.display.BoardState
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.display.DisplayInputs
import dev.trainclock.drammen.display.DisplayStateBuilder
import dev.trainclock.drammen.display.TrainLengthView
import dev.trainclock.drammen.display.TrainScene
import dev.trainclock.drammen.display.toJson
import dev.trainclock.drammen.display.Vehicle
import dev.trainclock.drammen.settings.AppSettings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration

class DisplayStateBuilderTest {
    private val now = oslo(2026, 12, 8, 9, 12)
    private fun inputs(
        deps: List<dev.trainclock.drammen.domain.Departure>?,
        fetched: java.time.Instant = now,
        error: String? = null,
        settings: AppSettings = AppSettings(),
        board: BoardState = BoardState(),
        demo: Boolean = false,
    ) = DisplayInputs(now, deps?.let { DepartureFeed(it, fetched, demo) }, error, DemoData.weather(now), null, settings, board)

    @Test fun briefExampleStrings() {
        val s = DisplayStateBuilder.build(inputs(listOf(train("a", oslo(2026, 12, 8, 9, 22), oslo(2026, 12, 8, 9, 26)))))
        assertEquals("9:12", s.clockTime)
        assertEquals("AM", s.clockPeriod)
        assertEquals("Tuesday 8 December", s.date)
        assertEquals("Next to Oslo S", s.card.label)
        assertEquals("14", s.card.minutes)
        assertEquals("9:22 AM · R11", s.card.info)
        assertEquals("Delayed 4min", s.card.delay)
        assertEquals("Track 3", s.card.track)
        assertEquals("Leave in 5 min", s.card.leave)
        assertEquals(0.25, s.board.progress, 1e-9)
        assertFalse(s.card.leaveUrgent)
        assertEquals(4, s.env.delayFlag)
        assertEquals("Leave by 9:17 AM", s.board.featureBy)
        assertEquals("9:26 AM", s.board.featureTime)
        // The walking-time label must never appear on the home display.
        assertFalse(s.toJson().toString().contains("min walk"))
    }

    @Test fun runThenTooLateThenMayMissAsTheTrainGetsCloser() {
        // 9-minute walk on track 3: 8 minutes out can only be caught by running.
        val run = DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(8))))))
        assertEquals("Run now", run.card.leave)
        assertTrue(run.card.leaveUrgent)
        assertEquals("", run.board.featureBy)
        // Plenty of time: the normal "Leave in" wording, never "Run".
        assertEquals("Leave in 4 min", DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(13)))))).card.leave)
        // Under 6:30 the train stays on the card as "Too late now".
        val late = DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(6))))))
        assertEquals("Too late now", late.card.leave)
        assertTrue(late.card.leaveUrgent)
        assertEquals("Next departure · too late", late.board.featureLabel)
        assertTrue(late.board.notices.any { it.contains("too close to catch") })
        // Under 5 minutes and nothing else to show: the usual "may miss".
        assertEquals("May miss train", DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(4)))))).card.leave)
    }

    @Test fun nextTrainTakesOverBelowFiveMinutes() {
        val deps = listOf(train("a", now.plus(Duration.ofMinutes(4))), train("b", now.plus(Duration.ofMinutes(25)), line = "RE10"))
        val s = DisplayStateBuilder.build(inputs(deps))
        assertEquals("Next catchable to Oslo S", s.card.label)
        assertTrue(s.card.info.endsWith("RE10"))
    }

    @Test fun trainRunsWhileADepartureIsDueWithinThirtyMinutes() {
        assertEquals(TrainScene.RUNNING, DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(29)))))).env.scene)
        assertEquals(TrainScene.RUNNING, DisplayStateBuilder.build(inputs(null)).env.scene) // no data yet: scene stays alive
    }

    @Test fun trainRestsWhenNoDepartureIsDueSoon() {
        // After the last train of the day, and until 30 minutes before the first one.
        assertEquals(TrainScene.IDLE, DisplayStateBuilder.build(inputs(emptyList())).env.scene)
        assertEquals(TrainScene.IDLE, DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(31)))))).env.scene)
    }

    @Test fun trainStandsParkedWhenTheNextDepartureIsCancelled() {
        val cancelledFirst = listOf(train("a", now.plus(Duration.ofMinutes(10)), cancelled = true), train("b", now.plus(Duration.ofMinutes(25))))
        assertEquals(TrainScene.CANCELLED, DisplayStateBuilder.build(inputs(cancelledFirst)).env.scene)
        // A cancelled train that is not due within 30 minutes does not park anything.
        val farAway = listOf(train("a", now.plus(Duration.ofMinutes(45)), cancelled = true))
        assertEquals(TrainScene.IDLE, DisplayStateBuilder.build(inputs(farAway)).env.scene)
    }

    @Test fun weatherTextFromForecast() {
        val s = DisplayStateBuilder.build(inputs(emptyList()))
        assertEquals("−5°", s.weather.temp)
        assertEquals("Clear", s.weather.condition)
        assertEquals("clear", s.weather.kind)
        assertTrue(s.weather.detail.startsWith("Feels −"))
    }

    @Test fun leaveNowIsUrgent() {
        val s = DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(7)), track = "6"))))
        assertEquals("Leave now", s.card.leave)
        assertTrue(s.card.leaveUrgent)
    }

    @Test fun missingTrackNeverGuessed() {
        val s = DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(20)), track = null))))
        assertEquals("Track —", s.card.track)
    }

    @Test fun twoDigitTrackAndDelay() {
        val sched = now.plus(Duration.ofMinutes(10))
        val s = DisplayStateBuilder.build(inputs(listOf(train("a", sched, sched.plus(Duration.ofMinutes(27)), track = "12"))))
        assertEquals("Track 12", s.card.track)
        assertEquals("Delayed 27min", s.card.delay)
        assertEquals(27, s.env.delayFlag)
    }

    @Test fun cancelledFirstLabelsNextCatchable() {
        val s = DisplayStateBuilder.build(inputs(DemoData.departures(now, DemoData.Scenario.CANCELLED_FIRST)))
        assertEquals("Next catchable to Oslo S", s.card.label)
        assertTrue(s.card.tags.any { it.text == "Earlier train cancelled" })
        assertTrue(s.board.rows.any { it.cancelled && it.status == "Cancelled" })
        assertTrue(s.board.notices.any { "cancelled" in it })
    }

    @Test fun noFeedShowsUnavailableNotFixtures() {
        val s = DisplayStateBuilder.build(inputs(null, error = "timeout"))
        assertEquals("—", s.card.minutes)
        assertEquals("Departures unavailable", s.card.info)
        assertTrue(s.following.isEmpty())
        assertTrue(s.board.rows.isEmpty())
    }

    @Test fun staleDataIsLabelled() {
        val deps = listOf(train("a", now.plus(Duration.ofMinutes(20))))
        val s = DisplayStateBuilder.build(inputs(deps, fetched = now.minus(Duration.ofMinutes(10))))
        assertTrue(s.card.tags.any { it.text.startsWith("Offline · updated") })
        assertTrue(s.board.notices.any { it.startsWith("Live updates unavailable") })
    }

    @Test fun demoDataIsLabelled() {
        val s = DisplayStateBuilder.build(inputs(DemoData.departures(now), demo = true))
        assertEquals("Demo data", s.card.tags.first().text)
        assertEquals("Demo data · not live", s.board.footer)
    }

    @Test fun mayMissAndNone() {
        val miss = DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(3))))))
        assertEquals("May miss train", miss.card.leave)
        assertTrue(miss.card.leaveUrgent)
        val none = DisplayStateBuilder.build(inputs(emptyList()))
        assertEquals("No upcoming trains", none.card.info)
        assertEquals("—", none.card.minutes)
    }

    @Test fun busUsesBusArtAndNoTrack() {
        val s = DisplayStateBuilder.build(inputs(DemoData.departures(now, DemoData.Scenario.BUS)))
        assertEquals("Bus replacement", s.card.track)
        assertEquals(Vehicle.BUS, s.env.vehicle)
        assertEquals(0, s.env.delayFlag)
        assertTrue(s.card.leave.contains(" in ~"))
    }

    @Test fun uncertainShowsApproximateLeave() {
        val s = DisplayStateBuilder.build(inputs(DemoData.departures(now, DemoData.Scenario.UNCERTAIN)))
        assertTrue(s.card.leave.contains("~"))
        assertTrue(s.card.tags.any { it.text == "Estimate uncertain" })
    }

    @Test fun trackChangeShowsTheNewTrackAndIsOnlyNamedInTheBoardStatus() {
        // The card shows the new track but no tag; the detailed schedule has no notice either.
        val s = DisplayStateBuilder.build(inputs(DemoData.departures(now, DemoData.Scenario.TRACK_CHANGED)))
        assertEquals("Track 4", s.card.track)
        assertTrue(s.card.tags.none { it.text.startsWith("Track changed") })
        assertTrue(s.board.notices.none { it.contains("departs from track") })
        // Another departure whose track changed says so in its board status, and only there.
        val deps = listOf(train("a", now.plus(Duration.ofMinutes(20))), train("b", now.plus(Duration.ofMinutes(30)), track = "4", scheduledTrack = "3"))
        assertEquals("Track changed", DisplayStateBuilder.build(inputs(deps)).board.rows.first().status)
    }

    @Test fun boardTimer() {
        val s = DisplayStateBuilder.build(inputs(emptyList(), board = BoardState(true, now.plusMillis(12_400))))
        assertTrue(s.board.open)
        assertEquals("Closes in 13 s", s.board.timerLabel)
    }

    @Test fun lengthUnknownByDefaultAndShortFromData() {
        val unknown = DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(20))))))
        assertEquals(TrainLengthView.UNKNOWN, unknown.env.trainLength)
        val short = DisplayStateBuilder.build(inputs(listOf(train("a", now.plus(Duration.ofMinutes(20))).copy(length = TrainLength.SHORT))))
        assertEquals(TrainLengthView.SHORT, short.env.trainLength)
        val demo = DisplayStateBuilder.build(inputs(DemoData.departures(now)))
        // No "Short train" text anywhere.
        assertFalse(demo.toJson().toString().contains("Short train"))
    }

    @Test fun noSolarWithoutInputs() {
        assertNull(DisplayStateBuilder.build(inputs(emptyList())).solar)
    }
}
