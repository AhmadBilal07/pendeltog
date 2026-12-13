import { lookup, type PlannerSettings } from './planner.ts';
import { MINUTE, type Duration } from './time.ts';
import type { WeatherKind } from './weather.ts';

export type MotionMode = 'FULL' | 'REDUCED';
export type DataMode = 'LIVE' | 'DEMO';

interface Range { min: number; max: number }

/** Valid range of every numeric setting; shared by the settings screen, storage and the display builder. */
export const SettingsLimits = {
  WALK_MINUTES: { min: 1, max: 60 },
  EXTRA_MINUTES: { min: 0, max: 30 },
  STALE_MINUTES: { min: 1, max: 30 },
  REFRESH_SECONDS: { min: 30, max: 120 },
  FPS: { min: 10, max: 60 },
  DENSITY: { min: 0.25, max: 1 },
  MINUTE_OF_DAY: { min: 0, max: 1439 },
} as const satisfies Record<string, Range>;

export const clamp = (v: number, r: Range) => Math.min(r.max, Math.max(r.min, v));
export const inRange = (v: number, r: Range) => v >= r.min && v <= r.max;

/** User settings. Defaults follow the original brief. */
export interface AppSettings {
  walkMinutes: number;
  /** Track -> walk minutes. Unknown tracks use walkMinutes. */
  trackWalkMinutes: Readonly<Record<string, number>>;
  /** Optional: use a longer walk in heavy snow / sleet (the prototype used 12 min). Off by default. */
  /** Minutes added to every walk (usual and per track) in heavy snow or sleet. */
  badWeatherExtraMinutes: number;
  keepScreenOn: boolean;
  /** Times as "21:05" instead of "9:05 PM". */
  clock24: boolean;
  /** Dims between dimStartMinute and dimEndMinute; equal values mean never. */
  dimEnabled: boolean;
  dimStartMinute: number;
  dimEndMinute: number;
  motion: MotionMode;
  maxFps: number;
  /** 0.25..1.0 multiplier on the prototype's particle counts. */
  particleDensity: number;
  refreshSeconds: number;
  staleAfterMinutes: number;
  includeReplacementBus: boolean;
  dataMode: DataMode;
}

export const DEFAULT_SETTINGS: AppSettings = {
  walkMinutes: 9,
  trackWalkMinutes: {}, // none built in: every station's tracks differ
  badWeatherExtraMinutes: 4,
  keepScreenOn: true,
  clock24: false,
  dimEnabled: false, // off until chosen in Settings
  dimStartMinute: 23 * 60,
  dimEndMinute: 5 * 60,
  motion: 'FULL',
  maxFps: 30,
  particleDensity: 1,
  refreshSeconds: 30,
  staleAfterMinutes: 3,
  includeReplacementBus: true,
  dataMode: 'LIVE',
};

export const appSettings = (overrides: Partial<AppSettings> = {}): AppSettings => ({ ...DEFAULT_SETTINGS, ...overrides });

/** Extra minutes for the current weather: the bad-weather extra in heavy snow or sleet, else none. */
export function weatherExtra(s: AppSettings, weather: WeatherKind | null): number {
  return weather === 'HEAVY_SNOW' || weather === 'SLEET' ? s.badWeatherExtraMinutes : 0;
}

/** Default walk for the current weather. */
export function defaultWalk(s: AppSettings, weather: WeatherKind | null): Duration {
  return (s.walkMinutes + weatherExtra(s, weather)) * MINUTE;
}

export function plannerFor(s: AppSettings, weather: WeatherKind | null): PlannerSettings {
  const walk = defaultWalk(s, weather);
  // In bad weather each track walk gets the same extra time as the usual walk.
  const extra = weatherExtra(s, weather);
  const trackWalk: Record<string, Duration> = {};
  for (const [track, m] of Object.entries(s.trackWalkMinutes)) trackWalk[track] = (m + extra) * MINUTE;
  return {
    walk,
    trackWalk,
    buffer: 0, // no extra margin: the walk is the whole lead time (a margin saved by older versions is ignored)
    includeReplacementBus: s.includeReplacementBus,
  };
}

/** True inside the dimming window; handles windows that wrap midnight. */
export function isDimmed(s: AppSettings, minuteOfDay: number): boolean {
  if (!s.dimEnabled || s.dimStartMinute === s.dimEndMinute) return false;
  return s.dimStartMinute < s.dimEndMinute
    ? minuteOfDay >= s.dimStartMinute && minuteOfDay < s.dimEndMinute
    : minuteOfDay >= s.dimStartMinute || minuteOfDay < s.dimEndMinute;
}

/** Every numeric value forced into its SettingsLimits range; applied when reading and writing storage. */
export function sanitized(s: AppSettings): AppSettings {
  const trackWalkMinutes: Record<string, number> = {};
  for (const [track, m] of Object.entries(s.trackWalkMinutes)) {
    if (Number.isInteger(m) && inRange(m, SettingsLimits.WALK_MINUTES)) trackWalkMinutes[track] = m;
  }
  return {
    ...s,
    walkMinutes: clamp(s.walkMinutes, SettingsLimits.WALK_MINUTES),
    trackWalkMinutes,
    badWeatherExtraMinutes: clamp(s.badWeatherExtraMinutes, SettingsLimits.EXTRA_MINUTES),
    dimStartMinute: clamp(s.dimStartMinute, SettingsLimits.MINUTE_OF_DAY),
    dimEndMinute: clamp(s.dimEndMinute, SettingsLimits.MINUTE_OF_DAY),
    maxFps: clamp(s.maxFps, SettingsLimits.FPS),
    particleDensity: clamp(s.particleDensity, SettingsLimits.DENSITY),
    refreshSeconds: clamp(s.refreshSeconds, SettingsLimits.REFRESH_SECONDS),
    staleAfterMinutes: clamp(s.staleAfterMinutes, SettingsLimits.STALE_MINUTES),
  };
}

/** Walk minutes set for a track, if any. */
export const trackWalkMinutes = (s: AppSettings, track: string): number | undefined => lookup(s.trackWalkMinutes, track);
