package dev.trainclock.drammen

import dev.trainclock.drammen.domain.Departure
import dev.trainclock.drammen.domain.deriveStatus
import dev.trainclock.drammen.time.Oslo
import java.time.Instant
import java.time.LocalDateTime

/** Oslo local wall time -> Instant (resolves DST the java.time way). */
fun oslo(y: Int, mo: Int, d: Int, h: Int, mi: Int, s: Int = 0): Instant =
    LocalDateTime.of(y, mo, d, h, mi, s).atZone(Oslo.ZONE).toInstant()

fun train(
    id: String,
    scheduled: Instant,
    expected: Instant? = scheduled,
    line: String = "R11",
    track: String? = "3",
    scheduledTrack: String? = track,
    cancelled: Boolean = false,
    bus: Boolean = false,
    inaccurate: Boolean = false,
    airport: Boolean = false,
) = Departure(
    id = id, line = line, destination = "Eidsvoll", scheduled = scheduled, expected = expected,
    track = track, scheduledTrack = scheduledTrack, cancelled = cancelled,
    replacementBus = bus, status = deriveStatus(cancelled, bus, inaccurate, scheduled, expected),
    airportExpress = airport,
)
