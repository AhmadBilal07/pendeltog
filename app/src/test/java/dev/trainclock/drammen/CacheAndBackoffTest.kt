package dev.trainclock.drammen

import dev.trainclock.drammen.data.Backoff
import dev.trainclock.drammen.data.cache.SnapshotStore
import dev.trainclock.drammen.data.demo.DemoData
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.domain.SolarCalculator
import dev.trainclock.drammen.domain.SolarDay
import dev.trainclock.drammen.domain.SolarSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.time.Duration
import java.time.LocalDate
import kotlin.random.Random

class CacheAndBackoffTest {
    @get:Rule val folder = TemporaryFolder()
    private val now = oslo(2026, 12, 8, 9, 12)

    private fun store() = SnapshotStore(folder.newFolder("snap"))

    @Test fun departuresRoundTrip() {
        val store = store()
        val feed = DepartureFeed(DemoData.departures(now, DemoData.Scenario.BUS) + DemoData.departures(now, DemoData.Scenario.CANCELLED_FIRST).take(1), now)
        store.saveDepartures(feed)
        assertEquals(feed, store.loadDepartures())
    }

    @Test fun demoDataIsNeverCached() {
        val store = store()
        store.saveDepartures(DepartureFeed(DemoData.departures(now), now, demo = true))
        assertNull(store.loadDepartures())
    }

    @Test fun weatherRoundTripAndCorruptFile() {
        val dir = folder.newFolder("snap")
        val store = SnapshotStore(dir)
        val w = DemoData.weather(now)
        store.saveWeather(w)
        assertEquals(w, store.loadWeather())
        dir.resolve("weather.json").writeText("{not json")
        assertNull(store.loadWeather())
    }

    @Test fun solarRoundTripKeepsTheSource() {
        val store = store()
        val day = SolarDay(LocalDate.of(2026, 12, 8), 550.0, 915.0, SolarSource.MET)
        store.saveSolar(day)
        assertEquals(day, store.loadSolar())
        val calculated = SolarCalculator.day(LocalDate.of(2026, 12, 8), 59.74, 10.2045)!!
        store.saveSolar(calculated)
        assertEquals(SolarSource.CALCULATED, store.loadSolar()!!.source)
    }

    @Test fun olderSolarFilesWithTheOldSourceNameStillLoad() {
        val dir = folder.newFolder("snap")
        dir.resolve("solar.json").writeText("""{"v":1,"date":"2026-12-08","rise":550.0,"set":915.0,"source":"MET Norway"}""")
        assertEquals(SolarSource.MET, SnapshotStore(dir).loadSolar()!!.source)
    }

    @Test fun truncatedAndMissingFilesLoadAsNothing() {
        val dir = folder.newFolder("snap")
        val store = SnapshotStore(dir)
        assertNull(store.loadDepartures())
        store.saveDepartures(DepartureFeed(DemoData.departures(now, DemoData.Scenario.BUS), now))
        val file = dir.resolve("departures.json")
        file.writeText(file.readText().take(40))
        assertNull(store.loadDepartures())
    }

    @Test fun savingTwiceReplacesTheSnapshot() {
        val store = store()
        store.saveDepartures(DepartureFeed(DemoData.departures(now), now))
        val second = DepartureFeed(DemoData.departures(now, DemoData.Scenario.BUS), now.plusSeconds(30))
        store.saveDepartures(second)
        assertEquals(second, store.loadDepartures())
    }

    @Test fun backoffGrowsCapsAndHonoursRetryAfter() {
        val b = Backoff(random = Random(1))
        val first = b.next()
        assertTrue(first.seconds in 13..17)
        repeat(10) { b.next() }
        assertTrue(b.next() <= Duration.ofSeconds(330))
        assertEquals(Duration.ofMinutes(20), b.next(Duration.ofMinutes(20)))
        b.reset()
        assertTrue(b.next().seconds in 13..17)
    }

    @Test fun aSmallerRetryAfterNeverShortensTheBackoff() {
        val b = Backoff(base = Duration.ofMinutes(10), max = Duration.ofHours(1), random = Random(1)) // as in WeatherRepository
        assertTrue(b.next(Duration.ofSeconds(5)) >= Duration.ofMinutes(9))
    }

    @Test fun retryAfterIsCappedAtOneHour() {
        assertEquals(Duration.ofHours(1), Backoff().next(Duration.ofHours(5)))
    }
}
