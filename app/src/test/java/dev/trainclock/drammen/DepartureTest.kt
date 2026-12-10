package dev.trainclock.drammen

import dev.trainclock.drammen.domain.ServiceStatus
import dev.trainclock.drammen.domain.deriveStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DepartureTest {
    private val planned = oslo(2026, 12, 8, 9, 22)

    @Test fun delayIsTruncatedToWholeMinutesAndStartsAtSixtySeconds() {
        assertEquals(0, train("a", planned, planned.plusSeconds(59)).delayMinutes)
        assertEquals(1, train("a", planned, planned.plusSeconds(60)).delayMinutes)
        assertEquals(4, train("a", planned, planned.plusSeconds(4 * 60 + 30)).delayMinutes)
    }

    @Test fun anEarlyTrainIsOnTimeWithNoDelay() {
        val early = train("a", planned, planned.minusSeconds(120))
        assertEquals(0, early.delayMinutes)
        assertEquals(ServiceStatus.ON_TIME, early.status)
        assertEquals(planned.minusSeconds(120), early.effective)
    }

    @Test fun statusThresholdMatchesDelayThreshold() {
        assertEquals(ServiceStatus.ON_TIME, deriveStatus(false, false, false, planned, planned.plusSeconds(59)))
        assertEquals(ServiceStatus.DELAYED, deriveStatus(false, false, false, planned, planned.plusSeconds(60)))
    }

    @Test fun statusPrecedenceIsCancelledThenBusThenUncertainThenScheduledOnly() {
        assertEquals(ServiceStatus.CANCELLED, deriveStatus(true, true, true, planned, planned))
        assertEquals(ServiceStatus.REPLACEMENT_BUS, deriveStatus(false, true, true, planned, planned))
        assertEquals(ServiceStatus.UNCERTAIN, deriveStatus(false, false, true, planned, planned))
        assertEquals(ServiceStatus.SCHEDULED_ONLY, deriveStatus(false, false, false, planned, null))
    }

    @Test fun realtimeFollowsTheExpectedTime() {
        assertTrue(train("a", planned, planned).realtime)
        assertFalse(train("a", planned, null).realtime)
        assertEquals(planned, train("a", planned, null).effective)
    }

    @Test fun trackChangeNeedsBothTracks() {
        assertTrue(train("a", planned, track = "4", scheduledTrack = "3").trackChanged)
        assertFalse(train("a", planned, track = "3", scheduledTrack = "3").trackChanged)
        assertFalse(train("a", planned, track = null, scheduledTrack = "3").trackChanged)
        assertNull(train("a", planned, track = null).track)
    }
}
