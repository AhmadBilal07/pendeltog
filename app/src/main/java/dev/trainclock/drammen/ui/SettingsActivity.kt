package dev.trainclock.drammen.ui

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.trainclock.drammen.container
import dev.trainclock.drammen.settings.AppSettings
import dev.trainclock.drammen.settings.DataMode
import dev.trainclock.drammen.settings.MotionMode
import dev.trainclock.drammen.settings.SettingsLimits
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** Settings. Opened by holding a finger on the display for about 2.5 s. */
class SettingsActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                Surface(Modifier.fillMaxSize()) { SettingsScreen(onClose = ::finish) }
            }
        }
    }
}

/** Applies a change to the stored settings; the result is clamped to [SettingsLimits] when saved. */
private typealias Update = ((AppSettings) -> AppSettings) -> Unit

@Composable
private fun SettingsScreen(onClose: () -> Unit) {
    val context = LocalContext.current
    val c = context.container
    val scope = rememberCoroutineScope()
    val s by c.settings.settings.collectAsStateWithLifecycle(initialValue = AppSettings())
    var newTrack by rememberSaveable { mutableStateOf("") }
    val update: Update = { change -> scope.launch { c.settings.update(change) } }

    LazyColumn(Modifier.fillMaxSize().safeDrawingPadding().padding(horizontal = 24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        item {
            Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Drammen → Oslo S · Settings", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                Button(onClick = onClose) { Text("Back to clock") }
            }
        }
        departureSection(s, newTrack, onNewTrack = { newTrack = it }, update)
        displaySection(s, update)
        dataSection(s, update)
        attributionSection()
    }
}

private fun LazyListScope.departureSection(s: AppSettings, newTrack: String, onNewTrack: (String) -> Unit, update: Update) {
    item { Section("Departure") }
    item {
        Stepper("Walk to station (default)", s.walkMinutes, "min", SettingsLimits.WALK_MINUTES) { d ->
            update { it.copy(walkMinutes = it.walkMinutes + d) }
        }
    }
    item { Text("Walk per track (used when the track is announced; otherwise the walk above)", style = MaterialTheme.typography.bodySmall) }
    s.trackWalkMinutes.entries.sortedBy { it.key.padStart(3, '0') }.forEach { (track, minutes) ->
        item(key = "track-$track") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) {
                    Stepper("Track $track", minutes, "min", SettingsLimits.WALK_MINUTES) { d ->
                        update { cur ->
                            val next = ((cur.trackWalkMinutes[track] ?: cur.walkMinutes) + d).coerceIn(SettingsLimits.WALK_MINUTES)
                            cur.copy(trackWalkMinutes = cur.trackWalkMinutes + (track to next))
                        }
                    }
                }
                TextButton(onClick = { update { it.copy(trackWalkMinutes = it.trackWalkMinutes - track) } }) { Text("Remove") }
            }
        }
    }
    item {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = newTrack, onValueChange = { onNewTrack(it.filter { ch -> ch.isLetterOrDigit() }.take(3)) },
                label = { Text("Track") }, singleLine = true, modifier = Modifier.width(120.dp),
            )
            Spacer(Modifier.width(12.dp))
            OutlinedButton(enabled = newTrack.isNotBlank() && newTrack !in s.trackWalkMinutes, onClick = {
                val track = newTrack
                update { it.copy(trackWalkMinutes = it.trackWalkMinutes + (track to it.walkMinutes)) }
                onNewTrack("")
            }) { Text("Add track") }
        }
    }
    item { Stepper("Extra buffer", s.bufferMinutes, "min", SettingsLimits.BUFFER_MINUTES) { d -> update { it.copy(bufferMinutes = it.bufferMinutes + d) } } }
    item { Toggle("Longer walk in heavy snow / sleet", s.badWeatherWalkEnabled) { v -> update { it.copy(badWeatherWalkEnabled = v) } } }
    if (s.badWeatherWalkEnabled) {
        item {
            Stepper("Bad-weather walk", s.badWeatherWalkMinutes, "min", SettingsLimits.WALK_MINUTES) { d ->
                update { it.copy(badWeatherWalkMinutes = it.badWeatherWalkMinutes + d) }
            }
        }
    }
    item { Toggle("Include Flytoget (airport express, separate ticket)", s.includeAirportExpress) { v -> update { it.copy(includeAirportExpress = v) } } }
    item { Toggle("Include rail replacement buses", s.includeReplacementBus) { v -> update { it.copy(includeReplacementBus = v) } } }
}

private fun LazyListScope.displaySection(s: AppSettings, update: Update) {
    item { Section("Display") }
    item { Toggle("Keep screen on while the clock is open", s.keepScreenOn) { v -> update { it.copy(keepScreenOn = v) } } }
    item { Toggle("Night dimming", s.dimEnabled) { v -> update { it.copy(dimEnabled = v) } } }
    if (s.dimEnabled) {
        item {
            Stepper("Dim from", s.dimStartMinute / 60, "", 0..23, format = ::hourLabel) { d ->
                update { it.copy(dimStartMinute = Math.floorMod(it.dimStartMinute + d * 60, 24 * 60)) }
            }
        }
        item {
            Stepper("Dim until", s.dimEndMinute / 60, "", 0..23, format = ::hourLabel) { d ->
                update { it.copy(dimEndMinute = Math.floorMod(it.dimEndMinute + d * 60, 24 * 60)) }
            }
        }
        if (s.dimStartMinute == s.dimEndMinute) item { Text("Dim-from and dim-until are the same hour, so the screen never dims.", style = MaterialTheme.typography.bodySmall) }
    }
    item { Toggle("Reduce motion (static scene)", s.motion == MotionMode.REDUCED) { v -> update { it.copy(motion = if (v) MotionMode.REDUCED else MotionMode.FULL) } } }
    item { Stepper("Max animation frame rate", s.maxFps, "fps", SettingsLimits.FPS, step = 5) { d -> update { it.copy(maxFps = it.maxFps + d) } } }
    item {
        // Local state while dragging; stored once on release instead of on every drag event.
        var density by remember(s.particleDensity) { mutableFloatStateOf(s.particleDensity) }
        Column {
            Text("Weather particle density: ${(density * 100).roundToInt()}%")
            Slider(
                value = density, onValueChange = { density = it },
                onValueChangeFinished = { update { it.copy(particleDensity = density) } },
                valueRange = SettingsLimits.DENSITY,
            )
        }
    }
    item { Toggle("OLED burn-in protection (subtle text shift)", s.burnInShift) { v -> update { it.copy(burnInShift = v) } } }
}

private fun LazyListScope.dataSection(s: AppSettings, update: Update) {
    item { Section("Data") }
    item { Stepper("Departure refresh", s.refreshSeconds, "s", SettingsLimits.REFRESH_SECONDS, step = 15) { d -> update { it.copy(refreshSeconds = it.refreshSeconds + d) } } }
    item { Stepper("Mark as stale after", s.staleAfterMinutes, "min", SettingsLimits.STALE_MINUTES) { d -> update { it.copy(staleAfterMinutes = it.staleAfterMinutes + d) } } }
    item {
        Toggle("Demo data (sample departures, clearly labelled)", s.dataMode == DataMode.DEMO) { v ->
            update { it.copy(dataMode = if (v) DataMode.DEMO else DataMode.LIVE) }
        }
    }
}

private fun LazyListScope.attributionSection() {
    item { Section("Attribution") }
    item {
        Text(
            "Departures: Entur (entur.org), NLOD. Weather and sunrise: MET Norway (api.met.no), CC BY 4.0 / NLOD. " +
                "Weather values are forecasts, not observations. Scene artwork is a stylised interpretation of Drammen; " +
                "the animated train is decorative and does not show real train positions.",
            style = MaterialTheme.typography.bodySmall,
        )
        Spacer(Modifier.padding(bottom = 32.dp))
    }
}

private fun hourLabel(hour: Int) = "%02d:00".format(hour)

@Composable private fun Section(title: String) {
    Column(Modifier.padding(top = 16.dp)) {
        Text(title.uppercase(), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
        HorizontalDivider(Modifier.padding(top = 4.dp))
    }
}

/** The whole row is the switch, so a screen reader announces the label with its state. */
@Composable private fun Toggle(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().toggleable(value = checked, role = Role.Switch, onValueChange = onChange).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = null)
    }
}

/**
 * Reports a step (±[step]) instead of a new value, so quick taps always apply to the latest stored
 * value; the saved result is clamped to its range. [value] only drives the display and button state.
 */
@Composable private fun Stepper(
    label: String,
    value: Int,
    unit: String,
    range: IntRange,
    step: Int = 1,
    format: (Int) -> String = { "$it $unit" },
    onStep: (delta: Int) -> Unit,
) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f))
        OutlinedButton(
            onClick = { onStep(-step) }, enabled = value > range.first,
            modifier = Modifier.semantics { contentDescription = "Decrease $label" },
        ) { Text("−") }
        Text(format(value), Modifier.width(96.dp).padding(horizontal = 8.dp), style = MaterialTheme.typography.titleMedium)
        OutlinedButton(
            onClick = { onStep(step) }, enabled = value < range.last,
            modifier = Modifier.semantics { contentDescription = "Increase $label" },
        ) { Text("+") }
    }
}
