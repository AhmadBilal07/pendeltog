package dev.trainclock.drammen.data

import android.util.Log
import dev.trainclock.drammen.config.RouteConfig
import dev.trainclock.drammen.data.cache.SnapshotStore
import dev.trainclock.drammen.domain.SolarCalculator
import dev.trainclock.drammen.domain.SolarDay
import dev.trainclock.drammen.domain.SolarSource
import dev.trainclock.drammen.time.Oslo
import dev.trainclock.drammen.time.TimeSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.Instant
import java.time.LocalDate

/** Sunrise/sunset: MET Sunrise 3.0 when reachable, local NOAA calculation otherwise. */
class SolarRepository(
    private val met: MetClient,
    private val store: SnapshotStore,
    private val time: TimeSource,
    private val config: RouteConfig,
    private val io: CoroutineDispatcher = Dispatchers.IO,
) {
    private val _day = MutableStateFlow(calculated(today()))
    val day: StateFlow<SolarDay?> = _day.asStateFlow()
    private var lastAttempt: Instant = Instant.EPOCH
    private var restored = false

    private fun today(): LocalDate = Oslo.at(time.now()).toLocalDate()
    private fun calculated(date: LocalDate) = SolarCalculator.day(date, config.latitude, config.longitude)

    /** Prefers today's cached MET values (loaded off the main thread) over the local calculation. */
    suspend fun restore() {
        if (restored) return
        restored = true
        val cached = withContext(io) { store.loadSolar() } ?: return
        if (cached.date == today() && _day.value?.source != SolarSource.MET) _day.value = cached
    }

    /** Call on start, on date change and on system clock/zone changes. */
    suspend fun ensureToday() {
        val date = today()
        if (_day.value?.date != date) _day.value = calculated(date)
        if (_day.value?.source == SolarSource.MET) return
        val now = time.now()
        if (Duration.between(lastAttempt, now) < RETRY_INTERVAL) return
        lastAttempt = now
        try {
            // A reply that lands after midnight is for yesterday: ignore it, tomorrow's call will fetch the new day.
            met.sun(date, now)?.takeIf { it.date == today() }?.let {
                _day.value = it
                withContext(io) { store.saveSolar(it) }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.i(TAG, "Sunrise API unavailable, using local calculation", e)
        }
    }

    private companion object {
        val RETRY_INTERVAL: Duration = Duration.ofMinutes(30)
    }
}
