import { describe, expect, it } from 'vitest';
import { decodeRoute, decodeSettings, Preferences } from '../src/app/persist.ts';
import { DEFAULT_ROUTE } from '../src/core/route.ts';
import { DEFAULT_SETTINGS, appSettings } from '../src/core/settings.ts';
import type { Fetch } from '../src/data/http.ts';
import { parseStations, StationSearch } from '../src/data/stations.ts';

class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(k: string) { return this.items.get(k) ?? null; }
  setItem(k: string, v: string) { this.items.set(k, v); }
}

describe('saved settings', () => {
  it('nothing saved, or unreadable, gives the defaults', () => {
    expect(decodeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(decodeSettings('garbage')).toEqual(DEFAULT_SETTINGS);
    expect(decodeSettings([1, 2])).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps good values and drops wrong types, unknown choices and unknown keys', () => {
    const s = decodeSettings({ walkMinutes: 12, bufferMinutes: '3', motion: 'WILD', dataMode: 'DEMO', dimEnabled: 'yes', extra: 1, nearHomeTrack: '6' });
    expect(s.walkMinutes).toBe(12);
    expect('bufferMinutes' in s).toBe(false); // a setting that no longer exists is dropped
    expect(s.motion).toBe('FULL');
    expect(s.dataMode).toBe('DEMO');
    expect(s.dimEnabled).toBe(false); // a wrong type falls back to the default (off)
    expect('nearHomeTrack' in s).toBe(false); // the closest-track setting no longer exists
    expect(s).not.toHaveProperty('extra');
  });

  it('forces numbers into range and drops bad track walks', () => {
    const s = decodeSettings({ walkMinutes: 500, refreshSeconds: 1, trackWalkMinutes: { '2': 4, '3': 'x', '4': 99, '5': 2.5 } });
    expect(s.walkMinutes).toBe(60);
    expect(s.refreshSeconds).toBe(30);
    expect(s.trackWalkMinutes).toEqual({ '2': 4 });
  });

  it('round-trips through storage, and a missing route means first run', () => {
    const storage = new MemoryStorage();
    const prefs = new Preferences(storage);
    expect(prefs.loadRoute()).toBeNull();
    const s = appSettings({ walkMinutes: 11, trackWalkMinutes: { '1': 5 }, motion: 'REDUCED' });
    prefs.saveSettings(s);
    prefs.saveRoute(DEFAULT_ROUTE);
    const again = new Preferences(storage);
    expect(again.loadSettings()).toEqual(s);
    expect(again.loadRoute()).toEqual(DEFAULT_ROUTE);
  });

  it('a damaged route is ignored', () => {
    expect(decodeRoute({ from: DEFAULT_ROUTE.from })).toBeNull();
    expect(decodeRoute({ from: DEFAULT_ROUTE.from, to: DEFAULT_ROUTE.from })).toBeNull(); // same station twice
    expect(decodeRoute({ from: { ...DEFAULT_ROUTE.from, id: 'x' }, to: DEFAULT_ROUTE.to })).toBeNull();
    expect(decodeRoute({ from: DEFAULT_ROUTE.from, to: { ...DEFAULT_ROUTE.to, lat: 'n' } })).toBeNull();
  });

  it('blocked storage does not break the app', () => {
    const prefs = new Preferences({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(prefs.loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(prefs.loadRoute()).toBeNull();
    expect(() => prefs.saveSettings(DEFAULT_SETTINGS)).not.toThrow();
  });
});

const feature = (id: string, name: string, label: string, coords: unknown = [10.2, 59.7], distance?: number) => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: coords },
  properties: { id, name, label, category: ['railStation'], ...(distance !== undefined ? { distance } : {}) },
});

describe('station search', () => {
  it('reads stations, their area and distance, and skips anything else', () => {
    const hits = parseStations({ features: [
      feature('NSR:StopPlace:59952', 'Drammen stasjon', 'Drammen stasjon, Drammen', [10.20495, 59.739939], 0.631),
      feature('NSR:StopPlace:59952', 'Drammen stasjon', 'duplicate'),
      feature('NSR:Quay:1', 'A quay', 'x'),
      feature('NSR:StopPlace:2', 'No position', 'x', null),
      'junk',
    ] });
    expect(hits).toEqual([{ id: 'NSR:StopPlace:59952', name: 'Drammen stasjon', lat: 59.739939, lon: 10.20495, area: 'Drammen', distanceKm: 0.631 }]);
    expect(parseStations(null)).toEqual([]);
    expect(parseStations({})).toEqual([]);
  });

  it('asks only for rail stations and identifies itself', async () => {
    const urls: string[] = [];
    let headers: Headers | null = null;
    const fetchFn: Fetch = async (url, init) => {
      urls.push(url);
      headers = new Headers(init?.headers);
      return new Response(JSON.stringify({ features: [] }));
    };
    const search = new StationSearch(fetchFn, 'https://geo.test/v1', 'test-pendeltog');
    await search.search('lill');
    await search.nearest(59.745, 10.21);
    const [auto, rev] = urls.map((u) => new URL(u));
    expect(auto!.pathname).toBe('/v1/autocomplete');
    expect(auto!.searchParams.get('text')).toBe('lill');
    expect(auto!.searchParams.get('categories')).toBe('railStation');
    expect(rev!.pathname).toBe('/v1/reverse');
    expect(rev!.searchParams.get('point.lat')).toBe('59.74500');
    expect(rev!.searchParams.get('layers')).toBe('venue');
    expect(headers!.get('ET-Client-Name')).toBe('test-pendeltog');
  });
});
