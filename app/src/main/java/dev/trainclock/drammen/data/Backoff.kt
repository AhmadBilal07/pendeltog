package dev.trainclock.drammen.data

import java.time.Duration
import kotlin.random.Random

/** Exponential backoff with jitter; honours a server Retry-After when larger. */
class Backoff(
    private val base: Duration = Duration.ofSeconds(15),
    private val max: Duration = Duration.ofMinutes(5),
    private val random: Random = Random.Default,
) {
    private var failures = 0
    fun reset() { failures = 0 }
    fun next(retryAfter: Duration? = null): Duration {
        val exp = minOf(base.multipliedBy(1L shl failures.coerceAtMost(5)), max)
        failures++
        val jitter = 0.9 + random.nextDouble() * 0.2
        val d = Duration.ofMillis((exp.toMillis() * jitter).toLong())
        return if (retryAfter != null && retryAfter > d) minOf(retryAfter, Duration.ofHours(1)) else d
    }
}
