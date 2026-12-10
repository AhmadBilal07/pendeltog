import { lookup, type PlannerSettings } from './planner.ts';
import { MINUTE, type Duration } from './time.ts';
import type { WeatherKind } from './weather.ts';

export type MotionMode = 'FULL' | 'REDUCED';
export type DataMode = 'LIVE' | 'DEMO';

interface Range { min: number; max: number }

/** Valid range of every numeric setting; shared by the settings screen, storage and the display builder. */
export const SettingsLimits = {
  WALK_MINUTES: { min: 1, max: 60 },
  BUFFER_MINUTES: { min: 0, max: 30 },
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
  /** The track close to home: its own walk time, and it may be caught on foot below the running floor. */
  nearHomeTrack: string | null;
  bufferMinutes: number;
  /** Optional: use a longer walk in heavy snow / sleet (the prototype used 12 min). Off by default. */
  badWeatherWalkEnabled: boolean;
  badWeatherWalkMinutes: number;
  keepScreenOn: boolean;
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
  burnInShift: boolean;
  /** Flytoget needs its own ticket; excluded until the user opts in. */
  includeAirportExpress: boolean;
  includeReplacementBus: boolean;
  dataMode: DataMode;
}

export const DEFAULT_SETTINGS: AppSettings = {
  walkMinutes: 9,
  trackWalkMinutes: { '6': 7 },
  nearHomeTrack: '6',
  bufferMinutes: 0,
  badWeatherWalkEnabled: false,
  badWeatherWalkMinutes: 12,
  keepScreenOn: true,
  dimEnabled: true,
  dimStartMinute: 23 * 60,
  dimEndMinute: 6 * 60,
  motion: 'FULL',
  maxFps: 30,
  particleDensity: 1,
  refreshSeconds: 30,
  staleAfterMinutes: 3,
  burnInShift: true,
  includeAirportExpress: false,
  includeReplacementBus: true,
  dataMode: 'LIVE',
};

export const appSettings = (overrides: Partial<AppSettings> = {}): AppSettings => ({ ...DEFAULT_SETTINGS, ...overrides });

/** Default walk for the current weather. Bad weather can only lengthen the walk, never shorten it. */
export function defaultWalk(s: AppSettings, weather: WeatherKind | null): Duration {
  const bad = weather === 'HEAVY_SNOW' || weather === 'SLEET';
  return (s.badWeatherWalkEnabled && bad ? Math.max(s.badWeatherWalkMinutes, s.walkMinutes) : s.walkMinutes) * MINUTE;
}

export function plannerFor(s: AppSettings, weather: WeatherKind | null): PlannerSettings {
  const walk = defaultWalk(s, weather);
  // In bad weather each track override gets the same extra time as the default walk.
  const extra = walk / MINUTE - s.walkMinutes;
  const trackWalk: Record<string, Duration> = {};
  for (const [track, m] of Object.entries(s.trackWalkMinutes)) trackWalk[track] = (m + extra) * MINUTE;
  return {
    walk,
    trackWalk,
    buffer: s.bufferMinutes * MINUTE,
    includeAirportExpress: s.includeAirportExpress,
    includeReplacementBus: s.includeReplacementBus,
    nearHomeTrack: s.nearHomeTrack,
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
    bufferMinutes: clamp(s.bufferMinutes, SettingsLimits.BUFFER_MINUTES),
    badWeatherWalkMinutes: clamp(s.badWeatherWalkMinutes, SettingsLimits.WALK_MINUTES),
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
