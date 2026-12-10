package dev.trainclock.drammen.data

import android.util.Log
import dev.trainclock.drammen.data.cache.SnapshotStore
import dev.trainclock.drammen.domain.WeatherFeed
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
import java.time.Instant

/**
 * MET Locationforecast with Expires/If-Modified-Since handling. Never asks more often than every
 * [MIN_INTERVAL], also after failures (exponential backoff, honouring Retry-After) and restarts.
 */
class WeatherRepository(
    private val met: MetClient,
    private val store: SnapshotStore,
    private val time: TimeSource,
    private val io: CoroutineDispatcher = Dispatchers.IO,
) {
    private val _feed = MutableStateFlow<WeatherFeed?>(null)
    val feed: StateFlow<WeatherFeed?> = _feed.asStateFlow()
    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()
    private var nextDue: Instant = Instant.EPOCH
    private val backoff = Backoff(base = MIN_INTERVAL, max = MAX_BACKOFF)
    private val mutex = Mutex()
    private var restored = false

    fun isDue(now: Instant) = !now.isBefore(nextDue)

    /** Loads the cached forecast (off the main thread) unless fresher data has already arrived. */
    suspend fun restore() {
        if (restored) return
        restored = true
        val cached = withContext(io) { store.loadWeather() } ?: return
        if (_feed.value != null) return
        _feed.value = cached
        nextDue = maxOf(cached.expires ?: Instant.EPOCH, cached.fetchedAt.plus(MIN_INTERVAL))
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
            val current = _feed.value
            val (feed, expires) = when (val r = met.forecast(current?.lastModified, now)) {
                is ForecastResult.Fresh -> r.feed to r.expires
                is ForecastResult.NotModified -> {
                    val cached = current ?: throw ProviderFormatException("MET: 304 reply but nothing cached")
                    val keptExpiry = r.expires ?: cached.expires
                    cached.copy(fetchedAt = now, expires = keptExpiry) to keptExpiry
                }
            }
            _feed.value = feed
            _error.value = null
            withContext(io) { store.saveWeather(feed) }
            backoff.reset()
            // Never poll faster than every 10 minutes, even if Expires is earlier.
            nextDue = maxOf(expires ?: now.plus(DEFAULT_TTL), now.plus(MIN_INTERVAL))
            RefreshOutcome.Ok
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Weather refresh failed", e)
            val failed = e.toRefreshFailure()
            _error.value = failed.message
            nextDue = now.plus(backoff.next(failed.retryAfter))
            failed
        }
    }

    private companion object {
        val MIN_INTERVAL: Duration = Duration.ofMinutes(10)
        val DEFAULT_TTL: Duration = Duration.ofMinutes(30)
        val MAX_BACKOFF: Duration = Duration.ofHours(1)
    }
}
