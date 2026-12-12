import { describe, expect, it } from 'vitest';
import { demoDepartures, demoWeather } from '../src/core/demo.ts';
import { solarDay, type SolarDay } from '../src/core/solar.ts';
import { HOUR, MINUTE, SECOND, seconds } from '../src/core/time.ts';
import { Backoff } from '../src/data/backoff.ts';
import { SnapshotStore, type KeyValueStorage } from '../src/data/snapshots.ts';
import { oslo } from './support.ts';

/** In-memory stand-in for localStorage. */
class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { this.items.set(key, value); }
}

/** Deterministic random numbers for the backoff jitter (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ported from CacheAndBackoffTest.kt. */
describe('snapshot cache', () => {
  const now = oslo(2026, 12, 8, 9, 12);

  it('departures round trip', () => {
    const store = new SnapshotStore(new MemoryStorage());
    const feed = { departures: [...demoDepartures(now, 'BUS'), ...demoDepartures(now, 'CANCELLED_FIRST').slice(0, 1)], fetchedAt: now, demo: false };
    store.saveDepartures(feed);
    expect(store.loadDepartures()).toEqual(feed);
  });

  it('demo data is never cached', () => {
    const store = new SnapshotStore(new MemoryStorage());
    store.saveDepartures({ departures: demoDepartures(now), fetchedAt: now, demo: true });
    expect(store.loadDepartures()).toBeNull();
  });

  it('weather round trip, and a corrupt entry loads as nothing', () => {
    const storage = new MemoryStorage();
    const store = new SnapshotStore(storage);
    const w = demoWeather(now);
    store.saveWeather(w);
    expect(store.loadWeather()).toEqual(w);
    storage.setItem('pendeltog.snapshot.weather', '{not json');
    expect(store.loadWeather()).toBeNull();
  });

  it('solar round trip keeps the source', () => {
    const store = new SnapshotStore(new MemoryStorage());
    const day: SolarDay = { date: '2026-12-08', sunriseMinute: 550, sunsetMinute: 915, source: 'MET' };
    store.saveSolar(day);
    expect(store.loadSolar()).toEqual(day);
    store.saveSolar(solarDay('2026-12-08', 59.74, 10.2045)!);
    expect(store.loadSolar()!.source).toBe('CALCULATED');
  });

  it('an older source name still loads', () => {
    const storage = new MemoryStorage();
    storage.setItem('pendeltog.snapshot.solar', '{"v":1,"date":"2026-12-08","sunriseMinute":550,"sunsetMinute":915,"source":"MET Norway"}');
    expect(new SnapshotStore(storage).loadSolar()!.source).toBe('MET');
  });

  it('truncated and missing entries load as nothing', () => {
    const storage = new MemoryStorage();
    const store = new SnapshotStore(storage);
    expect(store.loadDepartures()).toBeNull();
    store.saveDepartures({ departures: demoDepartures(now, 'BUS'), fetchedAt: now, demo: false });
    const key = 'pendeltog.snapshot.departures';
    storage.setItem(key, storage.getItem(key)!.slice(0, 40));
    expect(store.loadDepartures()).toBeNull();
  });

  it('saving twice replaces the snapshot', () => {
    const store = new SnapshotStore(new MemoryStorage());
    store.saveDepartures({ departures: demoDepartures(now), fetchedAt: now, demo: false });
    const second = { departures: demoDepartures(now, 'BUS'), fetchedAt: now + seconds(30), demo: false };
    store.saveDepartures(second);
    expect(store.loadDepartures()).toEqual(second);
  });

  it('a full or blocked storage never breaks a save', () => {
    const blocked: KeyValueStorage = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } };
    expect(() => new SnapshotStore(blocked).saveDepartures({ departures: [], fetchedAt: now, demo: false })).not.toThrow();
  });
});

describe('backoff', () => {
  it('grows, caps and honours Retry-After', () => {
    const b = new Backoff(undefined, undefined, seeded(1));
    const first = b.next();
    expect(first).toBeGreaterThanOrEqual(13 * SECOND);
    expect(first).toBeLessThanOrEqual(17 * SECOND);
    for (let i = 0; i < 10; i++) b.next();
    expect(b.next()).toBeLessThanOrEqual(330 * SECOND);
    expect(b.next(20 * MINUTE)).toBe(20 * MINUTE);
    b.reset();
    const again = b.next();
    expect(again).toBeGreaterThanOrEqual(13 * SECOND);
    expect(again).toBeLessThanOrEqual(17 * SECOND);
  });

  it('a smaller Retry-After never shortens the backoff', () => {
    const b = new Backoff(10 * MINUTE, HOUR, seeded(1)); // as used for the weather
    expect(b.next(5 * SECOND)).toBeGreaterThanOrEqual(9 * MINUTE);
  });

  it('Retry-After is capped at one hour', () => {
    expect(new Backoff().next(5 * HOUR)).toBe(HOUR);
  });
});

describe('snapshot pruning', () => {
  /** Like localStorage: keys can be listed and removed. */
  class ListableStorage extends MemoryStorage {
    removeItem(key: string) { this.items.delete(key); }
    key(i: number) { return [...this.items.keys()][i] ?? null; }
    get length() { return this.items.size; }
  }
  const now = oslo(2026, 12, 8, 9, 12);
  const feed = { departures: [], fetchedAt: now, demo: false };

  it('keeps the latest two routes, deletes older ones and leftovers, and leaves other data alone', () => {
    const storage = new ListableStorage();
    storage.setItem('pendeltog.snapshot.departures.OLD>LEFTOVER', '{}'); // from before pruning
    storage.setItem('pendeltog.settings', '{"walkMinutes":9}');
    const store = new SnapshotStore(storage);
    store.saveDepartures(feed, 'A>B');
    store.saveDepartures(feed, 'C>D');
    store.saveDepartures(feed, 'E>F');
    store.saveWeather(demoWeather(now), 'A');
    const keys = [...storage.items.keys()].filter((k) => k.includes('.departures.') && !k.endsWith('..recent'));
    expect(keys.sort()).toEqual(['pendeltog.snapshot.departures.C>D', 'pendeltog.snapshot.departures.E>F']);
    expect(storage.getItem('pendeltog.settings')).toBe('{"walkMinutes":9}');
    expect(store.loadWeather('A')).not.toBeNull();
    store.saveDepartures(feed, 'C>D'); // back to an earlier route: it is the latest again
    store.saveDepartures(feed, 'G>H');
    expect(store.loadDepartures('C>D')).not.toBeNull();
    expect(store.loadDepartures('E>F')).toBeNull();
  });
});
