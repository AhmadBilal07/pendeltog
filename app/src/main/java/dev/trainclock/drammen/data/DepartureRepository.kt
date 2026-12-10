package dev.trainclock.drammen.data

import android.util.Log
import dev.trainclock.drammen.config.RouteConfig
import dev.trainclock.drammen.data.cache.SnapshotStore
import dev.trainclock.drammen.data.entur.EnturFormatException
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.time.TimeSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import java.time.Duration

/** Live departures from Entur. One request at a time; last good snapshot kept and cached. */
class DepartureRepository(
    private val entur: EnturClient,
    private val store: SnapshotStore,
    private val time: TimeSource,
    private val config: RouteConfig,
    private val io: CoroutineDispatcher = Dispatchers.IO,
) {
    private val _feed = MutableStateFlow<DepartureFeed?>(null)
    val feed: StateFlow<DepartureFeed?> = _feed.asStateFlow()
    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()
    private val mutex = Mutex()
    private var restored = false

    /** Loads the cached snapshot (off the main thread) unless fresher data has already arrived. */
    suspend fun restore() {
        if (restored) return
        restored = true
        val cached = withContext(io) { store.loadDepartures() }
        if (_feed.value == null) _feed.value = cached
    }

    suspend fun refresh(): RefreshOutcome {
        if (!mutex.tryLock()) return RefreshOutcome.Skipped
        try {
            return load()
        } finally {
            mutex.unlock()
        }
    }

    private suspend fun load(): RefreshOutcome {
        val now = time.now()
        return try {
            val start = now.minusSeconds(60)
            var result = entur.departures(start, NEAR_WINDOW, NEAR_COUNT, now)
            if (result.stopPlaceName?.contains(config.originExpectedName, ignoreCase = true) != true) {
                throw EnturFormatException("origin ${config.originStopPlaceId} is '${result.stopPlaceName}', expected ${config.originExpectedName}")
            }
            // Expand the horizon when the near window is thin (late evening, disruptions).
            if (result.departures.count { !it.effective.isBefore(now) && !it.cancelled } < MIN_UPCOMING) {
                result = try {
                    entur.departures(start, FAR_WINDOW, FAR_COUNT, now)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w(TAG, "Wider departure window failed; keeping the near window", e)
                    result
                }
            }
            val feed = DepartureFeed(result.departures, time.now())
            _feed.value = feed
            _error.value = null
            withContext(io) { store.saveDepartures(feed) }
            Log.d(TAG, "Departures: ${result.departures.size} eligible, ${result.ignored} ignored")
            RefreshOutcome.Ok
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Departure refresh failed", e)
            e.toRefreshFailure().also { _error.value = it.message }
        }
    }

    private companion object {
        val NEAR_WINDOW: Duration = Duration.ofHours(4)
        val FAR_WINDOW: Duration = Duration.ofHours(24)
        const val NEAR_COUNT = 40
        const val FAR_COUNT = 80
        const val MIN_UPCOMING = 4
    }
}
