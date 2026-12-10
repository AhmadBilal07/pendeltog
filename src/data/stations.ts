import type { Station } from '../core/route.ts';
import { arr, isObject, num, obj, str } from './json.ts';
import { fetchJson, type Fetch } from './http.ts';

/** A station from search, with its distance in km when found by position. */
export interface StationHit extends Station {
  /** Municipality or area, e.g. "Drammen", to tell same-named stations apart. */
  area: string;
  distanceKm?: number;
}

/** Turns a geocoder feature collection into rail stations; anything malformed is skipped. */
export function parseStations(root: unknown): StationHit[] {
  if (!isObject(root)) return [];
  const hits: StationHit[] = [];
  const seen = new Set<string>();
  for (const f of arr(root, 'features') ?? []) {
    if (!isObject(f)) continue;
    const p = obj(f, 'properties');
    const coords = arr(obj(f, 'geometry') ?? {}, 'coordinates') ?? [];
    const id = p ? str(p, 'id') : null;
    const name = p ? str(p, 'name') : null;
    const lon = coords[0];
    const lat = coords[1];
    if (!p || !id?.startsWith('NSR:StopPlace:') || !name || typeof lat !== 'number' || typeof lon !== 'number' || seen.has(id)) continue;
    seen.add(id);
    const label = str(p, 'label') ?? '';
    const area = label.startsWith(`${name}, `) ? label.slice(name.length + 2) : (str(p, 'locality') ?? '');
    const distanceKm = num(p, 'distance');
    hits.push({ id, name, lat, lon, area, ...(distanceKm !== null ? { distanceKm } : {}) });
  }
  return hits;
}

/** Entur's geocoder, limited to rail stations. */
export class StationSearch {
  constructor(private readonly fetchFn: Fetch, private readonly baseUrl: string, private readonly clientName: string) {}

  private async get(path: string, params: Record<string, string>): Promise<StationHit[]> {
    const q = new URLSearchParams({ ...params, layers: 'venue', categories: 'railStation' });
    const { json } = await fetchJson(this.fetchFn, `${this.baseUrl}/${path}?${q}`, {
      method: 'GET', headers: { 'ET-Client-Name': this.clientName, Accept: 'application/json' },
    }, 'Entur search', Date.now());
    return parseStations(json);
  }

  /** Stations whose name matches what the user typed. */
  search(text: string): Promise<StationHit[]> {
    return this.get('autocomplete', { text, size: '8', lang: 'no' });
  }

  /** The closest stations to a position, nearest first (within 50 km). */
  nearest(lat: number, lon: number): Promise<StationHit[]> {
    return this.get('reverse', { 'point.lat': lat.toFixed(5), 'point.lon': lon.toFixed(5), 'boundary.circle.radius': '50', size: '5' });
  }
}
