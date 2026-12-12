import type { Departure, DepartureFeed, ServiceStatus, TrainLength } from '../core/departure.ts';
import { parseSolarSource, type SolarDay } from '../core/solar.ts';
import type { WeatherFeed } from '../core/weather.ts';
import { arr, bool, isObject, num, str, type JsonObject } from './json.ts';

/** The part of the Web Storage API the cache needs (localStorage, or a fake in tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  /** For pruning old snapshots (localStorage has all three); without them nothing is pruned. */
  removeItem?(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

/**
 * Snapshots of each kind kept: the current route (or station) and the one before, so switching back and forth
 * still starts from data. Older ones are deleted: each route ever tried left its own (a day list is hundreds of
 * KB), and a full storage stops settings and route changes from being saved.
 */
const KEEP = 2;

const VERSION = 1;
const PREFIX = 'pendeltog.snapshot.';

/**
 * Last successful provider data, kept so a cold start or an outage can show what was last known,
 * always with its timestamp (the UI labels it as stale). Demo data is never stored. Only departure,
 * forecast and sunrise data is cached; nothing personal.
 */
export class SnapshotStore {
  constructor(private readonly storage: KeyValueStorage) {}

  /*
   * `scope` keeps data apart per route or station: departures are stored per route, weather and sunrise
   * per From station, so switching stations never shows another place's data.
   */
  saveDepartures(feed: DepartureFeed, scope = ''): void {
    if (!feed.demo) this.write('departures', scope, encodeDepartures(feed));
  }
  loadDepartures(scope = ''): DepartureFeed | null {
    return this.read('departures', scope, decodeDepartures);
  }
  saveWeather(feed: WeatherFeed, scope = ''): void {
    this.write('weather', scope, { v: VERSION, ...feed });
  }
  loadWeather(scope = ''): WeatherFeed | null {
    return this.read('weather', scope, decodeWeather);
  }
  saveSolar(day: SolarDay, scope = ''): void {
    this.write('solar', scope, { v: VERSION, ...day });
  }
  loadSolar(scope = ''): SolarDay | null {
    return this.read('solar', scope, decodeSolar);
  }

  /** Best effort: the cache is an optimisation, so a full or blocked storage must not break a refresh. */
  private write(name: string, scope: string, value: object): void {
    try {
      this.prune(name, scope);
      this.storage.setItem(key(name, scope), JSON.stringify(value));
    } catch {
      // Quota exceeded or storage disabled (private browsing): carry on without a cache.
    }
  }

  /** Records `scope` as the latest of its kind and deletes that kind's snapshots beyond the latest KEEP. */
  private prune(name: string, scope: string): void {
    const listKey = PREFIX + name + '..recent';
    let recent: string[] = [];
    try {
      const o: unknown = JSON.parse(this.storage.getItem(listKey) ?? '[]');
      if (Array.isArray(o)) recent = o.filter((s): s is string => typeof s === 'string');
    } catch { /* a damaged list starts again */ }
    recent = [scope, ...recent.filter((s) => s !== scope)].slice(0, KEEP);
    this.storage.setItem(listKey, JSON.stringify(recent));
    const { removeItem, key: keyAt, length } = this.storage;
    if (!removeItem || !keyAt || typeof length !== 'number') return;
    const kept = new Set([listKey, ...recent.map((s) => key(name, s))]);
    const old: string[] = [];
    for (let i = 0; i < length; i++) {
      const k = keyAt.call(this.storage, i);
      if (k !== null && (k === key(name, '') || k.startsWith(PREFIX + name + '.')) && !kept.has(k)) old.push(k);
    }
    old.forEach((k) => removeItem.call(this.storage, k));
  }

  private read<T>(name: string, scope: string, decode: (o: JsonObject) => T): T | null {
    try {
      const text = this.storage.getItem(key(name, scope));
      if (text === null) return null;
      const o: unknown = JSON.parse(text);
      return isObject(o) && num(o, 'v') === VERSION ? decode(o) : null;
    } catch {
      return null; // corrupt, truncated or from an incompatible version
    }
  }
}

const key = (name: string, scope: string) => PREFIX + name + (scope ? `.${scope}` : '');

function encodeDepartures(feed: DepartureFeed): object {
  return { v: VERSION, fetchedAt: feed.fetchedAt, items: feed.departures };
}

const STATUSES: readonly ServiceStatus[] = ['ON_TIME', 'DELAYED', 'CANCELLED', 'REPLACEMENT_BUS', 'UNCERTAIN', 'SCHEDULED_ONLY'];
const LENGTHS: readonly TrainLength[] = ['SHORT', 'NORMAL'];

/** Throws on anything malformed, so a damaged snapshot is dropped rather than half-used. */
function required<T>(value: T | null): T {
  if (value === null) throw new TypeError('snapshot field missing');
  return value;
}

function decodeDepartures(o: JsonObject): DepartureFeed {
  const departures = required(arr(o, 'items')).map((e): Departure => {
    if (!isObject(e)) throw new TypeError('snapshot item is not an object');
    const status = required(str(e, 'status')) as ServiceStatus;
    if (!STATUSES.includes(status)) throw new TypeError('unknown status');
    const length = str(e, 'length') as TrainLength | null;
    if (length !== null && !LENGTHS.includes(length)) throw new TypeError('unknown length');
    return {
      id: required(str(e, 'id')),
      line: str(e, 'line') ?? '',
      destination: str(e, 'destination') ?? '',
      scheduled: required(num(e, 'scheduled')),
      expected: num(e, 'expected'),
      track: str(e, 'track'),
      scheduledTrack: str(e, 'scheduledTrack'),
      cancelled: bool(e, 'cancelled') === true,
      replacementBus: bool(e, 'replacementBus') === true,
      status,
      length,
      notices: (arr(e, 'notices') ?? []).filter((n): n is string => typeof n === 'string'),
      boardingLocation: str(e, 'boardingLocation'),
    };
  });
  return { departures, fetchedAt: required(num(o, 'fetchedAt')), demo: false };
}

function decodeWeather(o: JsonObject): WeatherFeed {
  return {
    steps: required(arr(o, 'steps')).map((e) => {
      if (!isObject(e)) throw new TypeError('snapshot step is not an object');
      return {
        time: required(num(e, 'time')),
        temperatureC: num(e, 'temperatureC'),
        windSpeedMs: num(e, 'windSpeedMs'),
        cloudAreaFraction: num(e, 'cloudAreaFraction'),
        symbolCode: str(e, 'symbolCode'),
        precipitationNextHourMm: num(e, 'precipitationNextHourMm'),
      };
    }),
    updatedAt: num(o, 'updatedAt'),
    fetchedAt: required(num(o, 'fetchedAt')),
    expires: num(o, 'expires'),
    lastModified: str(o, 'lastModified'),
  };
}

function decodeSolar(o: JsonObject): SolarDay {
  const date = required(str(o, 'date'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new TypeError('bad date');
  return {
    date,
    sunriseMinute: required(num(o, 'sunriseMinute')),
    sunsetMinute: required(num(o, 'sunsetMinute')),
    source: parseSolarSource(o['source']),
  };
}
