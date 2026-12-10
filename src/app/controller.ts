import { demoDepartures, demoWeather } from '../core/demo.ts';
import { effective, type DepartureFeed } from '../core/departure.ts';
import { appSettings, type AppSettings } from '../core/settings.ts';
import { solarDay } from '../core/solar.ts';
import { MINUTE, Oslo, systemClock, type Clock, type Instant } from '../core/time.ts';
import { buildDisplayState } from '../display/build.ts';
import { BOARD_CLOSED, BOARD_TIMEOUT, type BoardState } from '../display/inputs.ts';
import { onSceneMessage, pushState } from '../scene/scene.ts';

/** Drammen stasjon, used for sunrise and sunset until the station picker exists. */
const DEMO_LOCATION = { lat: 59.74, lon: 10.2045 };

/**
 * Builds a display state once a second and sends it to the scene; owns the departure board's
 * open/close timer. For now it runs on labelled demo data; live Entur and MET data replace it next.
 */
export class DisplayController {
  private board: BoardState = BOARD_CLOSED;
  private demoAnchor: Instant;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly unsubscribe: () => void;
  private settings: AppSettings = appSettings({ dataMode: 'DEMO' });

  constructor(private readonly clock: Clock = systemClock) {
    this.demoAnchor = floorToMinute(clock());
    this.unsubscribe = onSceneMessage((m) => {
      if (m === 'onCardTapped') this.setBoardOpen(!this.board.open);
      else if (m === 'onBoardClose') this.setBoardOpen(false);
      else if (m === 'onBoardInteraction' && this.board.open) this.board = { open: true, closesAt: this.clock() + BOARD_TIMEOUT };
    });
  }

  start(): void {
    if (this.timer !== null) return;
    const tick = () => {
      this.render();
      // Aligned to the start of each second, so the clock changes on time.
      this.timer = setTimeout(tick, 1000 - (this.clock() % 1000) + 5);
    };
    tick();
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  dispose(): void {
    this.stop();
    this.unsubscribe();
  }

  private setBoardOpen(open: boolean): void {
    this.board = open ? { open: true, closesAt: this.clock() + BOARD_TIMEOUT } : BOARD_CLOSED;
    this.render();
  }

  /** Never throws: on a failure the last good frame stays on screen. */
  private render(): void {
    try {
      const now = this.clock();
      if (this.board.open && this.board.closesAt !== null && now >= this.board.closesAt) this.board = BOARD_CLOSED;
      pushState(buildDisplayState({
        now,
        departures: this.demoFeed(now),
        departureError: null,
        weather: demoWeather(this.demoAnchor),
        solar: solarDay(Oslo.date(now), DEMO_LOCATION.lat, DEMO_LOCATION.lon),
        settings: this.settings,
        board: this.board,
        destinationName: 'Oslo S',
        systemReducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }));
    } catch (e) {
      console.error('render failed; keeping the last frame', e);
    }
  }

  /** Demo departures; re-anchored to now once they have all left, so the demo never runs dry. */
  private demoFeed(now: Instant): DepartureFeed {
    let deps = demoDepartures(this.demoAnchor);
    if (deps.every((d) => effective(d) < now)) {
      this.demoAnchor = floorToMinute(now);
      deps = demoDepartures(this.demoAnchor);
    }
    return { departures: deps, fetchedAt: now, demo: true };
  }
}

const floorToMinute = (t: Instant) => Math.floor(t / MINUTE) * MINUTE;
