package dev.trainclock.drammen

import dev.trainclock.drammen.domain.SeasonEngine
import dev.trainclock.drammen.domain.SolarCalculator
import dev.trainclock.drammen.time.Countdown
import dev.trainclock.drammen.time.Oslo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.TimeZone
import kotlin.math.abs

class TimeSeasonSolarTest {
    @Test fun twelveHourClock() {
        assertEquals("12:00 AM", Oslo.time12(oslo(2026, 12, 8, 0, 0)))
        assertEquals("12:30 PM", Oslo.time12(oslo(2026, 12, 8, 12, 30)))
        assertEquals("9:05 AM", Oslo.time12(oslo(2026, 12, 8, 9, 5)))
        assertEquals("11:59 PM", Oslo.time12(oslo(2026, 12, 8, 23, 59)))
        assertEquals("9:12" to "AM", Oslo.clockParts(oslo(2026, 12, 8, 9, 12)))
    }

    @Test fun dateLine() {
        assertEquals("Tuesday 8 December", Oslo.dateLine(oslo(2026, 12, 8, 9, 12)))
        assertEquals("Tuesday 29 February", Oslo.dateLine(oslo(2028, 2, 29, 8, 0))) // leap day
        assertEquals("Wednesday 9 December", Oslo.dateLine(oslo(2026, 12, 8, 23, 59).plusSeconds(60)))
    }

    @Test fun usesOsloZoneIndependentOfDevice() {
        val device = TimeZone.getDefault()
        TimeZone.setDefault(TimeZone.getTimeZone("Asia/Tokyo"))
        try {
            // 08:12 UTC in winter is 09:12 in Oslo (CET).
            assertEquals("9:12 AM", Oslo.time12(Instant.parse("2026-12-08T08:12:00Z")))
            // 07:12 UTC in summer is 09:12 in Oslo (CEST).
            assertEquals("9:12 AM", Oslo.time12(Instant.parse("2026-06-08T07:12:00Z")))
        } finally {
            TimeZone.setDefault(device)
        }
    }

    @Test fun minuteOfDayIsWallClockMinutesEvenOnDstDays() {
        assertEquals(3 * 60 + 5.0, Oslo.minuteOfDay(oslo(2026, 3, 29, 3, 5)), 1e-9) // after spring-forward
        assertEquals(2 * 60 + 30.0, Oslo.minuteOfDay(Instant.parse("2026-10-25T01:30:00Z")), 1e-9) // second 02:30
        assertEquals("7:05 AM", Oslo.minuteLabel(7 * 60 + 5.2))
        assertEquals("12:00 AM", Oslo.minuteLabel(1440.0))
    }

    @Test fun sunTimesAreWallClockMinutesOnDstDays() {
        // Spring-forward day: sunrise is around 06:55 CEST. Elapsed-time maths would give about 355.
        val spring = SolarCalculator.day(LocalDate.of(2026, 3, 29), 59.7400, 10.2045)!!
        assertTrue("sunrise ${spring.sunriseMinute}", spring.sunriseMinute in 390.0..450.0)
        // Fall-back day: sunrise is around 07:35 CET. Elapsed-time maths would give about 520.
        val fall = SolarCalculator.day(LocalDate.of(2026, 10, 25), 59.7400, 10.2045)!!
        assertTrue("sunrise ${fall.sunriseMinute}", fall.sunriseMinute in 430.0..490.0)
    }

    @Test fun dstSpringForwardCountdownUsesRealDuration() {
        // 2026-03-29 02:00 CET -> 03:00 CEST. 01:55 local to 03:05 local is 10 real minutes.
        val before = oslo(2026, 3, 29, 1, 55)
        val after = oslo(2026, 3, 29, 3, 5)
        assertEquals(10L, Countdown.ceilMinutes(Duration.between(before, after)))
        assertEquals("3:05 AM", Oslo.time12(after))
    }

    @Test fun dstFallBack() {
        // 2026-10-25 03:00 CEST -> 02:00 CET; the hour 02:xx happens twice.
        val first = Instant.parse("2026-10-25T00:30:00Z")  // 02:30 CEST
        val second = Instant.parse("2026-10-25T01:30:00Z") // 02:30 CET
        assertEquals(Oslo.time12(first), Oslo.time12(second))
        assertEquals(60L, Countdown.ceilMinutes(Duration.between(first, second)))
    }

    @Test fun countdownRounding() {
        assertEquals(14L, Countdown.ceilMinutes(Duration.ofSeconds(13 * 60 + 1)))
        assertEquals(0L, Countdown.ceilMinutes(Duration.ofSeconds(-30)))
        assertEquals(5L, Countdown.floorMinutes(Duration.ofSeconds(5 * 60 + 59)))
        assertEquals(-1L, Countdown.floorMinutes(Duration.ofSeconds(-30)))
    }

    @Test fun seasonIsContinuousAcrossYearAndMonths() {
        assertEquals(0.0, SeasonEngine.monthFraction(oslo(2027, 1, 1, 0, 0)), 1e-6)
        val endOfYear = SeasonEngine.monthFraction(oslo(2026, 12, 31, 23, 59))
        assertTrue(endOfYear > 11.99 && endOfYear < 12.0)
        // Midnight between months moves by less than one day's share.
        val a = SeasonEngine.monthFraction(oslo(2026, 4, 30, 23, 59))
        val b = SeasonEngine.monthFraction(oslo(2026, 5, 1, 0, 0))
        assertTrue(abs(b - a) < 0.001)
        val leap = SeasonEngine.monthFraction(oslo(2028, 2, 29, 12, 0))
        assertTrue(leap > 1.98 && leap < 2.0)
    }

    @Test fun solarDrammenWinterAndSummer() {
        val dec = SolarCalculator.day(LocalDate.of(2026, 12, 8), 59.7400, 10.2045)
        assertNotNull(dec)
        // Oslo on 8 Dec: about 09:07 / 15:13. Drammen is slightly west and south.
        assertEquals(9 * 60 + 9.0, dec!!.sunriseMinute, 8.0)
        assertEquals(15 * 60 + 16.0, dec.sunsetMinute, 8.0)
        val jun = SolarCalculator.day(LocalDate.of(2026, 6, 21), 59.7400, 10.2045)!!
        // Summer time (CEST): about 03:59 / 22:39.
        assertEquals(4 * 60 + 0.0, jun.sunriseMinute, 10.0)
        assertEquals(22 * 60 + 40.0, jun.sunsetMinute, 10.0)
    }
}
