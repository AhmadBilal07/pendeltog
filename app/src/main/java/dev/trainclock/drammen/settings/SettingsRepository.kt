package dev.trainclock.drammen.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

/** DataStore-backed settings. Only display preferences are stored; no address or personal data. */
class SettingsRepository(private val context: Context) {
    private object K {
        val walk = intPreferencesKey("walk_minutes")
        val trackWalk = stringPreferencesKey("track_walk_minutes")
        val buffer = intPreferencesKey("buffer_minutes")
        val badWalkOn = booleanPreferencesKey("bad_weather_walk_enabled")
        val badWalk = intPreferencesKey("bad_weather_walk_minutes")
        val keepOn = booleanPreferencesKey("keep_screen_on")
        val dimOn = booleanPreferencesKey("dim_enabled")
        val dimStart = intPreferencesKey("dim_start")
        val dimEnd = intPreferencesKey("dim_end")
        val motion = stringPreferencesKey("motion")
        val fps = intPreferencesKey("max_fps")
        val density = floatPreferencesKey("particle_density")
        val refresh = intPreferencesKey("refresh_seconds")
        val stale = intPreferencesKey("stale_after_minutes")
        val burnIn = booleanPreferencesKey("burn_in_shift")
        val airport = booleanPreferencesKey("include_airport_express")
        val bus = booleanPreferencesKey("include_replacement_bus")
        val dataMode = stringPreferencesKey("data_mode")
    }

    val settings: Flow<AppSettings> = context.dataStore.data.map { readCurrent(it) }

    suspend fun update(transform: (AppSettings) -> AppSettings) {
        context.dataStore.edit { p ->
            val cur = readCurrent(p)
            val n = transform(cur).sanitized()
            p[K.walk] = n.walkMinutes
            p[K.trackWalk] = TrackWalkCodec.encode(n.trackWalkMinutes)
            p[K.buffer] = n.bufferMinutes
            p[K.badWalkOn] = n.badWeatherWalkEnabled
            p[K.badWalk] = n.badWeatherWalkMinutes
            p[K.keepOn] = n.keepScreenOn
            p[K.dimOn] = n.dimEnabled
            p[K.dimStart] = n.dimStartMinute
            p[K.dimEnd] = n.dimEndMinute
            p[K.motion] = n.motion.name
            p[K.fps] = n.maxFps
            p[K.density] = n.particleDensity
            p[K.refresh] = n.refreshSeconds
            p[K.stale] = n.staleAfterMinutes
            p[K.burnIn] = n.burnInShift
            p[K.airport] = n.includeAirportExpress
            p[K.bus] = n.includeReplacementBus
            p[K.dataMode] = n.dataMode.name
        }
    }

    private fun readCurrent(p: Preferences): AppSettings {
        val d = AppSettings()
        return d.copy(
            walkMinutes = p[K.walk] ?: d.walkMinutes,
            trackWalkMinutes = TrackWalkCodec.decode(p[K.trackWalk]) ?: d.trackWalkMinutes,
            bufferMinutes = p[K.buffer] ?: d.bufferMinutes,
            badWeatherWalkEnabled = p[K.badWalkOn] ?: d.badWeatherWalkEnabled, badWeatherWalkMinutes = p[K.badWalk] ?: d.badWeatherWalkMinutes,
            keepScreenOn = p[K.keepOn] ?: d.keepScreenOn, dimEnabled = p[K.dimOn] ?: d.dimEnabled,
            dimStartMinute = p[K.dimStart] ?: d.dimStartMinute, dimEndMinute = p[K.dimEnd] ?: d.dimEndMinute,
            motion = p[K.motion]?.let { runCatching { MotionMode.valueOf(it) }.getOrNull() } ?: d.motion,
            maxFps = p[K.fps] ?: d.maxFps, particleDensity = p[K.density] ?: d.particleDensity,
            refreshSeconds = p[K.refresh] ?: d.refreshSeconds, staleAfterMinutes = p[K.stale] ?: d.staleAfterMinutes,
            burnInShift = p[K.burnIn] ?: d.burnInShift, includeAirportExpress = p[K.airport] ?: d.includeAirportExpress,
            includeReplacementBus = p[K.bus] ?: d.includeReplacementBus,
            dataMode = p[K.dataMode]?.let { runCatching { DataMode.valueOf(it) }.getOrNull() } ?: d.dataMode,
        ).sanitized()
    }
}
