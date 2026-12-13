import { config } from '../config.ts';
import { cycleWeather, DEMO_CYCLE, demoDepartures, demoWeather, tourStep, WEATHER_CYCLE, type DemoScenario, type DemoWeather } from '../core/demo.ts';
import { effective, type DepartureFeed } from '../core/departure.ts';
import { DEFAULT_ROUTE, shortName, travelDirection, type Route } from '../core/route.ts';
import { DEFAULT_SETTINGS, type AppSettings } from '../core/settings.ts';
import { MINUTE, Oslo, SECOND, systemClock, type Clock, type Duration, type Instant } from '../core/time.ts';
import { Backoff } from '../data/backoff.ts';
import { EnturClient, MetClient } from '../data/clients.ts';
import type { Fetch } from '../data/http.ts';
import { DepartureRepository, SolarRepository, WeatherRepository } from '../data/repositories.ts';
import { SnapshotStore, type KeyValueStorage } from '../data/snapshots.ts';
import { buildDisplayState } from '../display/build.ts';
import { BOARD_CLOSED, BOARD_TIMEOUT, type BoardState } from '../display/inputs.ts';
import type { DisplayState } from '../display/state.ts';

const DEMO_POLL = 5 * SECOND;
const STEP_FAILURE_DELAY = 5 * SECOND;
/** How soon to look again when a departure refresh was skipped because another is still running. */
const BUSY_RETRY = 2 * SECOND;

export interface ControllerDeps {
  clock?: Clock;
  fetch?: Fetch;
  storage?: KeyValueStorage;
  /** Receives each new display state (the scene in the app, a spy in tests). */
  render: (state: DisplayState) => void;
  reducedMotion?: () => boolean;
  /** Whether the device has a network (navigator.onLine in the app). Default: always online. */
  online?: () => boolean;
  /** Which sample situation demo mode shows (?demo=cancelled and so on). Default DELAYED. */
  demoScenario?: DemoScenario | typeof DEMO_CYCLE;
  /** Which sample weather demo mode shows (&weather=heavy-snow and so on; cycle: all of them through the day). Default CLEAR. */
  demoWeather?: DemoWeather;
}

/** A sleep that `stop()` can cut short. */
function sleep(ms: Duration, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });
}

/**
 * Owns refresh scheduling and the departure board, and builds a display state once a second. Network
 * work runs only between start() and stop() (the page is visible). A failing step is logged and retried;
 * it never ends the display.
 */
export class DisplayController {
  private readonly clock: Clock;
  private readonly store: SnapshotStore;
  private readonly entur: EnturClient;
  private readonly met: MetClient;
  private board: BoardState = BOARD_CLOSED;
  private demoAnchor: Instant;
  private tourStepShown = -1;
  private running: AbortController | null = null;
  private wakeDepartures: AbortController | null = null;
  private readonly departureBackoff = new Backoff();
  private departures!: DepartureRepository;
  private weather!: WeatherRepository;
  private solar!: SolarRepository;

  constructor(private readonly deps: ControllerDeps, private settings: AppSettings = DEFAULT_SETTINGS, private route: Route = DEFAULT_ROUTE) {
    this.clock = deps.clock ?? systemClock;
    Oslo.hour24 = settings.clock24;
    const fetchFn: Fetch = deps.fetch ?? ((input, init) => fetch(input, init));
    this.store = new SnapshotStore(deps.storage ?? safeLocalStorage());
    this.entur = new EnturClient(fetchFn, config.enturUrl, config.enturClientName);
    this.met = new MetClient(fetchFn, config.metBaseUrl);
    this.demoAnchor = floorToMinute(this.clock());
    this.createRepositories();
  }

  private createRepositories(): void {
    this.departures = new DepartureRepository(this.entur, this.store, this.clock, this.route);
    this.weather = new WeatherRepository(this.met, this.store, this.clock, this.route.from);
    this.solar = new SolarRepository(this.met, this.store, this.clock, this.route.from);
    this.departureBackoff.reset();
  }

  /** Starts polling and rendering (idempotent). */
  start(): void {
    if (this.running) return;
    const run = new AbortController();
    this.running = run;
    this.departures.restore();
    this.weather.restore();
    this.solar.restore();
    this.render();
    void this.loop('tick', run.signal, async () => {
      this.render();
      return 1000 - (this.clock() % 1000) + 5; // aligned to the start of each second
    });
    void this.loop('departures', run.signal, () => this.departureStep());
    void this.loop('weather', run.signal, () => this.weatherStep());
    void this.loop('solar', run.signal, async () => {
      await this.solar.ensureToday();
      this.render();
      return MINUTE;
    });
  }

  /** Stops all polling and rendering; the last frame stays on screen. */
  stop(): void {
    this.running?.abort();
    this.running = null;
  }

  /** The connection came back: refresh departures now instead of waiting out the backoff. */
  onOnline(): void {
    this.departureBackoff.reset();
    this.wakeDepartures?.abort();
  }

  /** The clock, time zone or date may have jumped (device woke up): recompute at once. */
  onClockChanged(): void {
    void this.solar.ensureToday().then(() => this.render());
  }

  get currentSettings(): AppSettings {
    return this.settings;
  }

  get currentRoute(): Route {
    return this.route;
  }

  setSettings(settings: AppSettings): void {
    const modeChanged = settings.dataMode !== this.settings.dataMode;
    this.settings = settings;
    Oslo.hour24 = settings.clock24;
    this.render();
    if (modeChanged && this.running) {
      this.wakeDepartures?.abort(); // switch between demo and live at once, not after the current wait
      if (settings.dataMode === 'LIVE' && this.weather.isDue(this.clock())) void this.weather.refresh().then(() => this.render());
    }
  }

  /** When departures and weather were last fetched, for Settings (null: not yet, or demo data). */
  lastFetched(): { departures: Instant | null; weather: Instant | null; demo: boolean } {
    const demo = this.settings.dataMode === 'DEMO';
    return { departures: demo ? null : this.departures.feed?.fetchedAt ?? null, weather: demo ? null : this.weather.feed?.fetchedAt ?? null, demo };
  }

  /** Tracks per station, fetched once per visit (the station register rarely changes). */
  private readonly trackCache = new Map<string, Promise<string[]>>();

  /** All tracks of a station, from Entur; [] when they cannot be fetched (offline): Settings then lets you type one. */
  stationTracks(stopPlaceId: string): Promise<string[]> {
    let p = this.trackCache.get(stopPlaceId);
    if (!p) {
      p = this.entur.tracks(stopPlaceId, this.clock()).catch((e) => {
        console.warn('Could not fetch the station tracks', e);
        this.trackCache.delete(stopPlaceId); // try again next time
        return [];
      });
      this.trackCache.set(stopPlaceId, p);
    }
    return p;
  }

  /** Tracks seen in the current departures, for suggestions in Settings ("1", "2", … in natural order). */
  knownTracks(): string[] {
    const tracks = new Set<string>();
    for (const d of this.departures.feed?.departures ?? []) {
      if (d.track && !d.replacementBus) tracks.add(d.track.trim());
    }
    return [...tracks].sort((a, b) => a.localeCompare(b, 'no', { numeric: true }));
  }

  setRoute(route: Route): void {
    const wasRunning = this.running !== null;
    this.stop();
    this.route = route;
    this.createRepositories();
    if (wasRunning) this.start();
    else this.render();
  }

  openBoard(): void {
    this.board = { open: true, closesAt: this.clock() + BOARD_TIMEOUT };
    this.render();
    // The rest of the day is fetched only for the board (a large request), and shown when it arrives.
    if (this.settings.dataMode === 'LIVE') {
      const repo = this.departures;
      void repo.loadDay().then((r) => { if (r.kind === 'ok' && repo === this.departures) this.render(); });
    }
  }

  closeBoard(): void {
    this.board = BOARD_CLOSED;
    this.render();
  }

  toggleBoard(): void {
    if (this.board.open) this.closeBoard();
    else this.openBoard();
  }

  /** A touch inside the board restarts its auto-close timer. */
  extendBoard(): void {
    if (this.board.open) this.board = { open: true, closesAt: this.clock() + BOARD_TIMEOUT };
  }

  /** Repeats `step` until stopped; `step` returns how long to wait before the next run. */
  private async loop(name: string, signal: AbortSignal, step: () => Promise<Duration>): Promise<void> {
    while (!signal.aborted) {
      let wait: Duration;
      try {
        wait = await step();
      } catch (e) {
        console.error(`${name} step failed`, e);
        wait = STEP_FAILURE_DELAY;
      }
      if (signal.aborted) return;
      if (name === 'departures') {
        // A separate signal, so onOnline() can cut this wait short without stopping everything.
        const wake = new AbortController();
        this.wakeDepartures = wake;
        const relay = () => wake.abort();
        signal.addEventListener('abort', relay, { once: true });
        await sleep(wait, wake.signal);
        signal.removeEventListener('abort', relay);
      } else {
        await sleep(wait, signal);
      }
    }
  }

  private async departureStep(): Promise<Duration> {
    if (this.settings.dataMode === 'DEMO') return DEMO_POLL;
    const r = await this.departures.refresh();
    const interval = this.settings.refreshSeconds * SECOND;
    if (r.kind === 'ok') {
      this.departureBackoff.reset();
      this.render();
      return interval;
    }
    // Skipped: a refresh started before (say, before the screen went off) is still running. Look again shortly,
    // not after a whole interval, in case it fails and leaves the card stale.
    if (r.kind === 'skipped') return BUSY_RETRY;
    this.render();
    return this.departureBackoff.next(r.retryAfter);
  }

  private async weatherStep(): Promise<Duration> {
    if (this.settings.dataMode === 'LIVE' && this.weather.isDue(this.clock())) {
      await this.weather.refresh();
      this.render();
    }
    return MINUTE;
  }

  /** Never throws: on a failure the last good frame stays on screen. */
  render(): void {
    try {
      const now = this.clock();
      if (this.board.open && this.board.closesAt !== null && now >= this.board.closesAt) this.board = BOARD_CLOSED;
      const demo = this.settings.dataMode === 'DEMO';
      this.deps.render(buildDisplayState({
        now,
        departures: demo ? this.demoFeed(now) : this.departures.feed,
        departureError: demo ? null : this.departures.error,
        weather: demo ? demoWeather(this.demoAnchor, this.demoWeatherKind(now)) : this.weather.feed,
        solar: this.solar.day,
        place: this.route.from,
        settings: this.settings,
        board: this.board,
        originName: shortName(this.route.from),
        destinationName: shortName(this.route.to),
        travelDirection: travelDirection(this.route),
        systemReducedMotion: this.deps.reducedMotion?.() ?? false,
        online: this.deps.online?.() ?? true,
      }));
    } catch (e) {
      console.error('render failed; keeping the last frame', e);
    }
  }

  private demoWeatherKind(now: Instant) {
    const w = this.deps.demoWeather;
    if (w === WEATHER_CYCLE) return cycleWeather(Oslo.minuteOfDay(now));
    if (w === undefined && this.deps.demoScenario === DEMO_CYCLE) return tourStep(now).weather;
    return w;
  }

  /** Demo departures; re-anchored to now once they have all left, so the demo never runs dry. */
  private demoFeed(now: Instant): DepartureFeed {
    let scenario: DemoScenario | undefined;
    if (this.deps.demoScenario === DEMO_CYCLE) {
      // The tour: a new situation every few minutes, its trains counted from when it starts.
      const tour = tourStep(now);
      scenario = tour.scenario;
      if (tour.step !== this.tourStepShown) { this.tourStepShown = tour.step; this.demoAnchor = floorToMinute(now); }
    } else {
      scenario = this.deps.demoScenario;
    }
    let deps = demoDepartures(this.demoAnchor, scenario);
    if (scenario !== 'NONE' && deps.every((d) => effective(d) < now)) {
      this.demoAnchor = floorToMinute(now);
      deps = demoDepartures(this.demoAnchor, scenario);
    }
    return { departures: deps, fetchedAt: now, demo: true };
  }
}

const floorToMinute = (t: Instant) => Math.floor(t / MINUTE) * MINUTE;

/** localStorage, or a throwaway in-memory store where it is blocked (some private-browsing modes). */
export function safeLocalStorage(): KeyValueStorage {
  try {
    const probe = '__pendeltog_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    const items = new Map<string, string>();
    return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) };
  }
}
