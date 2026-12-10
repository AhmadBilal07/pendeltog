package dev.trainclock.drammen

import android.content.Context
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.trainclock.drammen.config.RouteConfig
import dev.trainclock.drammen.data.DepartureRepository
import dev.trainclock.drammen.data.EnturClient
import dev.trainclock.drammen.data.MetClient
import dev.trainclock.drammen.data.Network
import dev.trainclock.drammen.data.SolarRepository
import dev.trainclock.drammen.data.WeatherRepository
import dev.trainclock.drammen.data.cache.SnapshotStore
import dev.trainclock.drammen.settings.SettingsRepository
import dev.trainclock.drammen.time.SystemTimeSource
import dev.trainclock.drammen.time.TimeSource
import dev.trainclock.drammen.ui.DisplayViewModel
import java.io.File

/**
 * Manual dependency graph, built once by [TrainClockApp]. The clock is injectable; the
 * repositories take their collaborators as constructor arguments, so tests can build them directly.
 * Construction does no disk or network work: repositories load their cache when first started.
 */
class AppContainer(context: Context, val time: TimeSource = SystemTimeSource) {
    val config = RouteConfig()
    private val http = Network.client(config.userAgent)
    private val store = SnapshotStore(File(context.filesDir, "snapshots"))
    private val met = MetClient(http, config)
    val settings = SettingsRepository(context.applicationContext)
    val departures = DepartureRepository(EnturClient(http, config), store, time, config)
    val weather = WeatherRepository(met, store, time)
    val solar = SolarRepository(met, store, time, config)

    val viewModelFactory: ViewModelProvider.Factory = viewModelFactory {
        initializer { DisplayViewModel(this@AppContainer) }
    }
}
