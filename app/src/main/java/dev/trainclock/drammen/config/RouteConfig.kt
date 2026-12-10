package dev.trainclock.drammen.config

import dev.trainclock.drammen.BuildConfig

/**
 * Fixed route and provider settings for the MVP. Values that the owner must
 * decide (client name, contact, proxy) come from Gradle properties; see README.
 */
data class RouteConfig(
    /** Drammen stasjon. NSR:StopPlace:11 per Flytoget/Bane NOR station list; checked at runtime by name. */
    val originStopPlaceId: String = BuildConfig.ORIGIN_STOP_PLACE,
    val originExpectedName: String = "Drammen",
    /** Oslo S (NSR:StopPlace:59872, per Entur's own deep-link example). Matched on stop place or parent. */
    val destinationStopPlaceIds: Set<String> = setOf(BuildConfig.DESTINATION_STOP_PLACE),
    val enturUrl: String = "https://api.entur.io/journey-planner/v3/graphql",
    /** Required by Entur: "<company>-<application>". */
    val enturClientName: String = BuildConfig.ENTUR_CLIENT_NAME,
    /** Weather location: Drammen stasjon (59°44′24″N 10°12′16″E, 2 m a.s.l.), 4 decimals max per MET. */
    val latitude: Double = 59.7400,
    val longitude: Double = 10.2045,
    val altitudeM: Int = 2,
    /** api.met.no by default; point at your caching proxy for wider distribution (same paths). */
    val metBaseUrl: String = BuildConfig.MET_BASE_URL,
    /** MET requires an identifying User-Agent with contact details. */
    val userAgent: String = "DrammenTrainClock/${BuildConfig.VERSION_NAME} ${BuildConfig.CONTACT}",
)
