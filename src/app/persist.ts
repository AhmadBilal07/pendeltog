import type { Route, Station } from '../core/route.ts';
import { DEFAULT_SETTINGS, sanitized, type AppSettings } from '../core/settings.ts';
import type { KeyValueStorage } from '../data/snapshots.ts';

const SETTINGS_KEY = 'pendeltog.settings';
const ROUTE_KEY = 'pendeltog.route';

/** Allowed values of the settings that are choices, not free values. */
const CHOICES: Partial<Record<keyof AppSettings, readonly unknown[]>> = {
  motion: ['FULL', 'REDUCED'],
  dataMode: ['LIVE', 'DEMO'],
};

function readJson(storage: KeyValueStorage, key: string): unknown {
  try {
    const text = storage.getItem(key);
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

function writeJson(storage: KeyValueStorage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn(`Could not save ${key}`, e); // storage full or blocked: the app still works, just forgets
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Saved settings over the defaults. Each value is kept only if it has the right type (and is an allowed
 * choice); numbers are then forced into range. Settings added in later versions get their defaults.
 */
export function decodeSettings(raw: unknown): AppSettings {
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  if (isRecord(raw)) {
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
      if (!Object.hasOwn(raw, key)) continue;
      const value = raw[key];
      const fallback = DEFAULT_SETTINGS[key];
      if (key === 'trackWalkMinutes') {
        if (isRecord(value)) s[key] = Object.fromEntries(Object.entries(value).filter(([, m]) => typeof m === 'number'));
      } else if (key === 'nearHomeTrack') {
        if (value === null || (typeof value === 'string' && value.trim() !== '')) s[key] = value;
      } else if (CHOICES[key]) {
        if (CHOICES[key].includes(value)) s[key] = value;
      } else if (typeof value === typeof fallback && (typeof value !== 'number' || Number.isFinite(value))) {
        s[key] = value;
      }
    }
  }
  return sanitized(s as unknown as AppSettings);
}

function decodeStation(v: unknown): Station | null {
  if (!isRecord(v)) return null;
  const { id, name, lat, lon } = v;
  if (typeof id !== 'string' || !id.startsWith('NSR:StopPlace:') || typeof name !== 'string' || name === '') return null;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { id, name, lat, lon };
}

export function decodeRoute(raw: unknown): Route | null {
  if (!isRecord(raw)) return null;
  const from = decodeStation(raw.from);
  const to = decodeStation(raw.to);
  return from && to && from.id !== to.id ? { from, to } : null;
}

/** Settings and route, kept on this device only. */
export class Preferences {
  constructor(private readonly storage: KeyValueStorage) {}

  loadSettings(): AppSettings {
    return decodeSettings(readJson(this.storage, SETTINGS_KEY));
  }

  saveSettings(s: AppSettings): void {
    writeJson(this.storage, SETTINGS_KEY, sanitized(s));
  }

  /** The chosen route; null until the user has picked one (first run). */
  loadRoute(): Route | null {
    return decodeRoute(readJson(this.storage, ROUTE_KEY));
  }

  saveRoute(r: Route): void {
    const plain = (s: Station): Station => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon });
    writeJson(this.storage, ROUTE_KEY, { from: plain(r.from), to: plain(r.to) });
  }
}
