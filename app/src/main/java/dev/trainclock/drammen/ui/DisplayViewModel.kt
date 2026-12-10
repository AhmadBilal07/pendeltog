package dev.trainclock.drammen.ui

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.trainclock.drammen.AppContainer
import dev.trainclock.drammen.data.Backoff
import dev.trainclock.drammen.data.RefreshOutcome
import dev.trainclock.drammen.data.demo.DemoData
import dev.trainclock.drammen.display.BoardState
import dev.trainclock.drammen.display.DisplayInputs
import dev.trainclock.drammen.display.DisplayStateBuilder
import dev.trainclock.drammen.display.toJson
import dev.trainclock.drammen.domain.DepartureFeed
import dev.trainclock.drammen.settings.AppSettings
import dev.trainclock.drammen.settings.DataMode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.temporal.ChronoUnit

private const val TAG = "TrainClock"

/**
 * Owns refresh scheduling and board state, and renders a [DisplayStateBuilder] snapshot
 * every second. Network work runs only while the display is started (screen on and visible).
 * A failing step is logged and retried, never allowed to end the display.
 */
class DisplayViewModel(private val c: AppContainer) : ViewModel() {
    private val time = c.time

    /** Null until DataStore has delivered the stored settings, so nothing ever runs on default values. */
    val settings: StateFlow<AppSettings?> = c.settings.settings.stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val board = MutableStateFlow(BoardState())
    private val _boardOpen = MutableStateFlow(false)
    val boardOpen: StateFlow<Boolean> = _boardOpen.asStateFlow()

    private val _json = MutableStateFlow<String?>(null)
    /** Latest display state as JSON for the renderer. */
    val displayJson: StateFlow<String?> = _json.asStateFlow()
    private val _dimmed = MutableStateFlow(false)
    val dimmed: StateFlow<Boolean> = _dimmed.asStateFlow()

    private var systemReducedMotion = false
    private var demoAnchor = time.now().truncatedTo(ChronoUnit.MINUTES)
    private var activeJob: Job? = null
    private val departureBackoff = Backoff()

    /** Starts or stops all polling and rendering. [reducedMotion] mirrors the system animation scale. */
    fun setActive(active: Boolean, reducedMotion: Boolean = false) {
        systemReducedMotion = reducedMotion
        if (!active) {
            activeJob?.cancel()
            activeJob = null
            return
        }
        if (activeJob?.isActive == true) return
        activeJob = viewModelScope.launch {
            launch { forever("tick", ::tickStep) }
            launch { guarded("departure restore") { c.departures.restore(); render() }; forever("departures", ::departureStep) }
            launch { guarded("weather restore") { c.weather.restore() }; forever("weather", ::weatherStep) }
            launch { guarded("solar restore") { c.solar.restore() }; forever("solar", ::solarStep) }
        }
    }

    private suspend fun awaitSettings(): AppSettings = settings.value ?: settings.filterNotNull().first()

    private suspend fun tickStep() {
        render()
        delay(1000 - time.now().toEpochMilli() % 1000 + 5)
    }

    private suspend fun departureStep() {
        val s = awaitSettings()
        if (s.dataMode == DataMode.DEMO) { delay(DEMO_POLL_MS); return }
        when (val r = c.departures.refresh()) {
            RefreshOutcome.Ok -> { departureBackoff.reset(); render(); delay(s.refreshSeconds * 1000L) }
            RefreshOutcome.Skipped -> delay(s.refreshSeconds * 1000L)
            is RefreshOutcome.Failed -> { render(); delay(departureBackoff.next(r.retryAfter).toMillis()) }
        }
    }

    private suspend fun weatherStep() {
        if (awaitSettings().dataMode == DataMode.LIVE && c.weather.isDue(time.now())) {
            c.weather.refresh()
            render()
        }
        delay(MINUTE_MS)
    }

    private suspend fun solarStep() {
        c.solar.ensureToday()
        delay(MINUTE_MS)
    }

    /** Repeats [step] until cancelled; a step that throws is logged and retried after a pause. */
    private suspend fun forever(name: String, step: suspend () -> Unit) {
        while (true) {
            try {
                step()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e(TAG, "$name step failed", e)
                delay(STEP_FAILURE_DELAY_MS)
            }
        }
    }

    private suspend fun guarded(name: String, block: suspend () -> Unit) {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "$name failed", e)
        }
    }

    /** System time, time zone or date changed: recompute immediately. */
    fun onClockChanged() {
        viewModelScope.launch { guarded("clock change") { c.solar.ensureToday(); render() } }
    }

    fun openBoard() {
        setBoard(BoardState(true, time.now().plus(BoardState.TIMEOUT)))
        render()
    }

    /** Touches inside the board restart the auto-close timer (accessibility). */
    fun extendBoard() {
        if (board.value.open) setBoard(BoardState(true, time.now().plus(BoardState.TIMEOUT)))
    }

    fun closeBoard() {
        setBoard(BoardState())
        render()
    }

    private fun setBoard(state: BoardState) {
        board.value = state
        _boardOpen.value = state.open
    }

    /** Never throws: on a failure the last good frame stays on screen. */
    private fun render() {
        try {
            renderNow()
        } catch (e: Exception) {
            Log.e(TAG, "render failed; keeping the last frame", e)
        }
    }

    private fun renderNow() {
        val s = settings.value ?: return
        val now = time.now()
        val b = board.value
        if (b.open && b.closesAt != null && !now.isBefore(b.closesAt)) setBoard(BoardState())
        val demo = s.dataMode == DataMode.DEMO
        val feed: DepartureFeed?
        if (demo) {
            var deps = DemoData.departures(demoAnchor)
            if (deps.none { !it.effective.isBefore(now) }) {
                demoAnchor = now.truncatedTo(ChronoUnit.MINUTES)
                deps = DemoData.departures(demoAnchor)
            }
            feed = DepartureFeed(deps, now, demo = true)
        } else feed = c.departures.feed.value
        val state = DisplayStateBuilder.build(
            DisplayInputs(
                now = now,
                departures = feed,
                departureError = if (demo) null else c.departures.error.value,
                weather = if (demo) DemoData.weather(demoAnchor) else c.weather.feed.value,
                solar = c.solar.day.value,
                settings = s,
                board = board.value,
                systemReducedMotion = systemReducedMotion,
            ),
        )
        _dimmed.value = state.env.dim
        _json.value = state.toJson().toString()
    }

    private companion object {
        const val MINUTE_MS = 60_000L
        const val DEMO_POLL_MS = 5_000L
        const val STEP_FAILURE_DELAY_MS = 5_000L
    }
}
