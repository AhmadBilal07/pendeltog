import { describe, expect, it } from 'vitest';
import { DEFAULT_ROUTE, sameStationName, shortName, travelDirection } from '../src/core/route.ts';
import { HOUR, MINUTE, SECOND, type Instant } from '../src/core/time.ts';
import { EnturClient, MetClient } from '../src/data/clients.ts';
import type { Fetch } from '../src/data/http.ts';
import { DepartureRepository, SolarRepository, WeatherRepository } from '../src/data/repositories.ts';
import { SnapshotStore, type KeyValueStorage } from '../src/data/snapshots.ts';
import { oslo } from './support.ts';

/** Departures in a test answer. */
const FULL = 6;

/** New for the web version: the live data layer, against a fake network. */

class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { this.items.set(key, value); }
}

interface Call { url: string; init: RequestInit | undefined; body: { variables?: { range?: number } } | null }

/** A fake fetch that answers each request with the next scripted response and records what was asked. */
function fakeFetch(...responses: (() => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const fn: Fetch = async (url, init) => {
    calls.push({ url, init, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected request to ${url}`);
    return next();
  };
  return { fn, calls };
}

const json = (body: unknown, init: ResponseInit = {}) => () => new Response(JSON.stringify(body), { status: 200, ...init });
const status = (code: number, headers: Record<string, string> = {}) => () => new Response('nope', { status: code, headers });
const offline = () => () => Promise.reject(new TypeError('Failed to fetch'));

let now: Instant = oslo(2026, 12, 8, 9, 12);
const clock = () => now;

/** An Entur answer from Drammen with `n` trains to Oslo S, the first `minutesAhead` from now and 10 minutes apart. */
function enturAnswer(n: number, stopName = 'Drammen stasjon', minutesAhead = 15) {
  const calls = Array.from({ length: n }, (_, i) => {
    const t = new Date(now + (minutesAhead + i * 10) * MINUTE).toISOString();
    return {
      aimedDepartureTime: t, expectedDepartureTime: t, realtime: true, cancellation: false, predictionInaccurate: false,
      forBoarding: true, date: '2026-12-08', quay: { id: 'q', publicCode: '3', name: 'x' }, scheduledQuay: { id: 'q', publicCode: '3', name: 'x' },
      destinationDisplay: { frontText: 'Eidsvoll' }, situations: [],
      serviceJourney: { id: `SJ:${i}`, transportSubmode: 'regionalRail', line: { id: 'L', publicCode: 'R11', name: 'x', transportMode: 'rail', transportSubmode: 'regionalRail', operator: { id: 'o', name: 'Vy' } } },
      serviceJourneyEstimatedCalls: { next: [{ forAlighting: true, cancellation: false, quay: { id: 'q2', stopPlace: { id: DEFAULT_ROUTE.to.id, parent: null } } }] },
    };
  });
  return { data: { stopPlace: { id: DEFAULT_ROUTE.from.id, name: stopName, estimatedCalls: calls } } };
}

function departureRepo(f: Fetch, storage = new MemoryStorage()) {
  return new DepartureRepository(new EnturClient(f, 'https://entur.test/graphql', 'test-pendeltog'), new SnapshotStore(storage), clock, DEFAULT_ROUTE);
}

describe('live departures', () => {
  it('loads, identifies itself to Entur, and caches the result per route', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const { fn, calls } = fakeFetch(json(enturAnswer(FULL)));
    const storage = new MemoryStorage();
    const repo = departureRepo(fn, storage);
    expect(await repo.refresh()).toEqual({ kind: 'ok' });
    expect(repo.feed!.departures).toHaveLength(FULL);
    expect(repo.error).toBeNull();
    expect(new Headers(calls[0]!.init!.headers).get('ET-Client-Name')).toBe('test-pendeltog');
    // A fresh start on the same route shows the cached departures before the network answers.
    const restarted = departureRepo(fakeFetch().fn, storage);
    restarted.restore();
    expect(restarted.feed!.departures).toHaveLength(FULL);
  });

  it('refuses data for a different station than the one picked', async () => {
    const repo = departureRepo(fakeFetch(json(enturAnswer(6, 'Asker stasjon'))).fn);
    const r = await repo.refresh();
    expect(r.kind).toBe('failed');
    expect(repo.feed).toBeNull();
    expect(repo.error).toContain('Unexpected data');
  });

  it('adds the rest of the day only when asked (the board opens), at most every 15 minutes', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const { fn, calls } = fakeFetch(json(enturAnswer(4)), json(enturAnswer(20)), json(enturAnswer(4)));
    const repo = departureRepo(fn);
    await repo.refresh();
    expect(calls.map((c) => c.body!.variables!.range)).toEqual([4 * 3600]); // the regular refresh: live trains only
    expect(repo.feed!.departures).toHaveLength(4);
    expect(await repo.loadDay()).toEqual({ kind: 'ok' });
    expect(calls[1]!.body!.variables!.range).toBe(24 * 3600);
    // The 4 live trains, then the day list's trains after them, never the same train twice.
    const ids = repo.feed!.departures.map((d) => d.id);
    expect(ids).toHaveLength(20);
    expect(new Set(ids).size).toBe(20);
    now += 5 * MINUTE;
    expect(await repo.loadDay()).toEqual({ kind: 'skipped' }); // opened again soon: no new request
    await repo.refresh();
    expect(calls).toHaveLength(3);
    expect(repo.feed!.departures.length).toBeGreaterThan(4); // the day list is kept with fresh live trains
  });

  it('never stamps old cached departures as new when only the day list succeeds', async () => {
    now = oslo(2026, 12, 8, 6, 0);
    const storage = new MemoryStorage();
    const early = departureRepo(fakeFetch(json(enturAnswer(4))).fn, storage);
    await early.refresh(); // cached at 6:00
    const cachedAt = now;
    now = oslo(2026, 12, 8, 9, 12);
    const repo = departureRepo(fakeFetch(offline(), json(enturAnswer(20))).fn, storage);
    repo.restore();
    expect(repo.feed!.fetchedAt).toBe(cachedAt);
    expect((await repo.refresh()).kind).toBe('failed'); // the regular refresh fails...
    expect(await repo.loadDay()).toEqual({ kind: 'ok' }); // ...the board's day list arrives
    // The day list is live: it replaces the 6:00 departures (none of them mixed in) and is as new as it is.
    expect(repo.feed!.fetchedAt).toBe(now);
    expect(repo.feed!.departures.every((d) => d.scheduled >= now)).toBe(true);
    expect(repo.feed!.departures).toHaveLength(20);
  });

  it('a merged feed is as old as its live part', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const repo = departureRepo(fakeFetch(json(enturAnswer(4)), json(enturAnswer(20))).fn);
    await repo.refresh();
    const nearAt = now;
    now += MINUTE;
    await repo.loadDay();
    expect(repo.feed!.fetchedAt).toBe(nearAt);
  });

  it('looks 12 hours ahead when the 4-hour window is too thin for the card and its After that list', async () => {
    const thin = fakeFetch(json(enturAnswer(DepartureRepository.MIN_UPCOMING - 1)), json(enturAnswer(9)));
    const repo = departureRepo(thin.fn);
    await repo.refresh();
    expect(thin.calls.map((c) => c.body!.variables!.range)).toEqual([4 * 3600, 12 * 3600]);
    expect(repo.feed!.departures).toHaveLength(9);
    const enough = fakeFetch(json(enturAnswer(DepartureRepository.MIN_UPCOMING)));
    await departureRepo(enough.fn).refresh();
    expect(enough.calls).toHaveLength(1);
    const failing = departureRepo(fakeFetch(json(enturAnswer(2)), status(500)).fn);
    expect((await failing.refresh()).kind).toBe('ok'); // the near trains are kept
    expect(failing.feed!.departures).toHaveLength(2);
  });

  it('keeps the live trains when the day request fails', async () => {
    const repo = departureRepo(fakeFetch(json(enturAnswer(4)), status(500)).fn);
    await repo.refresh();
    expect((await repo.loadDay()).kind).toBe('failed');
    expect(repo.feed!.departures).toHaveLength(4);
  });

  it('a failure keeps the last good departures and says why', async () => {
    const repo = departureRepo(fakeFetch(json(enturAnswer(FULL)), offline(), status(429, { 'Retry-After': '120' })).fn);
    await repo.refresh();
    expect(await repo.refresh()).toMatchObject({ kind: 'failed', message: 'No connection' });
    expect(repo.feed!.departures).toHaveLength(FULL);
    expect(await repo.refresh()).toEqual({ kind: 'failed', message: 'Rate limited by provider', retryAfter: 120 * SECOND });
  });

  it('runs one refresh at a time', async () => {
    let answer!: (r: Response) => void;
    const slow = fakeFetch(() => new Promise<Response>((resolve) => { answer = resolve; }));
    const repo = departureRepo(slow.fn);
    const first = repo.refresh();
    expect(await repo.refresh()).toEqual({ kind: 'skipped' });
    answer(new Response(JSON.stringify(enturAnswer(FULL))));
    expect(await first).toEqual({ kind: 'ok' });
    expect(slow.calls).toHaveLength(1);
  });
});

function metForecast() {
  return {
    properties: {
      meta: { updated_at: new Date(now).toISOString() },
      timeseries: [{ time: new Date(now).toISOString(), data: { instant: { details: { air_temperature: -3, wind_speed: 2 } }, next_1_hours: { summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: 0 } } } }],
    },
  };
}

const httpDateIn = (ms: number) => new Date(now + ms).toUTCString();

describe('live weather', () => {
  it('follows Expires, but never asks more often than every 10 minutes', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const { fn, calls } = fakeFetch(json(metForecast(), { headers: { Expires: httpDateIn(2 * MINUTE) } }), () => json(metForecast(), { headers: { Expires: httpDateIn(40 * MINUTE) } })()); // Expires computed when asked
    const repo = new WeatherRepository(new MetClient(fn, 'https://met.test'), new SnapshotStore(new MemoryStorage()), clock, DEFAULT_ROUTE.from);
    expect(repo.isDue(now)).toBe(true);
    await repo.refresh();
    expect(calls[0]!.url).toBe('https://met.test/weatherapi/locationforecast/2.0/compact?lat=59.7400&lon=10.2045');
    expect(new Headers(calls[0]!.init!.headers).has('If-Modified-Since')).toBe(false); // MET's CORS rules allow no extra headers
    expect(repo.isDue(now + 9 * MINUTE)).toBe(false); // Expires said 2 minutes; the 10-minute floor wins
    expect(repo.isDue(now + 10 * MINUTE)).toBe(true);
    now += 10 * MINUTE;
    await repo.refresh();
    expect(repo.isDue(now + 39 * MINUTE)).toBe(false);
    expect(repo.isDue(now + 40 * MINUTE)).toBe(true);
  });

  it('backs off after a failure and keeps the last forecast', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const repo = new WeatherRepository(new MetClient(fakeFetch(json(metForecast()), status(503)).fn, 'https://met.test'),
      new SnapshotStore(new MemoryStorage()), clock, DEFAULT_ROUTE.from, () => 0.5);
    await repo.refresh();
    now += 30 * MINUTE;
    expect((await repo.refresh()).kind).toBe('failed');
    expect(repo.feed).not.toBeNull();
    expect(repo.error).toBe('Server error 503');
    expect(repo.isDue(now + 9 * MINUTE)).toBe(false);
    expect(repo.isDue(now + 10 * MINUTE)).toBe(true);
  });

  it('after a restart, waits for the cached forecast to expire', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const storage = new MemoryStorage();
    const first = new WeatherRepository(new MetClient(fakeFetch(json(metForecast(), { headers: { Expires: httpDateIn(25 * MINUTE) } })).fn, 'https://met.test'),
      new SnapshotStore(storage), clock, DEFAULT_ROUTE.from);
    await first.refresh();
    now += 5 * MINUTE;
    const restarted = new WeatherRepository(new MetClient(fakeFetch().fn, 'https://met.test'), new SnapshotStore(storage), clock, DEFAULT_ROUTE.from);
    restarted.restore();
    expect(restarted.feed).not.toBeNull();
    expect(restarted.isDue(now)).toBe(false);
    expect(restarted.isDue(now + 20 * MINUTE)).toBe(true);
  });
});

describe('live sunrise', () => {
  const sunAnswer = { properties: { sunrise: { time: '2026-12-08T09:10+01:00' }, sunset: { time: '2026-12-08T15:15+01:00' } } };

  it('uses MET when it answers, with the right date and offset', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const { fn, calls } = fakeFetch(json(sunAnswer));
    const repo = new SolarRepository(new MetClient(fn, 'https://met.test'), new SnapshotStore(new MemoryStorage()), clock, DEFAULT_ROUTE.from);
    expect(repo.day!.source).toBe('CALCULATED');
    await repo.ensureToday();
    expect(calls[0]!.url).toContain('date=2026-12-08&offset=%2B01%3A00');
    expect(repo.day).toMatchObject({ source: 'MET', sunriseMinute: 550, sunsetMinute: 915 });
    await repo.ensureToday();
    expect(calls).toHaveLength(1); // once a day is enough
  });

  it('falls back to the local calculation and retries at most every 30 minutes', async () => {
    now = oslo(2026, 12, 8, 9, 12);
    const { fn, calls } = fakeFetch(offline(), json(sunAnswer));
    const repo = new SolarRepository(new MetClient(fn, 'https://met.test'), new SnapshotStore(new MemoryStorage()), clock, DEFAULT_ROUTE.from);
    await repo.ensureToday();
    expect(repo.day!.source).toBe('CALCULATED');
    now += 29 * MINUTE;
    await repo.ensureToday();
    expect(calls).toHaveLength(1);
    now += 1 * MINUTE;
    await repo.ensureToday();
    expect(repo.day!.source).toBe('MET');
  });

  it('a new day starts from the calculation and asks MET again', async () => {
    now = oslo(2026, 12, 8, 23, 59);
    const { fn } = fakeFetch(json(sunAnswer), offline());
    const repo = new SolarRepository(new MetClient(fn, 'https://met.test'), new SnapshotStore(new MemoryStorage()), clock, DEFAULT_ROUTE.from);
    await repo.ensureToday();
    expect(repo.day).toMatchObject({ date: '2026-12-08', source: 'MET' });
    now += 2 * MINUTE;
    await repo.ensureToday();
    expect(repo.day).toMatchObject({ date: '2026-12-09', source: 'CALCULATED' });
    expect(now - oslo(2026, 12, 8, 23, 59)).toBeLessThan(HOUR);
  });
});

describe('sunrise in polar night', () => {
  it('asks MET at most every 30 minutes when there is no sunrise at all (not every minute)', async () => {
    now = oslo(2026, 12, 15, 9, 0);
    const polar = { properties: { sunrise: { time: null }, sunset: { time: null } } };
    const { fn, calls } = fakeFetch(json(polar), json(polar), json(polar));
    const narvik = { id: 'NSR:StopPlace:Narvik', name: 'Narvik stasjon', lat: 68.4385, lon: 17.4272 };
    const repo = new SolarRepository(new MetClient(fn, 'https://met.test'), new SnapshotStore(new MemoryStorage()), clock, narvik);
    for (let m = 0; m < 10; m++) { await repo.ensureToday(); now += MINUTE; }
    expect(calls).toHaveLength(1);
    now += 25 * MINUTE;
    await repo.ensureToday();
    expect(calls).toHaveLength(2);
  });
});

describe('station names', () => {
  it('short names and loose matching', () => {
    expect(shortName(DEFAULT_ROUTE.from)).toBe('Drammen');
    expect(shortName(DEFAULT_ROUTE.to)).toBe('Oslo S');
    expect(sameStationName('Drammen stasjon', 'Drammen stasjon')).toBe(true);
    expect(sameStationName('Drammen stasjon', 'Drammen')).toBe(true);
    expect(sameStationName('Asker stasjon', 'Drammen stasjon')).toBe(false);
  });
});

describe('train direction', () => {
  const drammen = DEFAULT_ROUTE.from;
  const osloS = DEFAULT_ROUTE.to;
  const lillehammer = { id: 'NSR:StopPlace:420', name: 'Lillehammer stasjon', lat: 61.1149, lon: 10.4615 };

  it('runs left to right heading east and right to left heading west', () => {
    expect(travelDirection({ from: drammen, to: osloS })).toBe('ltr');
    expect(travelDirection({ from: osloS, to: drammen })).toBe('rtl');
    // Mostly north, slightly west: follows the westward lean.
    expect(travelDirection({ from: osloS, to: lillehammer })).toBe('rtl');
    expect(travelDirection({ from: lillehammer, to: osloS })).toBe('ltr');
  });
});
