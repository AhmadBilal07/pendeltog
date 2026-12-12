import { effective, type Departure, type DepartureFeed } from '../core/departure.ts';
import { FOLLOWING_COUNT } from '../core/planner.ts';
import { routeKey, sameStationName, type Route, type Station } from '../core/route.ts';
import { solarDay, type SolarDay } from '../core/solar.ts';
import { HOUR, MINUTE, Oslo, SECOND, type Clock, type Instant, type LocalDate } from '../core/time.ts';
import type { WeatherFeed } from '../core/weather.ts';
import { Backoff } from './backoff.ts';
import type { EnturClient, MetClient } from './clients.ts';
import { EnturFormatError } from './entur.ts';
import { toRefreshFailure, type RefreshOutcome } from './errors.ts';
import type { SnapshotStore } from './snapshots.ts';

/** Runs one refresh at a time; a call while one is running is skipped, not queued. */
class SingleFlight {
  private running = false;
  async run(task: () => Promise<RefreshOutcome>): Promise<RefreshOutcome> {
    if (this.running) return { kind: 'skipped' };
    this.running = true;
    try {
      return await task();
    } finally {
      this.running = false;
    }
  }
}

/**
 * The near (live) departures, then the day list's departures after the last near one. The near list is complete
 * up to its last departure, so the day list only adds later trains, and never a train that has already gone.
 */
export function withRestOfDay(near: readonly Departure[], day: readonly Departure[], start: Instant): Departure[] {
  const last = near.reduce((t, d) => Math.max(t, d.scheduled), start);
  const known = new Set(near.map((d) => d.id));
  return [...near, ...day.filter((d) => d.scheduled > last && !known.has(d.id))];
}

/** Live departures from Entur for one route. The last good feed is kept and cached. */
export class DepartureRepository {
  static readonly NEAR_WINDOW = 4 * HOUR;
  static readonly NEAR_COUNT = 40;
  /**
   * Late at night the 4-hour window can hold too few trains for the main card and its "After that" list; then
   * the refresh looks further ahead (12 hours) so the morning's first trains show.
   */
  static readonly FAR_WINDOW = 12 * HOUR;
  static readonly FAR_COUNT = 60;
  static readonly MIN_UPCOMING = 1 + FOLLOWING_COUNT;
  /**
   * The rest of the day for the departure board: a 24-hour request (about 400 calls from a busy station, some
   * 450 KB). Asked for only when the board is opened (loadDay), and at most every DAY_INTERVAL; the regular
   * 4-hour refresh keeps the next trains live.
   */
  static readonly DAY_WINDOW = 24 * HOUR;
  static readonly DAY_COUNT = 400;
  static readonly DAY_INTERVAL = 15 * MINUTE;
  /** A near list older than this is replaced by a newly fetched day list instead of merged with it. */
  static readonly NEAR_FRESH = 2 * MINUTE;

  feed: DepartureFeed | null = null;
  /** Short message for the latest failed refresh; null after a success. */
  error: string | null = null;
  private readonly flight = new SingleFlight();
  private readonly scope: string;
  private near: Departure[] = [];
  /** When the near list was fetched (its departures' real age). */
  private nearFetchedAt: Instant = -Infinity;
  private day: { departures: Departure[]; fetchedAt: Instant } | null = null;
  private readonly dayFlight = new SingleFlight();

  constructor(private readonly entur: EnturClient, private readonly store: SnapshotStore, private readonly clock: Clock, private readonly route: Route) {
    this.scope = routeKey(route);
  }

  /** Shows the cached departures for this route until fresh ones arrive. */
  restore(): void {
    this.feed ??= this.store.loadDepartures(this.scope);
  }

  refresh(): Promise<RefreshOutcome> {
    return this.flight.run(() => this.load());
  }

  /**
   * The rest of the day, for the departure board: call when it opens. Skipped while the last day list is under
   * DAY_INTERVAL old; a failure keeps the live trains as they are.
   */
  loadDay(): Promise<RefreshOutcome> {
    return this.dayFlight.run(async () => {
      const now = this.clock();
      if (this.day !== null && now - this.day.fetchedAt < DepartureRepository.DAY_INTERVAL) return { kind: 'skipped' };
      const start = now - 60 * SECOND;
      try {
        const day = await this.entur.departures(this.route.from.id, new Set([this.route.to.id]), start, DepartureRepository.DAY_WINDOW, DepartureRepository.DAY_COUNT, now);
        if (day.stopPlaceName === null || !sameStationName(day.stopPlaceName, this.route.from.name)) {
          throw new EnturFormatError(`${this.route.from.id} is "${day.stopPlaceName}", expected ${this.route.from.name}`);
        }
        this.day = { departures: day.departures, fetchedAt: now };
        // The day list is live too: a near list older than NEAR_FRESH (restored from the cache, or refreshes have
        // been failing) is replaced by it rather than merged in and stamped as new.
        if (now - this.nearFetchedAt > DepartureRepository.NEAR_FRESH) { this.near = []; this.nearFetchedAt = now; }
        this.publish(start);
        return { kind: 'ok' };
      } catch (e) {
        console.warn('Day departures failed', e);
        return toRefreshFailure(e);
      }
    });
  }

  /** Live data is as old as its oldest part: the near list's fetch time (the day list is never older). */
  private publish(start: Instant): void {
    const feed: DepartureFeed = { departures: withRestOfDay(this.near, this.day?.departures ?? [], start), fetchedAt: this.nearFetchedAt, demo: false };
    this.feed = feed;
    this.store.saveDepartures(feed, this.scope);
  }

  private async load(): Promise<RefreshOutcome> {
    const now = this.clock();
    const destination = new Set([this.route.to.id]);
    try {
      const start = now - 60 * SECOND;
      let result = await this.entur.departures(this.route.from.id, destination, start, DepartureRepository.NEAR_WINDOW, DepartureRepository.NEAR_COUNT, now);
      if (result.stopPlaceName === null || !sameStationName(result.stopPlaceName, this.route.from.name)) {
        throw new EnturFormatError(`${this.route.from.id} is "${result.stopPlaceName}", expected ${this.route.from.name}`);
      }
      if (result.departures.filter((d) => effective(d) >= now && !d.cancelled).length < DepartureRepository.MIN_UPCOMING) {
        try {
          result = await this.entur.departures(this.route.from.id, destination, start, DepartureRepository.FAR_WINDOW, DepartureRepository.FAR_COUNT, now);
        } catch (e) {
          console.warn('Wider departure window failed; keeping the near window', e);
        }
      }
      this.near = result.departures;
      this.nearFetchedAt = now;
      this.publish(start);
      this.error = null;
      return { kind: 'ok' };
    } catch (e) {
      console.warn('Departure refresh failed', e);
      const failed = toRefreshFailure(e);
      this.error = failed.message;
      return failed;
    }
  }
}

/**
 * MET Locationforecast for one place. Never asks more often than every MIN_INTERVAL, also after failures
 * (exponential backoff, honouring Retry-After) and after a restart (the cached forecast's expiry is kept).
 */
export class WeatherRepository {
  static readonly MIN_INTERVAL = 10 * MINUTE;
  static readonly DEFAULT_TTL = 30 * MINUTE;

  feed: WeatherFeed | null = null;
  error: string | null = null;
  private nextDue: Instant = 0;
  private readonly backoff: Backoff;
  private readonly flight = new SingleFlight();

  constructor(private readonly met: MetClient, private readonly store: SnapshotStore, private readonly clock: Clock, private readonly place: Station, random?: () => number) {
    this.backoff = new Backoff(WeatherRepository.MIN_INTERVAL, HOUR, random);
  }

  isDue(now: Instant): boolean {
    return now >= this.nextDue;
  }

  restore(): void {
    if (this.feed) return;
    const cached = this.store.loadWeather(this.place.id);
    if (!cached) return;
    this.feed = cached;
    this.nextDue = Math.max(cached.expires ?? 0, cached.fetchedAt + WeatherRepository.MIN_INTERVAL);
  }

  refresh(): Promise<RefreshOutcome> {
    return this.flight.run(() => this.load());
  }

  private async load(): Promise<RefreshOutcome> {
    const now = this.clock();
    try {
      const feed = await this.met.forecast(this.place.lat, this.place.lon, now);
      this.feed = feed;
      this.error = null;
      this.store.saveWeather(feed, this.place.id);
      this.backoff.reset();
      // Never poll faster than every 10 minutes, even if Expires is earlier.
      this.nextDue = Math.max(feed.expires ?? now + WeatherRepository.DEFAULT_TTL, now + WeatherRepository.MIN_INTERVAL);
      return { kind: 'ok' };
    } catch (e) {
      console.warn('Weather refresh failed', e);
      const failed = toRefreshFailure(e);
      this.error = failed.message;
      this.nextDue = now + this.backoff.next(failed.retryAfter);
      return failed;
    }
  }
}

/** Sunrise and sunset: MET Sunrise 3.0 when reachable, the local NOAA calculation otherwise. */
export class SolarRepository {
  static readonly RETRY_INTERVAL = 30 * MINUTE;

  day: SolarDay | null;
  private lastAttempt: Instant = -Infinity;
  /**
   * The day `day` is for. Kept apart from `day`, which is null in polar night and midnight sun (no sunrise or
   * sunset): comparing day?.date made every call look like a new day and asked MET every minute.
   */
  private checkedDate: LocalDate;

  constructor(private readonly met: MetClient, private readonly store: SnapshotStore, private readonly clock: Clock, private readonly place: Station) {
    this.checkedDate = this.today();
    this.day = this.calculated(this.checkedDate);
  }

  private today(): LocalDate {
    return Oslo.date(this.clock());
  }

  private calculated(date: LocalDate): SolarDay | null {
    return solarDay(date, this.place.lat, this.place.lon);
  }

  /** Prefers today's cached MET values over the local calculation. */
  restore(): void {
    const cached = this.store.loadSolar(this.place.id);
    if (cached && cached.date === this.today() && this.day?.source !== 'MET') this.day = cached;
  }

  /** Call on start, every minute and after the clock changes; fetches MET at most every 30 minutes until it answers. */
  async ensureToday(): Promise<void> {
    const date = this.today();
    if (this.checkedDate !== date) {
      this.checkedDate = date;
      this.day = this.calculated(date);
      this.lastAttempt = -Infinity; // a new day: ask MET again straight away
    }
    if (this.day?.source === 'MET') return;
    const now = this.clock();
    if (now - this.lastAttempt < SolarRepository.RETRY_INTERVAL) return;
    this.lastAttempt = now;
    try {
      const day = await this.met.sun(this.place.lat, this.place.lon, date, now);
      // A reply that lands after midnight is for yesterday: ignore it; the next call fetches the new day.
      if (day && day.date === this.today()) {
        this.day = day;
        this.store.saveSolar(day, this.place.id);
      }
    } catch (e) {
      console.info('Sunrise API unavailable, using the local calculation', e);
    }
  }
}
